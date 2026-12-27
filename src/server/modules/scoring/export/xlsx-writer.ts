import { buildZipArchive, type ZipEntryInput } from './zip-writer';

export type XlsxCellValue = string | number | boolean | null | undefined;

export interface XlsxSheetColumn {
  readonly header: string;
  readonly width?: number;
  readonly numFmt?: 'decimal2' | 'integer';
}

export interface XlsxSheetSpec {
  readonly name: string;
  readonly columns: readonly XlsxSheetColumn[];
  readonly rows: readonly (readonly XlsxCellValue[])[];
}

const INVALID_SHEET_NAME_CHARS_RE = /[:\\/?*[\]]/g;
const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;
const MAX_SHEET_NAME_LEN = 31;
const MAX_CELL_TEXT_LEN = 32_767;

function stripIllegalXmlChars(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      code >= 0x20
    ) {
      out += raw[i];
    }
  }
  return out;
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) on text cells only.
 * Never call on genuine numeric cells (e.g., negative discipline penalties like -5.00).
 */
export function sanitizeSpreadsheetString(raw: string): string {
  const stripped = stripIllegalXmlChars(raw);
  const neutralized = FORMULA_PREFIX_RE.test(stripped) ? `'${stripped}` : stripped;
  return neutralized.length > MAX_CELL_TEXT_LEN
    ? neutralized.slice(0, MAX_CELL_TEXT_LEN)
    : neutralized;
}

function escapeXml(value: string): string {
  return stripIllegalXmlChars(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function columnIndexToLetters(index: number): string {
  let col = index + 1;
  let result = '';
  while (col > 0) {
    const rem = (col - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    col = Math.floor((col - 1) / 26);
  }
  return result;
}

function sanitizeSheetNames(specs: readonly XlsxSheetSpec[]): string[] {
  const used = new Set<string>();
  return specs.map((spec, idx) => {
    const base =
      spec.name
        .replace(INVALID_SHEET_NAME_CHARS_RE, ' ')
        .trim()
        .slice(0, MAX_SHEET_NAME_LEN) || `Sheet${idx + 1}`;
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate.toLowerCase())) {
      const tag = ` (${suffix})`;
      candidate = `${base.slice(0, MAX_SHEET_NAME_LEN - tag.length)}${tag}`;
      suffix += 1;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

function computeColumnWidths(sheet: XlsxSheetSpec): number[] {
  return sheet.columns.map((col, colIdx) => {
    if (typeof col.width === 'number' && Number.isFinite(col.width)) {
      return col.width;
    }
    let maxLen = col.header.length;
    const sampleLimit = Math.min(sheet.rows.length, 500);
    for (let r = 0; r < sampleLimit; r += 1) {
      const val = sheet.rows[r]?.[colIdx];
      if (val === null || val === undefined) continue;
      const len = typeof val === 'number' ? val.toFixed(col.numFmt === 'integer' ? 0 : 2).length : String(val).length;
      if (len > maxLen) maxLen = len;
    }
    return Math.min(52, Math.max(10, maxLen + 3));
  });
}

function renderCellXml(
  ref: string,
  value: XlsxCellValue,
  numFmt?: 'decimal2' | 'integer',
): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return '';
    }
    const styleIdx = numFmt === 'integer' ? '3' : numFmt === 'decimal2' ? '2' : '0';
    return `<c r="${ref}" s="${styleIdx}"><v>${value}</v></c>`;
  }
  if (typeof value === 'boolean') {
    return `<c r="${ref}" t="b"><v>${value ? 1 : 0}</v></c>`;
  }
  const safe = sanitizeSpreadsheetString(value);
  if (safe.length === 0) {
    return '';
  }
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(safe)}</t></is></c>`;
}

function buildWorksheetXml(sheet: XlsxSheetSpec): string {
  const colLetters = sheet.columns.map((_, idx) => columnIndexToLetters(idx));
  const widths = computeColumnWidths(sheet);
  const colsXml =
    widths.length > 0
      ? `<cols>${widths
          .map(
            (w, idx) =>
              `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`,
          )
          .join('')}</cols>`
      : '';

  const headerCells = sheet.columns
    .map(
      (col, idx) =>
        `<c r="${colLetters[idx]}1" t="inlineStr" s="1"><is><t xml:space="preserve">${escapeXml(
          sanitizeSpreadsheetString(col.header),
        )}</t></is></c>`,
    )
    .join('');
  const rowXmls: string[] = [`<row r="1">${headerCells}</row>`];

  for (let r = 0; r < sheet.rows.length; r += 1) {
    const row = sheet.rows[r]!;
    const excelRow = r + 2;
    const cells: string[] = [];
    for (let c = 0; c < sheet.columns.length; c += 1) {
      const cellXml = renderCellXml(`${colLetters[c]}${excelRow}`, row[c], sheet.columns[c]?.numFmt);
      if (cellXml) cells.push(cellXml);
    }
    if (cells.length > 0) {
      rowXmls.push(`<row r="${excelRow}">${cells.join('')}</row>`);
    }
  }

  const lastCol = colLetters[colLetters.length - 1];
  const lastRow = Math.max(1, sheet.rows.length + 1);
  const dimension = lastCol ? `A1:${lastCol}${lastRow}` : 'A1';
  const autoFilter = lastCol ? `<autoFilter ref="A1:${lastCol}${lastRow}"/>` : '';

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<dimension ref="${dimension}"/>` +
    '<sheetViews><sheetView workbookViewId="0">' +
    '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
    '</sheetView></sheetViews>' +
    colsXml +
    `<sheetData>${rowXmls.join('')}</sheetData>` +
    autoFilter +
    '</worksheet>'
  );
}

function buildStylesXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="1">' +
    '<numFmt numFmtId="164" formatCode="0.00"/>' +
    '</numFmts>' +
    '<fonts count="2">' +
    '<font><sz val="11"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>' +
    '</fonts>' +
    '<fills count="3">' +
    '<fill><patternFill patternType="none"/></fill>' +
    '<fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFEEF2F7"/><bgColor indexed="64"/></patternFill></fill>' +
    '</fills>' +
    '<borders count="2">' +
    '<border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border><left/><right/><top/><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>' +
    '</borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="4">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '</cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>'
  );
}

function buildContentTypesXml(sheetCount: number): string {
  const sheetOverrides = Array.from(
    { length: sheetCount },
    (_, i) =>
      `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
  ).join('');
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    sheetOverrides +
    '</Types>'
  );
}

function buildRootRelsXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>'
  );
}

function buildWorkbookXml(sheetNames: readonly string[]): string {
  const sheets = sheetNames
    .map(
      (name, idx) =>
        `<sheet name="${escapeXml(name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`,
    )
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets>${sheets}</sheets>` +
    '</workbook>'
  );
}

function buildWorkbookRelsXml(sheetCount: number): string {
  const sheetRels = Array.from(
    { length: sheetCount },
    (_, i) =>
      `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
  ).join('');
  const stylesRel = `<Relationship Id="rId${sheetCount + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`;
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    sheetRels +
    stylesRel +
    '</Relationships>'
  );
}

/**
 * Generates a standards-compliant OOXML (.xlsx) multi-sheet workbook with
 * frozen header rows, auto-filters, real numeric cells, full UTF-8 Arabic/English
 * support, and CWE-1236 formula-injection neutralization on string cells.
 */
export async function buildXlsxWorkbook(sheets: readonly XlsxSheetSpec[]): Promise<Uint8Array> {
  if (sheets.length === 0) {
    throw new Error('Cannot build an XLSX workbook with zero sheets');
  }
  const encoder = new TextEncoder();
  const safeNames = sanitizeSheetNames(sheets);

  const entries: ZipEntryInput[] = [
    { name: '[Content_Types].xml', data: encoder.encode(buildContentTypesXml(sheets.length)) },
    { name: '_rels/.rels', data: encoder.encode(buildRootRelsXml()) },
    { name: 'xl/workbook.xml', data: encoder.encode(buildWorkbookXml(safeNames)) },
    { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(buildWorkbookRelsXml(sheets.length)) },
    { name: 'xl/styles.xml', data: encoder.encode(buildStylesXml()) },
  ];

  for (let i = 0; i < sheets.length; i += 1) {
    entries.push({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: encoder.encode(buildWorksheetXml(sheets[i]!)),
    });
  }

  return buildZipArchive(entries);
}
