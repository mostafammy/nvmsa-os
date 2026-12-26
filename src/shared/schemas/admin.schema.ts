import { z } from 'zod';
import { SCORING_AGGREGATION_MODES } from '../constants/scoring';
import { SeatCapabilitiesSchema, VisibleSeatTierSchema } from './auth.schema';

export const ConfigurableCapabilitiesSchema = SeatCapabilitiesSchema.omit({
  canSeeSuperAdmin: true,
});

export const NullableConfigurableCapabilitiesSchema = z.object({
  canBookSlots: z.boolean().nullable().optional(),
  canBookAnyUnit: z.boolean().nullable().optional(),
  canMutateAnySlot: z.boolean().nullable().optional(),
  canBackfillPastDates: z.boolean().nullable().optional(),
  canManageSeats: z.boolean().nullable().optional(),
  canManageOrgUnits: z.boolean().nullable().optional(),
  canManageConfig: z.boolean().nullable().optional(),
  canSubmitScoringBatch: z.boolean().nullable().optional(),
  canApproveScores: z.boolean().nullable().optional(),
  canLogPrivateScores: z.boolean().nullable().optional(),
  canManageScoringRegistry: z.boolean().nullable().optional(),
});

export const LcConfigPublicSchema = z.object({
  officerBookingEnabled: z.boolean(),
  pnsddFollowsOfficerFreeze: z.boolean(),
  bookingFreezeNotice: z.string().nullable(),
  maxAdvanceBookingDays: z.number().int().min(1).max(365).nullable(),
  relocationsEnabled: z.boolean(),
  scoringAggregationMode: z.enum(SCORING_AGGREGATION_MODES),
  activeScoringPeriod: z.string().min(1).max(32),
  scoringSubmissionsEnabled: z.boolean(),
});

export const LcConfigSchema = LcConfigPublicSchema.extend({
  id: z.string().min(1),
  updatedAt: z.string(),
});

export const UpdateLcConfigInputSchema = z
  .object({
    officerBookingEnabled: z.boolean().optional(),
    pnsddFollowsOfficerFreeze: z.boolean().optional(),
    bookingFreezeNotice: z.string().trim().max(280).nullable().optional(),
    maxAdvanceBookingDays: z.number().int().min(1).max(365).nullable().optional(),
    relocationsEnabled: z.boolean().optional(),
    scoringAggregationMode: z.enum(SCORING_AGGREGATION_MODES).optional(),
    activeScoringPeriod: z.string().trim().min(2).max(32).optional(),
    scoringSubmissionsEnabled: z.boolean().optional(),
    clearBookingOverrides: z.boolean().optional(),
    reason: z.string().trim().max(280).optional(),
  })
  .refine(
    (data) =>
      data.officerBookingEnabled !== undefined ||
      data.pnsddFollowsOfficerFreeze !== undefined ||
      data.bookingFreezeNotice !== undefined ||
      data.maxAdvanceBookingDays !== undefined ||
      data.relocationsEnabled !== undefined ||
      data.scoringAggregationMode !== undefined ||
      data.activeScoringPeriod !== undefined ||
      data.scoringSubmissionsEnabled !== undefined,
    {
      message: 'Provide at least one LC configuration field to update',
    },
  );

export const TierPolicyViewSchema = ConfigurableCapabilitiesSchema.extend({
  tier: VisibleSeatTierSchema,
  updatedAt: z.string(),
});

export const UpdateTierPolicyInputSchema = ConfigurableCapabilitiesSchema.partial()
  .extend({
    reason: z.string().trim().max(280).optional(),
  })
  .refine(
    (data) =>
      data.canBookSlots !== undefined ||
      data.canBookAnyUnit !== undefined ||
      data.canMutateAnySlot !== undefined ||
      data.canBackfillPastDates !== undefined ||
      data.canManageSeats !== undefined ||
      data.canManageOrgUnits !== undefined ||
      data.canManageConfig !== undefined ||
      data.canSubmitScoringBatch !== undefined ||
      data.canApproveScores !== undefined ||
      data.canLogPrivateScores !== undefined ||
      data.canManageScoringRegistry !== undefined,
    {
      message: 'Provide at least one capability flag to update',
    },
  );

export const SeatOverrideViewSchema = z.object({
  seatCode: z.string().min(1),
  tier: VisibleSeatTierSchema,
  overrides: NullableConfigurableCapabilitiesSchema,
  effectiveCapabilities: SeatCapabilitiesSchema,
  updatedAt: z.string().nullable(),
});

export const UpdateSeatOverrideInputSchema = NullableConfigurableCapabilitiesSchema.extend({
  reason: z.string().trim().max(280).optional(),
}).refine(
  (data) =>
    data.canBookSlots !== undefined ||
    data.canBookAnyUnit !== undefined ||
    data.canMutateAnySlot !== undefined ||
    data.canBackfillPastDates !== undefined ||
    data.canManageSeats !== undefined ||
    data.canManageOrgUnits !== undefined ||
    data.canManageConfig !== undefined ||
    data.canSubmitScoringBatch !== undefined ||
    data.canApproveScores !== undefined ||
    data.canLogPrivateScores !== undefined ||
    data.canManageScoringRegistry !== undefined,
  {
    message: 'Provide at least one seat override flag to update',
  },
);

export const UpdateSeatScopeInputSchema = z.object({
  allowedOrgUnits: z
    .array(z.string().trim().min(2).max(32))
    .min(1, 'Assign at least one organization unit to the seat')
    .max(25),
  reason: z.string().trim().max(280).optional(),
});

export const PermissionsOverviewResponseSchema = z.object({
  lcConfig: LcConfigSchema,
  tiers: z.array(TierPolicyViewSchema),
  seats: z.array(SeatOverrideViewSchema),
});

export const GovernanceAuditTargetTypeSchema = z.enum([
  'SEAT',
  'SEAT_SCOPE',
  'SEAT_OVERRIDE',
  'TIER_POLICY',
  'ORG_UNIT',
  'LC_CONFIG',
]);

export const SeatGovernanceAuditEntrySchema = z.object({
  id: z.string(),
  targetType: GovernanceAuditTargetTypeSchema,
  targetId: z.string(),
  actorId: z.string().nullable(),
  actorRole: z.string(),
  action: z.string(),
  diffJson: z.string(),
  requestId: z.string(),
  createdAt: z.string(),
});

export const AuditLogQuerySchema = z.object({
  targetType: GovernanceAuditTargetTypeSchema.optional(),
  targetId: z.string().trim().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
