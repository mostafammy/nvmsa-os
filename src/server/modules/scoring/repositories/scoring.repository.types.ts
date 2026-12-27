import type {
  LedgerEntryType,
  MembershipStatus,
  OfficialSeatTier,
  ParticipationLevel,
  ReviewStatus,
  ScoreModifier,
  ScoringPillar,
  SeatCapabilities,
} from '@shared/constants';
import type {
  LcConfigPublic,
  OrgUnit,
  ReconcileSummariesResult,
  ScoreAuditQuery,
  ScoreChangeOperation,
  ScoreChangeSource,
} from '@shared/types';
import type {
  IdempotencyRecordInput,
  IIdempotencyStore,
} from '../../../core/idempotency/idempotency.service';
import type {
  MemberScoreSummaryRow,
  ScoreChangeEventRow,
  ScoreLedgerRow,
  ScoringAuditLogRow,
  ScoringEventRow,
  ScoringMemberRow,
  ScoringRuleRow,
} from '../scoring.table';

export interface EnrichedScoreChangeEventRow extends ScoreChangeEventRow {
  readonly memberName: string;
}

export interface ProposalClaimGuard {
  readonly proposalId: string;
  readonly actorId: string;
  readonly nextMutationId: string;
  readonly stateFingerprint: string;
  readonly nowIso: string;
}

export interface ScoreCommitOptions {
  readonly source?: ScoreChangeSource;
  readonly proposalId?: string | null;
  readonly proposalClaim?: ProposalClaimGuard;
}

export interface EnrichedLedgerRow extends ScoreLedgerRow {
  readonly eventTitle: string | null;
  readonly ruleCode: string;
  readonly category: string;
  readonly roleName: string;
  readonly level: ParticipationLevel;
}

export interface EnrichedMemberLedgerRow extends EnrichedLedgerRow {
  readonly memberName: string;
  readonly memberOrgUnitId: string;
}

export interface PillarDelta {
  readonly memberId: string;
  readonly scoringPeriod: string;
  readonly repDeltaX100: number;
  readonly mgrDeltaX100: number;
  readonly coreDeltaX100: number;
  readonly discDeltaX100: number;
  readonly behavDeltaX100: number;
  readonly countDelta: number;
}

export interface SubmitEventBatchAtomicCommand {
  readonly event: ScoringEventRow;
  readonly entries: readonly ScoreLedgerRow[];
  readonly audit: ScoringAuditLogRow;
  readonly idempotency?: IdempotencyRecordInput;
}

export interface LedgerUpdateOnApprove {
  readonly id: string;
  readonly ruleId: string;
  readonly pillar: ScoringPillar;
  readonly modifier: ScoreModifier;
  readonly computedPointsX100: number;
  readonly isPrivate: boolean;
  readonly status: 'APPROVED' | 'REJECTED';
  readonly notes: string | null;
}

export interface ApproveEventBatchAtomicCommand {
  readonly eventId: string;
  readonly expectedVersion: number;
  readonly nextMutationId: string;
  readonly reviewedById: string;
  readonly reviewedAt: string;
  readonly ledgerUpdates: readonly LedgerUpdateOnApprove[];
  readonly extraApprovedEntries: readonly ScoreLedgerRow[];
  readonly summaryDeltas: readonly PillarDelta[];
  readonly changeEvents: readonly ScoreChangeEventRow[];
  readonly audit: ScoringAuditLogRow;
  readonly idempotency?: IdempotencyRecordInput;
  readonly proposalClaim?: ProposalClaimGuard;
}

export interface RejectEventBatchAtomicCommand {
  readonly eventId: string;
  readonly expectedVersion: number;
  readonly nextMutationId: string;
  readonly reviewedById: string;
  readonly reviewedAt: string;
  readonly rejectionReason: string;
  readonly audit: ScoringAuditLogRow;
  readonly idempotency?: IdempotencyRecordInput;
  readonly proposalClaim?: ProposalClaimGuard;
}

export interface InsertApprovedEntryAtomicCommand {
  readonly entry: ScoreLedgerRow;
  readonly summaryDelta: PillarDelta;
  readonly changeEvent: ScoreChangeEventRow;
  readonly audit: ScoringAuditLogRow;
  readonly idempotency?: IdempotencyRecordInput;
  readonly proposalClaim?: ProposalClaimGuard;
}

export interface ReplaceLedgerEntryAtomicCommand {
  readonly reversalEntry: ScoreLedgerRow;
  readonly replacementEntry: ScoreLedgerRow;
  readonly summaryDeltas: readonly PillarDelta[];
  readonly changeEvent: ScoreChangeEventRow;
  readonly audit: ScoringAuditLogRow;
  readonly idempotency?: IdempotencyRecordInput;
  readonly proposalClaim?: ProposalClaimGuard;
}

interface ReviewClaimAtomicBase {
  readonly claimId: string;
  readonly modifier: ScoreModifier;
  readonly computedPointsX100: number;
  readonly notes: string | null;
  readonly reviewedById: string;
  readonly reviewedAt: string;
  readonly audit: ScoringAuditLogRow;
  readonly idempotency?: IdempotencyRecordInput;
  readonly proposalClaim?: ProposalClaimGuard;
}

export type ReviewClaimAtomicCommand =
  | (ReviewClaimAtomicBase & {
      readonly decision: 'APPROVE';
      readonly summaryDelta: PillarDelta;
      readonly changeEvent: ScoreChangeEventRow;
    })
  | (ReviewClaimAtomicBase & {
      readonly decision: 'REJECT';
      readonly summaryDelta?: undefined;
      readonly changeEvent?: undefined;
    });

export interface UpsertMemberRecord {
  readonly id: string;
  readonly fullName: string;
  readonly normalizedName: string;
  readonly searchAliasesJson?: string;
  readonly email: string;
  readonly orgUnitId: string;
  readonly membershipStatus: MembershipStatus;
  readonly scoringEligible: boolean;
  readonly isActive: boolean;
  readonly nowIso: string;
}

export interface IScoringRuleRepository {
  listActiveRules(): Promise<ScoringRuleRow[]>;
  findRuleById(id: string): Promise<ScoringRuleRow | null>;
  findRuleByCode(code: string): Promise<ScoringRuleRow | null>;
  findRulesByIds(ids: readonly string[]): Promise<ScoringRuleRow[]>;
}

export interface MemberSecurityContext {
  readonly activeSeatTier: OfficialSeatTier | null;
  readonly effectiveCapabilities: SeatCapabilities;
}

export interface IMemberRegistryRepository {
  listMembers(params: {
    q?: string;
    orgUnitId?: string;
    includeInactive?: boolean;
    limit?: number;
  }): Promise<ScoringMemberRow[]>;
  findMemberById(id: string): Promise<ScoringMemberRow | null>;
  findMembersByIds(ids: readonly string[]): Promise<ScoringMemberRow[]>;
  findMemberByEmail(email: string): Promise<ScoringMemberRow | null>;
  getMemberSecurityContext(memberId: string): Promise<MemberSecurityContext | null>;
  upsertMembersAtomic(
    rows: readonly UpsertMemberRecord[],
    audit: ScoringAuditLogRow,
    idempotency?: IdempotencyRecordInput,
    revokeSessionsForEmails?: readonly string[],
  ): Promise<{ created: number; updated: number }>;
  updateMemberAtomic(
    id: string,
    patch: Partial<{
      fullName: string;
      normalizedName: string;
      searchAliasesJson: string;
      email: string;
      orgUnitId: string;
      membershipStatus: MembershipStatus;
      scoringEligible: boolean;
      isActive: boolean;
      updatedAt: string;
    }>,
    audit: ScoringAuditLogRow,
    revokeSessionsForEmail?: string,
  ): Promise<ScoringMemberRow>;
}

export interface IScoringWriteRepository extends IIdempotencyStore {
  readonly supportsAtomicProposalClaim?: boolean;
  submitEventBatchAtomic(cmd: SubmitEventBatchAtomicCommand): Promise<ScoringEventRow>;
  approveEventBatchAtomic(cmd: ApproveEventBatchAtomicCommand): Promise<ScoringEventRow>;
  rejectEventBatchAtomic(cmd: RejectEventBatchAtomicCommand): Promise<ScoringEventRow>;
  submitClaimAtomic(
    entry: ScoreLedgerRow,
    audit: ScoringAuditLogRow,
    idempotency?: IdempotencyRecordInput,
  ): Promise<ScoreLedgerRow>;
  reviewClaimAtomic(cmd: ReviewClaimAtomicCommand): Promise<ScoreLedgerRow>;
  insertApprovedEntryAtomic(cmd: InsertApprovedEntryAtomicCommand): Promise<ScoreLedgerRow>;
  replaceLedgerEntryAtomic(
    cmd: ReplaceLedgerEntryAtomicCommand,
  ): Promise<{ reversal: ScoreLedgerRow; replacement: ScoreLedgerRow }>;
  reconcileSummariesAtomic(
    period: string,
    nowIso: string,
    audit: ScoringAuditLogRow,
  ): Promise<ReconcileSummariesResult>;
  insertAuditLog(audit: ScoringAuditLogRow): Promise<void>;
}

export interface IScoringReadRepository {
  getLcPolicy(): Promise<LcConfigPublic>;
  findOrgUnitById(id: string): Promise<OrgUnit | null>;
  listOrgUnits(): Promise<OrgUnit[]>;
  findEventById(id: string): Promise<ScoringEventRow | null>;
  findMemberById(id: string): Promise<ScoringMemberRow | null>;
  listEventsBySubmitter(seatCode: string, limit?: number): Promise<ScoringEventRow[]>;
  listPendingEvents(period?: string): Promise<ScoringEventRow[]>;
  listEventEntries(eventId: string): Promise<EnrichedMemberLedgerRow[]>;
  findLedgerById(id: string): Promise<EnrichedLedgerRow | null>;
  findReversalForEntry(originalEntryId: string): Promise<EnrichedLedgerRow | null>;
  listMemberLedger(params: {
    memberId: string;
    period: string;
    includePrivate: boolean;
    onlyApproved?: boolean;
    limit?: number;
  }): Promise<EnrichedLedgerRow[]>;
  listPendingClaims(period?: string): Promise<EnrichedMemberLedgerRow[]>;
  listApprovedEntriesForPeriod(period: string): Promise<EnrichedMemberLedgerRow[]>;
  listFullLedgerForPeriod(period: string): Promise<EnrichedMemberLedgerRow[]>;
  listExportPeriods(): Promise<string[]>;
  listAllRules(): Promise<ScoringRuleRow[]>;
  listEventsForExport(period?: string): Promise<ScoringEventRow[]>;
  listSummariesForExport(period?: string): Promise<MemberScoreSummaryRow[]>;
  listFullLedgerForExport(period?: string): Promise<EnrichedMemberLedgerRow[]>;
  listExistingStreakMilestoneKeys(period: string): Promise<ReadonlySet<string>>;
  getMemberSummary(
    memberId: string,
    period: string,
  ): Promise<MemberScoreSummaryRow | null>;
  listLeaderboard(params: {
    period: string;
    orgUnitId?: string;
    aggregationMode: 'RAW_ACCUMULATIVE' | 'WEIGHTED_PILLAR';
    limit: number;
    offset: number;
  }): Promise<{
    rows: { member: ScoringMemberRow; summary: MemberScoreSummaryRow }[];
    totalEligible: number;
  }>;
  computeEligibleRank(
    memberId: string,
    period: string,
    aggregationMode: 'RAW_ACCUMULATIVE' | 'WEIGHTED_PILLAR',
  ): Promise<{ rank: number | null; eligibleCount: number }>;
  countEntriesByEvent(eventIds: readonly string[]): Promise<
    Map<string, { entryCount: number; totalPendingPointsX100: number }>
  >;
  listScoreChangeEvents(params: {
    query: ScoreAuditQuery;
    includePrivate: boolean;
    viewerMemberId: string | null;
    limit: number;
  }): Promise<{ rows: EnrichedScoreChangeEventRow[]; nextCursor: string | null }>;
  listMemberScoreChangeEventsForPeriod(
    memberId: string,
    period: string,
  ): Promise<ScoreChangeEventRow[]>;
}

export interface IScoringRepository
  extends IScoringRuleRepository,
    IMemberRegistryRepository,
    IScoringWriteRepository,
    IScoringReadRepository {}

export function buildPillarDelta(
  memberId: string,
  scoringPeriod: string,
  pillar: ScoringPillar,
  pointsX100: number,
  countDelta: number,
): PillarDelta {
  return {
    memberId,
    scoringPeriod,
    repDeltaX100: pillar === 'REPRESENTATION' ? pointsX100 : 0,
    mgrDeltaX100: pillar === 'MANAGERIAL' ? pointsX100 : 0,
    coreDeltaX100: pillar === 'CORE_WORK' ? pointsX100 : 0,
    discDeltaX100: pillar === 'DISCIPLINE' ? pointsX100 : 0,
    behavDeltaX100: pillar === 'BEHAVIORS' ? pointsX100 : 0,
    countDelta,
  };
}

export function mergePillarDeltas(deltas: readonly PillarDelta[]): PillarDelta[] {
  const byKey = new Map<string, PillarDelta>();
  for (const d of deltas) {
    const key = `${d.memberId}::${d.scoringPeriod}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, { ...d });
      continue;
    }
    byKey.set(key, {
      memberId: d.memberId,
      scoringPeriod: d.scoringPeriod,
      repDeltaX100: prev.repDeltaX100 + d.repDeltaX100,
      mgrDeltaX100: prev.mgrDeltaX100 + d.mgrDeltaX100,
      coreDeltaX100: prev.coreDeltaX100 + d.coreDeltaX100,
      discDeltaX100: prev.discDeltaX100 + d.discDeltaX100,
      behavDeltaX100: prev.behavDeltaX100 + d.behavDeltaX100,
      countDelta: prev.countDelta + d.countDelta,
    });
  }
  return [...byKey.values()];
}

export type { LedgerEntryType, ReviewStatus, ScoreChangeOperation, ScoreChangeSource };
