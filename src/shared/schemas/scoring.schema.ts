import { z } from 'zod';
import {
  LEDGER_ENTRY_TYPES,
  MAX_BATCH_ATTENDEES,
  MAX_PROOF_URL_LENGTH,
  MEMBERSHIP_STATUSES,
  PARTICIPATION_LEVELS,
  REVIEW_STATUSES,
  SCORE_MODIFIERS,
  SCORING_AGGREGATION_MODES,
  SCORING_PILLARS,
} from '../constants/scoring';
import { isSafeProofUrl } from '../domain/scoring/value-objects';
import { MemberRoleTierSchema } from './auth.schema';
import { IsoDateSchema } from './calendar.schema';

export const ScoringPillarSchema = z.enum(SCORING_PILLARS);
export const ParticipationLevelSchema = z.enum(PARTICIPATION_LEVELS);
export const ReviewStatusSchema = z.enum(REVIEW_STATUSES);
export const LedgerEntryTypeSchema = z.enum(LEDGER_ENTRY_TYPES);
export const ScoreModifierSchema = z.enum(SCORE_MODIFIERS);
export const MembershipStatusSchema = z.enum(MEMBERSHIP_STATUSES);
export const ScoringAggregationModeSchema = z.enum(SCORING_AGGREGATION_MODES);

export const ProofUrlSchema = z
  .string()
  .trim()
  .min(1, 'Proof URL is required')
  .max(MAX_PROOF_URL_LENGTH)
  .refine(isSafeProofUrl, 'Proof URL must be a valid public https:// link');

export const ScoringRuleViewSchema = z.object({
  id: z.string().min(1),
  ruleCode: z.string().min(1),
  pillar: ScoringPillarSchema,
  category: z.string().min(1),
  level: ParticipationLevelSchema,
  roleName: z.string().min(1),
  levelMultiplierX100: z.number().int(),
  roleMultiplierX100: z.number().int(),
  baseUnitPointsX100: z.number().int(),
  isFlatPoints: z.boolean(),
  flatPointsX100: z.number().int().nullable(),
  isPrivateDefault: z.boolean(),
  isActive: z.boolean(),
});

export const ScoringMemberViewSchema = z.object({
  id: z.string().min(1).max(32),
  fullName: z.string().min(1).max(160),
  email: z.string().email(),
  orgUnitId: z.string().min(1).max(32),
  membershipStatus: MembershipStatusSchema,
  roleTier: MemberRoleTierSchema.optional(),
  scoringEligible: z.boolean(),
  isActive: z.boolean(),
  searchAliases: z.array(z.string().trim().min(1).max(160)).max(12).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ImportMemberRowSchema = z.object({
  id: z
    .string()
    .trim()
    .min(2)
    .max(32)
    .regex(/^[A-Z0-9_-]+$/i, 'Member ID must be alphanumeric with _ or -'),
  fullName: z.string().trim().min(2).max(160),
  email: z.string().trim().toLowerCase().email('Must be a valid email'),
  orgUnitId: z.string().trim().toUpperCase().min(2).max(32),
  membershipStatus: MembershipStatusSchema,
  scoringEligible: z.boolean().optional(),
  isActive: z.boolean().optional(),
  searchAliases: z.array(z.string().trim().min(1).max(160)).max(12).optional(),
});

export const ImportMembersInputSchema = z.object({
  members: z.array(ImportMemberRowSchema).min(1).max(500),
  dryRun: z.boolean().default(false),
  reason: z.string().trim().max(280).optional(),
});

export const UpdateScoringMemberInputSchema = z
  .object({
    fullName: z.string().trim().min(2).max(160).optional(),
    email: z.string().trim().toLowerCase().email().optional(),
    orgUnitId: z.string().trim().toUpperCase().min(2).max(32).optional(),
    membershipStatus: MembershipStatusSchema.optional(),
    roleTier: MemberRoleTierSchema.optional(),
    scoringEligible: z.boolean().optional(),
    isActive: z.boolean().optional(),
    searchAliases: z.array(z.string().trim().min(1).max(160)).max(12).optional(),
    reason: z.string().trim().max(280).optional(),
  })
  .refine(
    (data) =>
      data.fullName !== undefined ||
      data.email !== undefined ||
      data.orgUnitId !== undefined ||
      data.membershipStatus !== undefined ||
      data.roleTier !== undefined ||
      data.scoringEligible !== undefined ||
      data.isActive !== undefined ||
      data.searchAliases !== undefined,
    { message: 'Provide at least one member field to update' },
  );

export const BatchEntryInputSchema = z.object({
  memberId: z.string().trim().min(1).max(32),
  ruleId: z.string().trim().min(1).max(128),
  modifier: ScoreModifierSchema.default('NONE'),
  notes: z.string().trim().max(400).optional(),
});

export const SubmitEventBatchInputSchema = z.object({
  title: z.string().trim().min(3).max(140),
  orgUnitId: z.string().trim().toUpperCase().min(2).max(32),
  eventDate: IsoDateSchema,
  category: z.string().trim().min(2).max(80),
  level: ParticipationLevelSchema,
  hasPhysicalPair: z.boolean().default(false),
  proofUrl: ProofUrlSchema,
  entries: z.array(BatchEntryInputSchema).min(1).max(MAX_BATCH_ATTENDEES),
  reason: z.string().trim().max(280).optional(),
});

export const EventOverrideActionSchema = z.enum([
  'APPROVE',
  'REJECT',
  'LATE_MINUTES_PENALTY',
]);

export const EventLedgerOverrideInputSchema = z.object({
  ledgerId: z.string().min(1),
  action: EventOverrideActionSchema,
  ruleId: z.string().min(1).optional(),
  modifier: ScoreModifierSchema.optional(),
  notes: z.string().trim().max(400).optional(),
});

export const ApproveEventBatchInputSchema = z.object({
  expectedVersion: z.number().int().min(1),
  overrides: z.array(EventLedgerOverrideInputSchema).max(MAX_BATCH_ATTENDEES).default([]),
  reason: z.string().trim().max(280).optional(),
});

export const RejectEventBatchInputSchema = z.object({
  expectedVersion: z.number().int().min(1),
  rejectionReason: z.string().trim().min(3).max(400),
  reason: z.string().trim().max(280).optional(),
});

export const SubmitClaimInputSchema = z.object({
  ruleId: z.string().trim().min(1).max(128),
  modifier: ScoreModifierSchema.default('NONE'),
  proofUrl: ProofUrlSchema,
  notes: z.string().trim().max(500).optional(),
  activityDate: IsoDateSchema.optional(),
});

export const ReviewClaimInputSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  modifier: ScoreModifierSchema.optional(),
  notes: z.string().trim().max(400).optional(),
  reason: z.string().trim().max(280).optional(),
});

export const DirectLedgerEntryInputSchema = z.object({
  memberId: z.string().trim().min(1).max(32),
  ruleId: z.string().trim().min(1).max(128),
  modifier: ScoreModifierSchema.default('NONE'),
  eventTitle: z.string().trim().max(160).optional(),
  notes: z.string().trim().max(500).optional(),
  proofUrl: ProofUrlSchema.optional(),
  reason: z.string().trim().max(280).optional(),
  allowDuplicateOverride: z.boolean().optional(),
});

export const ReverseLedgerEntryInputSchema = z.object({
  reversalReason: z.string().trim().min(3).max(400),
  reason: z.string().trim().max(280).optional(),
});

export const AwardStreakInputSchema = z.object({
  memberId: z.string().trim().min(1).max(32),
  milestoneKey: z.string().trim().min(5).max(160),
  ruleCode: z.string().trim().min(3).max(80),
  notes: z.string().trim().max(400).optional(),
  reason: z.string().trim().max(280).optional(),
});

export const ScoringPeriodQuerySchema = z.object({
  period: z.string().trim().min(2).max(32).optional(),
});

export const MemberSearchQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  orgUnitId: z.string().trim().toUpperCase().max(32).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const LeaderboardQuerySchema = z.object({
  period: z.string().trim().min(2).max(32).optional(),
  orgUnitId: z.string().trim().toUpperCase().max(32).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export const ExportCsvQuerySchema = z.object({
  type: z.enum(['leaderboard', 'ledger']),
  period: z.string().trim().min(2).max(32).optional(),
});

export const ScoringExportScopeSchema = z.enum(['standard', 'full']);
export const ScoringExportFormatSchema = z.enum(['xlsx', 'csv', 'json']);
export const ScoringExportTableSchema = z.enum(['leaderboard', 'members', 'ledger']);

export const ScoringExportQuerySchema = z.object({
  scope: ScoringExportScopeSchema.optional(),
  format: ScoringExportFormatSchema.optional(),
  table: ScoringExportTableSchema.optional(),
  period: z.string().trim().min(2).max(32).optional(),
  orgUnitId: z.string().trim().toUpperCase().min(2).max(32).optional(),
  // Legacy backwards-compatible param:
  type: z.enum(['leaderboard', 'ledger']).optional(),
});

export const ScoringExportPeriodsResponseSchema = z.object({
  activePeriod: z.string(),
  periods: z.array(z.string()),
});

export const PublicLedgerEntryViewSchema = z.object({
  id: z.string(),
  eventId: z.string().nullable(),
  eventTitle: z.string().nullable(),
  memberId: z.string(),
  ruleId: z.string(),
  ruleCode: z.string(),
  category: z.string(),
  roleName: z.string(),
  level: ParticipationLevelSchema,
  pillar: ScoringPillarSchema,
  entryType: LedgerEntryTypeSchema,
  modifier: ScoreModifierSchema,
  computedPointsX100: z.number().int(),
  status: ReviewStatusSchema,
  isPrivate: z.boolean(),
  proofUrl: z.string().nullable(),
  notes: z.string().nullable(),
  reversedEntryId: z.string().nullable(),
  createdAt: z.string(),
});

export const PillarTotalsViewSchema = z.object({
  repPointsX100: z.number().int(),
  mgrPointsX100: z.number().int(),
  corePointsX100: z.number().int(),
  discPointsX100: z.number().int(),
  behavPointsX100: z.number().int(),
  rawTotalX100: z.number().int(),
  weightedTotalX100: z.number().int(),
  publicTotalX100: z.number().int(),
  approvedEntryCount: z.number().int(),
});

export const MemberScorecardResponseSchema = z.object({
  period: z.string(),
  aggregationMode: ScoringAggregationModeSchema,
  linked: z.boolean(),
  member: ScoringMemberViewSchema.nullable(),
  totals: PillarTotalsViewSchema,
  activeTotalX100: z.number().int(),
  rank: z.number().int().nullable(),
  eligibleCount: z.number().int(),
  history: z.array(PublicLedgerEntryViewSchema),
});

export const LeaderboardEntryViewSchema = z.object({
  rank: z.number().int(),
  memberId: z.string(),
  fullName: z.string(),
  orgUnitId: z.string(),
  repPointsX100: z.number().int(),
  mgrPointsX100: z.number().int(),
  corePointsX100: z.number().int(),
  publicTotalX100: z.number().int(),
  activeTotalX100: z.number().int(),
  approvedEntryCount: z.number().int(),
});

export const LeaderboardResponseSchema = z.object({
  period: z.string(),
  aggregationMode: ScoringAggregationModeSchema,
  entries: z.array(LeaderboardEntryViewSchema),
  totalEligible: z.number().int(),
});

export const PublicProfileLedgerEntryViewSchema = z.object({
  id: z.string(),
  eventId: z.string().nullable(),
  eventTitle: z.string().nullable(),
  memberId: z.string(),
  ruleCode: z.string(),
  category: z.string(),
  roleName: z.string(),
  level: ParticipationLevelSchema,
  pillar: ScoringPillarSchema,
  entryType: LedgerEntryTypeSchema,
  computedPointsX100: z.number().int(),
  createdAt: z.string(),
});

export const PublicMemberProfileTotalsViewSchema = z.object({
  repPointsX100: z.number().int(),
  mgrPointsX100: z.number().int(),
  corePointsX100: z.number().int(),
  publicTotalX100: z.number().int(),
  approvedEntryCount: z.number().int(),
});

export const PublicMemberProfileResponseSchema = z.object({
  period: z.string(),
  aggregationMode: ScoringAggregationModeSchema,
  member: z.object({
    id: z.string(),
    fullName: z.string(),
    orgUnitId: z.string(),
    membershipStatus: MembershipStatusSchema,
    scoringEligible: z.boolean(),
  }),
  totals: PublicMemberProfileTotalsViewSchema,
  activeTotalX100: z.number().int(),
  rank: z.number().int().nullable(),
  eligibleCount: z.number().int(),
  history: z.array(PublicProfileLedgerEntryViewSchema),
});

export const ScoringEventSummaryViewSchema = z.object({
  id: z.string(),
  title: z.string(),
  orgUnitId: z.string(),
  eventDate: z.string(),
  scoringPeriod: z.string(),
  category: z.string(),
  level: ParticipationLevelSchema,
  hasPhysicalPair: z.boolean(),
  proofUrl: z.string(),
  submittedBySeat: z.string(),
  status: ReviewStatusSchema,
  rejectionReason: z.string().nullable(),
  version: z.number().int(),
  entryCount: z.number().int(),
  totalPendingPointsX100: z.number().int(),
  createdAt: z.string(),
});

export const PendingEventGroupViewSchema = ScoringEventSummaryViewSchema.extend({
  entries: z.array(
    PublicLedgerEntryViewSchema.extend({
      memberName: z.string(),
      memberOrgUnitId: z.string(),
    }),
  ),
});

export const PendingClaimViewSchema = PublicLedgerEntryViewSchema.extend({
  memberName: z.string(),
  memberOrgUnitId: z.string(),
});

export const StreakAlertViewSchema = z.object({
  memberId: z.string(),
  memberName: z.string(),
  orgUnitId: z.string(),
  detectorType: z.enum(['PARTICIPATION_STREAK', 'DEADLINE_STREAK']),
  milestoneKey: z.string(),
  suggestedRuleCode: z.string(),
  currentCount: z.number().int(),
  pointsX100: z.number().int(),
  evidenceLedgerIds: z.array(z.string()),
});

export const SecGenQueueResponseSchema = z.object({
  period: z.string(),
  pendingEvents: z.array(PendingEventGroupViewSchema),
  pendingClaims: z.array(PendingClaimViewSchema),
  streakAlerts: z.array(StreakAlertViewSchema),
});

export const ImportMembersResultSchema = z.object({
  dryRun: z.boolean(),
  totalReceived: z.number().int(),
  toCreate: z.number().int(),
  toUpdate: z.number().int(),
  errors: z.array(
    z.object({
      index: z.number().int(),
      memberId: z.string(),
      message: z.string(),
    }),
  ),
});

export const ReconcileSummariesResultSchema = z.object({
  period: z.string(),
  membersChecked: z.number().int(),
  membersRepaired: z.number().int(),
});

export const ScoreChangeOperationSchema = z.enum([
  'APPROVE_BATCH_ENTRY',
  'LATE_MINUTES_PENALTY',
  'APPROVE_CLAIM',
  'DIRECT_ENTRY',
  'STREAK_AWARD',
  'REVERSE_ENTRY',
  'REPLACE_ENTRY',
]);

export const ScoreChangeSourceSchema = z.enum(['ui', 'assistant', 'api']);

export const ReplaceLedgerEntryInputSchema = z.object({
  newRuleId: z.string().trim().min(1).max(128),
  newModifier: ScoreModifierSchema.default('NONE'),
  replacementReason: z.string().trim().min(3).max(400),
  notes: z.string().trim().max(400).optional(),
  reason: z.string().trim().max(280).optional(),
});

export const ScoreAuditQuerySchema = z.object({
  memberId: z.string().trim().min(1).max(32).optional(),
  period: z.string().trim().min(2).max(32).optional(),
  actorId: z.string().trim().min(1).max(128).optional(),
  operation: ScoreChangeOperationSchema.optional(),
  from: z.string().trim().min(10).max(40).optional(),
  to: z.string().trim().min(10).max(40).optional(),
  cursor: z.string().trim().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export const ScoreChangeEventViewSchema = z.object({
  id: z.string(),
  memberId: z.string(),
  memberName: z.string(),
  scoringPeriod: z.string(),
  eventId: z.string().nullable(),
  ledgerIds: z.array(z.string()),
  operation: ScoreChangeOperationSchema,
  pillar: ScoringPillarSchema,
  isPrivate: z.boolean(),
  beforeTotalX100: z.number().int(),
  deltaPointsX100: z.number().int(),
  afterTotalX100: z.number().int(),
  reason: z.string().nullable(),
  source: ScoreChangeSourceSchema,
  actorId: z.string().nullable(),
  actorSeat: z.string(),
  actorRole: z.string(),
  requestId: z.string(),
  proposalId: z.string().nullable(),
  createdAt: z.string(),
});

export const ScoreAuditResponseSchema = z.object({
  events: z.array(ScoreChangeEventViewSchema),
  nextCursor: z.string().nullable(),
});

export const MemberScoreIntegrityReportSchema = z.object({
  memberId: z.string(),
  memberName: z.string(),
  period: z.string(),
  isHealthy: z.boolean(),
  ledgerApprovedCount: z.number().int(),
  ledgerRawTotalX100: z.number().int(),
  summaryRawTotalX100: z.number().int(),
  summaryApprovedCount: z.number().int(),
  changeEventsCount: z.number().int(),
  changeEventsDeltaSumX100: z.number().int(),
  summaryDriftX100: z.number().int(),
  auditDriftX100: z.number().int(),
  unloggedApprovedLedgerIds: z.array(z.string()),
  brokenBalanceChainEventIds: z.array(z.string()),
  issues: z.array(z.string()),
});
