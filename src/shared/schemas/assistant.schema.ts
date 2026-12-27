import { z } from 'zod';
import {
  MAX_ATTACHED_CONTEXTS,
  SCORE_MODIFIERS,
  SCORING_PILLARS,
} from '../constants/scoring';
import {
  IngestAnalyzeResponseSchema,
  IngestionProposalPreviewSchema,
} from './ingestion.schema';
import { ScoreChangeOperationSchema } from './scoring.schema';

export const AssistantProposalOperationSchema = z.enum([
  'DIRECT_ENTRY',
  'REVERSE_ENTRY',
  'REPLACE_ENTRY',
  'APPROVE_EVENT',
  'REJECT_EVENT',
  'REVIEW_CLAIM',
  'AWARD_STREAK',
  'INGEST_MEMBERS',
]);

export const AssistantProposalStatusSchema = z.enum([
  'PENDING',
  'CONFIRMED',
  'CANCELLED',
  'EXPIRED',
  'SUPERSEDED',
]);

export const SearchMembersToolInputSchema = z.object({
  query: z.string().trim().min(1).max(80).optional(),
  orgUnitId: z.string().trim().toUpperCase().max(32).optional(),
  limit: z.number().int().min(1).max(10).default(8),
  queries: z
    .array(
      z.object({
        query: z.string().trim().min(1).max(80),
        orgUnitId: z.string().trim().toUpperCase().max(32).optional(),
      }),
    )
    .min(1)
    .max(30)
    .optional(),
});

export const GetScorecardToolInputSchema = z.object({
  memberId: z.string().trim().min(1).max(32).optional(),
  period: z.string().trim().min(2).max(32).optional(),
});

export const ListScoringRulesToolInputSchema = z.object({
  pillar: z.enum(SCORING_PILLARS).optional(),
  categoryQuery: z.string().trim().max(60).optional(),
  mode: z.enum(['summary', 'list']).optional(),
});

export const GetLeaderboardToolInputSchema = z.object({
  period: z.string().trim().min(2).max(32).optional(),
  orgUnitId: z.string().trim().toUpperCase().max(32).optional(),
  limit: z.number().int().min(1).max(20).default(10),
  offset: z.number().int().min(0).default(0),
});

export const GetPendingQueueToolInputSchema = z.object({
  period: z.string().trim().min(2).max(32).optional(),
});

export const SearchScoreAuditToolInputSchema = z.object({
  memberId: z.string().trim().min(1).max(32).optional(),
  period: z.string().trim().min(2).max(32).optional(),
  operation: ScoreChangeOperationSchema.optional(),
  from: z.string().trim().min(10).max(40).optional(),
  to: z.string().trim().min(10).max(40).optional(),
  cursor: z.string().trim().min(1).max(200).optional(),
  limit: z.number().int().min(1).max(15).default(10),
});

export const VerifyMemberIntegrityToolInputSchema = z.object({
  memberId: z.string().trim().min(1).max(32),
  period: z.string().trim().min(2).max(32).optional(),
});

export const GetScoreEntryToolInputSchema = z.object({
  ledgerId: z.string().trim().min(1).max(128),
});

export const PrepareScoreChangeToolInputSchema = z.object({
  operation: AssistantProposalOperationSchema,
  memberId: z.string().trim().min(1).max(32).optional(),
  memberIds: z.array(z.string().trim().min(1).max(32)).min(1).max(40).optional(),
  eventTitle: z.string().trim().min(2).max(140).optional(),
  targetEntityId: z.string().trim().min(1).max(128).optional(),
  ruleCode: z.string().trim().min(2).max(80).optional(),
  ruleId: z.string().trim().min(1).max(128).optional(),
  modifier: z.enum(SCORE_MODIFIERS).default('NONE'),
  decision: z.enum(['APPROVE', 'REJECT']).optional(),
  milestoneKey: z.string().trim().min(5).max(160).optional(),
  reason: z.string().trim().min(3).max(400),
  allowDuplicates: z.boolean().optional(),
});

export const PrepareMemberIngestionToolInputSchema = z.object({
  rawText: z.string().trim().min(1).max(250_000),
  mode: z.enum(['auto', 'single', 'bulk']).optional(),
  defaultOrgUnitId: z.string().trim().toUpperCase().min(2).max(32).optional(),
  reason: z.string().trim().min(3).max(400),
});

export const AssistantToolCategorySchema = z.enum([
  // NVMSA OS scoring & audit categories
  'members',
  'ingestion',
  'scorecard',
  'rules',
  'audit',
  'integrity',
  'leaderboard',
  'queue',
  'proposal',
  // Demo / external integration categories (preserved for reuse)
  'gmail',
  'google_calendar',
  'executor',
  'handoff',
  'general',
]);

export const AssistantToolCallRecordSchema = z.object({
  id: z.string(),
  category: AssistantToolCategorySchema,
  label: z.string(),
  summary: z.string().optional(),
  durationMs: z.number().int().nonnegative().optional(),
  status: z.enum(['running', 'done', 'error']),
});

export const AssistantCitationSchema = z.object({
  kind: z.enum(['audit', 'ledger', 'event', 'member']),
  id: z.string(),
  label: z.string(),
  href: z.string(),
});

export const ProposalMemberItemSchema = z.object({
  memberId: z.string(),
  memberName: z.string(),
  orgUnitId: z.string(),
  beforeTotalX100: z.number().int(),
  deltaPointsX100: z.number().int(),
  afterTotalX100: z.number().int(),
  status: z.enum(['PENDING', 'UPDATED', 'FAILED', 'SKIPPED_DUPLICATE']).optional(),
  ledgerId: z.string().optional(),
  error: z.string().optional(),
  duplicateOf: z
    .object({
      ledgerId: z.string(),
      occasionText: z.string(),
      pointsX100: z.number().int(),
      createdAt: z.string(),
    })
    .optional(),
});

export const ProposalPreviewSchema = z.object({
  title: z.string(),
  operation: AssistantProposalOperationSchema,
  memberId: z.string().nullable(),
  memberName: z.string().nullable(),
  ruleLabel: z.string().nullable(),
  pillar: z.enum(SCORING_PILLARS).optional(),
  eventTitle: z.string().nullable().optional(),
  items: z.array(ProposalMemberItemSchema).optional(),
  skippedDuplicatesCount: z.number().int().nonnegative().optional(),
  beforeTotalX100: z.number().int().nullable(),
  deltaPointsX100: z.number().int().nullable(),
  afterTotalX100: z.number().int().nullable(),
  reason: z.string(),
  warnings: z.array(z.string()),
  isPrivate: z.boolean(),
  ingestionPreview: IngestionProposalPreviewSchema.optional(),
});

export const AssistantProposalViewSchema = z.object({
  id: z.string(),
  status: AssistantProposalStatusSchema,
  preview: ProposalPreviewSchema,
  expiresAt: z.string(),
  committedAuditId: z.string().nullable(),
  committedLedgerIds: z.array(z.string()),
  commitResults: z.array(ProposalMemberItemSchema).optional(),
});

export const MemberDisambiguationCandidateSchema = z.object({
  memberId: z.string(),
  fullName: z.string(),
  orgUnitId: z.string(),
  membershipStatus: z.string().optional(),
});

export const MemberDisambiguationGroupSchema = z.object({
  query: z.string(),
  orgUnitHint: z.string().nullable(),
  candidates: z.array(MemberDisambiguationCandidateSchema).min(1).max(6),
});

export const MemberDisambiguationArtifactSchema = z.object({
  id: z.string(),
  groups: z.array(MemberDisambiguationGroupSchema).min(1).max(12),
});

export const AssistantUiArtifactSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('proposal'),
    proposal: AssistantProposalViewSchema,
  }),
  z.object({
    type: z.literal('disambiguation'),
    disambiguation: MemberDisambiguationArtifactSchema,
  }),
  z.object({
    type: z.literal('citation'),
    citation: AssistantCitationSchema,
  }),
  z.object({
    type: z.literal('tool_call'),
    toolCall: AssistantToolCallRecordSchema,
  }),
  z.object({
    type: z.literal('meta'),
    meta: z.object({
      durationMs: z.number().int().nonnegative(),
    }),
  }),
  z.object({
    type: z.literal('ingestion_handoff'),
    handoff: IngestAnalyzeResponseSchema,
  }),
]);

export { MAX_ATTACHED_CONTEXTS };

export const AssistantContextKindSchema = z.enum(['member', 'rule', 'unit']);

export const AssistantContextMatchFieldSchema = z.enum([
  'id',
  'email',
  'name',
  'alias',
  'code',
  'category',
  'pillar',
  'unit',
]);

export const AssistantContextItemMetaSchema = z.object({
  orgUnitId: z.string().trim().max(32).optional(),
  ruleCode: z.string().trim().max(80).optional(),
  pillar: z.enum(SCORING_PILLARS).optional(),
  pointsX100: z.number().int().optional(),
  rank: z.number().int().positive().optional(),
  membershipStatus: z.string().trim().max(32).optional(),
});

export const AssistantContextItemSchema = z.object({
  kind: AssistantContextKindSchema,
  id: z.string().trim().min(1).max(128),
  label: z.string().trim().min(1).max(160),
  subtitle: z.string().trim().max(200).optional(),
  badge: z.string().trim().max(40).optional(),
  meta: AssistantContextItemMetaSchema.optional(),
});

export const AssistantContextSearchHitSchema = z.object({
  item: AssistantContextItemSchema,
  score: z.number().min(0).max(1),
  matchedField: AssistantContextMatchFieldSchema,
});

const parseContextKindsQuery = (raw: unknown): unknown => {
  if (raw === undefined || raw === null) {
    return undefined;
  }

  const tokens = (Array.isArray(raw) ? raw : [raw])
    .flatMap((entry) => (typeof entry === 'string' ? entry.split(',') : [entry]))
    .map((entry) => (typeof entry === 'string' ? entry.trim() : entry))
    .filter((entry) => entry !== '');

  if (tokens.length === 0) {
    return undefined;
  }

  return Array.from(new Set(tokens));
};

export const AssistantContextSearchQuerySchema = z.object({
  q: z.string().trim().max(80).default(''),
  kinds: z.preprocess(parseContextKindsQuery, z.array(AssistantContextKindSchema).optional()),
  limit: z.coerce.number().int().min(1).max(20).default(12),
  offset: z.coerce.number().int().min(0).max(500).default(0),
});

export const AssistantContextSearchResponseSchema = z.object({
  query: z.string(),
  items: z.array(AssistantContextSearchHitSchema),
  countsByKind: z.object({
    member: z.number().int().nonnegative(),
    rule: z.number().int().nonnegative(),
    unit: z.number().int().nonnegative(),
  }),
  hasMore: z.boolean().optional(),
});

export const AssistantUiContextSchema = z.object({
  activeRoute: z.string().trim().max(120).optional(),
  viewingMemberId: z.string().trim().max(32).optional(),
  attachedContexts: z.array(AssistantContextItemSchema).max(MAX_ATTACHED_CONTEXTS).optional(),
});

export const AssistantChatInputSchema = z.object({
  threadId: z.string().trim().min(1).max(128).optional(),
  message: z.string().trim().min(1).max(2000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(4000),
      }),
    )
    .max(20)
    .default([]),
  uiContext: AssistantUiContextSchema.optional(),
});

export const ConfirmProposalInputSchema = z
  .object({
    reason: z.string().trim().max(280).optional(),
  })
  .optional();

export const AppendProposalMembersInputSchema = z.object({
  addMemberIds: z.array(z.string().trim().min(1).max(32)).min(1).max(30),
});

export const AssistantStreamEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('thread'), threadId: z.string() }),
  z.object({ type: z.literal('status'), message: z.string() }),
  z.object({ type: z.literal('text_delta'), delta: z.string() }),
  z.object({ type: z.literal('artifact'), artifact: AssistantUiArtifactSchema }),
  z.object({ type: z.literal('done'), threadId: z.string() }),
  z.object({ type: z.literal('error'), code: z.string(), message: z.string() }),
]);
