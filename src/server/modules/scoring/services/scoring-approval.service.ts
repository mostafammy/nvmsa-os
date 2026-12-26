import { SYSTEM_RULE_CODES } from '@shared/constants';
import { calculateLedgerPoints, isPrivatePillar, PointsScaled } from '@shared/domain/scoring';
import type {
  ApproveEventBatchInput,
  RejectEventBatchInput,
  ReplaceLedgerEntryInput,
  ReverseLedgerEntryInput,
  ReviewClaimInput,
  ScoreChangeSource,
  SeatSessionUser,
  SecGenQueueResponse,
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
  checkIdempotencyRecord,
  computeRequestHash,
  type IdempotentReplayResult,
  type MutationContext,
} from '../../../core/idempotency/idempotency.service';
import { projectLedgerEntry } from '../scoring.projectors';
import { defaultScoringPolicy, type ScoringPolicy } from '../scoring.policy';
import {
  buildPillarDelta,
  mergePillarDeltas,
  type IScoringReadRepository,
  type IScoringRuleRepository,
  type IScoringWriteRepository,
  type LedgerUpdateOnApprove,
  type PillarDelta,
  type ScoreCommitOptions,
} from '../repositories/scoring.repository.types';
import type { ScoreChangeEventRow, ScoreLedgerRow } from '../scoring.table';
import type { ScoringDisciplineService } from './scoring-discipline.service';

export type { ScoreCommitOptions };

export class ScoringApprovalService {
  constructor(
    private readonly readRepo: IScoringReadRepository,
    private readonly writeRepo: IScoringWriteRepository,
    private readonly ruleRepo: IScoringRuleRepository,
    private readonly disciplineService: ScoringDisciplineService,
    private readonly policy: ScoringPolicy = defaultScoringPolicy,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  private assertApprover(actor: SeatSessionUser | null, reason?: string): SeatSessionUser {
    if (!actor) throw new UnauthorizedError('Sign in to review scoring submissions');
    if (!this.policy.canApproveScores(actor)) {
      throw new ForbiddenError('Only the Secretary General can approve or modify scores');
    }
    if (this.policy.requiresSuperAdminReason(actor) && (!reason || reason.trim().length < 3)) {
      throw new ValidationError('A reason (at least 3 characters) is required for platform actions');
    }
    return actor;
  }

  async getSecGenQueue(
    period: string | undefined,
    actor: SeatSessionUser | null,
  ): Promise<SecGenQueueResponse> {
    this.assertApprover(actor, 'read');
    const lcPolicy = await this.readRepo.getLcPolicy();
    const activePeriod = period ?? lcPolicy.activeScoringPeriod;

    const [events, claims, streakAlerts] = await Promise.all([
      this.readRepo.listPendingEvents(activePeriod),
      this.readRepo.listPendingClaims(activePeriod),
      this.disciplineService.detectStreakAlerts(activePeriod, actor),
    ]);

    const pendingEvents = await Promise.all(
      events.map(async (ev) => {
        const entries = await this.readRepo.listEventEntries(ev.id);
        const totalPendingPointsX100 = entries.reduce((sum, e) => sum + e.computedPointsX100, 0);
        return {
          id: ev.id,
          title: ev.title,
          orgUnitId: ev.orgUnitId,
          eventDate: ev.eventDate,
          scoringPeriod: ev.scoringPeriod,
          category: ev.category,
          level: ev.level,
          hasPhysicalPair: ev.hasPhysicalPair,
          proofUrl: ev.proofUrl,
          submittedBySeat: ev.submittedBySeat,
          status: ev.status,
          rejectionReason: ev.rejectionReason,
          version: ev.version,
          entryCount: entries.length,
          totalPendingPointsX100,
          createdAt: ev.createdAt,
          entries: entries.map((e) => ({
            ...projectLedgerEntry(e),
            memberName: e.memberName,
            memberOrgUnitId: e.memberOrgUnitId,
          })),
        };
      }),
    );

    return {
      period: activePeriod,
      pendingEvents,
      pendingClaims: claims.map((c) => ({
        ...projectLedgerEntry(c),
        memberName: c.memberName,
        memberOrgUnitId: c.memberOrgUnitId,
      })),
      streakAlerts,
    };
  }

  async approveEventBatch(
    eventId: string,
    input: ApproveEventBatchInput,
    actor: SeatSessionUser | null,
    ctx?: MutationContext,
    opts?: ScoreCommitOptions,
  ): Promise<
    | {
        eventId: string;
        status: 'APPROVED';
        approvedCount: number;
        rejectedCount: number;
        penaltiesAdded: number;
        changeEventIds: string[];
      }
    | IdempotentReplayResult<{
        eventId: string;
        status: 'APPROVED';
        approvedCount: number;
        rejectedCount: number;
        penaltiesAdded: number;
        changeEventIds: string[];
      }>
  > {
    const validActor = this.assertApprover(actor, input.reason);
    const requestHash = await computeRequestHash({ eventId, ...input });
    const now = this.clock();
    const nowIso = now.toISOString();

    const replay = await checkIdempotencyRecord<{
      eventId: string;
      status: 'APPROVED';
      approvedCount: number;
      rejectedCount: number;
      penaltiesAdded: number;
      changeEventIds: string[];
    }>(this.writeRepo, ctx, validActor.id, requestHash, nowIso);
    if (replay) return replay;

    const event = await this.readRepo.findEventById(eventId);
    if (!event) throw new NotFoundError('Scoring event not found');
    const entries = await this.readRepo.listEventEntries(eventId);
    const overrideByLedgerId = new Map(input.overrides.map((o) => [o.ledgerId, o]));

    const overrideRuleIds = input.overrides.map((o) => o.ruleId).filter((x): x is string => Boolean(x));
    const [extraRules, latePenaltyRule] = await Promise.all([
      this.ruleRepo.findRulesByIds([...new Set([...entries.map((e) => e.ruleId), ...overrideRuleIds])]),
      input.overrides.some((o) => o.action === 'LATE_MINUTES_PENALTY')
        ? this.ruleRepo.findRuleByCode(SYSTEM_RULE_CODES.LATE_MINUTES_PENALTY)
        : Promise.resolve(null),
    ]);
    const rulesById = new Map(extraRules.map((r) => [r.id, r]));

    if (input.overrides.some((o) => o.action === 'LATE_MINUTES_PENALTY') && !latePenaltyRule) {
      throw new NotFoundError('System penalty rule P4_MISSING_DEADLINE is not seeded');
    }

    const ledgerUpdates: LedgerUpdateOnApprove[] = [];
    const extraApprovedEntries: ScoreLedgerRow[] = [];
    const rawDeltas: PillarDelta[] = [];
    const changeEvents: ScoreChangeEventRow[] = [];
    const uniqueMemberIds = [...new Set(entries.map((e) => e.memberId))];
    const runningTotals = new Map<string, number>();
    await Promise.all(
      uniqueMemberIds.map(async (mid) => {
        const s = await this.readRepo.getMemberSummary(mid, event.scoringPeriod);
        runningTotals.set(mid, s?.rawTotalX100 ?? 0);
      }),
    );
    const source: ScoreChangeSource = opts?.source ?? 'ui';
    const proposalId = opts?.proposalId ?? null;
    let approvedCount = 0;
    let rejectedCount = 0;

    for (const entry of entries) {
      const ov = overrideByLedgerId.get(entry.id);
      const nextRule = ov?.ruleId ? rulesById.get(ov.ruleId) : rulesById.get(entry.ruleId);
      if (!nextRule) throw new NotFoundError(`Rule "${ov?.ruleId ?? entry.ruleId}" not found`);

      const nextModifier = ov?.modifier ?? entry.modifier;
      const computedPointsX100 = calculateLedgerPoints(nextRule, nextModifier);

      if (ov?.action === 'REJECT' || ov?.action === 'LATE_MINUTES_PENALTY') {
        rejectedCount += 1;
        ledgerUpdates.push({
          id: entry.id,
          ruleId: nextRule.id,
          pillar: nextRule.pillar,
          modifier: nextModifier,
          computedPointsX100,
          isPrivate: nextRule.isPrivateDefault || isPrivatePillar(nextRule.pillar),
          status: 'REJECTED',
          notes: ov.notes ?? entry.notes,
        });

        if (ov.action === 'LATE_MINUTES_PENALTY' && latePenaltyRule) {
          const penaltyPts = calculateLedgerPoints(latePenaltyRule, 'NONE');
          const penaltyId = crypto.randomUUID();
          const penaltyNotes = ov.notes ?? `Late/unapproved minutes for ${event.title}`;
          extraApprovedEntries.push({
            id: penaltyId,
            eventId,
            memberId: entry.memberId,
            ruleId: latePenaltyRule.id,
            scoringPeriod: event.scoringPeriod,
            pillar: latePenaltyRule.pillar,
            entryType: 'DIRECT',
            modifier: 'NONE',
            computedPointsX100: penaltyPts,
            status: 'APPROVED',
            isPrivate: true,
            proofUrl: event.proofUrl,
            notes: penaltyNotes,
            reversedEntryId: null,
            streakMilestoneKey: null,
            submittedById: validActor.id,
            reviewedById: validActor.id,
            reviewedAt: nowIso,
            createdAt: nowIso,
          });
          rawDeltas.push(
            buildPillarDelta(entry.memberId, event.scoringPeriod, latePenaltyRule.pillar, penaltyPts, 1),
          );
          const before = runningTotals.get(entry.memberId) ?? 0;
          const after = before + penaltyPts;
          runningTotals.set(entry.memberId, after);
          changeEvents.push({
            id: crypto.randomUUID(),
            memberId: entry.memberId,
            scoringPeriod: event.scoringPeriod,
            eventId,
            ledgerIdsJson: JSON.stringify([entry.id, penaltyId]),
            operation: 'LATE_MINUTES_PENALTY',
            pillar: latePenaltyRule.pillar,
            isPrivate: true,
            beforeTotalX100: before,
            deltaPointsX100: penaltyPts,
            afterTotalX100: after,
            reason: penaltyNotes,
            source,
            actorId: validActor.id,
            actorSeat: validActor.seatCode,
            actorRole: validActor.tier,
            requestId: ctx?.requestId ?? 'unknown',
            proposalId,
            createdAt: nowIso,
          });
        }
      } else {
        approvedCount += 1;
        const isPriv = nextRule.isPrivateDefault || isPrivatePillar(nextRule.pillar);
        ledgerUpdates.push({
          id: entry.id,
          ruleId: nextRule.id,
          pillar: nextRule.pillar,
          modifier: nextModifier,
          computedPointsX100,
          isPrivate: isPriv,
          status: 'APPROVED',
          notes: ov?.notes ?? entry.notes,
        });
        rawDeltas.push(
          buildPillarDelta(entry.memberId, event.scoringPeriod, nextRule.pillar, computedPointsX100, 1),
        );
        const before = runningTotals.get(entry.memberId) ?? 0;
        const after = before + computedPointsX100;
        runningTotals.set(entry.memberId, after);
        changeEvents.push({
          id: crypto.randomUUID(),
          memberId: entry.memberId,
          scoringPeriod: event.scoringPeriod,
          eventId,
          ledgerIdsJson: JSON.stringify([entry.id]),
          operation: 'APPROVE_BATCH_ENTRY',
          pillar: nextRule.pillar,
          isPrivate: isPriv,
          beforeTotalX100: before,
          deltaPointsX100: computedPointsX100,
          afterTotalX100: after,
          reason: ov?.notes ?? input.reason ?? `Approved event: ${event.title}`,
          source,
          actorId: validActor.id,
          actorSeat: validActor.seatCode,
          actorRole: validActor.tier,
          requestId: ctx?.requestId ?? 'unknown',
          proposalId,
          createdAt: nowIso,
        });
      }
    }

    const result = {
      eventId,
      status: 'APPROVED' as const,
      approvedCount,
      rejectedCount,
      penaltiesAdded: extraApprovedEntries.length,
      changeEventIds: changeEvents.map((e) => e.id),
    };

    await this.writeRepo.approveEventBatchAtomic({
      eventId,
      expectedVersion: input.expectedVersion,
      nextMutationId: crypto.randomUUID(),
      reviewedById: validActor.id,
      reviewedAt: nowIso,
      ledgerUpdates,
      extraApprovedEntries,
      summaryDeltas: mergePillarDeltas(rawDeltas),
      changeEvents,
      proposalClaim: opts?.proposalClaim,
      audit: {
        id: crypto.randomUUID(),
        entityType: 'EVENT',
        entityId: eventId,
        actorId: validActor.id,
        actorSeat: validActor.seatCode,
        actorRole: validActor.tier,
        action:
          extraApprovedEntries.length > 0 ? 'APPROVE_BATCH_WITH_LATE_PENALTY' : 'APPROVE_BATCH',
        diffJson: JSON.stringify({ ...result, overrides: input.overrides.length, reason: input.reason ?? null }),
        requestId: ctx?.requestId ?? 'unknown',
        createdAt: nowIso,
      },
      idempotency: buildIdempotencyInput(ctx, validActor.id, requestHash, 200, result, now),
    });

    return result;
  }

  async rejectEventBatch(
    eventId: string,
    input: RejectEventBatchInput,
    actor: SeatSessionUser | null,
    ctx?: MutationContext,
    opts?: ScoreCommitOptions,
  ): Promise<{ eventId: string; status: 'REJECTED' }> {
    const validActor = this.assertApprover(actor, input.reason);
    const now = this.clock();
    const nowIso = now.toISOString();
    const requestHash = await computeRequestHash({ eventId, ...input });
    const result = { eventId, status: 'REJECTED' as const };

    await this.writeRepo.rejectEventBatchAtomic({
      eventId,
      expectedVersion: input.expectedVersion,
      nextMutationId: crypto.randomUUID(),
      reviewedById: validActor.id,
      reviewedAt: nowIso,
      rejectionReason: input.rejectionReason,
      proposalClaim: opts?.proposalClaim,
      audit: {
        id: crypto.randomUUID(),
        entityType: 'EVENT',
        entityId: eventId,
        actorId: validActor.id,
        actorSeat: validActor.seatCode,
        actorRole: validActor.tier,
        action: 'REJECT_BATCH',
        diffJson: JSON.stringify({ rejectionReason: input.rejectionReason, reason: input.reason ?? null }),
        requestId: ctx?.requestId ?? 'unknown',
        createdAt: nowIso,
      },
      idempotency: buildIdempotencyInput(ctx, validActor.id, requestHash, 200, result, now),
    });
    return result;
  }

  async reviewClaim(
    claimId: string,
    input: ReviewClaimInput,
    actor: SeatSessionUser | null,
    ctx?: MutationContext,
    opts?: ScoreCommitOptions,
  ): Promise<{
    id: string;
    status: 'APPROVED' | 'REJECTED';
    computedPointsX100: number;
    changeEventId: string | null;
  }> {
    const validActor = this.assertApprover(actor, input.reason);
    const claim = await this.readRepo.findLedgerById(claimId);
    if (!claim || claim.entryType !== 'CLAIM') throw new NotFoundError('Claim not found');

    const rule = await this.ruleRepo.findRuleById(claim.ruleId);
    if (!rule) throw new NotFoundError('Claim rule not found');

    const modifier = input.modifier ?? claim.modifier;
    const computedPointsX100 = calculateLedgerPoints(rule, modifier);
    const now = this.clock();
    const nowIso = now.toISOString();
    const requestHash = await computeRequestHash({ claimId, ...input });
    const prevSummary =
      input.decision === 'APPROVE'
        ? await this.readRepo.getMemberSummary(claim.memberId, claim.scoringPeriod)
        : null;
    const beforeTotal = prevSummary?.rawTotalX100 ?? 0;
    const changeEventId = input.decision === 'APPROVE' ? crypto.randomUUID() : null;

    const audit = {
      id: crypto.randomUUID(),
      entityType: 'LEDGER' as const,
      entityId: claimId,
      actorId: validActor.id,
      actorSeat: validActor.seatCode,
      actorRole: validActor.tier,
      action: input.decision === 'APPROVE' ? 'APPROVE_CLAIM' : 'REJECT_CLAIM',
      diffJson: JSON.stringify({ modifier, computedPointsX100, reason: input.reason ?? null }),
      requestId: ctx?.requestId ?? 'unknown',
      createdAt: nowIso,
    };

    const idempotency = buildIdempotencyInput(
      ctx,
      validActor.id,
      requestHash,
      200,
      {
        id: claimId,
        status: input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
        computedPointsX100,
        changeEventId,
      },
      now,
    );

    const updated =
      input.decision === 'APPROVE'
        ? await this.writeRepo.reviewClaimAtomic({
            claimId,
            decision: 'APPROVE',
            modifier,
            computedPointsX100,
            notes: input.notes ?? claim.notes,
            reviewedById: validActor.id,
            reviewedAt: nowIso,
            summaryDelta: buildPillarDelta(
              claim.memberId,
              claim.scoringPeriod,
              claim.pillar,
              computedPointsX100,
              1,
            ),
            changeEvent: {
              id: changeEventId!,
              memberId: claim.memberId,
              scoringPeriod: claim.scoringPeriod,
              eventId: null,
              ledgerIdsJson: JSON.stringify([claimId]),
              operation: 'APPROVE_CLAIM',
              pillar: claim.pillar,
              isPrivate: claim.isPrivate,
              beforeTotalX100: beforeTotal,
              deltaPointsX100: computedPointsX100,
              afterTotalX100: beforeTotal + computedPointsX100,
              reason: input.notes ?? input.reason ?? 'External claim approved',
              source: opts?.source ?? 'ui',
              actorId: validActor.id,
              actorSeat: validActor.seatCode,
              actorRole: validActor.tier,
              requestId: ctx?.requestId ?? 'unknown',
              proposalId: opts?.proposalId ?? null,
              createdAt: nowIso,
            },
            proposalClaim: opts?.proposalClaim,
            audit,
            idempotency,
          })
        : await this.writeRepo.reviewClaimAtomic({
            claimId,
            decision: 'REJECT',
            modifier,
            computedPointsX100,
            notes: input.notes ?? claim.notes,
            reviewedById: validActor.id,
            reviewedAt: nowIso,
            proposalClaim: opts?.proposalClaim,
            audit,
            idempotency,
          });

    return {
      id: updated.id,
      status: updated.status as 'APPROVED' | 'REJECTED',
      computedPointsX100: updated.computedPointsX100,
      changeEventId,
    };
  }

  async reverseLedgerEntry(
    ledgerId: string,
    input: ReverseLedgerEntryInput,
    actor: SeatSessionUser | null,
    ctx?: MutationContext,
    opts?: ScoreCommitOptions,
  ): Promise<{
    reversalId: string;
    reversedEntryId: string;
    pointsX100: number;
    changeEventId: string;
  }> {
    const validActor = this.assertApprover(actor, input.reason);
    const original = await this.readRepo.findLedgerById(ledgerId);
    if (!original) throw new NotFoundError('Ledger entry not found');
    if (original.status !== 'APPROVED') {
      throw new ConflictError('Only APPROVED ledger entries can be reversed');
    }
    if (original.entryType === 'REVERSAL') {
      throw new ConflictError('A reversal entry cannot itself be reversed');
    }

    const negated = PointsScaled.negate(PointsScaled.fromRaw(original.computedPointsX100));
    const reversalId = crypto.randomUUID();
    const changeEventId = crypto.randomUUID();
    const now = this.clock();
    const nowIso = now.toISOString();
    const requestHash = await computeRequestHash({ ledgerId, ...input });
    const prevSummary = await this.readRepo.getMemberSummary(original.memberId, original.scoringPeriod);
    const beforeTotal = prevSummary?.rawTotalX100 ?? 0;

    const reversalRow: ScoreLedgerRow = {
      id: reversalId,
      eventId: original.eventId,
      memberId: original.memberId,
      ruleId: original.ruleId,
      scoringPeriod: original.scoringPeriod,
      pillar: original.pillar,
      entryType: 'REVERSAL',
      modifier: 'NONE',
      computedPointsX100: negated,
      status: 'APPROVED',
      isPrivate: original.isPrivate,
      proofUrl: original.proofUrl,
      notes: `Reversal: ${input.reversalReason}`,
      reversedEntryId: original.id,
      streakMilestoneKey: null,
      submittedById: validActor.id,
      reviewedById: validActor.id,
      reviewedAt: nowIso,
      createdAt: nowIso,
    };

    const result = { reversalId, reversedEntryId: original.id, pointsX100: negated, changeEventId };
    await this.writeRepo.insertApprovedEntryAtomic({
      entry: reversalRow,
      summaryDelta: buildPillarDelta(
        original.memberId,
        original.scoringPeriod,
        original.pillar,
        negated,
        -1,
      ),
      changeEvent: {
        id: changeEventId,
        memberId: original.memberId,
        scoringPeriod: original.scoringPeriod,
        eventId: original.eventId,
        ledgerIdsJson: JSON.stringify([original.id, reversalId]),
        operation: 'REVERSE_ENTRY',
        pillar: original.pillar,
        isPrivate: original.isPrivate,
        beforeTotalX100: beforeTotal,
        deltaPointsX100: negated,
        afterTotalX100: beforeTotal + negated,
        reason: input.reversalReason,
        source: opts?.source ?? 'ui',
        actorId: validActor.id,
        actorSeat: validActor.seatCode,
        actorRole: validActor.tier,
        requestId: ctx?.requestId ?? 'unknown',
        proposalId: opts?.proposalId ?? null,
        createdAt: nowIso,
      },
      proposalClaim: opts?.proposalClaim,
      audit: {
        id: crypto.randomUUID(),
        entityType: 'LEDGER',
        entityId: reversalId,
        actorId: validActor.id,
        actorSeat: validActor.seatCode,
        actorRole: validActor.tier,
        action: 'REVERSE_LEDGER_ENTRY',
        diffJson: JSON.stringify({
          reversedEntryId: original.id,
          pointsX100: negated,
          reversalReason: input.reversalReason,
          reason: input.reason ?? null,
        }),
        requestId: ctx?.requestId ?? 'unknown',
        createdAt: nowIso,
      },
      idempotency: buildIdempotencyInput(ctx, validActor.id, requestHash, 201, result, now),
    });

    return result;
  }

  async replaceLedgerEntry(
    ledgerId: string,
    input: ReplaceLedgerEntryInput,
    actor: SeatSessionUser | null,
    ctx?: MutationContext,
    opts?: ScoreCommitOptions,
  ): Promise<{
    reversalId: string;
    replacementId: string;
    reversedEntryId: string;
    netDeltaX100: number;
    changeEventId: string;
  }> {
    const validActor = this.assertApprover(actor, input.reason);
    const [original, newRule] = await Promise.all([
      this.readRepo.findLedgerById(ledgerId),
      this.ruleRepo.findRuleById(input.newRuleId),
    ]);
    if (!original) throw new NotFoundError('Ledger entry not found');
    if (original.status !== 'APPROVED') {
      throw new ConflictError('Only APPROVED ledger entries can be replaced');
    }
    if (original.entryType === 'REVERSAL') {
      throw new ConflictError('A reversal entry cannot be replaced');
    }
    if (!newRule || !newRule.isActive) {
      throw new NotFoundError(`Replacement rule "${input.newRuleId}" not found or inactive`);
    }

    const negated = PointsScaled.negate(PointsScaled.fromRaw(original.computedPointsX100));
    const replacementPoints = calculateLedgerPoints(newRule, input.newModifier);
    const netDelta = negated + replacementPoints;
    const prevSummary = await this.readRepo.getMemberSummary(original.memberId, original.scoringPeriod);
    const beforeTotal = prevSummary?.rawTotalX100 ?? 0;

    const reversalId = crypto.randomUUID();
    const replacementId = crypto.randomUUID();
    const changeEventId = crypto.randomUUID();
    const now = this.clock();
    const nowIso = now.toISOString();
    const requestHash = await computeRequestHash({ ledgerId, ...input });

    const reversalEntry: ScoreLedgerRow = {
      id: reversalId,
      eventId: original.eventId,
      memberId: original.memberId,
      ruleId: original.ruleId,
      scoringPeriod: original.scoringPeriod,
      pillar: original.pillar,
      entryType: 'REVERSAL',
      modifier: 'NONE',
      computedPointsX100: negated,
      status: 'APPROVED',
      isPrivate: original.isPrivate,
      proofUrl: original.proofUrl,
      notes: `Replaced: ${input.replacementReason}`,
      reversedEntryId: original.id,
      streakMilestoneKey: null,
      submittedById: validActor.id,
      reviewedById: validActor.id,
      reviewedAt: nowIso,
      createdAt: nowIso,
    };

    const replacementIsPrivate = newRule.isPrivateDefault || isPrivatePillar(newRule.pillar);
    const replacementEntry: ScoreLedgerRow = {
      id: replacementId,
      eventId: original.eventId,
      memberId: original.memberId,
      ruleId: newRule.id,
      scoringPeriod: original.scoringPeriod,
      pillar: newRule.pillar,
      entryType: 'DIRECT',
      modifier: input.newModifier,
      computedPointsX100: replacementPoints,
      status: 'APPROVED',
      isPrivate: replacementIsPrivate,
      proofUrl: original.proofUrl,
      notes: input.notes ?? `Replacement: ${input.replacementReason}`,
      reversedEntryId: null,
      streakMilestoneKey: null,
      submittedById: validActor.id,
      reviewedById: validActor.id,
      reviewedAt: nowIso,
      createdAt: nowIso,
    };

    const result = {
      reversalId,
      replacementId,
      reversedEntryId: original.id,
      netDeltaX100: netDelta,
      changeEventId,
    };

    await this.writeRepo.replaceLedgerEntryAtomic({
      reversalEntry,
      replacementEntry,
      summaryDeltas: mergePillarDeltas([
        buildPillarDelta(original.memberId, original.scoringPeriod, original.pillar, negated, -1),
        buildPillarDelta(
          original.memberId,
          original.scoringPeriod,
          newRule.pillar,
          replacementPoints,
          1,
        ),
      ]),
      changeEvent: {
        id: changeEventId,
        memberId: original.memberId,
        scoringPeriod: original.scoringPeriod,
        eventId: original.eventId,
        ledgerIdsJson: JSON.stringify([original.id, reversalId, replacementId]),
        operation: 'REPLACE_ENTRY',
        pillar: newRule.pillar,
        isPrivate: original.isPrivate || replacementIsPrivate,
        beforeTotalX100: beforeTotal,
        deltaPointsX100: netDelta,
        afterTotalX100: beforeTotal + netDelta,
        reason: input.replacementReason,
        source: opts?.source ?? 'ui',
        actorId: validActor.id,
        actorSeat: validActor.seatCode,
        actorRole: validActor.tier,
        requestId: ctx?.requestId ?? 'unknown',
        proposalId: opts?.proposalId ?? null,
        createdAt: nowIso,
      },
      proposalClaim: opts?.proposalClaim,
      audit: {
        id: crypto.randomUUID(),
        entityType: 'LEDGER',
        entityId: replacementId,
        actorId: validActor.id,
        actorSeat: validActor.seatCode,
        actorRole: validActor.tier,
        action: 'REPLACE_LEDGER_ENTRY',
        diffJson: JSON.stringify({ ...result, replacementReason: input.replacementReason }),
        requestId: ctx?.requestId ?? 'unknown',
        createdAt: nowIso,
      },
      idempotency: buildIdempotencyInput(ctx, validActor.id, requestHash, 201, result, now),
    });

    return result;
  }
}
