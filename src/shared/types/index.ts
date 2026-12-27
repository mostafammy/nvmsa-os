import type { z } from 'zod';
import type {
  AccentTokenSchema,
  AssistantChatInputSchema,
  AssistantCitationSchema,
  AssistantContextItemMetaSchema,
  AssistantContextItemSchema,
  AssistantContextKindSchema,
  AssistantContextMatchFieldSchema,
  AssistantContextSearchHitSchema,
  AssistantContextSearchQuerySchema,
  AssistantContextSearchResponseSchema,
  AssistantProposalOperationSchema,
  AssistantProposalStatusSchema,
  AssistantProposalViewSchema,
  AssistantStreamEventSchema,
  AssistantToolCallRecordSchema,
  AssistantToolCategorySchema,
  AssistantUiArtifactSchema,
  AssistantUiContextSchema,
  MemberDisambiguationArtifactSchema,
  MemberDisambiguationCandidateSchema,
  MemberDisambiguationGroupSchema,
  AdminHolderViewSchema,
  AdminMemberAccessViewSchema,
  AdminMembersQuerySchema,
  AuditLogQuerySchema,
  ConfirmProposalInputSchema,
  GetLeaderboardToolInputSchema,
  GetPendingQueueToolInputSchema,
  GetScorecardToolInputSchema,
  GetScoreEntryToolInputSchema,
  IngestAnalyzeJsonInputSchema,
  IngestAnalyzeResponseSchema,
  IngestAnalyzeSummarySchema,
  IngestActionSchema,
  IngestCandidateItemSchema,
  IngestCommitDecisionSchema,
  IngestCommitErrorSchema,
  IngestCommitInputSchema,
  IngestCommitResultSchema,
  IngestFieldDiffSchema,
  IngestionProposalPreviewItemSchema,
  IngestionProposalPreviewSchema,
  IngestMemberSnapshotSchema,
  IngestMissingFieldSchema,
  IngestProposedMemberSchema,
  IngestSourceTypeSchema,
  IngestTriageBucketSchema,
  ListScoringRulesToolInputSchema,
  PrepareMemberIngestionToolInputSchema,
  PrepareScoreChangeToolInputSchema,
  ProposalMemberItemSchema,
  ProposalPreviewSchema,
  SearchMembersToolInputSchema,
  SearchScoreAuditToolInputSchema,
  VerifyMemberIntegrityToolInputSchema,
  BookSlotInputSchema,
  CancelSlotInputSchema,
  ConfigurableCapabilitiesSchema,
  ConflictWinnerPayloadSchema,
  ContentTypeSchema,
  GovernanceAuditTargetTypeSchema,
  LcConfigPublicSchema,
  LcConfigSchema,
  ManagedSlotViewSchema,
  MemberRoleTierSchema,
  MonthScheduleResponseSchema,
  NullableConfigurableCapabilitiesSchema,
  OfficeSeatViewSchema,
  OfficialSeatTierSchema,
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
  UpdateMemberOverrideInputSchema,
  UpdateMemberRoleInputSchema,
  UpdateSeatInputSchema,
  UpdateSeatOverrideInputSchema,
  UpdateSeatScopeInputSchema,
  UpdateSlotInputSchema,
  UpdateTierPolicyInputSchema,
  UpsertOrgUnitInputSchema,
  ApproveEventBatchInputSchema,
  AwardStreakInputSchema,
  BatchEntryInputSchema,
  DirectLedgerEntryInputSchema,
  EventLedgerOverrideInputSchema,
  EventOverrideActionSchema,
  ExportCsvQuerySchema,
  ScoringExportScopeSchema,
  ScoringExportFormatSchema,
  ScoringExportTableSchema,
  ScoringExportQuerySchema,
  ScoringExportPeriodsResponseSchema,
  ImportMemberRowSchema,
  ImportMembersInputSchema,
  ImportMembersResultSchema,
  LeaderboardEntryViewSchema,
  LeaderboardQuerySchema,
  LeaderboardResponseSchema,
  MemberScorecardResponseSchema,
  PublicMemberProfileResponseSchema,
  PublicMemberProfileTotalsViewSchema,
  PublicProfileLedgerEntryViewSchema,
  MemberScoreIntegrityReportSchema,
  MemberSearchQuerySchema,
  PendingClaimViewSchema,
  PendingEventGroupViewSchema,
  PillarTotalsViewSchema,
  PublicLedgerEntryViewSchema,
  ReconcileSummariesResultSchema,
  RejectEventBatchInputSchema,
  ReplaceLedgerEntryInputSchema,
  ReverseLedgerEntryInputSchema,
  ReviewClaimInputSchema,
  ScoreAuditQuerySchema,
  ScoreAuditResponseSchema,
  ScoreChangeEventViewSchema,
  ScoreChangeOperationSchema,
  ScoreChangeSourceSchema,
  ScoringEventSummaryViewSchema,
  ScoringMemberViewSchema,
  ScoringRuleViewSchema,
  SecGenQueueResponseSchema,
  StreakAlertViewSchema,
  SubmitClaimInputSchema,
  SubmitEventBatchInputSchema,
  UpdateScoringMemberInputSchema,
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
export type AdminHolderView = z.infer<typeof AdminHolderViewSchema>;
export type AdminMemberAccessView = z.infer<typeof AdminMemberAccessViewSchema>;
export type AdminMembersQuery = z.infer<typeof AdminMembersQuerySchema>;
export type UpdateMemberRoleInput = z.infer<typeof UpdateMemberRoleInputSchema>;
export type UpdateMemberOverrideInput = z.infer<typeof UpdateMemberOverrideInputSchema>;
export type OfficialSeatTierDto = z.infer<typeof OfficialSeatTierSchema>;
export type MemberRoleTierDto = z.infer<typeof MemberRoleTierSchema>;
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

export type ScoringRuleView = z.infer<typeof ScoringRuleViewSchema>;
export type ScoringMemberView = z.infer<typeof ScoringMemberViewSchema>;
export type ImportMemberRow = z.infer<typeof ImportMemberRowSchema>;
export type ImportMembersInput = z.infer<typeof ImportMembersInputSchema>;
export type ImportMembersResult = z.infer<typeof ImportMembersResultSchema>;
export type UpdateScoringMemberInput = z.infer<typeof UpdateScoringMemberInputSchema>;
export type BatchEntryInput = z.infer<typeof BatchEntryInputSchema>;
export type SubmitEventBatchInput = z.infer<typeof SubmitEventBatchInputSchema>;
export type EventOverrideAction = z.infer<typeof EventOverrideActionSchema>;
export type EventLedgerOverrideInput = z.infer<typeof EventLedgerOverrideInputSchema>;
export type ApproveEventBatchInput = z.infer<typeof ApproveEventBatchInputSchema>;
export type RejectEventBatchInput = z.infer<typeof RejectEventBatchInputSchema>;
export type SubmitClaimInput = z.infer<typeof SubmitClaimInputSchema>;
export type ReviewClaimInput = z.infer<typeof ReviewClaimInputSchema>;
export type DirectLedgerEntryInput = z.infer<typeof DirectLedgerEntryInputSchema>;
export type ReverseLedgerEntryInput = z.infer<typeof ReverseLedgerEntryInputSchema>;
export type AwardStreakInput = z.infer<typeof AwardStreakInputSchema>;
export type MemberSearchQuery = z.infer<typeof MemberSearchQuerySchema>;
export type LeaderboardQuery = z.infer<typeof LeaderboardQuerySchema>;
export type ExportCsvQuery = z.infer<typeof ExportCsvQuerySchema>;
export type ScoringExportScope = z.infer<typeof ScoringExportScopeSchema>;
export type ScoringExportFormat = z.infer<typeof ScoringExportFormatSchema>;
export type ScoringExportTable = z.infer<typeof ScoringExportTableSchema>;
export type ScoringExportQuery = z.infer<typeof ScoringExportQuerySchema>;
export type ScoringExportPeriodsResponse = z.infer<typeof ScoringExportPeriodsResponseSchema>;
export type PublicLedgerEntryView = z.infer<typeof PublicLedgerEntryViewSchema>;
export type PillarTotalsView = z.infer<typeof PillarTotalsViewSchema>;
export type MemberScorecardResponse = z.infer<typeof MemberScorecardResponseSchema>;
export type MemberScoreIntegrityReport = z.infer<typeof MemberScoreIntegrityReportSchema>;
export type LeaderboardEntryView = z.infer<typeof LeaderboardEntryViewSchema>;
export type LeaderboardResponse = z.infer<typeof LeaderboardResponseSchema>;
export type PublicProfileLedgerEntryView = z.infer<typeof PublicProfileLedgerEntryViewSchema>;
export type PublicMemberProfileTotalsView = z.infer<typeof PublicMemberProfileTotalsViewSchema>;
export type PublicMemberProfileResponse = z.infer<typeof PublicMemberProfileResponseSchema>;
export type ScoringEventSummaryView = z.infer<typeof ScoringEventSummaryViewSchema>;
export type PendingEventGroupView = z.infer<typeof PendingEventGroupViewSchema>;
export type PendingClaimView = z.infer<typeof PendingClaimViewSchema>;
export type StreakAlertView = z.infer<typeof StreakAlertViewSchema>;
export type SecGenQueueResponse = z.infer<typeof SecGenQueueResponseSchema>;
export type ReconcileSummariesResult = z.infer<typeof ReconcileSummariesResultSchema>;
export type ScoreChangeOperation = z.infer<typeof ScoreChangeOperationSchema>;
export type ScoreChangeSource = z.infer<typeof ScoreChangeSourceSchema>;
export type ReplaceLedgerEntryInput = z.infer<typeof ReplaceLedgerEntryInputSchema>;
export type ScoreAuditQuery = z.infer<typeof ScoreAuditQuerySchema>;
export type ScoreChangeEventView = z.infer<typeof ScoreChangeEventViewSchema>;
export type ScoreAuditResponse = z.infer<typeof ScoreAuditResponseSchema>;

export type AssistantProposalOperation = z.infer<typeof AssistantProposalOperationSchema>;
export type AssistantProposalStatus = z.infer<typeof AssistantProposalStatusSchema>;
export type SearchMembersToolInput = z.infer<typeof SearchMembersToolInputSchema>;
export type GetScorecardToolInput = z.infer<typeof GetScorecardToolInputSchema>;
export type ListScoringRulesToolInput = z.infer<typeof ListScoringRulesToolInputSchema>;
export type SearchScoreAuditToolInput = z.infer<typeof SearchScoreAuditToolInputSchema>;
export type VerifyMemberIntegrityToolInput = z.infer<typeof VerifyMemberIntegrityToolInputSchema>;
export type GetScoreEntryToolInput = z.infer<typeof GetScoreEntryToolInputSchema>;
export type PrepareScoreChangeToolInput = z.infer<typeof PrepareScoreChangeToolInputSchema>;
export type PrepareMemberIngestionToolInput = z.infer<typeof PrepareMemberIngestionToolInputSchema>;
export type IngestSourceType = z.infer<typeof IngestSourceTypeSchema>;
export type IngestTriageBucket = z.infer<typeof IngestTriageBucketSchema>;
export type IngestAction = z.infer<typeof IngestActionSchema>;
export type IngestMissingField = z.infer<typeof IngestMissingFieldSchema>;
export type IngestFieldDiff = z.infer<typeof IngestFieldDiffSchema>;
export type IngestMemberSnapshot = z.infer<typeof IngestMemberSnapshotSchema>;
export type IngestProposedMember = z.infer<typeof IngestProposedMemberSchema>;
export type IngestCandidateItem = z.infer<typeof IngestCandidateItemSchema>;
export type IngestAnalyzeSummary = z.infer<typeof IngestAnalyzeSummarySchema>;
export type IngestAnalyzeResponse = z.infer<typeof IngestAnalyzeResponseSchema>;
export type IngestAnalyzeJsonInput = z.infer<typeof IngestAnalyzeJsonInputSchema>;
export type IngestCommitDecision = z.infer<typeof IngestCommitDecisionSchema>;
export type IngestCommitInput = z.infer<typeof IngestCommitInputSchema>;
export type IngestCommitError = z.infer<typeof IngestCommitErrorSchema>;
export type IngestCommitResult = z.infer<typeof IngestCommitResultSchema>;
export type IngestionProposalPreviewItem = z.infer<typeof IngestionProposalPreviewItemSchema>;
export type IngestionProposalPreview = z.infer<typeof IngestionProposalPreviewSchema>;
export type AssistantCitation = z.infer<typeof AssistantCitationSchema>;
export type ProposalMemberItem = z.infer<typeof ProposalMemberItemSchema>;
export type ProposalPreview = z.infer<typeof ProposalPreviewSchema>;
export type AssistantProposalView = z.infer<typeof AssistantProposalViewSchema>;
export type AssistantToolCategory = z.infer<typeof AssistantToolCategorySchema>;
export type AssistantToolCallRecord = z.infer<typeof AssistantToolCallRecordSchema>;
export type AssistantUiArtifact = z.infer<typeof AssistantUiArtifactSchema>;
export type MemberDisambiguationCandidate = z.infer<typeof MemberDisambiguationCandidateSchema>;
export type MemberDisambiguationGroup = z.infer<typeof MemberDisambiguationGroupSchema>;
export type MemberDisambiguationArtifact = z.infer<typeof MemberDisambiguationArtifactSchema>;
export type AssistantUiContext = z.infer<typeof AssistantUiContextSchema>;
export type AssistantContextKind = z.infer<typeof AssistantContextKindSchema>;
export type AssistantContextMatchField = z.infer<typeof AssistantContextMatchFieldSchema>;
export type AssistantContextItemMeta = z.infer<typeof AssistantContextItemMetaSchema>;
export type AssistantContextItem = z.infer<typeof AssistantContextItemSchema>;
export type AssistantContextSearchHit = z.infer<typeof AssistantContextSearchHitSchema>;
export type AssistantContextSearchQuery = z.infer<typeof AssistantContextSearchQuerySchema>;
export type AssistantContextSearchResponse = z.infer<typeof AssistantContextSearchResponseSchema>;
export type GetLeaderboardToolInput = z.infer<typeof GetLeaderboardToolInputSchema>;
export type GetPendingQueueToolInput = z.infer<typeof GetPendingQueueToolInputSchema>;
export type AssistantChatInput = z.infer<typeof AssistantChatInputSchema>;
export type ConfirmProposalInput = z.infer<typeof ConfirmProposalInputSchema>;
export type AssistantStreamEvent = z.infer<typeof AssistantStreamEventSchema>;
