import { ValidationError } from '../../../../core/errors/domain-errors';
import { mapTabularRowsToCandidates } from './delimited-sheet.extractor';
import {
  MAX_XLSX_UPLOAD_BYTES,
  MAX_ZIP_ENTRY_BYTES,
  MAX_ZIP_TOTAL_BYTES,
  type ExtractionInput,
  type ExtractionResult,
  type IInputExtractorStrategy,
} from './input-extractor.port';

const EOCD_SIGNATURE = 0x06054b50;
const CDFH_SIGNATURE = 0x02014b50;
const LFH_SIGNATURE = 0x04034b50;
const EOCD_MIN_SIZE = 22;
const MAX_ZIP_COMMENT_LENGTH = 65_535;
const ZIP64_UINT32_SENTINEL = 0xffffffff;
const ZIP_METHOD_STORED = 0;
const ZIP_METHOD_DEFLATE = 8;
const PREFERRED_SHEET_NAME = 'members directory';
const MAX_COLUMN_INDEX = 200;
const XLSX_FILE_EXT_RE = /\.xlsx$/i;
const XML_ENTITY_RE = /&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g;

const NAMED_XML_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

interface ZipEntryMeta {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function unescapeXml(value: string): string {
  return value.replace(XML_ENTITY_RE, (match, entity: string) => {
    if (entity.startsWith('#x')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    return NAMED_XML_ENTITIES[entity] ?? match;
  });
}

function findEocdOffset(bytes: Uint8Array, view: DataView): number {
  if (bytes.byteLength < EOCD_MIN_SIZE) {
    throw new ValidationError('Invalid XLSX file: archive is too small to be a valid ZIP.');
  }
  const minOffset = Math.max(0, bytes.byteLength - EOCD_MIN_SIZE - MAX_ZIP_COMMENT_LENGTH);
  for (let offset = bytes.byteLength - EOCD_MIN_SIZE; offset >= minOffset; offset -= 1) {
    if (view.getUint32(offset, true) !== EOCD_SIGNATURE) continue;
    const commentLen = view.getUint16(offset + 20, true);
    if (offset + EOCD_MIN_SIZE + commentLen <= bytes.byteLength) {
      return offset;
    }
  }
  throw new ValidationError('Invalid XLSX file: ZIP End-of-Central-Directory record not found.');
}

function parseZipDirectory(bytes: Uint8Array): Map<string, ZipEntryMeta> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdOffset = findEocdOffset(bytes, view);
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  if (cdSize === ZIP64_UINT32_SENTINEL || cdOffset === ZIP64_UINT32_SENTINEL) {
    throw new ValidationError('Unsupported XLSX file: ZIP64 archives are not allowed.');
  }
  if (cdOffset + cdSize > eocdOffset) {
    throw new ValidationError('Invalid XLSX file: corrupted ZIP central directory bounds.');
  }

  const decoder = new TextDecoder('utf-8');
  const entries = new Map<string, ZipEntryMeta>();
  let cursor = cdOffset;
  let declaredTotalBytes = 0;

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > cdOffset + cdSize) {
      throw new ValidationError('Invalid XLSX file: truncated ZIP central directory entry.');
    }
    if (view.getUint32(cursor, true) !== CDFH_SIGNATURE) {
      throw new ValidationError('Invalid XLSX file: invalid ZIP central directory signature.');
    }

    const compressionMethod = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    if (
      uncompressedSize === ZIP64_UINT32_SENTINEL ||
      compressedSize === ZIP64_UINT32_SENTINEL ||
      localHeaderOffset === ZIP64_UINT32_SENTINEL
    ) {
      throw new ValidationError('Unsupported XLSX file: ZIP64 entries are not allowed.');
    }
    if (uncompressedSize > MAX_ZIP_ENTRY_BYTES) {
      throw new ValidationError(
        `XLSX entry exceeds maximum allowed uncompressed size (${MAX_ZIP_ENTRY_BYTES} bytes).`,
      );
    }

    declaredTotalBytes += uncompressedSize;
    if (declaredTotalBytes > MAX_ZIP_TOTAL_BYTES) {
      throw new ValidationError(
        `XLSX archive exceeds maximum total uncompressed size (${MAX_ZIP_TOTAL_BYTES} bytes).`,
      );
    }

    const recordEnd = cursor + 46 + nameLen + extraLen + commentLen;
    if (recordEnd > bytes.byteLength) {
      throw new ValidationError('Invalid XLSX file: ZIP entry header extends beyond archive.');
    }

    const name = decoder
      .decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen))
      .replace(/\\/g, '/');

    entries.set(name, {
      name,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    cursor = recordEnd;
  }

  return entries;
}

function findZipEntry(
  entries: ReadonlyMap<string, ZipEntryMeta>,
  targetPath: string,
): ZipEntryMeta | undefined {
  const normalized = targetPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const exact = entries.get(normalized);
  if (exact) return exact;

  const lower = normalized.toLowerCase();
  for (const [name, meta] of entries) {
    if (name.toLowerCase() === lower) return meta;
  }
  return undefined;
}

async function decompressDeflateRaw(
  compressed: Uint8Array,
  maxBytes: number,
): Promise<Uint8Array> {
  const payload = new Uint8Array(compressed.byteLength);
  payload.set(compressed);

  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();

  const writePromise = writer
    .write(payload)
    .then(() => writer.close())
    .catch(() => {
      // Errors surface through the reader side as well.
    });

  const chunks: Uint8Array[] = [];
  let totalRead = 0;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      totalRead += value.byteLength;
      if (totalRead > maxBytes) {
        await reader.cancel();
        throw new ValidationError(
          `XLSX entry decompressed size exceeds limit (${MAX_ZIP_ENTRY_BYTES} bytes).`,
        );
      }
      chunks.push(value);
    }
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError('Invalid XLSX file: failed to decompress ZIP entry.');
  } finally {
    await writePromise;
  }

  const out = new Uint8Array(totalRead);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function readZipEntryText(
  bytes: Uint8Array,
  entry: ZipEntryMeta,
  tracker: { totalBytes: number },
): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (entry.localHeaderOffset + 30 > bytes.byteLength) {
    throw new ValidationError('Invalid XLSX file: truncated local ZIP header.');
  }
  if (view.getUint32(entry.localHeaderOffset, true) !== LFH_SIGNATURE) {
    throw new ValidationError('Invalid XLSX file: invalid local ZIP header signature.');
  }

  const localNameLen = view.getUint16(entry.localHeaderOffset + 26, true);
  const localExtraLen = view.getUint16(entry.localHeaderOffset + 28, true);
  const dataStart = entry.localHeaderOffset + 30 + localNameLen + localExtraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > bytes.byteLength) {
    throw new ValidationError('Invalid XLSX file: compressed entry extends beyond archive.');
  }

  const compressed = bytes.subarray(dataStart, dataEnd);
  const remainingTotalBudget = MAX_ZIP_TOTAL_BYTES - tracker.totalBytes;
  const maxEntryBudget = Math.min(MAX_ZIP_ENTRY_BYTES, remainingTotalBudget);

  let rawBytes: Uint8Array;
  if (entry.compressionMethod === ZIP_METHOD_STORED) {
    if (compressed.byteLength > maxEntryBudget) {
      throw new ValidationError('XLSX entry exceeds maximum allowed uncompressed size.');
    }
    rawBytes = compressed;
  } else if (entry.compressionMethod === ZIP_METHOD_DEFLATE) {
    rawBytes = await decompressDeflateRaw(compressed, maxEntryBudget);
  } else {
    throw new ValidationError(
      `Unsupported XLSX ZIP compression method: ${entry.compressionMethod}.`,
    );
  }

  tracker.totalBytes += rawBytes.byteLength;
  return new TextDecoder('utf-8').decode(rawBytes);
}

function getXmlAttr(attrs: string, attrName: string): string | undefined {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`);
  const match = pattern.exec(attrs);
  if (!match) return undefined;
  return unescapeXml(match[1] ?? match[2] ?? '');
}

function resolveSheetPath(rawTarget: string): string {
  const cleaned = rawTarget.replace(/\\/g, '/').trim();
  if (cleaned.startsWith('/')) return cleaned.slice(1);
  if (cleaned.startsWith('xl/')) return cleaned;

  const parts = `xl/${cleaned}`.split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      resolved.pop();
      continue;
    }
    resolved.push(part);
  }
  return resolved.join('/');
}

function parseWorkbookSheetTarget(workbookXml: string, relsXml: string): string | null {
  const relMap = new Map<string, string>();
  const relRe = /<Relationship\b([^>]*?)\/?>/g;
  for (let m = relRe.exec(relsXml); m !== null; m = relRe.exec(relsXml)) {
    const attrs = m[1] ?? '';
    const id = getXmlAttr(attrs, 'Id');
    const target = getXmlAttr(attrs, 'Target');
    if (id && target) {
      relMap.set(id, target);
    }
  }

  const sheets: Array<{ name: string; relId: string }> = [];
  const sheetRe = /<sheet\b([^>]*?)\/?>/g;
  for (let m = sheetRe.exec(workbookXml); m !== null; m = sheetRe.exec(workbookXml)) {
    const attrs = m[1] ?? '';
    const name = getXmlAttr(attrs, 'name') ?? '';
    const relId = getXmlAttr(attrs, 'r:id') ?? getXmlAttr(attrs, 'id') ?? '';
    if (relId) {
      sheets.push({ name, relId });
    }
  }

  if (sheets.length === 0) return null;
  const chosen =
    sheets.find((sheet) => sheet.name.trim().toLowerCase() === PREFERRED_SHEET_NAME) ??
    sheets[0]!;
  const target = relMap.get(chosen.relId);
  return target ? resolveSheetPath(target) : null;
}

function extractTextRuns(xmlFragment: string): string {
  const withoutPhonetics = xmlFragment.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  const parts: string[] = [];
  const textRe = /<t(?:\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/t>)/g;
  for (let m = textRe.exec(withoutPhonetics); m !== null; m = textRe.exec(withoutPhonetics)) {
    if (m[1]) parts.push(unescapeXml(m[1]));
  }
  return parts.join('');
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  const siRe = /<si(?:\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/si>)/g;
  for (let m = siRe.exec(xml); m !== null; m = siRe.exec(xml)) {
    strings.push(m[1] ? extractTextRuns(m[1]) : '');
  }
  return strings;
}

function parseCellColumnIndex(cellRef: string | undefined): number | null {
  if (!cellRef) return null;
  const match = /^([A-Z]+)\d+$/i.exec(cellRef.trim());
  if (!match) return null;
  const letters = match[1]!.toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return col - 1;
}

function parseCellValue(
  cellType: string,
  cellBody: string,
  sharedStrings: readonly string[],
): string {
  if (cellType === 'inlineStr') {
    const isMatch = /<is(?:\s[^>]*)?>([\s\S]*?)<\/is>/.exec(cellBody);
    return extractTextRuns(isMatch?.[1] ?? cellBody);
  }

  const vMatch = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(cellBody);
  const rawVal = unescapeXml(vMatch?.[1] ?? '');

  if (cellType === 's') {
    const index = Number.parseInt(rawVal, 10);
    return Number.isInteger(index) && index >= 0 ? (sharedStrings[index] ?? '') : '';
  }
  if (cellType === 'b') {
    return rawVal === '1' ? 'TRUE' : rawVal === '0' ? 'FALSE' : rawVal;
  }
  return rawVal;
}

function parseWorksheetRows(
  worksheetXml: string,
  sharedStrings: readonly string[],
): string[][] {
  const rows: string[][] = [];
  const rowRe = /<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g;

  for (let rm = rowRe.exec(worksheetXml); rm !== null; rm = rowRe.exec(worksheetXml)) {
    const rowBody = rm[1];
    if (!rowBody) continue;
    const cells: string[] = [];
    let nextSeqIndex = 0;
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;

    for (let cm = cellRe.exec(rowBody); cm !== null; cm = cellRe.exec(rowBody)) {
      const attrs = cm[1] ?? '';
      const body = cm[2] ?? '';
      const refCol = parseCellColumnIndex(getXmlAttr(attrs, 'r'));
      const colIndex = refCol ?? nextSeqIndex;
      nextSeqIndex = colIndex + 1;
      if (colIndex < 0 || colIndex > MAX_COLUMN_INDEX) continue;

      while (cells.length <= colIndex) cells.push('');
      const cellType = getXmlAttr(attrs, 't') ?? '';
      cells[colIndex] = parseCellValue(cellType, body, sharedStrings);
    }

    if (cells.length > 0) rows.push(cells);
  }

  return rows;
}

/**
 * Zero-dependency OOXML (.xlsx) extractor compatible with both Node 20+ and Cloudflare Workers.
 */
export class XlsxOoxmlExtractor implements IInputExtractorStrategy {
  canHandle(input: ExtractionInput): boolean {
    return input.kind === 'file' && XLSX_FILE_EXT_RE.test(input.filename.trim());
  }

  async extract(input: ExtractionInput): Promise<ExtractionResult> {
    if (input.kind !== 'file') {
      throw new ValidationError('XlsxOoxmlExtractor only accepts file inputs.');
    }
    if (input.bytes.byteLength > MAX_XLSX_UPLOAD_BYTES) {
      throw new ValidationError(
        `XLSX upload exceeds maximum allowed size (${MAX_XLSX_UPLOAD_BYTES} bytes).`,
      );
    }

    const entries = parseZipDirectory(input.bytes);
    const tracker = { totalBytes: 0 };

    const workbookEntry = findZipEntry(entries, 'xl/workbook.xml');
    const relsEntry = findZipEntry(entries, 'xl/_rels/workbook.xml.rels');

    let targetSheetPath: string | null = null;
    if (workbookEntry && relsEntry) {
      const [workbookXml, relsXml] = await Promise.all([
        readZipEntryText(input.bytes, workbookEntry, tracker),
        readZipEntryText(input.bytes, relsEntry, tracker),
      ]);
      targetSheetPath = parseWorkbookSheetTarget(workbookXml, relsXml);
    }

    const sheetEntry =
      (targetSheetPath ? findZipEntry(entries, targetSheetPath) : undefined) ??
      findZipEntry(entries, 'xl/worksheets/sheet1.xml');

    if (!sheetEntry) {
      throw new ValidationError('Invalid XLSX file: no readable worksheet found.');
    }

    const sharedStringsEntry = findZipEntry(entries, 'xl/sharedStrings.xml');
    const sharedStrings = sharedStringsEntry
      ? parseSharedStrings(await readZipEntryText(input.bytes, sharedStringsEntry, tracker))
      : [];

    const worksheetXml = await readZipEntryText(input.bytes, sheetEntry, tracker);
    const rows = parseWorksheetRows(worksheetXml, sharedStrings);
    const candidates = mapTabularRowsToCandidates(rows, input.defaultOrgUnitId);

    return {
      source: 'xlsx',
      candidates,
      aiUsed: false,
      aiFallbackReason: null,
    };
  }
}
