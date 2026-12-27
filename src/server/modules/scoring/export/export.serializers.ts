import type { MembershipStatus, ScoringAggregationMode } from '@shared/constants';
import type {
  OrgUnit,
  ScoringExportFormat,
  ScoringExportScope,
  ScoringExportTable,
} from '@shared/types';
import { escapeCsvCell } from '../scoring.projectors';
import type { EnrichedMemberLedgerRow } from '../repositories/scoring.repository.types';
import type { ScoringEventRow, ScoringRuleRow } from '../scoring.table';
import { buildXlsxWorkbook, type XlsxSheetSpec } from './xlsx-writer';
import { buildZipArchive } from './zip-writer';

export const EXPORT_SCHEMA_VERSION = '1.0';
export const EXPORT_POINTS_SCALE = 100;
const UTF8_BOM = '\uFEFF';

export interface ExportMetadata {
  readonly schemaVersion: string;
  readonly pointsScale: number;
  readonly scope: ScoringExportScope;
  readonly period: string;
  readonly aggregationMode: ScoringAggregationMode;
  readonly orgUnitFilter: string | null;
  readonly exportedAt: string;
  readonly exportedBySeat: string;
  readonly rowCounts: Readonly<Record<string, number>>;
}

export interface ExportMemberRow {
  readonly id: string;
  readonly fullName: string;
  readonly email: string;
  readonly orgUnitId: string;
  readonly membershipStatus: MembershipStatus;
  readonly scoringEligible: boolean;
  readonly isActive: boolean;
  readonly searchAliases: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * Privacy by construction: Standard leaderboard rows strictly omit Pillar 4 (Discipline),
 * Pillar 5 (Behaviors), rawTotalX100, and weightedTotalX100.
 */
export interface StandardLeaderboardExportRow {
  readonly rank: number;
  readonly memberId: string;
  readonly fullName: string;
  readonly email: string;
  readonly orgUnitId: string;
  readonly membershipStatus: MembershipStatus;
  readonly scoringEligible: boolean;
  readonly isActive: boolean;
  readonly repPointsX100: number;
  readonly mgrPointsX100: number;
  readonly corePointsX100: number;
  readonly publicTotalX100: number;
  readonly activeTotalX100: number;
  readonly approvedEntryCount: number;
}

export interface FullLeaderboardExportRow {
  readonly rank: number | null;
  readonly period: string;
  readonly memberId: string;
  readonly fullName: string;
  readonly email: string;
  readonly orgUnitId: string;
  readonly membershipStatus: MembershipStatus;
  readonly scoringEligible: boolean;
  readonly isActive: boolean;
  readonly repPointsX100: number;
  readonly mgrPointsX100: number;
  readonly corePointsX100: number;
  readonly discPointsX100: number;
  readonly behavPointsX100: number;
  readonly publicTotalX100: number;
  readonly rawTotalX100: number;
  readonly weightedTotalX100: number;
  readonly activeTotalX100: number;
  readonly approvedEntryCount: number;
}

export interface StandardExportDataset {
  readonly metadata: ExportMetadata;
  readonly leaderboard: readonly StandardLeaderboardExportRow[];
  readonly members: readonly ExportMemberRow[];
}

export interface FullMigrationExportDataset {
  readonly metadata: ExportMetadata;
  readonly leaderboard: readonly FullLeaderboardExportRow[];
  readonly members: readonly ExportMemberRow[];
  readonly ledger: readonly EnrichedMemberLedgerRow[];
  readonly events: readonly ScoringEventRow[];
  readonly rules: readonly ScoringRuleRow[];
  readonly orgUnits: readonly OrgUnit[];
}

export interface ExportArtifact {
  readonly filename: string;
  readonly contentType: string;
  readonly body: Uint8Array | string;
}

function slugifySegment(raw: string): string {
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned || 'export';
}

function toDisplayNumber(pointsX100: number): number {
  return Number((pointsX100 / 100).toFixed(2));
}

function toDisplayString(pointsX100: number): string {
  return (pointsX100 / 100).toFixed(2);
}

function formatCsvRow(cells: readonly (string | number | boolean | null | undefined)[]): string {
  return cells.map(escapeCsvCell).join(',');
}

function toCsvWithBom(
  headers: readonly string[],
  rows: readonly (readonly (string | number | boolean | null | undefined)[])[],
): string {
  const lines = [formatCsvRow(headers), ...rows.map(formatCsvRow)];
  return `${UTF8_BOM}${lines.join('\r\n')}`;
}

function buildStandardLeaderboardSheet(
  rows: readonly StandardLeaderboardExportRow[],
): XlsxSheetSpec {
  return {
    name: 'Leaderboard',
    columns: [
      { header: 'Rank', numFmt: 'integer' },
      { header: 'Member ID' },
      { header: 'Full Name' },
      { header: 'Email' },
      { header: 'Org Unit' },
      { header: 'Membership Status' },
      { header: 'Scoring Eligible' },
      { header: 'Active' },
      { header: 'Representation (P1)', numFmt: 'decimal2' },
      { header: 'Managerial (P2)', numFmt: 'decimal2' },
      { header: 'Core Work (P3)', numFmt: 'decimal2' },
      { header: 'Public Total (P1-P3)', numFmt: 'decimal2' },
      { header: 'Active Total', numFmt: 'decimal2' },
      { header: 'Approved Entries', numFmt: 'integer' },
    ],
    rows: rows.map((r) => [
      r.rank,
      r.memberId,
      r.fullName,
      r.email,
      r.orgUnitId,
      r.membershipStatus,
      r.scoringEligible,
      r.isActive,
      toDisplayNumber(r.repPointsX100),
      toDisplayNumber(r.mgrPointsX100),
      toDisplayNumber(r.corePointsX100),
      toDisplayNumber(r.publicTotalX100),
      toDisplayNumber(r.activeTotalX100),
      r.approvedEntryCount,
    ]),
  };
}

function buildFullLeaderboardSheet(rows: readonly FullLeaderboardExportRow[]): XlsxSheetSpec {
  return {
    name: 'Leaderboard',
    columns: [
      { header: 'Rank', numFmt: 'integer' },
      { header: 'Period' },
      { header: 'Member ID' },
      { header: 'Full Name' },
      { header: 'Email' },
      { header: 'Org Unit' },
      { header: 'Membership Status' },
      { header: 'Scoring Eligible' },
      { header: 'Active' },
      { header: 'Representation (P1)', numFmt: 'decimal2' },
      { header: 'Managerial (P2)', numFmt: 'decimal2' },
      { header: 'Core Work (P3)', numFmt: 'decimal2' },
      { header: 'Discipline (P4)', numFmt: 'decimal2' },
      { header: 'Behaviors (P5)', numFmt: 'decimal2' },
      { header: 'Public Total (P1-P3)', numFmt: 'decimal2' },
      { header: 'Raw Total', numFmt: 'decimal2' },
      { header: 'Weighted Total', numFmt: 'decimal2' },
      { header: 'Active Total', numFmt: 'decimal2' },
      { header: 'Approved Entries', numFmt: 'integer' },
    ],
    rows: rows.map((r) => [
      r.rank,
      r.period,
      r.memberId,
      r.fullName,
      r.email,
      r.orgUnitId,
      r.membershipStatus,
      r.scoringEligible,
      r.isActive,
      toDisplayNumber(r.repPointsX100),
      toDisplayNumber(r.mgrPointsX100),
      toDisplayNumber(r.corePointsX100),
      toDisplayNumber(r.discPointsX100),
      toDisplayNumber(r.behavPointsX100),
      toDisplayNumber(r.publicTotalX100),
      toDisplayNumber(r.rawTotalX100),
      toDisplayNumber(r.weightedTotalX100),
      toDisplayNumber(r.activeTotalX100),
      r.approvedEntryCount,
    ]),
  };
}

function buildMembersSheet(rows: readonly ExportMemberRow[]): XlsxSheetSpec {
  return {
    name: 'Members',
    columns: [
      { header: 'Member ID' },
      { header: 'Full Name' },
      { header: 'Email' },
      { header: 'Org Unit' },
      { header: 'Membership Status' },
      { header: 'Scoring Eligible' },
      { header: 'Active' },
      { header: 'Search Aliases' },
      { header: 'Created At' },
      { header: 'Updated At' },
    ],
    rows: rows.map((m) => [
      m.id,
      m.fullName,
      m.email,
      m.orgUnitId,
      m.membershipStatus,
      m.scoringEligible,
      m.isActive,
      m.searchAliases.join('; '),
      m.createdAt,
      m.updatedAt,
    ]),
  };
}

function buildLedgerSheet(rows: readonly EnrichedMemberLedgerRow[]): XlsxSheetSpec {
  return {
    name: 'Score Ledger',
    columns: [
      { header: 'Ledger ID' },
      { header: 'Event ID' },
      { header: 'Event Title' },
      { header: 'Period' },
      { header: 'Member ID' },
      { header: 'Member Name' },
      { header: 'Org Unit' },
      { header: 'Rule Code' },
      { header: 'Pillar' },
      { header: 'Category' },
      { header: 'Level' },
      { header: 'Role' },
      { header: 'Entry Type' },
      { header: 'Modifier' },
      { header: 'Points', numFmt: 'decimal2' },
      { header: 'Status' },
      { header: 'Private' },
      { header: 'Proof URL' },
      { header: 'Notes' },
      { header: 'Reversed Entry ID' },
      { header: 'Streak Milestone Key' },
      { header: 'Submitted By' },
      { header: 'Reviewed By' },
      { header: 'Reviewed At' },
      { header: 'Created At' },
    ],
    rows: rows.map((e) => [
      e.id,
      e.eventId,
      e.eventTitle,
      e.scoringPeriod,
      e.memberId,
      e.memberName,
      e.memberOrgUnitId,
      e.ruleCode,
      e.pillar,
      e.category,
      e.level,
      e.roleName,
      e.entryType,
      e.modifier,
      toDisplayNumber(e.computedPointsX100),
      e.status,
      e.isPrivate,
      e.proofUrl,
      e.notes,
      e.reversedEntryId,
      e.streakMilestoneKey,
      e.submittedById,
      e.reviewedById,
      e.reviewedAt,
      e.createdAt,
    ]),
  };
}

function buildEventsSheet(rows: readonly ScoringEventRow[]): XlsxSheetSpec {
  return {
    name: 'Events',
    columns: [
      { header: 'Event ID' },
      { header: 'Title' },
      { header: 'Org Unit' },
      { header: 'Event Date' },
      { header: 'Period' },
      { header: 'Category' },
      { header: 'Level' },
      { header: 'Has Physical Pair' },
      { header: 'Proof URL' },
      { header: 'Submitted By Seat' },
      { header: 'Submitted By ID' },
      { header: 'Status' },
      { header: 'Reviewed By ID' },
      { header: 'Reviewed At' },
      { header: 'Rejection Reason' },
      { header: 'Version', numFmt: 'integer' },
      { header: 'Created At' },
      { header: 'Updated At' },
    ],
    rows: rows.map((e) => [
      e.id,
      e.title,
      e.orgUnitId,
      e.eventDate,
      e.scoringPeriod,
      e.category,
      e.level,
      e.hasPhysicalPair,
      e.proofUrl,
      e.submittedBySeat,
      e.submittedById,
      e.status,
      e.reviewedById,
      e.reviewedAt,
      e.rejectionReason,
      e.version,
      e.createdAt,
      e.updatedAt,
    ]),
  };
}

function buildRulesSheet(rows: readonly ScoringRuleRow[]): XlsxSheetSpec {
  return {
    name: 'Rules',
    columns: [
      { header: 'Rule ID' },
      { header: 'Rule Code' },
      { header: 'Pillar' },
      { header: 'Category' },
      { header: 'Level' },
      { header: 'Role Name' },
      { header: 'Level Multiplier', numFmt: 'decimal2' },
      { header: 'Role Multiplier', numFmt: 'decimal2' },
      { header: 'Base Unit Points', numFmt: 'decimal2' },
      { header: 'Is Flat Points' },
      { header: 'Flat Points', numFmt: 'decimal2' },
      { header: 'Private Default' },
      { header: 'Active' },
      { header: 'Created At' },
      { header: 'Updated At' },
    ],
    rows: rows.map((r) => [
      r.id,
      r.ruleCode,
      r.pillar,
      r.category,
      r.level,
      r.roleName,
      toDisplayNumber(r.levelMultiplierX100),
      toDisplayNumber(r.roleMultiplierX100),
      toDisplayNumber(r.baseUnitPointsX100),
      r.isFlatPoints,
      r.flatPointsX100 !== null ? toDisplayNumber(r.flatPointsX100) : null,
      r.isPrivateDefault,
      r.isActive,
      r.createdAt,
      r.updatedAt,
    ]),
  };
}

function buildOrgUnitsSheet(rows: readonly OrgUnit[]): XlsxSheetSpec {
  return {
    name: 'Org Units',
    columns: [
      { header: 'Org Unit ID' },
      { header: 'Code' },
      { header: 'Name' },
      { header: 'Kind' },
      { header: 'Accent Token' },
      { header: 'Active' },
      { header: 'Created At' },
      { header: 'Updated At' },
    ],
    rows: rows.map((u) => [
      u.id,
      u.code,
      u.name,
      u.kind,
      u.accentToken,
      u.isActive,
      u.createdAt,
      u.updatedAt,
    ]),
  };
}

function buildMetadataSheet(metadata: ExportMetadata): XlsxSheetSpec {
  const rows: (readonly (string | number | boolean | null)[])[] = [
    ['Schema Version', metadata.schemaVersion],
    ['Points Scale', metadata.pointsScale],
    ['Scope', metadata.scope],
    ['Period', metadata.period],
    ['Aggregation Mode', metadata.aggregationMode],
    ['Org Unit Filter', metadata.orgUnitFilter ?? 'ALL'],
    ['Exported At', metadata.exportedAt],
    ['Exported By Seat', metadata.exportedBySeat],
  ];
  for (const [key, count] of Object.entries(metadata.rowCounts)) {
    rows.push([`Row Count: ${key}`, count]);
  }
  return {
    name: 'Metadata',
    columns: [
      { header: 'Field', width: 28 },
      { header: 'Value', width: 40 },
    ],
    rows,
  };
}

function buildStandardLeaderboardCsv(rows: readonly StandardLeaderboardExportRow[]): string {
  return toCsvWithBom(
    [
      'Rank',
      'Member ID',
      'Full Name',
      'Email',
      'Org Unit',
      'Membership Status',
      'Scoring Eligible',
      'Active',
      'Representation (P1)',
      'Managerial (P2)',
      'Core Work (P3)',
      'Public Total (P1-P3)',
      'Active Total',
      'Approved Entries',
    ],
    rows.map((r) => [
      r.rank,
      r.memberId,
      r.fullName,
      r.email,
      r.orgUnitId,
      r.membershipStatus,
      r.scoringEligible ? 'YES' : 'NO',
      r.isActive ? 'YES' : 'NO',
      toDisplayString(r.repPointsX100),
      toDisplayString(r.mgrPointsX100),
      toDisplayString(r.corePointsX100),
      toDisplayString(r.publicTotalX100),
      toDisplayString(r.activeTotalX100),
      r.approvedEntryCount,
    ]),
  );
}

function buildFullLeaderboardCsv(rows: readonly FullLeaderboardExportRow[]): string {
  return toCsvWithBom(
    [
      'Rank',
      'Period',
      'Member ID',
      'Full Name',
      'Email',
      'Org Unit',
      'Membership Status',
      'Scoring Eligible',
      'Active',
      'Representation (P1)',
      'Managerial (P2)',
      'Core Work (P3)',
      'Discipline (P4)',
      'Behaviors (P5)',
      'Public Total (P1-P3)',
      'Raw Total',
      'Weighted Total',
      'Active Total',
      'Approved Entries',
    ],
    rows.map((r) => [
      r.rank ?? '',
      r.period,
      r.memberId,
      r.fullName,
      r.email,
      r.orgUnitId,
      r.membershipStatus,
      r.scoringEligible ? 'YES' : 'NO',
      r.isActive ? 'YES' : 'NO',
      toDisplayString(r.repPointsX100),
      toDisplayString(r.mgrPointsX100),
      toDisplayString(r.corePointsX100),
      toDisplayString(r.discPointsX100),
      toDisplayString(r.behavPointsX100),
      toDisplayString(r.publicTotalX100),
      toDisplayString(r.rawTotalX100),
      toDisplayString(r.weightedTotalX100),
      toDisplayString(r.activeTotalX100),
      r.approvedEntryCount,
    ]),
  );
}

function buildMembersCsv(rows: readonly ExportMemberRow[]): string {
  return toCsvWithBom(
    [
      'Member ID',
      'Full Name',
      'Email',
      'Org Unit',
      'Membership Status',
      'Scoring Eligible',
      'Active',
      'Search Aliases',
      'Created At',
      'Updated At',
    ],
    rows.map((m) => [
      m.id,
      m.fullName,
      m.email,
      m.orgUnitId,
      m.membershipStatus,
      m.scoringEligible ? 'YES' : 'NO',
      m.isActive ? 'YES' : 'NO',
      m.searchAliases.join('; '),
      m.createdAt,
      m.updatedAt,
    ]),
  );
}

function buildLedgerMigrationCsv(rows: readonly EnrichedMemberLedgerRow[]): string {
  return toCsvWithBom(
    [
      'Ledger ID',
      'Event ID',
      'Event Title',
      'Period',
      'Member ID',
      'Member Name',
      'Org Unit',
      'Rule Code',
      'Pillar',
      'Category',
      'Level',
      'Role',
      'Entry Type',
      'Modifier',
      'Points',
      'Status',
      'Private',
      'Proof URL',
      'Notes',
      'Reversed Entry ID',
      'Streak Milestone Key',
      'Submitted By',
      'Reviewed By',
      'Reviewed At',
      'Created At',
    ],
    rows.map((e) => [
      e.id,
      e.eventId ?? '',
      e.eventTitle ?? '',
      e.scoringPeriod,
      e.memberId,
      e.memberName,
      e.memberOrgUnitId,
      e.ruleCode,
      e.pillar,
      e.category,
      e.level,
      e.roleName,
      e.entryType,
      e.modifier,
      toDisplayString(e.computedPointsX100),
      e.status,
      e.isPrivate ? 'YES' : 'NO',
      e.proofUrl ?? '',
      e.notes ?? '',
      e.reversedEntryId ?? '',
      e.streakMilestoneKey ?? '',
      e.submittedById,
      e.reviewedById ?? '',
      e.reviewedAt ?? '',
      e.createdAt,
    ]),
  );
}

function buildEventsCsv(rows: readonly ScoringEventRow[]): string {
  return toCsvWithBom(
    [
      'Event ID',
      'Title',
      'Org Unit',
      'Event Date',
      'Period',
      'Category',
      'Level',
      'Has Physical Pair',
      'Proof URL',
      'Submitted By Seat',
      'Submitted By ID',
      'Status',
      'Reviewed By ID',
      'Reviewed At',
      'Rejection Reason',
      'Version',
      'Created At',
      'Updated At',
    ],
    rows.map((e) => [
      e.id,
      e.title,
      e.orgUnitId,
      e.eventDate,
      e.scoringPeriod,
      e.category,
      e.level,
      e.hasPhysicalPair ? 'YES' : 'NO',
      e.proofUrl,
      e.submittedBySeat,
      e.submittedById,
      e.status,
      e.reviewedById ?? '',
      e.reviewedAt ?? '',
      e.rejectionReason ?? '',
      e.version,
      e.createdAt,
      e.updatedAt,
    ]),
  );
}

function buildRulesCsv(rows: readonly ScoringRuleRow[]): string {
  return toCsvWithBom(
    [
      'Rule ID',
      'Rule Code',
      'Pillar',
      'Category',
      'Level',
      'Role Name',
      'Level Multiplier',
      'Role Multiplier',
      'Base Unit Points',
      'Is Flat Points',
      'Flat Points',
      'Private Default',
      'Active',
      'Created At',
      'Updated At',
    ],
    rows.map((r) => [
      r.id,
      r.ruleCode,
      r.pillar,
      r.category,
      r.level,
      r.roleName,
      toDisplayString(r.levelMultiplierX100),
      toDisplayString(r.roleMultiplierX100),
      toDisplayString(r.baseUnitPointsX100),
      r.isFlatPoints ? 'YES' : 'NO',
      r.flatPointsX100 !== null ? toDisplayString(r.flatPointsX100) : '',
      r.isPrivateDefault ? 'YES' : 'NO',
      r.isActive ? 'YES' : 'NO',
      r.createdAt,
      r.updatedAt,
    ]),
  );
}

function buildOrgUnitsCsv(rows: readonly OrgUnit[]): string {
  return toCsvWithBom(
    ['Org Unit ID', 'Code', 'Name', 'Kind', 'Accent Token', 'Active', 'Created At', 'Updated At'],
    rows.map((u) => [
      u.id,
      u.code,
      u.name,
      u.kind,
      u.accentToken,
      u.isActive ? 'YES' : 'NO',
      u.createdAt,
      u.updatedAt,
    ]),
  );
}

export async function serializeStandardExport(
  dataset: StandardExportDataset,
  format: ScoringExportFormat,
  table?: ScoringExportTable,
): Promise<ExportArtifact> {
  const periodSlug = slugifySegment(dataset.metadata.period);
  const unitSlug = dataset.metadata.orgUnitFilter
    ? `-${slugifySegment(dataset.metadata.orgUnitFilter)}`
    : '';

  if (format === 'xlsx') {
    const body = await buildXlsxWorkbook([
      buildStandardLeaderboardSheet(dataset.leaderboard),
      buildMembersSheet(dataset.members),
      buildMetadataSheet(dataset.metadata),
    ]);
    return {
      filename: `nvmsa-leaderboard-${periodSlug}${unitSlug}.xlsx`,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      body,
    };
  }

  if (format === 'json') {
    const payload = {
      schemaVersion: dataset.metadata.schemaVersion,
      pointsScale: dataset.metadata.pointsScale,
      scope: dataset.metadata.scope,
      metadata: dataset.metadata,
      leaderboard: dataset.leaderboard,
      members: dataset.members,
    };
    return {
      filename: `nvmsa-leaderboard-${periodSlug}${unitSlug}.json`,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(payload, null, 2),
    };
  }

  if (table === 'members') {
    return {
      filename: `nvmsa-members-${periodSlug}${unitSlug}.csv`,
      contentType: 'text/csv; charset=utf-8',
      body: buildMembersCsv(dataset.members),
    };
  }

  return {
    filename: `nvmsa-leaderboard-${periodSlug}${unitSlug}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: buildStandardLeaderboardCsv(dataset.leaderboard),
  };
}

export async function serializeFullMigrationExport(
  dataset: FullMigrationExportDataset,
  format: ScoringExportFormat,
  table?: ScoringExportTable,
): Promise<ExportArtifact> {
  const periodSlug = slugifySegment(dataset.metadata.period);

  if (format === 'xlsx') {
    const body = await buildXlsxWorkbook([
      buildFullLeaderboardSheet(dataset.leaderboard),
      buildMembersSheet(dataset.members),
      buildLedgerSheet(dataset.ledger),
      buildEventsSheet(dataset.events),
      buildRulesSheet(dataset.rules),
      buildOrgUnitsSheet(dataset.orgUnits),
      buildMetadataSheet(dataset.metadata),
    ]);
    return {
      filename: `nvmsa-scoring-migration-${periodSlug}.xlsx`,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      body,
    };
  }

  if (format === 'json') {
    const payload = {
      schemaVersion: dataset.metadata.schemaVersion,
      pointsScale: dataset.metadata.pointsScale,
      scope: dataset.metadata.scope,
      metadata: dataset.metadata,
      leaderboard: dataset.leaderboard,
      members: dataset.members,
      ledger: dataset.ledger,
      events: dataset.events,
      rules: dataset.rules,
      orgUnits: dataset.orgUnits,
    };
    return {
      filename: `nvmsa-scoring-migration-${periodSlug}.json`,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(payload, null, 2),
    };
  }

  if (table === 'ledger') {
    return {
      filename: `nvmsa-score-ledger-${periodSlug}.csv`,
      contentType: 'text/csv; charset=utf-8',
      body: buildLedgerMigrationCsv(dataset.ledger),
    };
  }

  const encoder = new TextEncoder();
  const body = await buildZipArchive([
    { name: 'leaderboard.csv', data: encoder.encode(buildFullLeaderboardCsv(dataset.leaderboard)) },
    { name: 'members.csv', data: encoder.encode(buildMembersCsv(dataset.members)) },
    { name: 'score-ledger.csv', data: encoder.encode(buildLedgerMigrationCsv(dataset.ledger)) },
    { name: 'events.csv', data: encoder.encode(buildEventsCsv(dataset.events)) },
    { name: 'rules.csv', data: encoder.encode(buildRulesCsv(dataset.rules)) },
    { name: 'org-units.csv', data: encoder.encode(buildOrgUnitsCsv(dataset.orgUnits)) },
    { name: 'metadata.json', data: encoder.encode(JSON.stringify(dataset.metadata, null, 2)) },
  ]);

  return {
    filename: `nvmsa-scoring-migration-${periodSlug}-csv.zip`,
    contentType: 'application/zip',
    body,
  };
}
