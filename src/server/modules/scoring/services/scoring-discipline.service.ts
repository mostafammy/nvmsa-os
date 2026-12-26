import { calculateLedgerPoints, formatPoints, isPrivatePillar } from '@shared/domain/scoring';
import type {
  AwardStreakInput,
  DirectLedgerEntryInput,
  SeatSessionUser,
  StreakAlertView,
} from '@shared/types';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../../../core/errors/domain-errors';
import {
  buildIdempotencyInput,
  computeRequestHash,
  type MutationContext,
} from '../../../core/idempotency/idempotency.service';
import {
  defaultDuplicateAwardDetector,
  type IDuplicateAwardDetector,
} from '../policies/duplicate-award.policy';
import { defaultScoringPolicy, type ScoringPolicy } from '../scoring.policy';
import {
  buildPillarDelta,
  type EnrichedMemberLedgerRow,
  type IMemberRegistryRepository,
  type IScoringReadRepository,
  type IScoringRuleRepository,
  type IScoringWriteRepository,
  type ScoreCommitOptions,
} from '../repositories/scoring.repository.types';
import { DEFAULT_STREAK_DETECTORS, type IStreakDetector } from '../streaks/streak-detectors';
import type { ScoreLedgerRow } from '../scoring.table';

export class ScoringDisciplineService {
  constructor(
    private readonly readRepo: IScoringReadRepository,
    private readonly writeRepo: IScoringWriteRepository,
    private readonly ruleRepo: IScoringRuleRepository,
    private readonly registryRepo: IMemberRegistryRepository,
    private readonly policy: ScoringPolicy = defaultScoringPolicy,
    private readonly detectors: readonly IStreakDetector[] = DEFAULT_STREAK_DETECTORS,
    private readonly clock: () => Date = () => new Date(),
    private readonly duplicateDetector: IDuplicateAwardDetector = defaultDuplicateAwardDetector,
  ) {}

  async logDirectPrivateEntry(
    input: DirectLedgerEntryInput,
    actor: SeatSessionUser | null,
    ctx?: MutationContext,
    opts?: ScoreCommitOptions,
  ): Promise<{
    id: string;
    memberId: string;
    computedPointsX100: number;
    isPrivate: boolean;
    changeEventId: string;
  }> {
    if (!actor) throw new UnauthorizedError('Sign in to log a direct entry');
    if (!this.policy.canLogPrivateScores(actor)) {
      throw new ForbiddenError('Only the Secretary General can log direct Discipline/Behavior entries');
    }
    if (this.policy.requiresSuperAdminReason(actor) && (!input.reason || input.reason.trim().length < 3)) {
      throw new ValidationError('A reason (at least 3 characters) is required for platform actions');
    }

    const [lcPolicy, member, rule] = await Promise.all([
      this.readRepo.getLcPolicy(),
      this.registryRepo.findMemberById(input.memberId),
      this.ruleRepo.findRuleById(input.ruleId),
    ]);
    if (!member || !member.isActive) throw new NotFoundError(`Member "${input.memberId}" not found`);
    if (!rule || !rule.isActive) throw new NotFoundError(`Scoring rule "${input.ruleId}" not found`);
    const prevSummary = await this.readRepo.getMemberSummary(member.id, lcPolicy.activeScoringPeriod);
    const beforeTotal = prevSummary?.rawTotalX100 ?? 0;

    const computedPointsX100 = calculateLedgerPoints(rule, input.modifier);
    const isPrivate = true;
    const id = crypto.randomUUID();
    const changeEventId = crypto.randomUUID();
    const now = this.clock();
    const nowIso = now.toISOString();

    if (!input.allowDuplicateOverride) {
      const existingLedger = await this.readRepo.listMemberLedger({
        memberId: member.id,
        period: lcPolicy.activeScoringPeriod,
        includePrivate: true,
        limit: 200,
      });
      const dup = this.duplicateDetector.detect(existingLedger, {
        ruleId: rule.id,
        eventTitle: input.eventTitle,
        notes: input.notes ?? input.reason,
        nowIso,
      });
      if (dup.isDuplicate && dup.existingEntry) {
        throw new ConflictError(
          `DUPLICATE_LEDGER_ENTRY: Member already received ${formatPoints(dup.existingEntry.pointsX100)} pts for "${dup.existingEntry.occasionText}"`,
          { existingEntry: dup.existingEntry },
        );
      }
    }

    const requestHash = await computeRequestHash(input);

    const row: ScoreLedgerRow = {
      id,
      eventId: null,
      memberId: member.id,
      ruleId: rule.id,
      scoringPeriod: lcPolicy.activeScoringPeriod,
      pillar: rule.pillar,
      entryType: 'DIRECT',
      modifier: input.modifier,
      computedPointsX100,
      status: 'APPROVED',
      isPrivate,
      proofUrl: input.proofUrl ?? null,
      notes: input.notes ?? null,
      reversedEntryId: null,
      streakMilestoneKey: null,
      submittedById: actor.id,
      reviewedById: actor.id,
      reviewedAt: nowIso,
      createdAt: nowIso,
    };

    const result = { id, memberId: member.id, computedPointsX100, isPrivate, changeEventId };
    await this.writeRepo.insertApprovedEntryAtomic({
      entry: row,
      summaryDelta: buildPillarDelta(member.id, lcPolicy.activeScoringPeriod, rule.pillar, computedPointsX100, 1),
      changeEvent: {
        id: changeEventId,
        memberId: member.id,
        scoringPeriod: lcPolicy.activeScoringPeriod,
        eventId: null,
        ledgerIdsJson: JSON.stringify([id]),
        operation: 'DIRECT_ENTRY',
        pillar: rule.pillar,
        isPrivate,
        beforeTotalX100: beforeTotal,
        deltaPointsX100: computedPointsX100,
        afterTotalX100: beforeTotal + computedPointsX100,
        reason: input.notes ?? input.reason ?? 'Direct private entry',
        source: opts?.source ?? 'ui',
        actorId: actor.id,
        actorSeat: actor.seatCode,
        actorRole: actor.tier,
        requestId: ctx?.requestId ?? 'unknown',
        proposalId: opts?.proposalId ?? null,
        createdAt: nowIso,
      },
      proposalClaim: opts?.proposalClaim,
      audit: {
        id: crypto.randomUUID(),
        entityType: 'LEDGER',
        entityId: id,
        actorId: actor.id,
        actorSeat: actor.seatCode,
        actorRole: actor.tier,
        action: 'DIRECT_PRIVATE_LOG',
        diffJson: JSON.stringify({
          memberId: member.id,
          ruleCode: rule.ruleCode,
          pillar: rule.pillar,
          computedPointsX100,
          isPrivate: isPrivate || isPrivatePillar(rule.pillar),
          reason: input.reason ?? null,
          ...(input.allowDuplicateOverride ? { allowDuplicateOverride: true } : {}),
        }),
        requestId: ctx?.requestId ?? 'unknown',
        createdAt: nowIso,
      },
      idempotency: buildIdempotencyInput(ctx, actor.id, requestHash, 201, result, now),
    });

    return result;
  }

  async detectStreakAlerts(
    period: string,
    actor: SeatSessionUser | null,
  ): Promise<StreakAlertView[]> {
    if (!actor) throw new UnauthorizedError('Sign in to view streak alerts');
    if (!this.policy.canApproveScores(actor)) {
      throw new ForbiddenError('Only the Secretary General can view streak alerts');
    }

    const [approved, existingKeys, activeRules] = await Promise.all([
      this.readRepo.listApprovedEntriesForPeriod(period),
      this.readRepo.listExistingStreakMilestoneKeys(period),
      this.ruleRepo.listActiveRules(),
    ]);

    const rulePointsByCode = new Map(
      activeRules.map((r) => [r.ruleCode, calculateLedgerPoints(r, 'NONE')]),
    );

    const byMember = new Map<string, EnrichedMemberLedgerRow[]>();
    for (const row of approved) {
      const list = byMember.get(row.memberId) ?? [];
      list.push(row);
      byMember.set(row.memberId, list);
    }

    const alerts: StreakAlertView[] = [];
    for (const [memberId, entries] of byMember.entries()) {
      const sample = entries[0];
      if (!sample) continue;
      for (const detector of this.detectors) {
        const candidates = detector.detect({
          memberId,
          memberName: sample.memberName,
          orgUnitId: sample.memberOrgUnitId,
          period,
          approvedEntries: entries,
          existingMilestoneKeys: existingKeys,
        });
        for (const c of candidates) {
          alerts.push({
            memberId: c.memberId,
            memberName: c.memberName,
            orgUnitId: c.orgUnitId,
            detectorType: c.detectorType,
            milestoneKey: c.milestoneKey,
            suggestedRuleCode: c.suggestedRuleCode,
            currentCount: c.currentCount,
            pointsX100: rulePointsByCode.get(c.suggestedRuleCode) ?? 0,
            evidenceLedgerIds: [...c.evidenceLedgerIds],
          });
        }
      }
    }

    return alerts;
  }

  async awardStreak(
    input: AwardStreakInput,
    actor: SeatSessionUser | null,
    ctx?: MutationContext,
    opts?: ScoreCommitOptions,
  ): Promise<{
    id: string;
    memberId: string;
    milestoneKey: string;
    computedPointsX100: number;
    changeEventId: string;
  }> {
    if (!actor) throw new UnauthorizedError('Sign in to award streak bonuses');
    if (!this.policy.canApproveScores(actor)) {
      throw new ForbiddenError('Only the Secretary General can award streak bonuses');
    }
    if (this.policy.requiresSuperAdminReason(actor) && (!input.reason || input.reason.trim().length < 3)) {
      throw new ValidationError('A reason (at least 3 characters) is required for platform actions');
    }

    const [lcPolicy, member, rule] = await Promise.all([
      this.readRepo.getLcPolicy(),
      this.registryRepo.findMemberById(input.memberId),
      this.ruleRepo.findRuleByCode(input.ruleCode),
    ]);
    if (!member) throw new NotFoundError(`Member "${input.memberId}" not found`);
    if (!rule) throw new NotFoundError(`Streak rule "${input.ruleCode}" not found`);
    const prevSummary = await this.readRepo.getMemberSummary(member.id, lcPolicy.activeScoringPeriod);
    const beforeTotal = prevSummary?.rawTotalX100 ?? 0;

    const computedPointsX100 = calculateLedgerPoints(rule, 'NONE');
    const id = crypto.randomUUID();
    const changeEventId = crypto.randomUUID();
    const now = this.clock();
    const nowIso = now.toISOString();
    const requestHash = await computeRequestHash(input);

    const row: ScoreLedgerRow = {
      id,
      eventId: null,
      memberId: member.id,
      ruleId: rule.id,
      scoringPeriod: lcPolicy.activeScoringPeriod,
      pillar: rule.pillar,
      entryType: 'STREAK',
      modifier: 'NONE',
      computedPointsX100,
      status: 'APPROVED',
      isPrivate: true,
      proofUrl: null,
      notes: input.notes ?? `Streak milestone ${input.milestoneKey}`,
      reversedEntryId: null,
      streakMilestoneKey: input.milestoneKey,
      submittedById: actor.id,
      reviewedById: actor.id,
      reviewedAt: nowIso,
      createdAt: nowIso,
    };

    const result = {
      id,
      memberId: member.id,
      milestoneKey: input.milestoneKey,
      computedPointsX100,
      changeEventId,
    };
    await this.writeRepo.insertApprovedEntryAtomic({
      entry: row,
      summaryDelta: buildPillarDelta(member.id, lcPolicy.activeScoringPeriod, rule.pillar, computedPointsX100, 1),
      changeEvent: {
        id: changeEventId,
        memberId: member.id,
        scoringPeriod: lcPolicy.activeScoringPeriod,
        eventId: null,
        ledgerIdsJson: JSON.stringify([id]),
        operation: 'STREAK_AWARD',
        pillar: rule.pillar,
        isPrivate: true,
        beforeTotalX100: beforeTotal,
        deltaPointsX100: computedPointsX100,
        afterTotalX100: beforeTotal + computedPointsX100,
        reason: input.notes ?? `Streak milestone ${input.milestoneKey}`,
        source: opts?.source ?? 'ui',
        actorId: actor.id,
        actorSeat: actor.seatCode,
        actorRole: actor.tier,
        requestId: ctx?.requestId ?? 'unknown',
        proposalId: opts?.proposalId ?? null,
        createdAt: nowIso,
      },
      proposalClaim: opts?.proposalClaim,
      audit: {
        id: crypto.randomUUID(),
        entityType: 'LEDGER',
        entityId: id,
        actorId: actor.id,
        actorSeat: actor.seatCode,
        actorRole: actor.tier,
        action: 'AWARD_STREAK',
        diffJson: JSON.stringify({ ...result, ruleCode: rule.ruleCode, reason: input.reason ?? null }),
        requestId: ctx?.requestId ?? 'unknown',
        createdAt: nowIso,
      },
      idempotency: buildIdempotencyInput(ctx, actor.id, requestHash, 201, result, now),
    });

    return result;
  }
}
