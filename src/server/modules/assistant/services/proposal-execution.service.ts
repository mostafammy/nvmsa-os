import { computeProposalFingerprint } from '@shared/domain/assistant';
import { calculateLedgerPoints } from '@shared/domain/scoring';
import type {
  AssistantProposalView,
  PrepareScoreChangeToolInput,
  ProposalMemberItem,
  ProposalPreview,
  SeatSessionUser,
} from '@shared/types';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../../../core/errors/domain-errors';
import type { MutationContext } from '../../../core/idempotency/idempotency.service';
import type {
  IScoringReadRepository,
  IScoringRuleRepository,
  MemberIngestionService,
  ScoreCommitOptions,
  ScoringApprovalService,
  ScoringDisciplineService,
} from '../../scoring';
import { canConfirmProposal } from '../assistant.policy';
import type { AssistantProposalRow } from '../assistant.table';
import type { IAssistantProposalRepository } from '../repositories/assistant-proposal.repository';
import {
  buildIngestionFingerprint,
  type NormalizedIngestionProposalInput,
  projectProposalView,
} from './proposal-preparation.service';

interface NormalizedProposalInput extends PrepareScoreChangeToolInput {
  resolvedRuleId: string | null;
}

export class ProposalExecutionService {
  constructor(
    private readonly proposalRepo: IAssistantProposalRepository,
    private readonly readRepo: IScoringReadRepository,
    private readonly ruleRepo: IScoringRuleRepository,
    private readonly approvalService: ScoringApprovalService,
    private readonly disciplineService: ScoringDisciplineService,
    private readonly clock: () => Date = () => new Date(),
    private readonly supportsAtomicProposalClaim = false,
    private readonly ingestionService?: MemberIngestionService,
  ) {}

  private async verifyIngestionFingerprint(proposal: AssistantProposalRow): Promise<void> {
    const input = JSON.parse(proposal.normalizedInputJson) as NormalizedIngestionProposalInput;
    const updateTargetIds = [
      ...new Set(
        input.decisions
          .filter((d) => d.action === 'UPDATE' && d.targetMemberId)
          .map((d) => d.targetMemberId!),
      ),
    ];
    const fetched = await Promise.all(
      updateTargetIds.map((id) => this.readRepo.findMemberById(id)),
    );
    const matchedUpdatedAts = new Map<string, string>();
    for (const member of fetched) {
      if (member) {
        matchedUpdatedAts.set(member.id, member.updatedAt);
      }
    }

    const currentFingerprint = await buildIngestionFingerprint(
      input.source,
      input.decisions,
      matchedUpdatedAts,
    );
    if (currentFingerprint !== proposal.stateFingerprint) {
      await this.proposalRepo.updateProposalStatus(proposal.id, 'PENDING', {
        status: 'SUPERSEDED',
        nextMutationId: crypto.randomUUID(),
        updatedAt: this.clock().toISOString(),
      });
      throw new ConflictError(
        'STALE_PROPOSAL: One or more matched members changed since preview. Ask Nour to prepare a fresh proposal.',
      );
    }
  }

  private async executeMemberIngestionProposal(
    proposal: AssistantProposalRow,
    actor: SeatSessionUser,
    ctx: MutationContext | undefined,
    reasonOverride: string | undefined,
    nowIso: string,
  ): Promise<AssistantProposalView> {
    if (!this.ingestionService) {
      throw new ConflictError('Member ingestion service is not configured');
    }

    const claimed = await this.proposalRepo.updateProposalStatus(proposal.id, 'PENDING', {
      status: 'CONFIRMED',
      nextMutationId: crypto.randomUUID(),
      updatedAt: nowIso,
    });
    if (!claimed) {
      throw new ConflictError('Proposal was already claimed or modified concurrently');
    }

    const input = JSON.parse(proposal.normalizedInputJson) as NormalizedIngestionProposalInput;
    const mutationCtx: MutationContext = ctx ?? {
      requestId: crypto.randomUUID(),
      routeKey: `POST /assistant/proposals/${proposal.id}/confirm`,
    };

    try {
      const result = await this.ingestionService.commit(
        {
          source: input.source,
          decisions: [...input.decisions],
          reason: reasonOverride ?? proposal.reason,
        },
        actor,
        mutationCtx,
      );
      if (result.errors.length > 0) {
        throw new ValidationError('Member ingestion commit failed', { errors: result.errors });
      }

      const finalized = await this.proposalRepo.updateProposalStatus(proposal.id, 'CONFIRMED', {
        status: 'CONFIRMED',
        committedAuditId: null,
        committedLedgerIds: JSON.stringify([...result.createdIds, ...result.updatedIds]),
        nextMutationId: crypto.randomUUID(),
        updatedAt: this.clock().toISOString(),
      });
      return projectProposalView(finalized ?? claimed);
    } catch (error) {
      await this.proposalRepo.updateProposalStatus(proposal.id, 'CONFIRMED', {
        status: 'PENDING',
        nextMutationId: crypto.randomUUID(),
        updatedAt: this.clock().toISOString(),
      });
      throw error;
    }
  }

  private async verifyFreshFingerprint(proposal: AssistantProposalRow): Promise<void> {
    if (proposal.operation === 'INGEST_MEMBERS') {
      await this.verifyIngestionFingerprint(proposal);
      return;
    }
    const input = JSON.parse(proposal.normalizedInputJson) as NormalizedProposalInput;
    const rule = input.resolvedRuleId ? await this.ruleRepo.findRuleById(input.resolvedRuleId) : null;

    let currentParts: Record<string, unknown> = {
      operation: proposal.operation,
      period: proposal.scoringPeriod,
    };

    if (proposal.operation === 'DIRECT_ENTRY') {
      if (!rule) {
        throw new ConflictError('STALE_PROPOSAL: target rule no longer exists');
      }
      const batchMemberIds = input.memberIds?.length ? [...new Set(input.memberIds)] : null;
      if (batchMemberIds && batchMemberIds.length > 1) {
        const summaries = await Promise.all(
          batchMemberIds.map(async (memberId) => {
            const summary = await this.readRepo.getMemberSummary(
              memberId,
              proposal.scoringPeriod,
            );
            return { memberId, beforeTotalX100: summary?.rawTotalX100 ?? 0 };
          }),
        );
        currentParts = {
          ...currentParts,
          members: summaries,
          ruleId: rule.id,
          ruleUpdatedAt: rule.updatedAt,
          computedDeltaX100: calculateLedgerPoints(rule, input.modifier),
        };
      } else {
        const singleMemberId = proposal.targetMemberId ?? batchMemberIds?.[0] ?? input.memberId;
        if (!singleMemberId) {
          throw new ConflictError('STALE_PROPOSAL: target member or rule no longer exists');
        }
        const summary = await this.readRepo.getMemberSummary(
          singleMemberId,
          proposal.scoringPeriod,
        );
        const before = summary?.rawTotalX100 ?? 0;
        currentParts = {
          ...currentParts,
          memberId: singleMemberId,
          beforeTotalX100: before,
          ruleId: rule.id,
          ruleUpdatedAt: rule.updatedAt,
          computedDeltaX100: calculateLedgerPoints(rule, input.modifier),
        };
      }
    } else if (proposal.operation === 'REVERSE_ENTRY' || proposal.operation === 'REPLACE_ENTRY') {
      if (!proposal.targetEntityId) throw new ConflictError('STALE_PROPOSAL: missing ledger target');
      const orig = await this.readRepo.findLedgerById(proposal.targetEntityId);
      if (!orig || orig.status !== 'APPROVED') {
        throw new ConflictError('STALE_PROPOSAL: ledger entry is no longer APPROVED');
      }
      const summary = await this.readRepo.getMemberSummary(orig.memberId, orig.scoringPeriod);
      currentParts = {
        ...currentParts,
        ledgerId: orig.id,
        originalPointsX100: orig.computedPointsX100,
        beforeTotalX100: summary?.rawTotalX100 ?? 0,
        ...(proposal.operation === 'REPLACE_ENTRY' && rule
          ? { newRuleId: rule.id, newRuleUpdatedAt: rule.updatedAt }
          : {}),
      };
    } else if (proposal.operation === 'APPROVE_EVENT' || proposal.operation === 'REJECT_EVENT') {
      if (!proposal.targetEntityId) throw new ConflictError('STALE_PROPOSAL: missing event target');
      const ev = await this.readRepo.findEventById(proposal.targetEntityId);
      if (!ev || ev.status !== 'PENDING') {
        throw new ConflictError('STALE_PROPOSAL: event is no longer PENDING');
      }
      currentParts = {
        ...currentParts,
        eventId: ev.id,
        eventVersion: ev.version,
        eventStatus: ev.status,
      };
    } else if (proposal.operation === 'REVIEW_CLAIM') {
      if (!proposal.targetEntityId) throw new ConflictError('STALE_PROPOSAL: missing claim target');
      const claim = await this.readRepo.findLedgerById(proposal.targetEntityId);
      if (!claim || claim.status !== 'PENDING') {
        throw new ConflictError('STALE_PROPOSAL: claim is no longer PENDING');
      }
      const summary = await this.readRepo.getMemberSummary(claim.memberId, claim.scoringPeriod);
      currentParts = {
        ...currentParts,
        claimId: claim.id,
        claimStatus: claim.status,
        beforeTotalX100: summary?.rawTotalX100 ?? 0,
      };
    } else if (proposal.operation === 'AWARD_STREAK') {
      if (!proposal.targetMemberId || !input.milestoneKey || !rule) {
        throw new ConflictError('STALE_PROPOSAL: streak rule or member changed');
      }
      const summary = await this.readRepo.getMemberSummary(
        proposal.targetMemberId,
        proposal.scoringPeriod,
      );
      currentParts = {
        ...currentParts,
        memberId: proposal.targetMemberId,
        milestoneKey: input.milestoneKey,
        ruleId: rule.id,
        beforeTotalX100: summary?.rawTotalX100 ?? 0,
      };
    }

    const currentFingerprint = await computeProposalFingerprint(currentParts);
    if (currentFingerprint !== proposal.stateFingerprint) {
      await this.proposalRepo.updateProposalStatus(proposal.id, 'PENDING', {
        status: 'SUPERSEDED',
        nextMutationId: crypto.randomUUID(),
        updatedAt: this.clock().toISOString(),
      });
      throw new ConflictError(
        'STALE_PROPOSAL: The underlying score, event, or rule changed since preview. Ask Nour to prepare a fresh proposal.',
      );
    }
  }

  async confirmProposal(
    proposalId: string,
    actor: SeatSessionUser | null,
    ctx?: MutationContext,
    superAdminReason?: string,
  ): Promise<AssistantProposalView> {
    if (!actor) throw new UnauthorizedError('Sign in to confirm this proposal');
    const proposal = await this.proposalRepo.findProposalById(proposalId);
    if (!proposal) throw new NotFoundError('Proposal not found');

    if (proposal.actorId !== actor.id) {
      throw new ForbiddenError('Only the user who requested this proposal can confirm it');
    }
    if (!canConfirmProposal(actor, proposal)) {
      throw new ForbiddenError('You no longer have permission to execute this proposal');
    }
    if (proposal.status === 'CONFIRMED') {
      return projectProposalView(proposal);
    }
    if (proposal.status !== 'PENDING') {
      throw new ConflictError(`Proposal cannot be confirmed (status: ${proposal.status})`);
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

    await this.verifyFreshFingerprint(proposal);

    if (proposal.operation === 'INGEST_MEMBERS') {
      return this.executeMemberIngestionProposal(
        proposal,
        actor,
        ctx,
        superAdminReason,
        nowIso,
      );
    }

    const input = JSON.parse(proposal.normalizedInputJson) as NormalizedProposalInput;
    const preview = JSON.parse(proposal.previewJson) as ProposalPreview;
    const reason = superAdminReason ?? proposal.reason;
    const isBatchDirectEntry =
      proposal.operation === 'DIRECT_ENTRY' &&
      Boolean(input.memberIds && new Set(input.memberIds).size > 1);

    if (isBatchDirectEntry) {
      const claimed = await this.proposalRepo.updateProposalStatus(proposal.id, 'PENDING', {
        status: 'CONFIRMED',
        nextMutationId: crypto.randomUUID(),
        updatedAt: nowIso,
      });
      if (!claimed) {
        throw new ConflictError('Proposal was already claimed or modified concurrently');
      }

      const uniqueIds = [...new Set(input.memberIds!)];
      const previewByMember = new Map((preview.items ?? []).map((item) => [item.memberId, item]));
      const commitResults: ProposalMemberItem[] = [];
      const ledgerIds: string[] = [];
      let firstAuditId: string | null = null;
      let firstError: unknown = null;

      for (const memberId of uniqueIds) {
        const base = previewByMember.get(memberId);
        const memberCtx = ctx
          ? {
              ...ctx,
              idempotencyKey: ctx.idempotencyKey
                ? `${ctx.idempotencyKey}:${memberId}`
                : undefined,
            }
          : undefined;
        try {
          const res = await this.disciplineService.logDirectPrivateEntry(
            {
              memberId,
              ruleId: input.resolvedRuleId!,
              modifier: input.modifier,
              eventTitle: input.eventTitle,
              notes: proposal.reason,
              reason,
              ...(input.allowDuplicates ? { allowDuplicateOverride: true } : {}),
            },
            actor,
            memberCtx,
            { source: 'assistant', proposalId: proposal.id },
          );
          const afterSummary = await this.readRepo.getMemberSummary(
            memberId,
            proposal.scoringPeriod,
          );
          ledgerIds.push(res.id);
          if (!firstAuditId) firstAuditId = res.changeEventId;
          const before = base?.beforeTotalX100 ?? 0;
          const delta = base?.deltaPointsX100 ?? res.computedPointsX100;
          commitResults.push({
            memberId,
            memberName: base?.memberName ?? memberId,
            orgUnitId: base?.orgUnitId ?? '',
            beforeTotalX100: before,
            deltaPointsX100: delta,
            afterTotalX100: afterSummary?.rawTotalX100 ?? before + delta,
            status: 'UPDATED',
            ledgerId: res.id,
          });
        } catch (err) {
          if (err instanceof ConflictError && err.message.startsWith('DUPLICATE_LEDGER_ENTRY')) {
            const details = err.details as
              | {
                  existingEntry?: {
                    ledgerId: string;
                    occasionText: string;
                    pointsX100: number;
                    createdAt: string;
                  };
                }
              | undefined;
            commitResults.push({
              memberId,
              memberName: base?.memberName ?? memberId,
              orgUnitId: base?.orgUnitId ?? '',
              beforeTotalX100: base?.beforeTotalX100 ?? 0,
              deltaPointsX100: 0,
              afterTotalX100: base?.beforeTotalX100 ?? 0,
              status: 'SKIPPED_DUPLICATE',
              ...(details?.existingEntry
                ? {
                    duplicateOf: {
                      ledgerId: details.existingEntry.ledgerId,
                      occasionText: details.existingEntry.occasionText,
                      pointsX100: details.existingEntry.pointsX100,
                      createdAt: details.existingEntry.createdAt,
                    },
                  }
                : {}),
            });
            continue;
          }
          if (!firstError) firstError = err;
          commitResults.push({
            memberId,
            memberName: base?.memberName ?? memberId,
            orgUnitId: base?.orgUnitId ?? '',
            beforeTotalX100: base?.beforeTotalX100 ?? 0,
            deltaPointsX100: base?.deltaPointsX100 ?? 0,
            afterTotalX100: base?.beforeTotalX100 ?? 0,
            status: 'FAILED',
            error: err instanceof Error ? err.message : 'Failed to update score',
          });
        }
      }

      if (ledgerIds.length === 0) {
        await this.proposalRepo.updateProposalStatus(proposal.id, 'CONFIRMED', {
          status: 'PENDING',
          nextMutationId: crypto.randomUUID(),
          updatedAt: this.clock().toISOString(),
        });
        throw firstError ?? new Error('No member scores could be updated');
      }

      const finalized = await this.proposalRepo.updateProposalStatus(proposal.id, 'CONFIRMED', {
        status: 'CONFIRMED',
        committedAuditId: firstAuditId,
        committedLedgerIds: JSON.stringify(ledgerIds),
        nextMutationId: crypto.randomUUID(),
        updatedAt: this.clock().toISOString(),
      });

      const skippedDuplicates = (preview.items ?? []).filter(
        (item) => item.status === 'SKIPPED_DUPLICATE',
      );
      const mergedResults = [...commitResults, ...skippedDuplicates];

      const view = projectProposalView(finalized ?? claimed);
      return {
        ...view,
        preview: { ...view.preview, items: mergedResults },
        commitResults: mergedResults,
      };
    }

    const atomicClaim = this.supportsAtomicProposalClaim
      ? {
          proposalId: proposal.id,
          actorId: actor.id,
          nextMutationId: crypto.randomUUID(),
          stateFingerprint: proposal.stateFingerprint,
          nowIso,
        }
      : undefined;
    const commitOpts: ScoreCommitOptions = {
      source: 'assistant',
      proposalId: proposal.id,
      proposalClaim: atomicClaim,
    };

    let claimed: AssistantProposalRow | null = null;
    if (!this.supportsAtomicProposalClaim) {
      // Non-D1 fallback (e.g. InMemory test repo): claim before committing to prevent double-confirm
      claimed = await this.proposalRepo.updateProposalStatus(proposal.id, 'PENDING', {
        status: 'CONFIRMED',
        nextMutationId: crypto.randomUUID(),
        updatedAt: nowIso,
      });
      if (!claimed) {
        throw new ConflictError('Proposal was already claimed or modified concurrently');
      }
    }

    let ledgerIds: string[] = [];
    let auditId: string | null = null;
    let verifiedSingleCommit: ProposalMemberItem[] | undefined;

    try {
      switch (proposal.operation) {
        case 'DIRECT_ENTRY': {
          const singleMemberId = input.memberId ?? input.memberIds?.[0];
          if (!singleMemberId) {
            throw new ConflictError('STALE_PROPOSAL: missing target member ID');
          }
          const res = await this.disciplineService.logDirectPrivateEntry(
            {
              memberId: singleMemberId,
              ruleId: input.resolvedRuleId!,
              modifier: input.modifier,
              eventTitle: input.eventTitle,
              notes: proposal.reason,
              reason,
              ...(input.allowDuplicates ? { allowDuplicateOverride: true } : {}),
            },
            actor,
            ctx,
            commitOpts,
          );
          ledgerIds = [res.id];
          auditId = res.changeEventId;
          const afterSummary = await this.readRepo.getMemberSummary(
            singleMemberId,
            proposal.scoringPeriod,
          );
          const base = preview.items?.[0];
          const skippedDuplicates = (preview.items ?? []).filter(
            (item) => item.status === 'SKIPPED_DUPLICATE',
          );
          const before = base?.beforeTotalX100 ?? preview.beforeTotalX100 ?? 0;
          const delta = base?.deltaPointsX100 ?? preview.deltaPointsX100 ?? res.computedPointsX100;
          verifiedSingleCommit = [
            {
              memberId: singleMemberId,
              memberName: base?.memberName ?? preview.memberName ?? singleMemberId,
              orgUnitId: base?.orgUnitId ?? '',
              beforeTotalX100: before,
              deltaPointsX100: delta,
              afterTotalX100: afterSummary?.rawTotalX100 ?? before + delta,
              status: 'UPDATED',
              ledgerId: res.id,
            },
            ...skippedDuplicates,
          ];
          break;
        }
        case 'REVERSE_ENTRY': {
          const res = await this.approvalService.reverseLedgerEntry(
            input.targetEntityId!,
            { reversalReason: proposal.reason, reason },
            actor,
            ctx,
            commitOpts,
          );
          ledgerIds = [res.reversalId];
          auditId = res.changeEventId;
          break;
        }
        case 'REPLACE_ENTRY': {
          const res = await this.approvalService.replaceLedgerEntry(
            input.targetEntityId!,
            {
              newRuleId: input.resolvedRuleId!,
              newModifier: input.modifier,
              replacementReason: proposal.reason,
              reason,
            },
            actor,
            ctx,
            commitOpts,
          );
          ledgerIds = [res.reversalId, res.replacementId];
          auditId = res.changeEventId;
          break;
        }
        case 'APPROVE_EVENT': {
          const ev = await this.readRepo.findEventById(input.targetEntityId!);
          const res = await this.approvalService.approveEventBatch(
            input.targetEntityId!,
            { expectedVersion: ev?.version ?? 1, overrides: [], reason },
            actor,
            ctx,
            commitOpts,
          );
          const body = 'replayed' in res ? res.body : res;
          auditId = body.changeEventIds?.[0] ?? body.eventId;
          break;
        }
        case 'REJECT_EVENT': {
          const ev = await this.readRepo.findEventById(input.targetEntityId!);
          const res = await this.approvalService.rejectEventBatch(
            input.targetEntityId!,
            { expectedVersion: ev?.version ?? 1, rejectionReason: proposal.reason, reason },
            actor,
            ctx,
            commitOpts,
          );
          auditId = res.eventId;
          break;
        }
        case 'REVIEW_CLAIM': {
          const res = await this.approvalService.reviewClaim(
            input.targetEntityId!,
            { decision: input.decision!, notes: proposal.reason, reason },
            actor,
            ctx,
            commitOpts,
          );
          ledgerIds = [res.id];
          auditId = res.changeEventId ?? res.id;
          break;
        }
        case 'AWARD_STREAK': {
          const res = await this.disciplineService.awardStreak(
            {
              memberId: input.memberId!,
              milestoneKey: input.milestoneKey!,
              ruleCode: input.ruleCode!,
              notes: proposal.reason,
              reason,
            },
            actor,
            ctx,
            commitOpts,
          );
          ledgerIds = [res.id];
          auditId = res.changeEventId;
          break;
        }
      }
    } catch (error) {
      if (!this.supportsAtomicProposalClaim) {
        // Revert claim on domain failure so the user isn't stuck with a phantom CONFIRMED proposal
        await this.proposalRepo.updateProposalStatus(proposal.id, 'CONFIRMED', {
          status: 'PENDING',
          nextMutationId: crypto.randomUUID(),
          updatedAt: this.clock().toISOString(),
        });
      }
      throw error;
    }

    if (this.supportsAtomicProposalClaim) {
      const committed = await this.proposalRepo.findProposalById(proposal.id);
      const view = projectProposalView(committed ?? proposal);
      return verifiedSingleCommit
        ? {
            ...view,
            preview: { ...view.preview, items: verifiedSingleCommit },
            commitResults: verifiedSingleCommit,
          }
        : view;
    }

    const finalized = await this.proposalRepo.updateProposalStatus(proposal.id, 'CONFIRMED', {
      status: 'CONFIRMED',
      committedAuditId: auditId,
      committedLedgerIds: JSON.stringify(ledgerIds),
      nextMutationId: crypto.randomUUID(),
      updatedAt: this.clock().toISOString(),
    });

    const view = projectProposalView(finalized ?? claimed!);
    return verifiedSingleCommit
      ? {
          ...view,
          preview: { ...view.preview, items: verifiedSingleCommit },
          commitResults: verifiedSingleCommit,
        }
      : view;
  }

  async cancelProposal(
    proposalId: string,
    actor: SeatSessionUser | null,
  ): Promise<AssistantProposalView> {
    if (!actor) throw new UnauthorizedError('Sign in to cancel this proposal');
    const proposal = await this.proposalRepo.findProposalById(proposalId);
    if (!proposal) throw new NotFoundError('Proposal not found');
    if (proposal.actorId !== actor.id) {
      throw new ForbiddenError('Only the requesting user can cancel this proposal');
    }
    const updated = await this.proposalRepo.updateProposalStatus(proposal.id, 'PENDING', {
      status: 'CANCELLED',
      nextMutationId: crypto.randomUUID(),
      updatedAt: this.clock().toISOString(),
    });
    return projectProposalView(updated ?? proposal);
  }
}
