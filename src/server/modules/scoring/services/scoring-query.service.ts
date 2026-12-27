import { aggregateMemberScore } from '@shared/domain/scoring';
import type {
  ExportCsvQuery,
  LeaderboardQuery,
  LeaderboardResponse,
  MemberScorecardResponse,
  MemberSearchQuery,
  PublicMemberProfileResponse,
  ReconcileSummariesResult,
  ScoringMemberView,
  ScoringRuleView,
  SeatSessionUser,
} from '@shared/types';
import {
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../../../core/errors/domain-errors';
import {
  buildFullLedgerCsv,
  buildLeaderboardCsv,
  projectLeaderboardEntry,
  projectLedgerEntry,
  projectMember,
  projectPublicMemberProfile,
  projectRule,
} from '../scoring.projectors';
import { defaultScoringPolicy, type ScoringPolicy } from '../scoring.policy';
import type {
  IMemberRegistryRepository,
  IScoringReadRepository,
  IScoringRuleRepository,
  IScoringWriteRepository,
} from '../repositories/scoring.repository.types';

export class ScoringQueryService {
  constructor(
    private readonly readRepo: IScoringReadRepository,
    private readonly writeRepo: IScoringWriteRepository,
    private readonly ruleRepo: IScoringRuleRepository,
    private readonly registryRepo: IMemberRegistryRepository,
    private readonly policy: ScoringPolicy = defaultScoringPolicy,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async listActiveRules(actor: SeatSessionUser | null): Promise<ScoringRuleView[]> {
    if (!actor) throw new UnauthorizedError('Sign in to view scoring rules');
    const rows = await this.ruleRepo.listActiveRules();
    return rows.map(projectRule);
  }

  async searchMembers(
    query: MemberSearchQuery,
    actor: SeatSessionUser | null,
  ): Promise<ScoringMemberView[]> {
    if (!actor) throw new UnauthorizedError('Sign in to search members');
    if (
      actor.tier !== 'super_admin' &&
      !actor.capabilities.canSubmitScoringBatch &&
      !actor.capabilities.canManageScoringRegistry &&
      !actor.capabilities.canApproveScores &&
      !actor.capabilities.canLogPrivateScores
    ) {
      throw new ForbiddenError('Missing capability to search the membership directory');
    }
    const rows = await this.registryRepo.listMembers({
      q: query.q,
      orgUnitId: query.orgUnitId,
      includeInactive: false,
      limit: query.limit ?? 50,
    });
    return rows.map(projectMember);
  }

  async getMemberScorecard(
    period: string | undefined,
    actor: SeatSessionUser | null,
    targetMemberId?: string,
  ): Promise<MemberScorecardResponse> {
    if (!actor) throw new UnauthorizedError('Sign in to view your scorecard');
    if (targetMemberId && targetMemberId !== actor.memberId && !this.policy.canApproveScores(actor)) {
      throw new ForbiddenError('You may only inspect your own scorecard');
    }

    const lcPolicy = await this.readRepo.getLcPolicy();
    const activePeriod = period ?? lcPolicy.activeScoringPeriod;
    const effectiveMemberId = targetMemberId ?? actor.memberId ?? null;

    if (!effectiveMemberId) {
      return {
        period: activePeriod,
        aggregationMode: lcPolicy.scoringAggregationMode,
        linked: false,
        member: null,
        totals: {
          repPointsX100: 0,
          mgrPointsX100: 0,
          corePointsX100: 0,
          discPointsX100: 0,
          behavPointsX100: 0,
          rawTotalX100: 0,
          weightedTotalX100: 0,
          publicTotalX100: 0,
          approvedEntryCount: 0,
        },
        activeTotalX100: 0,
        rank: null,
        eligibleCount: 0,
        history: [],
      };
    }

    const canViewPrivate = this.policy.canViewMemberPrivatePillars(actor, effectiveMemberId);

    const [member, summary, history, rankInfo] = await Promise.all([
      this.registryRepo.findMemberById(effectiveMemberId),
      this.readRepo.getMemberSummary(effectiveMemberId, activePeriod),
      this.readRepo.listMemberLedger({
        memberId: effectiveMemberId,
        period: activePeriod,
        includePrivate: canViewPrivate,
        limit: 150,
      }),
      this.readRepo.computeEligibleRank(
        effectiveMemberId,
        activePeriod,
        lcPolicy.scoringAggregationMode,
      ),
    ]);

    const publicTotalX100 = summary?.publicTotalX100 ?? 0;
    const totals = canViewPrivate
      ? {
          repPointsX100: summary?.repPointsX100 ?? 0,
          mgrPointsX100: summary?.mgrPointsX100 ?? 0,
          corePointsX100: summary?.corePointsX100 ?? 0,
          discPointsX100: summary?.discPointsX100 ?? 0,
          behavPointsX100: summary?.behavPointsX100 ?? 0,
          rawTotalX100: summary?.rawTotalX100 ?? 0,
          weightedTotalX100: summary?.weightedTotalX100 ?? 0,
          publicTotalX100,
          approvedEntryCount: summary?.approvedEntryCount ?? 0,
        }
      : {
          repPointsX100: summary?.repPointsX100 ?? 0,
          mgrPointsX100: summary?.mgrPointsX100 ?? 0,
          corePointsX100: summary?.corePointsX100 ?? 0,
          discPointsX100: 0,
          behavPointsX100: 0,
          rawTotalX100: publicTotalX100,
          weightedTotalX100: publicTotalX100,
          publicTotalX100,
          approvedEntryCount: summary?.approvedEntryCount ?? 0,
        };

    return {
      period: activePeriod,
      aggregationMode: lcPolicy.scoringAggregationMode,
      linked: member !== null,
      member: member ? projectMember(member) : null,
      totals,
      activeTotalX100: aggregateMemberScore(totals, lcPolicy.scoringAggregationMode),
      rank: rankInfo.rank,
      eligibleCount: rankInfo.eligibleCount,
      history: history.map(projectLedgerEntry),
    };
  }

  async getLeaderboard(
    query: LeaderboardQuery,
    actor: SeatSessionUser | null,
  ): Promise<LeaderboardResponse> {
    // Public read: intentionally accessible whether signed in or anonymous.
    void actor;
    const lcPolicy = await this.readRepo.getLcPolicy();
    const activePeriod = query.period ?? lcPolicy.activeScoringPeriod;
    const offset = query.offset ?? 0;
    const limit = query.limit ?? 100;

    const { rows, totalEligible } = await this.readRepo.listLeaderboard({
      period: activePeriod,
      orgUnitId: query.orgUnitId,
      aggregationMode: lcPolicy.scoringAggregationMode,
      limit,
      offset,
    });

    return {
      period: activePeriod,
      aggregationMode: lcPolicy.scoringAggregationMode,
      totalEligible,
      entries: rows.map((row, idx) =>
        projectLeaderboardEntry(row, offset + idx + 1, lcPolicy.scoringAggregationMode),
      ),
    };
  }

  async getPublicMemberProfile(
    memberId: string,
    period: string | undefined,
    actor: SeatSessionUser | null,
  ): Promise<PublicMemberProfileResponse> {
    // Public read: allowlisted projection is safe for anonymous callers.
    void actor;
    const member = await this.registryRepo.findMemberById(memberId);
    if (!member || !member.isActive || !member.scoringEligible) {
      throw new NotFoundError('Eligible member profile not found');
    }

    const lcPolicy = await this.readRepo.getLcPolicy();
    const activePeriod = period ?? lcPolicy.activeScoringPeriod;

    const [summary, history, rankInfo] = await Promise.all([
      this.readRepo.getMemberSummary(member.id, activePeriod),
      this.readRepo.listMemberLedger({
        memberId: member.id,
        period: activePeriod,
        includePrivate: false,
        onlyApproved: true,
        limit: 100,
      }),
      this.readRepo.computeEligibleRank(
        member.id,
        activePeriod,
        lcPolicy.scoringAggregationMode,
      ),
    ]);

    return projectPublicMemberProfile({
      period: activePeriod,
      aggregationMode: lcPolicy.scoringAggregationMode,
      member,
      summary,
      rank: rankInfo.rank,
      eligibleCount: rankInfo.eligibleCount,
      history,
    });
  }

  async exportCsv(
    query: ExportCsvQuery,
    actor: SeatSessionUser | null,
  ): Promise<{ filename: string; csv: string }> {
    if (!actor) throw new UnauthorizedError('Sign in to export scoring reports');
    if (!this.policy.canManageRegistry(actor)) {
      throw new ForbiddenError('Missing capability: canManageScoringRegistry');
    }

    const lcPolicy = await this.readRepo.getLcPolicy();
    const activePeriod = query.period ?? lcPolicy.activeScoringPeriod;

    if (query.type === 'leaderboard') {
      const { rows } = await this.readRepo.listLeaderboard({
        period: activePeriod,
        aggregationMode: lcPolicy.scoringAggregationMode,
        limit: 1000,
        offset: 0,
      });
      const projected = rows.map((r, i) =>
        projectLeaderboardEntry(r, i + 1, lcPolicy.scoringAggregationMode),
      );
      return {
        filename: `nvmsa-leaderboard-${activePeriod}.csv`,
        csv: buildLeaderboardCsv(projected),
      };
    }

    const ledgerRows = await this.readRepo.listFullLedgerForPeriod(activePeriod);
    return {
      filename: `nvmsa-score-ledger-${activePeriod}.csv`,
      csv: buildFullLedgerCsv(ledgerRows),
    };
  }

  async reconcileSummaries(
    period: string | undefined,
    reason: string | undefined,
    actor: SeatSessionUser | null,
    requestId = 'unknown',
  ): Promise<ReconcileSummariesResult> {
    if (!actor) throw new UnauthorizedError('Sign in to reconcile score summaries');
    if (!this.policy.canApproveScores(actor)) {
      throw new ForbiddenError('Only the Secretary General can reconcile summaries');
    }
    if (this.policy.requiresSuperAdminReason(actor) && (!reason || reason.trim().length < 3)) {
      throw new ValidationError('A reason (at least 3 characters) is required for platform actions');
    }

    const lcPolicy = await this.readRepo.getLcPolicy();
    const activePeriod = period ?? lcPolicy.activeScoringPeriod;
    const nowIso = this.clock().toISOString();

    return this.writeRepo.reconcileSummariesAtomic(activePeriod, nowIso, {
      id: crypto.randomUUID(),
      entityType: 'SUMMARY',
      entityId: activePeriod,
      actorId: actor.id,
      actorSeat: actor.seatCode,
      actorRole: actor.tier,
      action: 'RECONCILE_SUMMARIES',
      diffJson: JSON.stringify({ period: activePeriod, reason: reason ?? null }),
      requestId,
      createdAt: nowIso,
    });
  }
}
