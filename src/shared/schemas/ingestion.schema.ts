import { z } from 'zod';
import { MEMBERSHIP_STATUSES } from '../constants/scoring';
import { validateAndSuggestEmail } from '../domain/scoring/member-value-objects';

export const INGEST_SOURCE_TYPES = [
  'xlsx',
  'csv',
  'tsv',
  'unstructured_text',
  'alias_audit',
] as const;

export const INGEST_TRIAGE_BUCKETS = [
  'NEEDS_DECISION',
  'CREATE_NEW',
  'ENRICH_EXISTING',
  'NO_CHANGE',
] as const;

export const INGEST_ACTIONS = ['CREATE', 'UPDATE', 'SKIP'] as const;
export const INGEST_MISSING_FIELDS = ['email', 'orgUnitId', 'fullName'] as const;

export const IngestSourceTypeSchema = z.enum(INGEST_SOURCE_TYPES);
export const IngestTriageBucketSchema = z.enum(INGEST_TRIAGE_BUCKETS);
export const IngestActionSchema = z.enum(INGEST_ACTIONS);
export const IngestMissingFieldSchema = z.enum(INGEST_MISSING_FIELDS);

export const IngestFieldDiffSchema = z.object({
  field: z.string(),
  before: z.string().nullable(),
  after: z.string().nullable(),
});

export const IngestMemberSnapshotSchema = z.object({
  id: z.string().min(1),
  fullName: z.string().min(1),
  email: z.string(),
  orgUnitId: z.string().min(1),
  membershipStatus: z.enum(MEMBERSHIP_STATUSES),
  scoringEligible: z.boolean(),
  isActive: z.boolean(),
  searchAliases: z.array(z.string()).max(12),
  updatedAt: z.string(),
});

export const IngestProposedMemberSchema = z.object({
  id: z.string().nullable(),
  fullName: z.string(),
  email: z.string(),
  orgUnitId: z.string(),
  membershipStatus: z.enum(MEMBERSHIP_STATUSES),
  scoringEligible: z.boolean(),
  searchAliases: z.array(z.string()).max(12),
});

export const IngestCandidateItemSchema = z.object({
  clientKey: z.string().min(1),
  bucket: IngestTriageBucketSchema,
  defaultAction: IngestActionSchema,
  reasons: z.array(z.string()),
  proposed: IngestProposedMemberSchema,
  matchedMember: IngestMemberSnapshotSchema.nullable(),
  candidateMatches: z.array(IngestMemberSnapshotSchema),
  fieldDiffs: z.array(IngestFieldDiffSchema),
  suggestedNewAliases: z.array(z.string()),
  emailSuggestion: z.string().nullable(),
  missingFields: z.array(IngestMissingFieldSchema),
  rawSnippet: z.string(),
});

export const IngestAnalyzeSummarySchema = z.object({
  total: z.number().int().nonnegative(),
  needsDecision: z.number().int().nonnegative(),
  createNew: z.number().int().nonnegative(),
  enrichExisting: z.number().int().nonnegative(),
  noChange: z.number().int().nonnegative(),
});

export const IngestAnalyzeResponseSchema = z.object({
  source: IngestSourceTypeSchema,
  aiUsed: z.boolean(),
  aiFallbackReason: z.string().nullable(),
  summary: IngestAnalyzeSummarySchema,
  items: z.array(IngestCandidateItemSchema),
});

export const IngestAnalyzeJsonInputSchema = z.object({
  rawText: z.string().trim().min(1).max(250_000),
  mode: z.enum(['auto', 'single', 'bulk']).default('auto'),
  defaultOrgUnitId: z.string().trim().toUpperCase().min(2).max(32).optional(),
});

export const IngestCommitDecisionSchema = z
  .object({
    clientKey: z.string().trim().min(1).max(128),
    action: IngestActionSchema,
    targetMemberId: z.string().trim().min(1).max(32).optional(),
    id: z
      .string()
      .trim()
      .min(2)
      .max(32)
      .regex(/^[A-Z0-9_-]+$/i, 'Member ID must be alphanumeric with _ or -')
      .optional(),
    fullName: z.string().trim().max(160).default(''),
    email: z.string().trim().toLowerCase().max(254).default(''),
    orgUnitId: z.string().trim().toUpperCase().max(32).default(''),
    membershipStatus: z.enum(MEMBERSHIP_STATUSES).default('ACTIVE'),
    scoringEligible: z.boolean().optional(),
    searchAliases: z.array(z.string().trim().min(1).max(160)).max(12).default([]),
  })
  .superRefine((decision, ctx) => {
    if (decision.action === 'SKIP') return;

    if (decision.fullName.length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['fullName'],
        message: 'Full name must be at least 2 characters',
      });
    }

    if (!validateAndSuggestEmail(decision.email).valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['email'],
        message: 'Must be a valid email address',
      });
    }

    if (decision.orgUnitId.length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['orgUnitId'],
        message: 'Committee / org unit is required',
      });
    }
  });

export const IngestCommitInputSchema = z.object({
  source: IngestSourceTypeSchema,
  decisions: z.array(IngestCommitDecisionSchema).min(1).max(200),
  reason: z.string().trim().max(280).optional(),
});

export const IngestCommitErrorSchema = z.object({
  clientKey: z.string(),
  memberId: z.string().nullable(),
  message: z.string(),
});

export const IngestCommitResultSchema = z.object({
  created: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  createdIds: z.array(z.string()),
  updatedIds: z.array(z.string()),
  errors: z.array(IngestCommitErrorSchema),
  replayed: z.boolean().optional(),
});

export const IngestionProposalPreviewItemSchema = z.object({
  action: z.enum(['CREATE', 'UPDATE']),
  id: z.string().min(1),
  fullName: z.string().min(1),
  email: z.string().email(),
  orgUnitId: z.string().min(1),
  membershipStatus: z.enum(MEMBERSHIP_STATUSES),
  newAliases: z.array(z.string()),
});

export const IngestionProposalPreviewSchema = z.object({
  source: IngestSourceTypeSchema,
  total: z.number().int().nonnegative(),
  createCount: z.number().int().nonnegative(),
  updateCount: z.number().int().nonnegative(),
  items: z.array(IngestionProposalPreviewItemSchema),
});
