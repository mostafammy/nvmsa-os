import type { z } from 'zod';
import { PrepareMemberIngestionToolInputSchema } from '@shared/schemas';
import type { IngestAnalyzeResponse } from '@shared/types';
import type { ProposalPreparationService } from '../services/proposal-preparation.service';
import type { AssistantToolDefinition } from './tool-registry';

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

function redactEmails(text: string): string {
  return text.replace(EMAIL_PATTERN, '[email]');
}

function buildHandoffModelPayload(analysis: IngestAnalyzeResponse) {
  const needsDecisionItems = analysis.items
    .filter((item) => item.bucket === 'NEEDS_DECISION')
    .slice(0, 12)
    .map((item) => ({
      clientKey: item.clientKey,
      name: redactEmails(item.proposed.fullName) || null,
      orgUnitId: item.proposed.orgUnitId || null,
      missingFields: item.missingFields,
      hasEmailSuggestion: item.emailSuggestion !== null,
      reasons: item.reasons.map(redactEmails),
      candidateMatches: item.candidateMatches.slice(0, 5).map((match) => ({
        id: match.id,
        fullName: redactEmails(match.fullName),
        orgUnitId: match.orgUnitId,
      })),
    }));

  return {
    mode: 'handoff',
    source: analysis.source,
    summary: analysis.summary,
    needsDecisionItems,
    note:
      'No proposal was saved because this batch is bulk (>5 rows), has unresolved ambiguities/missing fields, or has no actionable changes. Explain any needsDecisionItems concisely in plain language (never invent missing emails or committees) and direct the user to press "Review & Resolve in Smart Ingest".',
  };
}

export function createPrepareMemberIngestionTool(
  proposalService: ProposalPreparationService,
): AssistantToolDefinition<never> {
  const def: AssistantToolDefinition<z.infer<typeof PrepareMemberIngestionToolInputSchema>> = {
    name: 'prepare_member_ingestion',
    category: 'ingestion',
    label: 'Prepared member ingestion',
    description:
      'Analyze pasted member details (natural language, CSV, or TSV) to add new members or enrich existing directory records. For clean small batches (<= 5 rows with zero ambiguities), creates a short-lived confirmation card. For bulk or ambiguous batches, emits a handoff card to Smart Ingest without saving any changes. NEVER commits directly — the user must press Confirm change in the UI.',
    statusMessage: 'Analyzing member details…',
    inputSchema: PrepareMemberIngestionToolInputSchema,
    summarize(_input, result) {
      const payload = result.modelPayload as {
        mode?: string;
        summary?: { total?: number; needsDecision?: number; createCount?: number; updateCount?: number };
      };
      if (payload.mode === 'handoff') {
        const total = payload.summary?.total ?? 0;
        const needsDecision = payload.summary?.needsDecision ?? 0;
        return needsDecision > 0
          ? `Handed off ${total} row${total === 1 ? '' : 's'} to Smart Ingest · ${needsDecision} need review`
          : `Handed off ${total} row${total === 1 ? '' : 's'} to Smart Ingest`;
      }
      const created = payload.summary?.createCount ?? 0;
      const updated = payload.summary?.updateCount ?? 0;
      return `Drafted member update (${created} new, ${updated} enriched) — awaiting confirmation`;
    },
    async execute(input, ctx) {
      const outcome = await proposalService.prepareMemberIngestion(input, ctx.actor);
      if (outcome.mode === 'handoff') {
        return {
          modelPayload: buildHandoffModelPayload(outcome.analysis),
          uiArtifacts: [{ type: 'ingestion_handoff', handoff: outcome.analysis }],
        };
      }

      const { proposal } = outcome;
      return {
        modelPayload: {
          mode: 'proposal',
          proposalId: proposal.id,
          status: proposal.status,
          expiresAt: proposal.expiresAt,
          summary: {
            source: proposal.preview.ingestionPreview?.source,
            total: proposal.preview.ingestionPreview?.total ?? 0,
            createCount: proposal.preview.ingestionPreview?.createCount ?? 0,
            updateCount: proposal.preview.ingestionPreview?.updateCount ?? 0,
          },
          note: 'A member ingestion review card has been shown to the user. Ask them to inspect it and press Confirm change. Never claim the directory is already updated.',
        },
        uiArtifacts: [{ type: 'proposal', proposal }],
      };
    },
  };

  return def as AssistantToolDefinition<never>;
}
