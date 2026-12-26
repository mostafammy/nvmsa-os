import {
  MEMBERSHIP_STATUSES,
  ORG_UNIT_ALIASES,
  CANONICAL_ORG_UNIT_CODES,
  resolveCanonicalOrgUnitId,
  type MembershipStatus,
} from '@shared/constants';
import { ValidationError } from '../../../../core/errors/domain-errors';
import {
  MAX_EXTRACTED_CANDIDATES,
  type ExtractedCandidate,
  type ExtractionInput,
  type ExtractionResult,
  type IInputExtractorStrategy,
} from './input-extractor.port';

const VALID_STATUSES = new Set<string>(MEMBERSHIP_STATUSES);
const KNOWN_ORG_TOKENS = new Set<string>([
  ...CANONICAL_ORG_UNIT_CODES.map((c) => c.toUpperCase()),
  ...Object.keys(ORG_UNIT_ALIASES).map((k) => k.toUpperCase()),
]);
const DELIMITED_FILE_EXT_RE = /\.(csv|tsv)$/i;
const WHATSAPP_TIMESTAMP_RE = /^\[\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?,\s*\d{1,2}:\d{2}/;
const PROSE_CUE_RE = /\b(please|add|thanks|thank you|hello|hi team|salam|and)\b|\?/i;
const ALIAS_SPLIT_RE = /[,;|/،]+/;
const MAX_SNIPPET_LENGTH = 240;
const MAX_ALIASES_PER_CANDIDATE = 12;
const MAX_HEADER_SAMPLE_LINES = 5;
const MAX_CSV_AVG_CELL_LENGTH = 60;
const FULL_DIRECTORY_MIN_COLUMNS = 11;

interface TabularColumnMap {
  id: number | null;
  fullName: number | null;
  email: number | null;
  standingCommittee: number | null;
  supportingDivision: number | null;
  positionTier: number | null;
  statusCol: number | null;
  aliasCols: number[];
}

function splitDelimitedLine(line: string, delimiter: ',' | '\t'): string[] {
  if (delimiter === '\t') {
    return line.split('\t').map((cell) => cell.trim().replace(/^"|"$/g, '').trim());
  }

  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function detectDelimiter(firstLine: string): ',' | '\t' {
  const tabs = (firstLine.match(/\t/g) ?? []).length;
  const commas = (firstLine.match(/,/g) ?? []).length;
  return tabs >= commas ? '\t' : ',';
}

function normalizeHeader(cell: string): string {
  return cell.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
}

function isHeaderRow(cells: readonly string[]): boolean {
  const headers = cells.map(normalizeHeader);
  const joined = headers.join(' ');
  const hasId = headers.some((h) => h === 'id' || h === 'member id' || h === 'nvmsa id');
  const hasName = headers.some(
    (h) => h === 'full name' || h === 'fullname' || h === 'name' || h === 'member name',
  );
  const hasEmail = joined.includes('email') || joined.includes('e-mail');
  const hasOrg =
    joined.includes('committee') || joined.includes('org unit') || joined.includes('division');

  return (hasId && (hasEmail || hasName)) || (hasName && (hasEmail || hasOrg));
}

function buildColumnMap(headerCells: readonly string[]): TabularColumnMap {
  const map: TabularColumnMap = {
    id: null,
    fullName: null,
    email: null,
    standingCommittee: null,
    supportingDivision: null,
    positionTier: null,
    statusCol: null,
    aliasCols: [],
  };

  headerCells.forEach((raw, index) => {
    const h = normalizeHeader(raw);
    if (!h) return;

    if (map.id === null && (h === 'member id' || h === 'id' || h === 'nvmsa id' || h === 'code')) {
      map.id = index;
      return;
    }
    if (
      map.fullName === null &&
      (h === 'full name' || h === 'fullname' || h === 'name' || h === 'member name' || h === 'english name')
    ) {
      map.fullName = index;
      return;
    }
    if (
      map.email === null &&
      (h === 'personal email' || h === 'email' || h === 'e-mail' || h === 'email address' || h === 'mail')
    ) {
      map.email = index;
      return;
    }
    if (
      map.standingCommittee === null &&
      (h === 'standing committee' || h === 'committee' || h === 'org unit' || h === 'orgunitid' || h === 'org unit id' || h === 'unit')
    ) {
      map.standingCommittee = index;
      return;
    }
    if (
      map.supportingDivision === null &&
      (h === 'supporting division' || h === 'division' || h === 'support division')
    ) {
      map.supportingDivision = index;
      return;
    }
    if (
      map.positionTier === null &&
      (h === 'position tier' || h === 'position' || h === 'tier' || h === 'role' || h === 'membership status' || h === 'membershipstatus')
    ) {
      map.positionTier = index;
      return;
    }
    if (map.statusCol === null && h === 'status') {
      map.statusCol = index;
      return;
    }
    if (
      h.includes('alias') ||
      h.includes('arabic') ||
      h.includes('nickname') ||
      h === 'other name' ||
      h === 'other names' ||
      h === 'aka'
    ) {
      map.aliasCols.push(index);
    }
  });

  return map;
}

function normalizeOptionalStatus(rawTier: string, rawStatus = ''): MembershipStatus | undefined {
  const tier = rawTier.trim().toUpperCase();
  const status = rawStatus.trim().toUpperCase();
  if (!tier && !status) return undefined;
  if (VALID_STATUSES.has(tier)) return tier as MembershipStatus;
  if (VALID_STATUSES.has(status)) return status as MembershipStatus;
  return 'ACTIVE';
}

function parseAliasCells(cells: readonly string[], aliasCols: readonly number[]): string[] {
  const seen = new Set<string>();
  const aliases: string[] = [];

  for (const colIndex of aliasCols) {
    const raw = cells[colIndex]?.trim() ?? '';
    if (!raw) continue;
    for (const part of raw.split(ALIAS_SPLIT_RE)) {
      const cleaned = part.trim().replace(/\s+/g, ' ');
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      aliases.push(cleaned);
      if (aliases.length >= MAX_ALIASES_PER_CANDIDATE) return aliases;
    }
  }

  return aliases;
}

function buildSnippet(cells: readonly string[]): string {
  return cells
    .map((c) => c.trim())
    .filter(Boolean)
    .join(' | ')
    .slice(0, MAX_SNIPPET_LENGTH);
}

function mapRowWithHeader(
  cells: readonly string[],
  columnMap: TabularColumnMap,
  defaultOrgUnitId?: string,
): ExtractedCandidate | null {
  const id = columnMap.id !== null ? (cells[columnMap.id]?.trim() ?? '') : '';
  const fullName = columnMap.fullName !== null ? (cells[columnMap.fullName]?.trim() ?? '') : '';
  const email = columnMap.email !== null ? (cells[columnMap.email]?.trim().toLowerCase() ?? '') : '';
  const committee = columnMap.standingCommittee !== null ? (cells[columnMap.standingCommittee]?.trim() ?? '') : '';
  const division = columnMap.supportingDivision !== null ? (cells[columnMap.supportingDivision]?.trim() ?? '') : '';
  const positionTier = columnMap.positionTier !== null ? (cells[columnMap.positionTier]?.trim() ?? '') : '';
  const statusCol = columnMap.statusCol !== null ? (cells[columnMap.statusCol]?.trim() ?? '') : '';
  const searchAliases = parseAliasCells(cells, columnMap.aliasCols);

  if (!id && !fullName && !email) return null;

  const orgRaw = committee || division || defaultOrgUnitId?.trim() || '';
  const candidate: ExtractedCandidate = { rawSnippet: buildSnippet(cells) };
  if (id) candidate.id = id;
  if (fullName) candidate.fullName = fullName;
  if (email) candidate.email = email;
  if (orgRaw) candidate.orgUnitId = resolveCanonicalOrgUnitId(orgRaw);
  const status = normalizeOptionalStatus(positionTier, statusCol);
  if (status) candidate.membershipStatus = status;
  if (searchAliases.length > 0) candidate.searchAliases = searchAliases;
  return candidate;
}

function mapRowPositionally(
  cells: readonly string[],
  isFullDirectory: boolean,
  defaultOrgUnitId?: string,
): ExtractedCandidate | null {
  const useFullLayout = isFullDirectory || cells.length >= FULL_DIRECTORY_MIN_COLUMNS;
  const id = cells[0]?.trim() ?? '';
  const fullName = cells[1]?.trim() ?? '';
  const email = (useFullLayout ? cells[3] : cells[2])?.trim().toLowerCase() ?? '';
  const orgRaw = useFullLayout
    ? (cells[6]?.trim() || cells[7]?.trim() || '')
    : (cells[3]?.trim() ?? '');
  const positionTier = (useFullLayout ? cells[10] : cells[4])?.trim() ?? '';
  const statusCol = useFullLayout ? (cells[5]?.trim() ?? '') : '';

  if (!id && !fullName && !email) return null;

  const resolvedOrg = orgRaw || defaultOrgUnitId?.trim() || '';
  const candidate: ExtractedCandidate = { rawSnippet: buildSnippet(cells) };
  if (id) candidate.id = id;
  if (fullName) candidate.fullName = fullName;
  if (email) candidate.email = email;
  if (resolvedOrg) candidate.orgUnitId = resolveCanonicalOrgUnitId(resolvedOrg);
  const status = normalizeOptionalStatus(positionTier, statusCol);
  if (status) candidate.membershipStatus = status;
  return candidate;
}

/**
 * Shared header-aware mapper used by both CSV/TSV and OOXML XLSX extractors.
 * Unlike the legacy `parseRegistryImportText`, preserves rows missing email/id/org
 * so incomplete rows surface in `NEEDS_DECISION` instead of vanishing.
 */
export function mapTabularRowsToCandidates(
  rawRows: readonly (readonly string[])[],
  defaultOrgUnitId?: string,
): ExtractedCandidate[] {
  const rows = rawRows.filter((cells) => cells.some((cell) => cell.trim().length > 0));
  if (rows.length === 0) return [];

  const firstCells = rows[0]!;
  const hasHeader = isHeaderRow(firstCells);
  const columnMap = hasHeader ? buildColumnMap(firstCells) : null;
  const isFullDirectory =
    (hasHeader && firstCells.some((c) => c.toLowerCase().includes('personal email'))) ||
    firstCells.length >= FULL_DIRECTORY_MIN_COLUMNS;

  const startIndex = hasHeader ? 1 : 0;
  const candidates: ExtractedCandidate[] = [];

  for (let i = startIndex; i < rows.length; i += 1) {
    const cells = rows[i]!;
    const candidate = columnMap
      ? mapRowWithHeader(cells, columnMap, defaultOrgUnitId)
      : mapRowPositionally(cells, isFullDirectory, defaultOrgUnitId);
    if (!candidate) continue;
    candidates.push(candidate);
    if (candidates.length > MAX_EXTRACTED_CANDIDATES) {
      throw new ValidationError(
        `Too many rows extracted (exceeds maximum of ${MAX_EXTRACTED_CANDIDATES} members per batch).`,
      );
    }
  }

  return candidates;
}

function hasStructuredTokens(cells: readonly string[]): boolean {
  return cells.some((cell) => {
    const trimmed = cell.trim();
    if (!trimmed) return false;
    if (trimmed.includes('@')) return true;
    const upper = trimmed.toUpperCase();
    return KNOWN_ORG_TOKENS.has(upper) || VALID_STATUSES.has(upper);
  });
}

function looksLikeCleanCsv(lines: readonly string[], firstCells: readonly string[]): boolean {
  if (firstCells.length < 3) return false;
  const sample = lines.slice(0, MAX_HEADER_SAMPLE_LINES);
  if (sample.some((line) => WHATSAPP_TIMESTAMP_RE.test(line))) return false;

  const avgLen =
    firstCells.reduce((sum, cell) => sum + cell.length, 0) / firstCells.length;
  if (avgLen > MAX_CSV_AVG_CELL_LENGTH) return false;
  if (lines.length === 1 && PROSE_CUE_RE.test(lines[0]!)) return false;

  const consistentCols = sample.every((line) => splitDelimitedLine(line, ',').length >= 3);
  if (!consistentCols) return false;

  return hasStructuredTokens(firstCells) || sample.length >= 2;
}

export function isDelimitedText(rawText: string): boolean {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) return false;

  const delimiter = detectDelimiter(lines[0]!);
  const firstCells = splitDelimitedLine(lines[0]!, delimiter);
  if (isHeaderRow(firstCells)) return true;
  if (delimiter === '\t') return firstCells.length >= 3;
  return looksLikeCleanCsv(lines, firstCells);
}

/**
 * Zero-LLM strategy for CSV/TSV uploads and clean delimited copy-pastes.
 */
export class DelimitedSheetExtractor implements IInputExtractorStrategy {
  canHandle(input: ExtractionInput): boolean {
    if (input.kind === 'file') {
      return DELIMITED_FILE_EXT_RE.test(input.filename.trim());
    }
    return isDelimitedText(input.rawText);
  }

  async extract(input: ExtractionInput): Promise<ExtractionResult> {
    const rawText =
      input.kind === 'file' ? new TextDecoder('utf-8').decode(input.bytes) : input.rawText;
    const isTsv =
      input.kind === 'file'
        ? /\.tsv$/i.test(input.filename.trim())
        : detectDelimiter(rawText.split(/\r?\n/, 1)[0] ?? '') === '\t';

    const lines = rawText
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter((line) => line.trim().length > 0);

    const delimiter: ',' | '\t' = isTsv ? '\t' : ',';
    const rows = lines.map((line) => splitDelimitedLine(line, delimiter));
    const candidates = mapTabularRowsToCandidates(rows, input.defaultOrgUnitId);

    return {
      source: isTsv ? 'tsv' : 'csv',
      candidates,
      aiUsed: false,
      aiFallbackReason: null,
    };
  }
}
