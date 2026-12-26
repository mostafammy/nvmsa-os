import {
  MEMBERSHIP_STATUSES,
  resolveCanonicalOrgUnitId,
  type MembershipStatus,
} from '../../constants/scoring';

export interface ParsedRegistryMemberRow {
  id: string;
  fullName: string;
  email: string;
  orgUnitId: string;
  membershipStatus: MembershipStatus;
}

const VALID_STATUSES = new Set<string>(MEMBERSHIP_STATUSES);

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

function normalizeMembershipStatus(rawTier: string, rawStatus = ''): MembershipStatus {
  const tier = rawTier.trim().toUpperCase();
  if (VALID_STATUSES.has(tier)) {
    return tier as MembershipStatus;
  }
  const status = rawStatus.trim().toUpperCase();
  if (VALID_STATUSES.has(status)) {
    return status as MembershipStatus;
  }
  return 'ACTIVE';
}

function detectDelimiter(firstLine: string): ',' | '\t' {
  const tabs = (firstLine.match(/\t/g) ?? []).length;
  const commas = (firstLine.match(/,/g) ?? []).length;
  return tabs >= commas ? '\t' : ',';
}

function isHeaderRow(cells: readonly string[]): boolean {
  const joined = cells.join(' ').toLowerCase();
  return (
    (joined.includes('member id') && joined.includes('email')) ||
    (joined.includes('fullname') && joined.includes('email')) ||
    (cells[0]?.toLowerCase() === 'id' && joined.includes('email'))
  );
}

/**
 * Parses either:
 * 1) Direct copy-paste (TSV/CSV) from the 14-column NVMSA "Members Directory" Google Sheet tab.
 * 2) Compact 5-column CSV/TSV: id,fullName,email,orgUnitId,status
 */
export function parseRegistryImportText(raw: string): ParsedRegistryMemberRow[] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0);

  if (lines.length === 0) return [];

  const delimiter = detectDelimiter(lines[0]!);
  const firstCells = splitDelimitedLine(lines[0]!, delimiter);
  const hasHeader = isHeaderRow(firstCells);
  const isFullDirectory =
    (hasHeader && firstCells.some((c) => c.toLowerCase().includes('personal email'))) ||
    firstCells.length >= 11;

  const startIndex = hasHeader ? 1 : 0;
  const rows: ParsedRegistryMemberRow[] = [];

  for (let i = startIndex; i < lines.length; i += 1) {
    const cells = splitDelimitedLine(lines[i]!, delimiter);
    if (isFullDirectory || cells.length >= 11) {
      const id = cells[0]?.trim() ?? '';
      const fullName = cells[1]?.trim() ?? '';
      const email = (cells[3]?.trim() ?? '').toLowerCase();
      const statusCol = cells[5]?.trim() ?? '';
      const standingCommittee = cells[6]?.trim() ?? '';
      const supportingDivision = cells[7]?.trim() ?? '';
      const positionTier = cells[10]?.trim() ?? '';
      const orgRaw = standingCommittee || supportingDivision;
      if (!id || !fullName || !email || !orgRaw) continue;

      rows.push({
        id,
        fullName,
        email,
        orgUnitId: resolveCanonicalOrgUnitId(orgRaw),
        membershipStatus: normalizeMembershipStatus(positionTier, statusCol),
      });
      continue;
    }

    const [idRaw, nameRaw, emailRaw, orgRaw, statusRaw] = cells;
    const id = idRaw?.trim() ?? '';
    const fullName = nameRaw?.trim() ?? '';
    const email = (emailRaw?.trim() ?? '').toLowerCase();
    if (!id || !fullName || !email || !orgRaw?.trim()) continue;

    rows.push({
      id,
      fullName,
      email,
      orgUnitId: resolveCanonicalOrgUnitId(orgRaw),
      membershipStatus: normalizeMembershipStatus(statusRaw ?? ''),
    });
  }

  return rows;
}
