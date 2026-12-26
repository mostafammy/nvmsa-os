import { calculateLedgerPoints, isModifierAllowedForPillar, isPrivatePillar } from '@shared/domain/scoring';
import type {
  ScoringEventSummaryView,
  SeatSessionUser,
  SubmitClaimInput,
  SubmitEventBatchInput,
} from '@shared/types';
import {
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
import { projectMember, projectRule } from '../scoring.projectors';
import { defaultScoringPolicy, type ScoringPolicy } from '../scoring.policy';
import type {
  IScoringReadRepository,
  IScoringRuleRepository,
  IScoringWriteRepository,
  IMemberRegistryRepository,
} from '../repositories/scoring.repository.types';
import { runBatchValidationChain } from '../scoring.validators';
import type { ScoreLedgerRow, ScoringEventRow } from '../scoring.table';

export class ScoringSubmissionService {
  constructor(
    private readonly readRepo: IScoringReadRepository,
    private readonly writeRepo: IScoringWriteRepository,
    private readonly ruleRepo: IScoringRuleRepository,
    private readonly registryRepo: IMemberRegistryRepository,
    private readonly policy: ScoringPolicy = defaultScoringPolicy,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async submitEventBatch(
    input: SubmitEventBatchInput,
    actor: SeatSessionUser | null,
    ctx?: MutationContext,
  ): Promise<ScoringEventSummaryView | IdempotentReplayResult<ScoringEventSummaryView>> {
    if (!actor) throw new UnauthorizedError('Sign in to submit an event batch');
    if (this.policy.requiresSuperAdminReason(actor) && (!input.reason || input.reason.trim().length < 3)) {
      throw new ValidationError('A reason (at least 3 characters) is required for platform actions');
    }

    const lcPolicy = await this.readRepo.getLcPolicy();
    if (!this.policy.canSubmitEventBatch(actor, input.orgUnitId, lcPolicy)) {
      throw new ForbiddenError(`Seat ${actor.seatCode} cannot submit scoring events for ${input.orgUnitId}`);
    }

    const requestHash = await computeRequestHash(input);
    const now = this.clock();
    const nowIso = now.toISOString();
    const replay = await checkIdempotencyRecord<ScoringEventSummaryView>(
      this.writeRepo,
      ctx,
      actor.id,
      requestHash,
      nowIso,
    );
    if (replay) return replay;

    const [orgUnit, memberRows, ruleRows] = await Promise.all([
      this.readRepo.findOrgUnitById(input.orgUnitId),
      this.registryRepo.findMembersByIds(input.entries.map((e) => e.memberId)),
      this.ruleRepo.findRulesByIds(input.entries.map((e) => e.ruleId)),
    ]);

    const membersById = new Map(memberRows.map((m) => [m.id, projectMember(m)]));
    const rulesById = new Map(ruleRows.map((r) => [r.id, projectRule(r)]));

    const validationErrors = runBatchValidationChain({
      orgUnitActive: Boolean(orgUnit?.isActive),
      orgUnitId: input.orgUnitId,
      proofUrl: input.proofUrl,
      entries: input.entries,
      membersById,
      rulesById,
    });
    if (validationErrors.length > 0) {
      throw new ValidationError('Batch event submission failed validation', {
        errors: validationErrors,
      });
    }

    const eventId = crypto.randomUUID();
    const mutationId = crypto.randomUUID();
    const eventRow: ScoringEventRow = {
      id: eventId,
      title: input.title,
      orgUnitId: input.orgUnitId,
      eventDate: input.eventDate,
      scoringPeriod: lcPolicy.activeScoringPeriod,
      category: input.category,
      level: input.level,
      hasPhysicalPair: input.hasPhysicalPair,
      proofUrl: input.proofUrl,
      submittedById: actor.id,
      submittedBySeat: actor.seatCode,
      status: 'PENDING',
      reviewedById: null,
      reviewedAt: null,
      rejectionReason: null,
      version: 1,
      lastMutationId: mutationId,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    let totalPendingPointsX100 = 0;
    const ledgerRows: ScoreLedgerRow[] = input.entries.map((entry) => {
      const rule = rulesById.get(entry.ruleId)!;
      const effectiveModifier =
        input.hasPhysicalPair &&
        entry.modifier === 'NONE' &&
        input.category.toLowerCase().includes('online')
          ? 'ONLINE_PAIR_MINUS_THIRD'
          : entry.modifier;
      const computedPointsX100 = calculateLedgerPoints(rule, effectiveModifier);
      totalPendingPointsX100 += computedPointsX100;

      return {
        id: crypto.randomUUID(),
        eventId,
        memberId: entry.memberId,
        ruleId: rule.id,
        scoringPeriod: lcPolicy.activeScoringPeriod,
        pillar: rule.pillar,
        entryType: 'STANDARD',
        modifier: effectiveModifier,
        computedPointsX100,
        status: 'PENDING',
        isPrivate: rule.isPrivateDefault || isPrivatePillar(rule.pillar),
        proofUrl: input.proofUrl,
        notes: entry.notes ?? null,
        reversedEntryId: null,
        streakMilestoneKey: null,
        submittedById: actor.id,
        reviewedById: null,
        reviewedAt: null,
        createdAt: nowIso,
      };
    });

    const summary: ScoringEventSummaryView = {
      id: eventRow.id,
      title: eventRow.title,
      orgUnitId: eventRow.orgUnitId,
      eventDate: eventRow.eventDate,
      scoringPeriod: eventRow.scoringPeriod,
      category: eventRow.category,
      level: eventRow.level,
      hasPhysicalPair: eventRow.hasPhysicalPair,
      proofUrl: eventRow.proofUrl,
      submittedBySeat: eventRow.submittedBySeat,
      status: eventRow.status,
      rejectionReason: null,
      version: eventRow.version,
      entryCount: ledgerRows.length,
      totalPendingPointsX100,
      createdAt: eventRow.createdAt,
    };

    await this.writeRepo.submitEventBatchAtomic({
      event: eventRow,
      entries: ledgerRows,
      audit: {
        id: crypto.randomUUID(),
        entityType: 'EVENT',
        entityId: eventId,
        actorId: actor.id,
        actorSeat: actor.seatCode,
        actorRole: actor.tier,
        action: 'SUBMIT_EVENT_BATCH',
        diffJson: JSON.stringify({
          title: eventRow.title,
          orgUnitId: eventRow.orgUnitId,
          entryCount: ledgerRows.length,
          totalPendingPointsX100,
          reason: input.reason ?? null,
        }),
        requestId: ctx?.requestId ?? 'unknown',
        createdAt: nowIso,
      },
      idempotency: buildIdempotencyInput(ctx, actor.id, requestHash, 201, summary, now),
    });

    return summary;
  }

  async listMySubmittedEvents(actor: SeatSessionUser | null): Promise<ScoringEventSummaryView[]> {
    if (!actor) throw new UnauthorizedError('Sign in to view submitted events');
    if (!actor.capabilities.canSubmitScoringBatch) {
      throw new ForbiddenError('Missing capability: canSubmitScoringBatch');
    }

    const events = await this.readRepo.listEventsBySubmitter(actor.seatCode, 50);
    const counts = await this.readRepo.countEntriesByEvent(events.map((e) => e.id));

    return events.map((ev) => {
      const c = counts.get(ev.id) ?? { entryCount: 0, totalPendingPointsX100: 0 };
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
        entryCount: c.entryCount,
        totalPendingPointsX100: c.totalPendingPointsX100,
        createdAt: ev.createdAt,
      };
    });
  }

  async submitExternalClaim(
    input: SubmitClaimInput,
    actor: SeatSessionUser | null,
    ctx?: MutationContext,
  ): Promise<{ id: string; status: 'PENDING'; computedPointsX100: number }> {
    if (!actor) throw new UnauthorizedError('Sign in to submit an external activity claim');
    if (!actor.memberId) {
      throw new ValidationError('Your account is not linked to an NVMSA Membership Registry ID');
    }

    const [lcPolicy, rule] = await Promise.all([
      this.readRepo.getLcPolicy(),
      this.ruleRepo.findRuleById(input.ruleId),
    ]);
    if (!rule || !rule.isActive) {
      throw new NotFoundError('Selected scoring rule is invalid or inactive');
    }
    if (isPrivatePillar(rule.pillar)) {
      throw new ForbiddenError('Members cannot self-submit Discipline or Behavior claims');
    }
    if (!isModifierAllowedForPillar(input.modifier, rule.pillar)) {
      throw new ValidationError(`Modifier "${input.modifier}" is not valid for pillar "${rule.pillar}"`);
    }

    const now = this.clock();
    const nowIso = now.toISOString();
    const computedPointsX100 = calculateLedgerPoints(rule, input.modifier);
    const claimId = crypto.randomUUID();
    const requestHash = await computeRequestHash(input);

    const entry: ScoreLedgerRow = {
      id: claimId,
      eventId: null,
      memberId: actor.memberId,
      ruleId: rule.id,
      scoringPeriod: lcPolicy.activeScoringPeriod,
      pillar: rule.pillar,
      entryType: 'CLAIM',
      modifier: input.modifier,
      computedPointsX100,
      status: 'PENDING',
      isPrivate: false,
      proofUrl: input.proofUrl,
      notes: input.notes ?? null,
      reversedEntryId: null,
      streakMilestoneKey: null,
      submittedById: actor.id,
      reviewedById: null,
      reviewedAt: null,
      createdAt: nowIso,
    };

    const result = { id: claimId, status: 'PENDING' as const, computedPointsX100 };
    await this.writeRepo.submitClaimAtomic(
      entry,
      {
        id: crypto.randomUUID(),
        entityType: 'LEDGER',
        entityId: claimId,
        actorId: actor.id,
        actorSeat: actor.seatCode,
        actorRole: actor.tier,
        action: 'SUBMIT_CLAIM',
        diffJson: JSON.stringify({ memberId: actor.memberId, ruleCode: rule.ruleCode, computedPointsX100 }),
        requestId: ctx?.requestId ?? 'unknown',
        createdAt: nowIso,
      },
      buildIdempotencyInput(ctx, actor.id, requestHash, 201, result, now),
    );
    return result;
  }
}
