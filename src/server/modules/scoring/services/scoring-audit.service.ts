import type {
  MemberScoreIntegrityReport,
  PublicLedgerEntryView,
  ScoreAuditQuery,
  ScoreAuditResponse,
  ScoreChangeEventView,
  SeatSessionUser,
} from '@shared/types';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../../../core/errors/domain-errors';
import { maskActorForViewer } from '../../../core/auth/masking';
import { projectLedgerEntry } from '../scoring.projectors';
import { defaultScoringPolicy, type ScoringPolicy } from '../scoring.policy';
import type { IScoringReadRepository } from '../repositories/scoring.repository.types';

export interface LedgerEntryWithReversalView {
  entry: PublicLedgerEntryView;
  reversal: PublicLedgerEntryView | null;
}

export class ScoringAuditService {
  constructor(
    private readonly readRepo: IScoringReadRepository,
    private readonly policy: ScoringPolicy = defaultScoringPolicy,
  ) {}

  async searchAuditEvents(
    query: ScoreAuditQuery,
    actor: SeatSessionUser | null,
  ): Promise<ScoreAuditResponse> {
    if (!actor) throw new UnauthorizedError('Sign in to search score audit history');

    const canReviewAll =
      this.policy.canApproveScores(actor) || this.policy.canLogPrivateScores(actor);

    // Members without reviewer permissions can only search their own linked member ID
    const effectiveMemberId = canReviewAll ? query.memberId : actor.memberId ?? undefined;
    if (!canReviewAll && !actor.memberId) {
      return { events: [], nextCursor: null };
    }
    if (!canReviewAll && query.memberId && query.memberId !== actor.memberId) {
      throw new ForbiddenError('You may only inspect your own score history');
    }

    const limit = Math.min(Math.max(query.limit ?? 20, 1), 50);
    const { rows, nextCursor } = await this.readRepo.listScoreChangeEvents({
      query: { ...query, memberId: effectiveMemberId },
      includePrivate: this.policy.canLogPrivateScores(actor),
      viewerMemberId: actor.memberId ?? null,
      limit,
    });

    const events: ScoreChangeEventView[] = rows.map((row) => {
      const masked = maskActorForViewer(
        { id: row.actorId, name: row.actorSeat, role: row.actorRole },
        actor,
      );
      return {
        id: row.id,
        memberId: row.memberId,
        memberName: row.memberName,
        scoringPeriod: row.scoringPeriod,
        eventId: row.eventId,
        ledgerIds: JSON.parse(row.ledgerIdsJson) as string[],
        operation: row.operation,
        pillar: row.pillar,
        isPrivate: row.isPrivate,
        beforeTotalX100: row.beforeTotalX100,
        deltaPointsX100: row.deltaPointsX100,
        afterTotalX100: row.afterTotalX100,
        reason: row.reason,
        source: row.source,
        actorId: masked.actorId,
        actorSeat: masked.isMasked ? 'system' : row.actorSeat,
        actorRole: masked.actorRole,
        requestId: row.requestId,
        proposalId: row.proposalId,
        createdAt: row.createdAt,
      };
    });

    return { events, nextCursor };
  }

  async getLedgerEntryWithReversal(
    ledgerId: string,
    actor: SeatSessionUser | null,
  ): Promise<LedgerEntryWithReversalView> {
    if (!actor) throw new UnauthorizedError('Sign in to view ledger entry details');
    const row = await this.readRepo.findLedgerById(ledgerId);
    if (!row) throw new NotFoundError('Ledger entry not found');

    if (!this.policy.canViewLedgerEntry(actor, { memberId: row.memberId, isPrivate: row.isPrivate })) {
      throw new ForbiddenError('You do not have permission to view this ledger entry');
    }

    const linkedReversal = row.reversedEntryId
      ? await this.readRepo.findLedgerById(row.reversedEntryId)
      : await this.readRepo.findReversalForEntry(row.id);

    return {
      entry: projectLedgerEntry(row),
      reversal:
        linkedReversal &&
        this.policy.canViewLedgerEntry(actor, {
          memberId: linkedReversal.memberId,
          isPrivate: linkedReversal.isPrivate,
        })
          ? projectLedgerEntry(linkedReversal)
          : null,
    };
  }

  async verifyMemberScoreIntegrity(
    memberId: string,
    period: string | undefined,
    actor: SeatSessionUser | null,
  ): Promise<MemberScoreIntegrityReport> {
    if (!actor) throw new UnauthorizedError('Sign in to verify score integrity');
    if (!this.policy.canApproveScores(actor)) {
      throw new ForbiddenError(
        'Only the Secretary General or Super Admin can verify member score integrity',
      );
    }

    const lcPolicy = await this.readRepo.getLcPolicy();
    const activePeriod = period ?? lcPolicy.activeScoringPeriod;
    const member = await this.readRepo.findMemberById(memberId);
    if (!member) throw new NotFoundError(`Member "${memberId}" not found`);

    const [ledgerRows, summary, changeEvents] = await Promise.all([
      this.readRepo.listMemberLedger({
        memberId,
        period: activePeriod,
        includePrivate: true,
        limit: 2000,
      }),
      this.readRepo.getMemberSummary(memberId, activePeriod),
      this.readRepo.listMemberScoreChangeEventsForPeriod(memberId, activePeriod),
    ]);

    const approvedLedger = ledgerRows.filter((r) => r.status === 'APPROVED');
    const ledgerRawTotalX100 = approvedLedger.reduce((sum, r) => sum + r.computedPointsX100, 0);
    const summaryRawTotalX100 = summary?.rawTotalX100 ?? 0;
    const summaryApprovedCount = summary?.approvedEntryCount ?? 0;
    const changeEventsDeltaSumX100 = changeEvents.reduce((sum, e) => sum + e.deltaPointsX100, 0);

    const loggedLedgerIds = new Set<string>();
    for (const ev of changeEvents) {
      try {
        const parsed = JSON.parse(ev.ledgerIdsJson) as unknown;
        if (Array.isArray(parsed)) {
          for (const id of parsed) {
            if (typeof id === 'string') loggedLedgerIds.add(id);
          }
        }
      } catch {
        // Malformed JSON is flagged indirectly if approved ledger rows remain unlogged
      }
    }

    const unloggedApprovedLedgerIds = approvedLedger
      .filter((r) => !loggedLedgerIds.has(r.id))
      .map((r) => r.id);
    const brokenBalanceChainEventIds = changeEvents
      .filter((e) => e.beforeTotalX100 + e.deltaPointsX100 !== e.afterTotalX100)
      .map((e) => e.id);

    const summaryDriftX100 = summaryRawTotalX100 - ledgerRawTotalX100;
    const auditDriftX100 = changeEventsDeltaSumX100 - ledgerRawTotalX100;

    const issues: string[] = [];
    if (summaryDriftX100 !== 0) {
      issues.push(`Summary raw total differs from approved ledger by ${summaryDriftX100} (x100).`);
    }
    if (auditDriftX100 !== 0) {
      issues.push(`Score change event deltas differ from approved ledger by ${auditDriftX100} (x100).`);
    }
    if (unloggedApprovedLedgerIds.length > 0) {
      issues.push(`${unloggedApprovedLedgerIds.length} approved ledger entry/entries lack a score_change_events record.`);
    }
    if (brokenBalanceChainEventIds.length > 0) {
      issues.push(`${brokenBalanceChainEventIds.length} score_change_events row(s) fail before + delta = after invariant.`);
    }

    return {
      memberId: member.id,
      memberName: member.fullName,
      period: activePeriod,
      isHealthy: issues.length === 0,
      ledgerApprovedCount: approvedLedger.length,
      ledgerRawTotalX100,
      summaryRawTotalX100,
      summaryApprovedCount,
      changeEventsCount: changeEvents.length,
      changeEventsDeltaSumX100,
      summaryDriftX100,
      auditDriftX100,
      unloggedApprovedLedgerIds,
      brokenBalanceChainEventIds,
      issues,
    };
  }
}
