import type { z } from 'zod';
import type {
  AccentTokenSchema,
  AuditLogQuerySchema,
  BookSlotInputSchema,
  CancelSlotInputSchema,
  ConfigurableCapabilitiesSchema,
  ConflictWinnerPayloadSchema,
  ContentTypeSchema,
  GovernanceAuditTargetTypeSchema,
  LcConfigPublicSchema,
  LcConfigSchema,
  ManagedSlotViewSchema,
  MonthScheduleResponseSchema,
  NullableConfigurableCapabilitiesSchema,
  OfficeSeatViewSchema,
  OrgUnitKindSchema,
  OrgUnitSchema,
  OverrideSlotInputSchema,
  OverrideSlotResponseSchema,
  PatchOrgUnitInputSchema,
  PermissionsOverviewResponseSchema,
  PublicSlotViewSchema,
  QueueRelocationInputSchema,
  RelocateSlotInputSchema,
  RelocationQueueResponseSchema,
  SeatCapabilitiesSchema,
  SeatGovernanceAuditEntrySchema,
  SeatOverrideViewSchema,
  SeatSessionUserSchema,
  SlotAuditActionSchema,
  SlotAuditLogEntrySchema,
  SlotMutationResponseSchema,
  SlotStatusSchema,
  TierPolicyViewSchema,
  UpdateLcConfigInputSchema,
  UpdateSeatInputSchema,
  UpdateSeatOverrideInputSchema,
  UpdateSeatScopeInputSchema,
  UpdateSlotInputSchema,
  UpdateTierPolicyInputSchema,
  UpsertOrgUnitInputSchema,
} from '../schemas';

export type OrgUnitKind = z.infer<typeof OrgUnitKindSchema>;
export type AccentTokenType = z.infer<typeof AccentTokenSchema>;
export type SeatCapabilitiesDto = z.infer<typeof SeatCapabilitiesSchema>;
export type ConfigurableCapabilitiesDto = z.infer<typeof ConfigurableCapabilitiesSchema>;
export type NullableConfigurableCapabilitiesDto = z.infer<typeof NullableConfigurableCapabilitiesSchema>;
export type LcConfigPublic = z.infer<typeof LcConfigPublicSchema>;
export type LcConfig = z.infer<typeof LcConfigSchema>;
export type UpdateLcConfigInput = z.infer<typeof UpdateLcConfigInputSchema>;
export type TierPolicyView = z.infer<typeof TierPolicyViewSchema>;
export type UpdateTierPolicyInput = z.infer<typeof UpdateTierPolicyInputSchema>;
export type SeatOverrideView = z.infer<typeof SeatOverrideViewSchema>;
export type UpdateSeatOverrideInput = z.infer<typeof UpdateSeatOverrideInputSchema>;
export type UpdateSeatScopeInput = z.infer<typeof UpdateSeatScopeInputSchema>;
export type PermissionsOverviewResponse = z.infer<typeof PermissionsOverviewResponseSchema>;
export type GovernanceAuditTargetType = z.infer<typeof GovernanceAuditTargetTypeSchema>;
export type SeatGovernanceAuditEntry = z.infer<typeof SeatGovernanceAuditEntrySchema>;
export type AuditLogQuery = z.infer<typeof AuditLogQuerySchema>;
export type OrgUnit = z.infer<typeof OrgUnitSchema>;
export type OfficeSeatView = z.infer<typeof OfficeSeatViewSchema>;
export type UpdateSeatInput = z.infer<typeof UpdateSeatInputSchema>;
export type UpsertOrgUnitInput = z.infer<typeof UpsertOrgUnitInputSchema>;
export type PatchOrgUnitInput = z.infer<typeof PatchOrgUnitInputSchema>;
export type SeatSessionUser = z.infer<typeof SeatSessionUserSchema>;

export type SlotStatus = z.infer<typeof SlotStatusSchema>;
export type ContentType = z.infer<typeof ContentTypeSchema>;
export type SlotAuditAction = z.infer<typeof SlotAuditActionSchema>;
export type SlotAuditLogEntry = z.infer<typeof SlotAuditLogEntrySchema>;
export type PublicSlotView = z.infer<typeof PublicSlotViewSchema>;
export type ManagedSlotView = z.infer<typeof ManagedSlotViewSchema>;

export type BookSlotInput = z.infer<typeof BookSlotInputSchema>;
export type UpdateSlotInput = z.infer<typeof UpdateSlotInputSchema>;
export type QueueRelocationInput = z.infer<typeof QueueRelocationInputSchema>;
export type RelocateSlotInput = z.infer<typeof RelocateSlotInputSchema>;
export type OverrideSlotInput = z.infer<typeof OverrideSlotInputSchema>;
export type CancelSlotInput = z.infer<typeof CancelSlotInputSchema>;

export type MonthScheduleResponse = z.infer<typeof MonthScheduleResponseSchema>;
export type RelocationQueueResponse = z.infer<typeof RelocationQueueResponseSchema>;
export type SlotMutationResponse = z.infer<typeof SlotMutationResponseSchema>;
export type OverrideSlotResponse = z.infer<typeof OverrideSlotResponseSchema>;
export type ConflictWinnerPayload = z.infer<typeof ConflictWinnerPayloadSchema>;
