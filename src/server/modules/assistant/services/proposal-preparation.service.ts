import { computeProposalFingerprint } from '@shared/domain/assistant';
import { calculateLedgerPoints, isPrivatePillar, PointsScaled } from '@shared/domain/scoring';
import type {
  AssistantProposalView,
  IngestAnalyzeResponse,
  IngestCommitDecision,
  IngestionProposalPreview,
  IngestionProposalPreviewItem,
  IngestSourceType,
  PrepareMemberIngestionToolInput,
  PrepareScoreChangeToolInput,
  ProposalMemberItem,
  ProposalPreview,
  SeatSessionUser,
} from '@shared/types';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../../core/errors/domain-errors';
import {
  defaultDuplicateAwardDetector,
  HybridDuplicateAwardGuard,
  type IDuplicateAwardDetector,
  type IMemberRegistryRepository,
  type IScoringReadRepository,
  type IScoringRuleRepository,
  type MemberIngestionService,
  SemanticDuplicateAwardDetector,
} from '../../scoring';
import { canPrepareMemberIngestion, canPrepareScoreChange } from '../assistant.policy';
import type { AssistantProposalRow } from '../assistant.table';
import type { IAssistantProposalRepository } from '../repositories/assistant-proposal.repository';

export const PROPOSAL_TTL_MS = 15 * 60 * 1000;
export const NOUR_INLINE_INGEST_MAX_ITEMS = 5;

export type PrepareMemberIngestionResult =
  | { mode: 'proposal'; proposal: AssistantProposalView }
  | { mode: 'handoff'; analysis: IngestAnalyzeResponse };

export interface NormalizedIngestionProposalInput {
  readonly source: IngestSourceType;
  readonly decisions: readonly IngestCommitDecision[];
  readonly reason: string;
}

export async function buildIngestionFingerprint(
  source: IngestSourceType,
  decisions: readonly IngestCommitDecision[],
  matchedUpdatedAts: ReadonlyMap<string, string>,
): Promise<string> {
  const canonicalDecisions = decisions.map((decision) => ({
    clientKey: decision.clientKey,
    action: decision.action,
    targetMemberId: decision.targetMemberId ?? null,
    id: decision.id ?? null,
    email: decision.email.trim().toLowerCase(),
    orgUnitId: decision.orgUnitId,
    membershipStatus: decision.membershipStatus,
    matchedUpdatedAt:
      decision.action === 'UPDATE' && decision.targetMemberId
        ? (matchedUpdatedAts.get(decision.targetMemberId) ?? null)
        : null,
  }));
  return computeProposalFingerprint({
    operation: 'INGEST_MEMBERS',
    source,
    decisions: canonicalDecisions,
  });
}

function toIngestDecisions(analysis: IngestAnalyzeResponse): IngestCommitDecision[] {
  return analysis.items.map((item) => {
    const action =
      item.bucket === 'CREATE_NEW'
        ? 'CREATE'
        : item.bucket === 'ENRICH_EXISTING'
          ? 'UPDATE'
          : 'SKIP';
    const targetMemberId =
      action === 'UPDATE' ? (item.matchedMember?.id ?? undefined) : undefined;
    const id =
      action === 'UPDATE'
        ? (item.matchedMember?.id ?? item.proposed.id ?? undefined)
        : (item.proposed.id ?? undefined);
    return {
      clientKey: item.clientKey,
      action,
      targetMemberId,
      id,
      fullName: item.proposed.fullName,
      email: item.proposed.email,
      orgUnitId: item.proposed.orgUnitId,
      membershipStatus: item.proposed.membershipStatus,
      scoringEligible: item.proposed.scoringEligible,
      searchAliases: [...item.proposed.searchAliases],
    };
  });
}

function buildIngestionPreview(
  analysis: IngestAnalyzeResponse,
  reason: string,
): ProposalPreview {
  const previewItems: IngestionProposalPreviewItem[] = [];
  for (const item of analysis.items) {
    if (item.bucket !== 'CREATE_NEW' && item.bucket !== 'ENRICH_EXISTING') continue;
    previewItems.push({
      action: item.bucket === 'CREATE_NEW' ? 'CREATE' : 'UPDATE',
      id: item.matchedMember?.id ?? item.proposed.id ?? item.clientKey,
      fullName: item.proposed.fullName,
      email: item.proposed.email,
      orgUnitId: item.proposed.orgUnitId,
      membershipStatus: item.proposed.membershipStatus,
      newAliases: [...item.suggestedNewAliases],
    });
  }

  const createCount = analysis.summary.createNew;
  const updateCount = analysis.summary.enrichExisting;
  const titleParts: string[] = [];
  if (createCount > 0) titleParts.push(`create ${createCount}`);
  if (updateCount > 0) titleParts.push(`update ${updateCount}`);

  const ingestionPreview: IngestionProposalPreview = {
    source: analysis.source,
    total: previewItems.length,
    createCount,
    updateCount,
    items: previewItems,
  };

  return {
    title: `Member registry update (${titleParts.join(', ')})`,
    operation: 'INGEST_MEMBERS',
    memberId: null,
    memberName: `${previewItems.length} member${previewItems.length === 1 ? '' : 's'}`,
    ruleLabel: `Smart Ingest · ${analysis.source}`,
    beforeTotalX100: null,
    deltaPointsX100: null,
    afterTotalX100: null,
    reason,
    warnings:
      analysis.summary.noChange > 0
        ? [`${analysis.summary.noChange} unchanged row(s) will be skipped.`]
        : [],
    isPrivate: false,
    ingestionPreview,
  };
}

export class DuplicateScoreProposalError extends ConflictError {
  constructor(readonly skippedDuplicates: readonly ProposalMemberItem[]) {
    super(
      `All ${skippedDuplicates.length} selected member(s) already received points for this occasion.`,
      { skippedDuplicates },
    );
  }
}

export function projectProposalView(row: AssistantProposalRow): AssistantProposalView {
  return {
    id: row.id,
    status: row.status,
    preview: JSON.parse(row.previewJson) as ProposalPreview,
    expiresAt: row.expiresAt,
    committedAuditId: row.committedAuditId,
    committedLedgerIds: row.committedLedgerIds
      ? (JSON.parse(row.committedLedgerIds) as string[])
      : [],
  };
}

export class ProposalPreparationService {
  private readonly hybridDuplicateGuard: HybridDuplicateAwardGuard;

  constructor(
    private readonly proposalRepo: IAssistantProposalRepository,
    private readonly readRepo: IScoringReadRepository,
    private readonly ruleRepo: IScoringRuleRepository,
    private readonly registryRepo: IMemberRegistryRepository,
    private readonly clock: () => Date = () => new Date(),
    duplicateDetector: IDuplicateAwardDetector = defaultDuplicateAwardDetector,
    hybridDuplicateGuard?: HybridDuplicateAwardGuard,
    private readonly ingestionService?: MemberIngestionService,
  ) {
    this.hybridDuplicateGuard =
      hybridDuplicateGuard ??
      new HybridDuplicateAwardGuard(
        duplicateDetector instanceof SemanticDuplicateAwardDetector
          ? duplicateDetector
          : defaultDuplicateAwardDetector,
      );
  }

  async prepareMemberIngestion(
    input: PrepareMemberIngestionToolInput,
    actor: SeatSessionUser,
  ): Promise<PrepareMemberIngestionResult> {
    if (!canPrepareMemberIngestion(actor)) {
      throw new ForbiddenError('Missing capability: canManageScoringRegistry');
    }
    if (!this.ingestionService) {
      throw new ValidationError('Member ingestion service is not configured');
    }

    const analysis = await this.ingestionService.analyze(
      {
        kind: 'text',
        rawText: input.rawText,
        mode: input.mode ?? 'auto',
        defaultOrgUnitId: input.defaultOrgUnitId,
      },
      actor,
    );

    const actionableCount = analysis.summary.createNew + analysis.summary.enrichExisting;
    const canPrepareInline =
      analysis.summary.total > 0 &&
      analysis.summary.total <= NOUR_INLINE_INGEST_MAX_ITEMS &&
      analysis.summary.needsDecision === 0 &&
      actionableCount > 0;

    if (!canPrepareInline) {
      return { mode: 'handoff', analysis };
    }

    const decisions = toIngestDecisions(analysis);
    const updateTargetIds = [
      ...new Set(
        decisions
          .filter((d) => d.action === 'UPDATE' && d.targetMemberId)
          .map((d) => d.targetMemberId!),
      ),
    ];
    const [lcPolicy, matchedMembers] = await Promise.all([
      this.readRepo.getLcPolicy(),
      updateTargetIds.length > 0
        ? this.registryRepo.findMembersByIds(updateTargetIds)
        : Promise.resolve([]),
    ]);

    const matchedUpdatedAts = new Map<string, string>(
      matchedMembers.map((member) => [member.id, member.updatedAt]),
    );
    const stateFingerprint = await buildIngestionFingerprint(
      analysis.source,
      decisions,
      matchedUpdatedAts,
    );

    const now = this.clock();
    const nowIso = now.toISOString();
    const expiresAt = new Date(now.getTime() + PROPOSAL_TTL_MS).toISOString();
    const normalizedInput: NormalizedIngestionProposalInput = {
      source: analysis.source,
      decisions,
      reason: input.reason,
    };

    const row: AssistantProposalRow = {
      id: crypto.randomUUID(),
      actorId: actor.id,
      actorSeat: actor.seatCode,
      operation: 'INGEST_MEMBERS',
      targetMemberId: null,
      targetEntityId: null,
      scoringPeriod: lcPolicy.activeScoringPeriod,
      normalizedInputJson: JSON.stringify(normalizedInput),
      ruleSnapshotJson: 'null',
      stateFingerprint,
      previewJson: JSON.stringify(buildIngestionPreview(analysis, input.reason)),
      reason: input.reason,
      status: 'PENDING',
      committedAuditId: null,
      committedLedgerIds: null,
      lastMutationId: crypto.randomUUID(),
      expiresAt,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const created = await this.proposalRepo.createProposal(row);
    return { mode: 'proposal', proposal: projectProposalView(created) };
  }

  async prepareScoreChange(
    input: PrepareScoreChangeToolInput,
    actor: SeatSessionUser,
  ): Promise<AssistantProposalView> {
    if (!canPrepareScoreChange(actor)) {
      throw new ForbiddenError('Only the Secretary General can prepare score change proposals');
    }
    if (input.operation === 'INGEST_MEMBERS') {
      throw new ValidationError('Use prepare_member_ingestion for INGEST_MEMBERS proposals');
    }

    const lcPolicy = await this.readRepo.getLcPolicy();
    const period = lcPolicy.activeScoringPeriod;
    const now = this.clock();
    const nowIso = now.toISOString();
    const expiresAt = new Date(now.getTime() + PROPOSAL_TTL_MS).toISOString();

    const rule = input.ruleId
      ? await this.ruleRepo.findRuleById(input.ruleId)
      : input.ruleCode
        ? await this.ruleRepo.findRuleByCode(input.ruleCode)
        : null;

    let preview: ProposalPreview;
    let targetMemberId: string | null = input.memberId ?? null;
    let fingerprintParts: Record<string, unknown> = {
      operation: input.operation,
      period,
    };

    let normalizedInputForStorage: PrepareScoreChangeToolInput = input;

    if (input.operation === 'DIRECT_ENTRY') {
      if (!actor.capabilities.canLogPrivateScores) {
        throw new ForbiddenError('Missing capability: canLogPrivateScores');
      }
      const resolvedMemberIds = input.memberIds?.length
        ? [...new Set(input.memberIds)]
        : input.memberId
          ? [input.memberId]
          : [];
      if (resolvedMemberIds.length === 0 || !rule || !rule.isActive) {
        throw new ValidationError('DIRECT_ENTRY requires at least one valid memberId and active rule');
      }

      const memberLookups = await Promise.all(
        resolvedMemberIds.map(async (id) => {
          const [member, summary, existingLedger] = await Promise.all([
            this.registryRepo.findMemberById(id),
            this.readRepo.getMemberSummary(id, period),
            input.allowDuplicates
              ? Promise.resolve([])
              : this.readRepo.listMemberLedger({
                  memberId: id,
                  period,
                  includePrivate: true,
                  limit: 200,
                }),
          ]);
          if (!member) throw new NotFoundError(`Member "${id}" not found`);
          return { member, summary, existingLedger };
        }),
      );

      const delta = calculateLedgerPoints(rule, input.modifier);
      const eligibleItems: ProposalMemberItem[] = [];
      const skippedDuplicateItems: ProposalMemberItem[] = [];
      const overlapWarnings: string[] = [];

      const verdicts = input.allowDuplicates
        ? memberLookups.map(() => ({ status: 'DISTINCT' as const }))
        : await this.hybridDuplicateGuard.checkBatch(
            memberLookups.map(({ member, existingLedger }) => ({
              memberId: member.id,
              memberName: member.fullName,
              ruleId: rule.id,
              ruleLabel: `${rule.category} — ${rule.roleName}`,
              eventTitle: input.eventTitle,
              notes: input.reason,
              existingLedger,
              nowIso,
            })),
          );

      for (let i = 0; i < memberLookups.length; i += 1) {
        const { member, summary } = memberLookups[i]!;
        const verdict = verdicts[i]!;
        const before = summary?.rawTotalX100 ?? 0;
        if (verdict.status === 'DUPLICATE') {
          skippedDuplicateItems.push({
            memberId: member.id,
            memberName: member.fullName,
            orgUnitId: member.orgUnitId,
            beforeTotalX100: before,
            deltaPointsX100: 0,
            afterTotalX100: before,
            status: 'SKIPPED_DUPLICATE',
            duplicateOf: {
              ledgerId: verdict.existingEntry.ledgerId,
              occasionText: verdict.existingEntry.occasionText,
              pointsX100: verdict.existingEntry.pointsX100,
              createdAt: verdict.existingEntry.createdAt,
            },
          });
          continue;
        }
        if (verdict.status === 'POSSIBLE_OVERLAP') {
          overlapWarnings.push(verdict.warning);
        }
        eligibleItems.push({
          memberId: member.id,
          memberName: member.fullName,
          orgUnitId: member.orgUnitId,
          beforeTotalX100: before,
          deltaPointsX100: delta,
          afterTotalX100: before + delta,
          status: 'PENDING',
        });
      }

      if (eligibleItems.length === 0) {
        throw new DuplicateScoreProposalError(skippedDuplicateItems);
      }

      // Persist and fingerprint ONLY the net-new eligible members so skipped duplicates can never be committed
      const eligibleMemberIds = eligibleItems.map((i) => i.memberId);
      normalizedInputForStorage = {
        ...input,
        memberId: eligibleMemberIds.length === 1 ? eligibleMemberIds[0] : undefined,
        memberIds: eligibleMemberIds.length > 1 ? eligibleMemberIds : undefined,
      };

      const warnings: string[] = [];
      if (isPrivatePillar(rule.pillar)) {
        warnings.push('Private Pillar 4/5 record — visible only to SecGen and affected members.');
      }
      if (skippedDuplicateItems.length > 0) {
        warnings.push(
          `Skipped ${skippedDuplicateItems.length} member(s) who already received points for this occasion to prevent double-counting.`,
        );
      }
      for (const w of overlapWarnings) {
        warnings.push(w);
      }

      const displayItems: ProposalMemberItem[] = [...eligibleItems, ...skippedDuplicateItems];

      if (eligibleItems.length === 1) {
        const only = eligibleItems[0]!;
        targetMemberId = only.memberId;
        fingerprintParts = {
          ...fingerprintParts,
          memberId: only.memberId,
          beforeTotalX100: only.beforeTotalX100,
          ruleId: rule.id,
          ruleUpdatedAt: rule.updatedAt,
          computedDeltaX100: delta,
        };
        preview = {
          title: input.eventTitle
            ? `${input.eventTitle} — ${rule.roleName}`
            : `Direct entry: ${rule.roleName}`,
          operation: input.operation,
          memberId: only.memberId,
          memberName: only.memberName,
          ruleLabel: `${rule.category} — ${rule.roleName}`,
          pillar: rule.pillar,
          eventTitle: input.eventTitle ?? null,
          items: displayItems,
          skippedDuplicatesCount: skippedDuplicateItems.length,
          beforeTotalX100: only.beforeTotalX100,
          deltaPointsX100: delta,
          afterTotalX100: only.afterTotalX100,
          reason: input.reason,
          warnings,
          isPrivate: isPrivatePillar(rule.pillar),
        };
      } else {
        targetMemberId = null;
        fingerprintParts = {
          ...fingerprintParts,
          members: eligibleItems.map((i) => ({
            memberId: i.memberId,
            beforeTotalX100: i.beforeTotalX100,
          })),
          ruleId: rule.id,
          ruleUpdatedAt: rule.updatedAt,
          computedDeltaX100: delta,
        };
        preview = {
          title: input.eventTitle
            ? `${input.eventTitle} (${eligibleItems.length} members)`
            : `${rule.roleName} (${eligibleItems.length} members)`,
          operation: input.operation,
          memberId: null,
          memberName: `${eligibleItems.length} members`,
          ruleLabel: `${rule.category} — ${rule.roleName}`,
          pillar: rule.pillar,
          eventTitle: input.eventTitle ?? null,
          items: displayItems,
          skippedDuplicatesCount: skippedDuplicateItems.length,
          beforeTotalX100: null,
          deltaPointsX100: delta,
          afterTotalX100: null,
          reason: input.reason,
          warnings,
          isPrivate: isPrivatePillar(rule.pillar),
        };
      }
    } else if (input.operation === 'REVERSE_ENTRY' || input.operation === 'REPLACE_ENTRY') {
      if (!actor.capabilities.canApproveScores) {
        throw new ForbiddenError('Missing capability: canApproveScores');
      }
      if (!input.targetEntityId) {
        throw new ValidationError(`${input.operation} requires targetEntityId (ledger ID)`);
      }
      const original = await this.readRepo.findLedgerById(input.targetEntityId);
      if (!original) throw new NotFoundError('Target ledger entry not found');
      if (original.status !== 'APPROVED') {
        throw new ValidationError('Only APPROVED ledger entries can be reversed or replaced');
      }
      const member = await this.registryRepo.findMemberById(original.memberId);
      const summary = await this.readRepo.getMemberSummary(original.memberId, original.scoringPeriod);
      const before = summary?.rawTotalX100 ?? 0;
      const negated = PointsScaled.negate(PointsScaled.fromRaw(original.computedPointsX100));
      let delta = negated;
      let ruleLabel = `${original.category} — ${original.roleName}`;

      if (input.operation === 'REPLACE_ENTRY') {
        if (!rule || !rule.isActive) {
          throw new ValidationError('REPLACE_ENTRY requires a valid active replacement rule');
        }
        delta = PointsScaled.fromRaw(negated + calculateLedgerPoints(rule, input.modifier));
        ruleLabel = `${original.roleName} → ${rule.roleName}`;
        fingerprintParts.newRuleId = rule.id;
        fingerprintParts.newRuleUpdatedAt = rule.updatedAt;
      }

      targetMemberId = original.memberId;
      fingerprintParts = {
        ...fingerprintParts,
        ledgerId: original.id,
        originalPointsX100: original.computedPointsX100,
        beforeTotalX100: before,
      };
      preview = {
        title:
          input.operation === 'REVERSE_ENTRY'
            ? `Reverse approved entry`
            : `Replace approved entry`,
        operation: input.operation,
        memberId: original.memberId,
        memberName: member?.fullName ?? original.memberId,
        ruleLabel,
        beforeTotalX100: before,
        deltaPointsX100: delta,
        afterTotalX100: before + delta,
        reason: input.reason,
        warnings: ['Original entry remains immutable in the append-only ledger.'],
        isPrivate: original.isPrivate || Boolean(rule && isPrivatePillar(rule.pillar)),
      };
    } else if (input.operation === 'APPROVE_EVENT' || input.operation === 'REJECT_EVENT') {
      if (!actor.capabilities.canApproveScores) {
        throw new ForbiddenError('Missing capability: canApproveScores');
      }
      if (!input.targetEntityId) {
        throw new ValidationError(`${input.operation} requires targetEntityId (event ID)`);
      }
      const ev = await this.readRepo.findEventById(input.targetEntityId);
      if (!ev) throw new NotFoundError('Scoring event not found');
      if (ev.status !== 'PENDING') {
        throw new ValidationError(`Event is already ${ev.status}`);
      }
      const entries = await this.readRepo.listEventEntries(ev.id);
      const totalPts = entries.reduce((sum, e) => sum + e.computedPointsX100, 0);
      fingerprintParts = {
        ...fingerprintParts,
        eventId: ev.id,
        eventVersion: ev.version,
        eventStatus: ev.status,
      };
      preview = {
        title:
          input.operation === 'APPROVE_EVENT'
            ? `Approve event batch: ${ev.title}`
            : `Reject event batch: ${ev.title}`,
        operation: input.operation,
        memberId: null,
        memberName: `${entries.length} attendees`,
        ruleLabel: `${ev.orgUnitId} · ${ev.category}`,
        beforeTotalX100: null,
        deltaPointsX100: input.operation === 'APPROVE_EVENT' ? totalPts : 0,
        afterTotalX100: null,
        reason: input.reason,
        warnings: [],
        isPrivate: false,
      };
    } else if (input.operation === 'REVIEW_CLAIM') {
      if (!actor.capabilities.canApproveScores) {
        throw new ForbiddenError('Missing capability: canApproveScores');
      }
      if (!input.targetEntityId || !input.decision) {
        throw new ValidationError('REVIEW_CLAIM requires targetEntityId and decision');
      }
      const claim = await this.readRepo.findLedgerById(input.targetEntityId);
      if (!claim || claim.entryType !== 'CLAIM' || claim.status !== 'PENDING') {
        throw new ValidationError('Claim not found or already reviewed');
      }
      const member = await this.registryRepo.findMemberById(claim.memberId);
      const summary = await this.readRepo.getMemberSummary(claim.memberId, claim.scoringPeriod);
      const before = summary?.rawTotalX100 ?? 0;
      const delta = input.decision === 'APPROVE' ? claim.computedPointsX100 : 0;
      targetMemberId = claim.memberId;
      fingerprintParts = {
        ...fingerprintParts,
        claimId: claim.id,
        claimStatus: claim.status,
        beforeTotalX100: before,
      };
      preview = {
        title: `${input.decision === 'APPROVE' ? 'Approve' : 'Reject'} external claim`,
        operation: input.operation,
        memberId: claim.memberId,
        memberName: member?.fullName ?? claim.memberId,
        ruleLabel: `${claim.category} — ${claim.roleName}`,
        beforeTotalX100: before,
        deltaPointsX100: delta,
        afterTotalX100: before + delta,
        reason: input.reason,
        warnings: [],
        isPrivate: false,
      };
    } else {
      // AWARD_STREAK
      if (!actor.capabilities.canApproveScores) {
        throw new ForbiddenError('Missing capability: canApproveScores');
      }
      if (!input.memberId || !input.milestoneKey || !input.ruleCode) {
        throw new ValidationError('AWARD_STREAK requires memberId, milestoneKey, and ruleCode');
      }
      const [member, streakRule] = await Promise.all([
        this.registryRepo.findMemberById(input.memberId),
        this.ruleRepo.findRuleByCode(input.ruleCode),
      ]);
      if (!member || !streakRule) throw new NotFoundError('Member or streak rule not found');
      const summary = await this.readRepo.getMemberSummary(member.id, period);
      const before = summary?.rawTotalX100 ?? 0;
      const delta = calculateLedgerPoints(streakRule, 'NONE');
      targetMemberId = member.id;
      fingerprintParts = {
        ...fingerprintParts,
        memberId: member.id,
        milestoneKey: input.milestoneKey,
        ruleId: streakRule.id,
        beforeTotalX100: before,
      };
      preview = {
        title: `Award streak: ${streakRule.roleName}`,
        operation: input.operation,
        memberId: member.id,
        memberName: member.fullName,
        ruleLabel: streakRule.ruleCode,
        beforeTotalX100: before,
        deltaPointsX100: delta,
        afterTotalX100: before + delta,
        reason: input.reason,
        warnings: ['Private Pillar 4 streak milestone.'],
        isPrivate: true,
      };
    }

    const fingerprint = await computeProposalFingerprint(fingerprintParts);
    const row: AssistantProposalRow = {
      id: crypto.randomUUID(),
      actorId: actor.id,
      actorSeat: actor.seatCode,
      operation: input.operation,
      targetMemberId,
      targetEntityId: input.targetEntityId ?? null,
      scoringPeriod: period,
      normalizedInputJson: JSON.stringify({
        ...normalizedInputForStorage,
        resolvedRuleId: rule?.id ?? null,
      }),
      ruleSnapshotJson: JSON.stringify(rule ? { id: rule.id, ruleCode: rule.ruleCode, updatedAt: rule.updatedAt, isFlatPoints: rule.isFlatPoints, flatPointsX100: rule.flatPointsX100, levelMultiplierX100: rule.levelMultiplierX100, roleMultiplierX100: rule.roleMultiplierX100 } : null),
      stateFingerprint: fingerprint,
      previewJson: JSON.stringify(preview),
      reason: input.reason,
      status: 'PENDING',
      committedAuditId: null,
      committedLedgerIds: null,
      lastMutationId: crypto.randomUUID(),
      expiresAt,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const created = await this.proposalRepo.createProposal(row);
    return projectProposalView(created);
  }

  /**
   * Appends newly disambiguated members into an existing PENDING DIRECT_ENTRY proposal
   * in-place, running the 2-layer duplicate guard and recomputing a fresh fingerprint.
   */
  async appendMembersToProposal(
    proposalId: string,
    addMemberIds: readonly string[],
    actor: SeatSessionUser,
  ): Promise<AssistantProposalView> {
    if (!canPrepareScoreChange(actor) || !actor.capabilities.canLogPrivateScores) {
      throw new ForbiddenError('Missing permission to update this proposal');
    }

    const proposal = await this.proposalRepo.findProposalById(proposalId);
    if (!proposal) throw new NotFoundError('Proposal not found');
    if (proposal.actorId !== actor.id) {
      throw new ForbiddenError('Only the user who requested this proposal can update it');
    }
    if (proposal.status !== 'PENDING') {
      throw new ConflictError(`Proposal cannot be updated (status: ${proposal.status})`);
    }
    if (proposal.operation !== 'DIRECT_ENTRY') {
      throw new ValidationError('Only DIRECT_ENTRY proposals support appending members');
    }

    const nowIso = this.clock().toISOString();
    if (proposal.expiresAt <= nowIso) {
      await this.proposalRepo.updateProposalStatus(proposal.id, 'PENDING', {
        status: 'EXPIRED',
        nextMutationId: crypto.randomUUID(),
        updatedAt: nowIso,
      });
      throw new ConflictError('PROPOSAL_EXPIRED: This preview expired. Ask Nour for a fresh one.');
    }

    const storedInput = JSON.parse(proposal.normalizedInputJson) as PrepareScoreChangeToolInput & {
      resolvedRuleId: string | null;
    };
    const prevPreview = JSON.parse(proposal.previewJson) as ProposalPreview;
    const rule = storedInput.resolvedRuleId
      ? await this.ruleRepo.findRuleById(storedInput.resolvedRuleId)
      : null;
    if (!rule || !rule.isActive) {
      throw new ConflictError('STALE_PROPOSAL: Target scoring rule is no longer active');
    }

    const period = proposal.scoringPeriod;
    const existingEligibleIds = storedInput.memberIds?.length
      ? [...new Set(storedInput.memberIds)]
      : storedInput.memberId
        ? [storedInput.memberId]
        : [];
    const existingSkipped = (prevPreview.items ?? []).filter(
      (item) => item.status === 'SKIPPED_DUPLICATE',
    );
    const alreadyPresent = new Set<string>([
      ...existingEligibleIds,
      ...existingSkipped.map((item) => item.memberId),
    ]);
    const uniqueNewIds = [...new Set(addMemberIds)].filter((id) => !alreadyPresent.has(id));

    if (uniqueNewIds.length === 0) {
      return projectProposalView(proposal);
    }

    const newLookups = await Promise.all(
      uniqueNewIds.map(async (id) => {
        const [member, summary, existingLedger] = await Promise.all([
          this.registryRepo.findMemberById(id),
          this.readRepo.getMemberSummary(id, period),
          storedInput.allowDuplicates
            ? Promise.resolve([])
            : this.readRepo.listMemberLedger({
                memberId: id,
                period,
                includePrivate: true,
                limit: 200,
              }),
        ]);
        if (!member) throw new NotFoundError(`Member "${id}" not found`);
        return { member, summary, existingLedger };
      }),
    );

    const delta = calculateLedgerPoints(rule, storedInput.modifier);
    const newVerdicts = storedInput.allowDuplicates
      ? newLookups.map(() => ({ status: 'DISTINCT' as const }))
      : await this.hybridDuplicateGuard.checkBatch(
          newLookups.map(({ member, existingLedger }) => ({
            memberId: member.id,
            memberName: member.fullName,
            ruleId: rule.id,
            ruleLabel: `${rule.category} — ${rule.roleName}`,
            eventTitle: storedInput.eventTitle,
            notes: storedInput.reason,
            existingLedger,
            nowIso,
          })),
        );

    const addedEligible: ProposalMemberItem[] = [];
    const addedSkipped: ProposalMemberItem[] = [];
    const overlapWarnings: string[] = [];

    for (let i = 0; i < newLookups.length; i += 1) {
      const { member, summary } = newLookups[i]!;
      const verdict = newVerdicts[i]!;
      const before = summary?.rawTotalX100 ?? 0;

      if (verdict.status === 'DUPLICATE') {
        addedSkipped.push({
          memberId: member.id,
          memberName: member.fullName,
          orgUnitId: member.orgUnitId,
          beforeTotalX100: before,
          deltaPointsX100: 0,
          afterTotalX100: before,
          status: 'SKIPPED_DUPLICATE',
          duplicateOf: {
            ledgerId: verdict.existingEntry.ledgerId,
            occasionText: verdict.existingEntry.occasionText,
            pointsX100: verdict.existingEntry.pointsX100,
            createdAt: verdict.existingEntry.createdAt,
          },
        });
        continue;
      }

      if (verdict.status === 'POSSIBLE_OVERLAP') {
        overlapWarnings.push(verdict.warning);
      }

      addedEligible.push({
        memberId: member.id,
        memberName: member.fullName,
        orgUnitId: member.orgUnitId,
        beforeTotalX100: before,
        deltaPointsX100: delta,
        afterTotalX100: before + delta,
        status: 'PENDING',
      });
    }

    // Re-read summaries for existing eligible members so the new stateFingerprint is strictly fresh
    const refreshedExisting = await Promise.all(
      existingEligibleIds.map(async (id) => {
        const [member, summary] = await Promise.all([
          this.registryRepo.findMemberById(id),
          this.readRepo.getMemberSummary(id, period),
        ]);
        const prevItem = prevPreview.items?.find((it) => it.memberId === id);
        const before = summary?.rawTotalX100 ?? prevItem?.beforeTotalX100 ?? 0;
        return {
          memberId: id,
          memberName: member?.fullName ?? prevItem?.memberName ?? id,
          orgUnitId: member?.orgUnitId ?? prevItem?.orgUnitId ?? '',
          beforeTotalX100: before,
          deltaPointsX100: delta,
          afterTotalX100: before + delta,
          status: 'PENDING' as const,
        };
      }),
    );

    const eligibleItems: ProposalMemberItem[] = [...refreshedExisting, ...addedEligible];
    const skippedItems: ProposalMemberItem[] = [...existingSkipped, ...addedSkipped];
    const allEligibleIds = eligibleItems.map((i) => i.memberId);

    const nextStoredInput = {
      ...storedInput,
      memberId: allEligibleIds.length === 1 ? allEligibleIds[0] : undefined,
      memberIds: allEligibleIds.length > 1 ? allEligibleIds : undefined,
    };

    const fingerprintParts: Record<string, unknown> =
      eligibleItems.length === 1
        ? {
            operation: 'DIRECT_ENTRY',
            period,
            memberId: eligibleItems[0]!.memberId,
            beforeTotalX100: eligibleItems[0]!.beforeTotalX100,
            ruleId: rule.id,
            ruleUpdatedAt: rule.updatedAt,
            computedDeltaX100: delta,
          }
        : {
            operation: 'DIRECT_ENTRY',
            period,
            members: eligibleItems.map((i) => ({
              memberId: i.memberId,
              beforeTotalX100: i.beforeTotalX100,
            })),
            ruleId: rule.id,
            ruleUpdatedAt: rule.updatedAt,
            computedDeltaX100: delta,
          };

    const baseWarnings = prevPreview.warnings.filter(
      (w) => !w.startsWith('Skipped ') && !w.includes('who already received points'),
    );
    const warnings = [...baseWarnings];
    if (skippedItems.length > 0) {
      warnings.push(
        `Skipped ${skippedItems.length} member(s) who already received points for this occasion to prevent double-counting.`,
      );
    }
    for (const w of overlapWarnings) {
      if (!warnings.includes(w)) warnings.push(w);
    }

    const nextPreview: ProposalPreview = {
      ...prevPreview,
      title: storedInput.eventTitle
        ? eligibleItems.length === 1
          ? `${storedInput.eventTitle} — ${rule.roleName}`
          : `${storedInput.eventTitle} (${eligibleItems.length} members)`
        : eligibleItems.length === 1
          ? `Direct entry: ${rule.roleName}`
          : `${rule.roleName} (${eligibleItems.length} members)`,
      memberId: eligibleItems.length === 1 ? eligibleItems[0]!.memberId : null,
      memberName:
        eligibleItems.length === 1
          ? eligibleItems[0]!.memberName
          : `${eligibleItems.length} members`,
      items: [...eligibleItems, ...skippedItems],
      skippedDuplicatesCount: skippedItems.length,
      beforeTotalX100: eligibleItems.length === 1 ? eligibleItems[0]!.beforeTotalX100 : null,
      afterTotalX100: eligibleItems.length === 1 ? eligibleItems[0]!.afterTotalX100 : null,
      warnings,
    };

    const fingerprint = await computeProposalFingerprint(fingerprintParts);
    const updated = await this.proposalRepo.updatePendingProposalPayload(proposal.id, {
      targetMemberId: eligibleItems.length === 1 ? eligibleItems[0]!.memberId : null,
      normalizedInputJson: JSON.stringify(nextStoredInput),
      stateFingerprint: fingerprint,
      previewJson: JSON.stringify(nextPreview),
      nextMutationId: crypto.randomUUID(),
      updatedAt: nowIso,
    });

    if (!updated) {
      throw new ConflictError('Proposal was modified concurrently; please retry.');
    }
    return projectProposalView(updated);
  }
}
