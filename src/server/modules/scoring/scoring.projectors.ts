import { aggregateMemberScore, parseSearchAliasesJson, PointsScaled } from '@shared/domain/scoring';
import type { ScoringAggregationMode } from '@shared/constants';
import type {
  LeaderboardEntryView,
  PublicLedgerEntryView,
  PublicMemberProfileResponse,
  ScoringMemberView,
  ScoringRuleView,
} from '@shared/types';
import type {
  MemberScoreSummaryRow,
  ScoringMemberRow,
  ScoringRuleRow,
} from './scoring.table';
import type { EnrichedLedgerRow } from './repositories/scoring.repository.types';

export function projectMember(row: ScoringMemberRow): ScoringMemberView {
  return {
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    orgUnitId: row.orgUnitId,
    membershipStatus: row.membershipStatus,
    scoringEligible: row.scoringEligible,
    isActive: row.isActive,
    searchAliases: parseSearchAliasesJson(row.searchAliasesJson),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function projectRule(row: ScoringRuleRow): ScoringRuleView {
  return {
    id: row.id,
    ruleCode: row.ruleCode,
    pillar: row.pillar,
    category: row.category,
    level: row.level,
    roleName: row.roleName,
    levelMultiplierX100: row.levelMultiplierX100,
    roleMultiplierX100: row.roleMultiplierX100,
    baseUnitPointsX100: row.baseUnitPointsX100,
    isFlatPoints: row.isFlatPoints,
    flatPointsX100: row.flatPointsX100,
    isPrivateDefault: row.isPrivateDefault,
    isActive: row.isActive,
  };
}

export function projectLedgerEntry(row: EnrichedLedgerRow): PublicLedgerEntryView {
  return {
    id: row.id,
    eventId: row.eventId,
    eventTitle: row.eventTitle,
    memberId: row.memberId,
    ruleId: row.ruleId,
    ruleCode: row.ruleCode,
    category: row.category,
    roleName: row.roleName,
    level: row.level,
    pillar: row.pillar,
    entryType: row.entryType,
    modifier: row.modifier,
    computedPointsX100: row.computedPointsX100,
    status: row.status,
    isPrivate: row.isPrivate,
    proofUrl: row.proofUrl,
    notes: row.notes,
    reversedEntryId: row.reversedEntryId,
    createdAt: row.createdAt,
  };
}

export function projectLeaderboardEntry(
  row: {
    member: ScoringMemberRow;
    summary: MemberScoreSummaryRow;
  },
  rank: number,
  aggregationMode: ScoringAggregationMode,
): LeaderboardEntryView {
  // Privacy by construction: Pillar 4 (Discipline) and Pillar 5 (Behaviors)
  // breakdowns are intentionally omitted from leaderboard projections.
  return {
    rank,
    memberId: row.member.id,
    fullName: row.member.fullName,
    orgUnitId: row.member.orgUnitId,
    repPointsX100: row.summary.repPointsX100,
    mgrPointsX100: row.summary.mgrPointsX100,
    corePointsX100: row.summary.corePointsX100,
    publicTotalX100: row.summary.publicTotalX100,
    activeTotalX100:
      aggregationMode === 'WEIGHTED_PILLAR'
        ? row.summary.weightedTotalX100
        : row.summary.rawTotalX100,
    approvedEntryCount: row.summary.approvedEntryCount,
  };
}

export function projectPublicMemberProfile(params: {
  period: string;
  aggregationMode: ScoringAggregationMode;
  member: ScoringMemberRow;
  summary: MemberScoreSummaryRow | null;
  rank: number | null;
  eligibleCount: number;
  history: readonly EnrichedLedgerRow[];
}): PublicMemberProfileResponse {
  // Privacy by construction: explicit allowlist excludes email, Pillar 4 & 5
  // breakdowns, private entries, non-approved entries, proofUrl, and notes.
  const fullTotals = {
    repPointsX100: params.summary?.repPointsX100 ?? 0,
    mgrPointsX100: params.summary?.mgrPointsX100 ?? 0,
    corePointsX100: params.summary?.corePointsX100 ?? 0,
    discPointsX100: params.summary?.discPointsX100 ?? 0,
    behavPointsX100: params.summary?.behavPointsX100 ?? 0,
    rawTotalX100: params.summary?.rawTotalX100 ?? 0,
    weightedTotalX100: params.summary?.weightedTotalX100 ?? 0,
    publicTotalX100: params.summary?.publicTotalX100 ?? 0,
    approvedEntryCount: params.summary?.approvedEntryCount ?? 0,
  };

  return {
    period: params.period,
    aggregationMode: params.aggregationMode,
    member: {
      id: params.member.id,
      fullName: params.member.fullName,
      orgUnitId: params.member.orgUnitId,
      membershipStatus: params.member.membershipStatus,
      scoringEligible: params.member.scoringEligible,
    },
    totals: {
      repPointsX100: fullTotals.repPointsX100,
      mgrPointsX100: fullTotals.mgrPointsX100,
      corePointsX100: fullTotals.corePointsX100,
      publicTotalX100: fullTotals.publicTotalX100,
      approvedEntryCount: fullTotals.approvedEntryCount,
    },
    activeTotalX100: aggregateMemberScore(fullTotals, params.aggregationMode),
    rank: params.rank,
    eligibleCount: params.eligibleCount,
    history: params.history
      .filter((row) => !row.isPrivate && row.status === 'APPROVED')
      .map((row) => ({
        id: row.id,
        eventId: row.eventId,
        eventTitle: row.eventTitle,
        memberId: row.memberId,
        ruleCode: row.ruleCode,
        category: row.category,
        roleName: row.roleName,
        level: row.level,
        pillar: row.pillar,
        entryType: row.entryType,
        computedPointsX100: row.computedPointsX100,
        createdAt: row.createdAt,
      })),
  };
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) before RFC-4180 quoting.
 */
export function escapeCsvCell(raw: string | number | boolean | null | undefined): string {
  if (raw === null || raw === undefined) {
    return '""';
  }
  const str = String(raw);
  const sanitized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  const escaped = sanitized.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildLeaderboardCsv(entries: readonly LeaderboardEntryView[]): string {
  const header = [
    'Rank',
    'Member ID',
    'Full Name',
    'Org Unit',
    'Representation',
    'Managerial',
    'Core Work',
    'Public Total (P1-P3)',
    'Active Total',
    'Approved Entries',
  ]
    .map(escapeCsvCell)
    .join(',');

  const lines = entries.map((e) =>
    [
      e.rank,
      e.memberId,
      e.fullName,
      e.orgUnitId,
      PointsScaled.toDisplay(PointsScaled.fromRaw(e.repPointsX100)),
      PointsScaled.toDisplay(PointsScaled.fromRaw(e.mgrPointsX100)),
      PointsScaled.toDisplay(PointsScaled.fromRaw(e.corePointsX100)),
      PointsScaled.toDisplay(PointsScaled.fromRaw(e.publicTotalX100)),
      PointsScaled.toDisplay(PointsScaled.fromRaw(e.activeTotalX100)),
      e.approvedEntryCount,
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  return [header, ...lines].join('\r\n');
}

export function buildFullLedgerCsv(
  entries: readonly (EnrichedLedgerRow & { memberName: string; memberOrgUnitId: string })[],
): string {
  const header = [
    'Ledger ID',
    'Created At',
    'Period',
    'Member ID',
    'Member Name',
    'Org Unit',
    'Pillar',
    'Category',
    'Level',
    'Role',
    'Entry Type',
    'Modifier',
    'Points',
    'Status',
    'Private',
    'Event Title',
    'Proof URL',
    'Notes',
    'Reversed Entry ID',
  ]
    .map(escapeCsvCell)
    .join(',');

  const lines = entries.map((e) =>
    [
      e.id,
      e.createdAt,
      e.scoringPeriod,
      e.memberId,
      e.memberName,
      e.memberOrgUnitId,
      e.pillar,
      e.category,
      e.level,
      e.roleName,
      e.entryType,
      e.modifier,
      PointsScaled.toDisplay(PointsScaled.fromRaw(e.computedPointsX100)),
      e.status,
      e.isPrivate ? 'YES' : 'NO',
      e.eventTitle ?? '',
      e.proofUrl ?? '',
      e.notes ?? '',
      e.reversedEntryId ?? '',
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  return [header, ...lines].join('\r\n');
}
