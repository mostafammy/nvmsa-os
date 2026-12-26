import type { z } from 'zod';
import { formatPoints } from '@shared/domain/scoring';
import { PrepareScoreChangeToolInputSchema } from '@shared/schemas';
import type { AssistantToolDefinition } from './tool-registry';
import {
  DuplicateScoreProposalError,
  type ProposalPreparationService,
} from '../services/proposal-preparation.service';

export function createPrepareScoreChangeTool(
  proposalService: ProposalPreparationService,
): AssistantToolDefinition<never> {
  const def: AssistantToolDefinition<z.infer<typeof PrepareScoreChangeToolInputSchema>> = {
    name: 'prepare_score_change',
    category: 'proposal',
    label: 'Prepared review card',
    description:
      'Prepare a short-lived review card proposing a rule-based score entry, reversal, replacement, event approval/rejection, claim review, or streak award. For multiple members attending an event, pass `operation: "DIRECT_ENTRY"`, `memberIds: [...]`, `eventTitle`, and `ruleCode` in ONE batch call. Automatically detects and skips duplicate awards for the same occasion (never pass `allowDuplicates: true` unless the officer explicitly confirms it is a separate event). NEVER commits directly — the user must press Confirm change in the UI.',
    statusMessage: 'Preparing review card…',
    inputSchema: PrepareScoreChangeToolInputSchema,
    summarize(input, result) {
      const payload = result.modelPayload as {
        status?: string;
        skippedDuplicatesCount?: number;
        skippedDuplicates?: unknown[];
      };
      if (payload.status === 'DUPLICATE_BLOCKED') {
        const blocked = payload.skippedDuplicates?.length ?? 0;
        return `Blocked duplicate award · ${blocked} already credited`;
      }
      const count = input.memberIds?.length ?? (input.memberId ? 1 : 0);
      const skipped = payload.skippedDuplicatesCount ?? 0;
      const opLabel = input.operation.replace(/_/g, ' ').toLowerCase();
      if (skipped > 0) {
        const net = Math.max(0, count - skipped);
        return `Drafted ${opLabel} for ${net} member${net === 1 ? '' : 's'} (${skipped} duplicate${skipped === 1 ? '' : 's'} skipped)`;
      }
      return count > 1
        ? `Drafted ${opLabel} for ${count} members — awaiting confirmation`
        : `Drafted ${opLabel} proposal — awaiting confirmation`;
    },
    async execute(input, ctx) {
      try {
        const proposal = await proposalService.prepareScoreChange(input, ctx.actor);
        const skippedDuplicates = (proposal.preview.items ?? [])
          .filter((item) => item.status === 'SKIPPED_DUPLICATE')
          .map((item) => ({
            memberId: item.memberId,
            memberName: item.memberName,
            existingOccasion: item.duplicateOf?.occasionText ?? 'Existing credit',
            existingPoints: formatPoints(item.duplicateOf?.pointsX100 ?? 0),
          }));
        return {
          modelPayload: {
            proposalId: proposal.id,
            status: proposal.status,
            expiresAt: proposal.expiresAt,
            ...(skippedDuplicates.length > 0
              ? {
                  skippedDuplicatesCount: skippedDuplicates.length,
                  skippedDuplicates,
                }
              : {}),
            note:
              skippedDuplicates.length > 0
                ? 'A review card has been shown for the net-new members only. Clearly tell the user which members were skipped as duplicates. Ask them to inspect and press Confirm change.'
                : 'A review card has been shown to the user. Ask them to inspect it and press Confirm change. Never claim the change is already committed.',
          },
          uiArtifacts: [{ type: 'proposal', proposal }],
        };
      } catch (err) {
        if (err instanceof DuplicateScoreProposalError) {
          return {
            modelPayload: {
              status: 'DUPLICATE_BLOCKED',
              message: err.message,
              skippedDuplicates: err.skippedDuplicates.map((item) => ({
                memberId: item.memberId,
                memberName: item.memberName,
                existingOccasion: item.duplicateOf?.occasionText ?? 'Existing credit',
                existingPoints: formatPoints(item.duplicateOf?.pointsX100 ?? 0),
                creditedAt: item.duplicateOf?.createdAt ?? null,
              })),
              note: 'No review card was created because all selected members already received points for this occasion. Inform the user clearly with the existing entry details.',
            },
            uiArtifacts: [],
          };
        }
        throw err;
      }
    },
  };

  return def as AssistantToolDefinition<never>;
}
