import { aggregateMemberScore, parseSearchAliasesJson } from '@shared/domain/scoring';
import type { ScoringAggregationMode } from '@shared/constants';
import type {
  ScoringExportFormat,
  ScoringExportPeriodsResponse,
  ScoringExportQuery,
  ScoringExportScope,
  ScoringExportTable,
  SeatSessionUser,
} from '@shared/types';
import {
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
} from '../../../core/errors/domain-errors';
import type {
  IMemberRegistryRepository,
  IScoringReadRepository,
  IScoringWriteRepository,
} from '../repositories/scoring.repository.types';
import { defaultScoringPolicy, type ScoringPolicy } from '../scoring.policy';
import type { MemberScoreSummaryRow, ScoringMemberRow } from '../scoring.table';
import {
  EXPORT_POINTS_SCALE,
  EXPORT_SCHEMA_VERSION,
  serializeFullMigrationExport,
  serializeStandardExport,
  type ExportArtifact,
  type ExportMemberRow,
  type FullLeaderboardExportRow,
  type StandardLeaderboardExportRow,
} from './export.serializers';

const UNBOUNDED_EXPORT_MEMBER_LIMIT = 50_000;

interface NormalizedExportRequest {
  readonly scope: ScoringExportScope;
  readonly format: ScoringExportFormat;
  readonly table?: ScoringExportTable;
  readonly period?: string;
  readonly orgUnitId?: string;
}

function emptySummary(memberId: string, period: string): MemberScoreSummaryRow {
  return {
    memberId,
    scoringPeriod: period,
    repPointsX100: 0,
    mgrPointsX100: 0,
    corePointsX100: 0,
    discPointsX100: 0,
    behavPointsX100: 0,
    rawTotalX100: 0,
    weightedTotalX100: 0,
    publicTotalX100: 0,
    approvedEntryCount: 0,
    updatedAt: '1970-01-01T00:00:00.000Z',
  };
}

function toExportMember(row: ScoringMemberRow): ExportMemberRow {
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

function normalizeExportQuery(query: ScoringExportQuery): NormalizedExportRequest {
  if (query.type === 'ledger') {
    return {
      scope: 'full',
      format: query.format ?? 'csv',
      table: query.table ?? 'ledger',
      period: query.period,
      orgUnitId: query.orgUnitId,
    };
  }
  if (query.type === 'leaderboard') {
    return {
      scope: query.scope ?? 'standard',
      format: query.format ?? 'csv',
      table: query.table ?? 'leaderboard',
      period: query.period,
      orgUnitId: query.orgUnitId,
    };
  }
  return {
    scope: query.scope ?? 'standard',
    format: query.format ?? 'xlsx',
    table: query.table,
    period: query.period,
    orgUnitId: query.orgUnitId,
  };
}

function computeActiveTotal(
  summary: MemberScoreSummaryRow,
  aggregationMode: ScoringAggregationMode,
): number {
  return aggregateMemberScore(summary, aggregationMode);
}

function rankAndBuildStandardLeaderboard(
  members: readonly ScoringMemberRow[],
  summaries: readonly MemberScoreSummaryRow[],
  period: string,
  aggregationMode: ScoringAggregationMode,
): StandardLeaderboardExportRow[] {
  const summaryByMember = new Map<string, MemberScoreSummaryRow>();
  for (const s of summaries) {
    summaryByMember.set(s.memberId, s);
  }

  const eligible = members
    .filter((m) => m.isActive && m.scoringEligible)
    .map((member) => {
      const summary = summaryByMember.get(member.id) ?? emptySummary(member.id, period);
      const activeTotalX100 = computeActiveTotal(summary, aggregationMode);
      return { member, summary, activeTotalX100 };
    })
    .sort(
      (a, b) =>
        b.activeTotalX100 - a.activeTotalX100 ||
        a.member.fullName.localeCompare(b.member.fullName),
    );

  // Privacy by construction: explicit allowlist omits discPointsX100, behavPointsX100,
  // rawTotalX100, and weightedTotalX100.
  return eligible.map((item, idx) => ({
    rank: idx + 1,
    memberId: item.member.id,
    fullName: item.member.fullName,
    email: item.member.email,
    orgUnitId: item.member.orgUnitId,
    membershipStatus: item.member.membershipStatus,
    scoringEligible: item.member.scoringEligible,
    isActive: item.member.isActive,
    repPointsX100: item.summary.repPointsX100,
    mgrPointsX100: item.summary.mgrPointsX100,
    corePointsX100: item.summary.corePointsX100,
    publicTotalX100: item.summary.publicTotalX100,
    activeTotalX100: item.activeTotalX100,
    approvedEntryCount: item.summary.approvedEntryCount,
  }));
}

function rankAndBuildFullLeaderboard(
  members: readonly ScoringMemberRow[],
  summaries: readonly MemberScoreSummaryRow[],
  periods: readonly string[],
  aggregationMode: ScoringAggregationMode,
): FullLeaderboardExportRow[] {
  const summaryByKey = new Map<string, MemberScoreSummaryRow>();
  for (const s of summaries) {
    summaryByKey.set(`${s.memberId}::${s.scoringPeriod}`, s);
  }

  const rows: FullLeaderboardExportRow[] = [];

  for (const period of periods) {
    const eligible = members
      .filter((m) => m.isActive && m.scoringEligible)
      .map((member) => {
        const summary = summaryByKey.get(`${member.id}::${period}`) ?? emptySummary(member.id, period);
        return {
          member,
          summary,
          activeTotalX100: computeActiveTotal(summary, aggregationMode),
        };
      })
      .sort(
        (a, b) =>
          b.activeTotalX100 - a.activeTotalX100 ||
          a.member.fullName.localeCompare(b.member.fullName),
      );

    eligible.forEach((item, idx) => {
      rows.push({
        rank: idx + 1,
        period,
        memberId: item.member.id,
        fullName: item.member.fullName,
        email: item.member.email,
        orgUnitId: item.member.orgUnitId,
        membershipStatus: item.member.membershipStatus,
        scoringEligible: item.member.scoringEligible,
        isActive: item.member.isActive,
        repPointsX100: item.summary.repPointsX100,
        mgrPointsX100: item.summary.mgrPointsX100,
        corePointsX100: item.summary.corePointsX100,
        discPointsX100: item.summary.discPointsX100,
        behavPointsX100: item.summary.behavPointsX100,
        publicTotalX100: item.summary.publicTotalX100,
        rawTotalX100: item.summary.rawTotalX100,
        weightedTotalX100: item.summary.weightedTotalX100,
        activeTotalX100: item.activeTotalX100,
        approvedEntryCount: item.summary.approvedEntryCount,
      });
    });

    const unranked = members
      .filter((m) => !m.isActive || !m.scoringEligible)
      .sort((a, b) => a.fullName.localeCompare(b.fullName));

    for (const member of unranked) {
      const summary = summaryByKey.get(`${member.id}::${period}`) ?? emptySummary(member.id, period);
      rows.push({
        rank: null,
        period,
        memberId: member.id,
        fullName: member.fullName,
        email: member.email,
        orgUnitId: member.orgUnitId,
        membershipStatus: member.membershipStatus,
        scoringEligible: member.scoringEligible,
        isActive: member.isActive,
        repPointsX100: summary.repPointsX100,
        mgrPointsX100: summary.mgrPointsX100,
        corePointsX100: summary.corePointsX100,
        discPointsX100: summary.discPointsX100,
        behavPointsX100: summary.behavPointsX100,
        publicTotalX100: summary.publicTotalX100,
        rawTotalX100: summary.rawTotalX100,
        weightedTotalX100: summary.weightedTotalX100,
        activeTotalX100: computeActiveTotal(summary, aggregationMode),
        approvedEntryCount: summary.approvedEntryCount,
      });
    }
  }

  return rows;
}

export class ScoringExportService {
  constructor(
    private readonly readRepo: IScoringReadRepository,
    private readonly writeRepo: IScoringWriteRepository,
    private readonly registryRepo: IMemberRegistryRepository,
    private readonly policy: ScoringPolicy = defaultScoringPolicy,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async listAvailablePeriods(
    actor: SeatSessionUser | null,
  ): Promise<ScoringExportPeriodsResponse> {
    if (!actor) {
      throw new UnauthorizedError('Sign in to view export periods');
    }
    if (!this.policy.canManageRegistry(actor)) {
      throw new ForbiddenError('Missing capability: canManageScoringRegistry');
    }

    const [lcPolicy, dbPeriods] = await Promise.all([
      this.readRepo.getLcPolicy(),
      this.readRepo.listExportPeriods(),
    ]);

    const activePeriod = lcPolicy.activeScoringPeriod;
    const seen = new Set<string>([activePeriod]);
    const rest: string[] = [];
    for (const period of dbPeriods) {
      if (!seen.has(period)) {
        seen.add(period);
        rest.push(period);
      }
    }
    rest.sort((a, b) => b.localeCompare(a));

    return {
      activePeriod,
      periods: [activePeriod, ...rest],
    };
  }

  async exportData(
    query: ScoringExportQuery,
    actor: SeatSessionUser | null,
    requestId = 'unknown',
  ): Promise<ExportArtifact> {
    if (!actor) {
      throw new UnauthorizedError('Sign in to export scoring reports');
    }
    if (!this.policy.canManageRegistry(actor)) {
      throw new ForbiddenError('Missing capability: canManageScoringRegistry');
    }

    const req = normalizeExportQuery(query);
    if (req.scope === 'full' && !this.policy.canLogPrivateScores(actor)) {
      throw new ForbiddenError(
        'Full migration exports containing private pillars require Score Authority access',
      );
    }

    const lcPolicy = await this.readRepo.getLcPolicy();
    const isAllPeriods = req.period?.toUpperCase() === 'ALL';
    if (isAllPeriods && req.scope === 'standard') {
      throw new ValidationError('period=ALL is only available for Full Migration exports');
    }

    const effectivePeriod = isAllPeriods ? 'ALL' : (req.period ?? lcPolicy.activeScoringPeriod);
    const nowIso = this.clock().toISOString();

    if (req.scope === 'standard') {
      const [members, summaries] = await Promise.all([
        this.registryRepo.listMembers({
          orgUnitId: req.orgUnitId,
          includeInactive: true,
          limit: UNBOUNDED_EXPORT_MEMBER_LIMIT,
        }),
        this.readRepo.listSummariesForExport(effectivePeriod),
      ]);

      const leaderboard = rankAndBuildStandardLeaderboard(
        members,
        summaries,
        effectivePeriod,
        lcPolicy.scoringAggregationMode,
      );
      const exportMembers = members.map(toExportMember);
      const rowCounts = {
        leaderboard: leaderboard.length,
        members: exportMembers.length,
      };

      await this.writeRepo.insertAuditLog({
        id: crypto.randomUUID(),
        entityType: 'SUMMARY',
        entityId: effectivePeriod,
        actorId: actor.id,
        actorSeat: actor.seatCode,
        actorRole: actor.tier,
        action: 'EXPORT_SCORING_DATA',
        diffJson: JSON.stringify({
          scope: req.scope,
          format: req.format,
          table: req.table ?? null,
          period: effectivePeriod,
          orgUnitId: req.orgUnitId ?? null,
          rowCounts,
        }),
        requestId,
        createdAt: nowIso,
      });

      return serializeStandardExport(
        {
          metadata: {
            schemaVersion: EXPORT_SCHEMA_VERSION,
            pointsScale: EXPORT_POINTS_SCALE,
            scope: 'standard',
            period: effectivePeriod,
            aggregationMode: lcPolicy.scoringAggregationMode,
            orgUnitFilter: req.orgUnitId ?? null,
            exportedAt: nowIso,
            exportedBySeat: actor.seatCode,
            rowCounts,
          },
          leaderboard,
          members: exportMembers,
        },
        req.format,
        req.table,
      );
    }

    const periodFilter = isAllPeriods ? undefined : effectivePeriod;
    const [members, summaries, ledger, events, rules, orgUnits] = await Promise.all([
      this.registryRepo.listMembers({
        includeInactive: true,
        limit: UNBOUNDED_EXPORT_MEMBER_LIMIT,
      }),
      this.readRepo.listSummariesForExport(periodFilter),
      this.readRepo.listFullLedgerForExport(periodFilter),
      this.readRepo.listEventsForExport(periodFilter),
      this.readRepo.listAllRules(),
      this.readRepo.listOrgUnits(),
    ]);

    const periodsToExport = isAllPeriods
      ? (() => {
          const set = new Set<string>([lcPolicy.activeScoringPeriod]);
          for (const s of summaries) set.add(s.scoringPeriod);
          for (const l of ledger) set.add(l.scoringPeriod);
          for (const e of events) set.add(e.scoringPeriod);
          return [...set].sort((a, b) => b.localeCompare(a));
        })()
      : [effectivePeriod];

    const leaderboard = rankAndBuildFullLeaderboard(
      members,
      summaries,
      periodsToExport,
      lcPolicy.scoringAggregationMode,
    );
    const exportMembers = members.map(toExportMember);
    const rowCounts = {
      leaderboard: leaderboard.length,
      members: exportMembers.length,
      ledger: ledger.length,
      events: events.length,
      rules: rules.length,
      orgUnits: orgUnits.length,
    };

    await this.writeRepo.insertAuditLog({
      id: crypto.randomUUID(),
      entityType: 'SUMMARY',
      entityId: effectivePeriod,
      actorId: actor.id,
      actorSeat: actor.seatCode,
      actorRole: actor.tier,
      action: 'EXPORT_SCORING_DATA',
      diffJson: JSON.stringify({
        scope: req.scope,
        format: req.format,
        table: req.table ?? null,
        period: effectivePeriod,
        orgUnitId: null,
        rowCounts,
      }),
      requestId,
      createdAt: nowIso,
    });

    return serializeFullMigrationExport(
      {
        metadata: {
          schemaVersion: EXPORT_SCHEMA_VERSION,
          pointsScale: EXPORT_POINTS_SCALE,
          scope: 'full',
          period: effectivePeriod,
          aggregationMode: lcPolicy.scoringAggregationMode,
          orgUnitFilter: null,
          exportedAt: nowIso,
          exportedBySeat: actor.seatCode,
          rowCounts,
        },
        leaderboard,
        members: exportMembers,
        ledger,
        events,
        rules,
        orgUnits,
      },
      req.format,
      req.table,
    );
  }
}
