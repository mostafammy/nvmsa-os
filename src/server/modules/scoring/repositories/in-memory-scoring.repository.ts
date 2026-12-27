import {
  DEFAULT_LC_CONFIG,
  getCapabilitiesForTier,
  type MembershipStatus,
} from '@shared/constants';
import { computeSummaryTotals } from '@shared/domain/scoring';
import type {
  LcConfigPublic,
  OrgUnit,
  ReconcileSummariesResult,
  ScoreAuditQuery,
} from '@shared/types';
import type {
  IdempotencyRecordInput,
  StoredIdempotencyRecord,
} from '../../../core/idempotency/idempotency.service';
import {
  ConflictError,
  NotFoundError,
  PreconditionFailedError,
} from '../../../core/errors/domain-errors';
import type {
  MemberScoreSummaryRow,
  ScoreChangeEventRow,
  ScoreLedgerRow,
  ScoringAuditLogRow,
  ScoringEventRow,
  ScoringMemberRow,
  ScoringRuleRow,
} from '../scoring.table';
import type {
  ApproveEventBatchAtomicCommand,
  EnrichedLedgerRow,
  EnrichedMemberLedgerRow,
  EnrichedScoreChangeEventRow,
  InsertApprovedEntryAtomicCommand,
  IScoringRepository,
  MemberSecurityContext,
  PillarDelta,
  RejectEventBatchAtomicCommand,
  ReplaceLedgerEntryAtomicCommand,
  ReviewClaimAtomicCommand,
  SubmitEventBatchAtomicCommand,
  UpsertMemberRecord,
} from './scoring.repository.types';

export class InMemoryScoringRepository implements IScoringRepository {
  readonly supportsAtomicProposalClaim = false;
  readonly orgUnitsMap = new Map<string, OrgUnit>();
  readonly rulesMap = new Map<string, ScoringRuleRow>();
  readonly membersMap = new Map<string, ScoringMemberRow>();
  readonly eventsMap = new Map<string, ScoringEventRow>();
  readonly ledgerMap = new Map<string, ScoreLedgerRow>();
  readonly summariesMap = new Map<string, MemberScoreSummaryRow>();
  readonly changeEvents: ScoreChangeEventRow[] = [];
  readonly auditLogs: ScoringAuditLogRow[] = [];
  readonly revokedSessionEmails: string[] = [];
  readonly memberSecurityContexts = new Map<string, MemberSecurityContext>();
  readonly idempotencyMap = new Map<string, IdempotencyRecordInput>();
  lcConfigState: LcConfigPublic = { ...DEFAULT_LC_CONFIG };

  constructor(seed: {
    orgUnits?: readonly OrgUnit[];
    rules?: readonly ScoringRuleRow[];
    members?: readonly ScoringMemberRow[];
  } = {}) {
    for (const u of seed.orgUnits ?? []) this.orgUnitsMap.set(u.id, { ...u });
    for (const r of seed.rules ?? []) this.rulesMap.set(r.id, { ...r });
    for (const m of seed.members ?? []) this.membersMap.set(m.id, { ...m });
  }

  private idempKey(key: string, userId: string, route: string): string {
    return `${userId}::${route}::${key}`;
  }

  private applySummaryDelta(d: PillarDelta, updatedAt: string): void {
    const key = `${d.memberId}::${d.scoringPeriod}`;
    const prev = this.summariesMap.get(key) ?? {
      memberId: d.memberId,
      scoringPeriod: d.scoringPeriod,
      repPointsX100: 0,
      mgrPointsX100: 0,
      corePointsX100: 0,
      discPointsX100: 0,
      behavPointsX100: 0,
      rawTotalX100: 0,
      weightedTotalX100: 0,
      publicTotalX100: 0,
      approvedEntryCount: 0,
      updatedAt,
    };

    const nextPillars = {
      repPointsX100: prev.repPointsX100 + d.repDeltaX100,
      mgrPointsX100: prev.mgrPointsX100 + d.mgrDeltaX100,
      corePointsX100: prev.corePointsX100 + d.coreDeltaX100,
      discPointsX100: prev.discPointsX100 + d.discDeltaX100,
      behavPointsX100: prev.behavPointsX100 + d.behavDeltaX100,
    };
    const totals = computeSummaryTotals(nextPillars);
    this.summariesMap.set(key, {
      memberId: d.memberId,
      scoringPeriod: d.scoringPeriod,
      ...nextPillars,
      rawTotalX100: totals.rawTotalX100,
      weightedTotalX100: totals.weightedTotalX100,
      publicTotalX100: totals.publicTotalX100,
      approvedEntryCount: prev.approvedEntryCount + d.countDelta,
      updatedAt,
    });
  }

  private enrich(row: ScoreLedgerRow): EnrichedLedgerRow {
    const rule = this.rulesMap.get(row.ruleId);
    const event = row.eventId ? this.eventsMap.get(row.eventId) : undefined;
    return {
      ...row,
      eventTitle: event?.title ?? null,
      ruleCode: rule?.ruleCode ?? 'UNKNOWN',
      category: rule?.category ?? 'Unknown',
      roleName: rule?.roleName ?? 'Unknown',
      level: rule?.level ?? 'LOCAL',
    };
  }

  private enrichWithMember(row: ScoreLedgerRow): EnrichedMemberLedgerRow {
    const member = this.membersMap.get(row.memberId);
    return {
      ...this.enrich(row),
      memberName: member?.fullName ?? row.memberId,
      memberOrgUnitId: member?.orgUnitId ?? 'UNKNOWN',
    };
  }

  async findIdempotencyRecord(
    key: string,
    userId: string,
    route: string,
    nowIso: string,
  ): Promise<StoredIdempotencyRecord | null> {
    const found = this.idempotencyMap.get(this.idempKey(key, userId, route));
    if (!found || found.expiresAt < nowIso) return null;
    return {
      requestHash: found.requestHash,
      responseCode: found.responseCode,
      responseBody: found.responseBody,
    };
  }

  async pruneExpiredIdempotencyKeys(nowIso: string): Promise<void> {
    for (const [k, v] of this.idempotencyMap.entries()) {
      if (v.expiresAt < nowIso) this.idempotencyMap.delete(k);
    }
  }

  async getLcPolicy(): Promise<LcConfigPublic> {
    return { ...this.lcConfigState };
  }

  async findOrgUnitById(id: string): Promise<OrgUnit | null> {
    const found = this.orgUnitsMap.get(id);
    return found ? { ...found } : null;
  }

  async listOrgUnits(): Promise<OrgUnit[]> {
    return [...this.orgUnitsMap.values()].filter((u) => u.isActive).map((u) => ({ ...u }));
  }

  async listActiveRules(): Promise<ScoringRuleRow[]> {
    return [...this.rulesMap.values()].filter((r) => r.isActive).map((r) => ({ ...r }));
  }

  async findRuleById(id: string): Promise<ScoringRuleRow | null> {
    const r = this.rulesMap.get(id);
    return r ? { ...r } : null;
  }

  async findRuleByCode(code: string): Promise<ScoringRuleRow | null> {
    for (const r of this.rulesMap.values()) {
      if (r.ruleCode === code) return { ...r };
    }
    return null;
  }

  async findRulesByIds(ids: readonly string[]): Promise<ScoringRuleRow[]> {
    const out: ScoringRuleRow[] = [];
    for (const id of new Set(ids)) {
      const r = this.rulesMap.get(id);
      if (r) out.push({ ...r });
    }
    return out;
  }

  async listMembers(params: {
    q?: string;
    orgUnitId?: string;
    includeInactive?: boolean;
    limit?: number;
  }): Promise<ScoringMemberRow[]> {
    const q = params.q?.trim().toLowerCase() ?? '';
    return [...this.membersMap.values()]
      .filter((m) => (params.includeInactive ? true : m.isActive))
      .filter((m) => (params.orgUnitId ? m.orgUnitId === params.orgUnitId : true))
      .filter((m) =>
        q
          ? m.id.toLowerCase().includes(q) ||
            m.normalizedName.includes(q) ||
            m.searchAliasesJson.toLowerCase().includes(q) ||
            m.email.toLowerCase().includes(q)
          : true,
      )
      .sort((a, b) => a.fullName.localeCompare(b.fullName))
      .slice(0, params.limit ?? 100)
      .map((m) => ({ ...m }));
  }

  async findMemberById(id: string): Promise<ScoringMemberRow | null> {
    const m = this.membersMap.get(id);
    return m ? { ...m } : null;
  }

  async findMembersByIds(ids: readonly string[]): Promise<ScoringMemberRow[]> {
    const out: ScoringMemberRow[] = [];
    for (const id of new Set(ids)) {
      const m = this.membersMap.get(id);
      if (m) out.push({ ...m });
    }
    return out;
  }

  async findMemberByEmail(email: string): Promise<ScoringMemberRow | null> {
    const lower = email.trim().toLowerCase();
    for (const m of this.membersMap.values()) {
      if (m.email.toLowerCase() === lower) return { ...m };
    }
    return null;
  }

  async getMemberSecurityContext(memberId: string): Promise<MemberSecurityContext | null> {
    const member = this.membersMap.get(memberId);
    if (!member) return null;
    const configured = this.memberSecurityContexts.get(memberId);
    if (configured) {
      return {
        activeSeatTier: configured.activeSeatTier,
        effectiveCapabilities: { ...configured.effectiveCapabilities },
      };
    }
    return {
      activeSeatTier: null,
      effectiveCapabilities: getCapabilitiesForTier(member.roleTier),
    };
  }

  async upsertMembersAtomic(
    rows: readonly UpsertMemberRecord[],
    audit: ScoringAuditLogRow,
    idempotency?: IdempotencyRecordInput,
    revokeSessionsForEmails?: readonly string[],
  ): Promise<{ created: number; updated: number }> {
    const projectedEmails = new Map<string, string>();
    for (const existing of this.membersMap.values()) {
      projectedEmails.set(existing.email.toLowerCase(), existing.id);
    }
    for (const r of rows) {
      const owner = projectedEmails.get(r.email.toLowerCase());
      if (owner && owner !== r.id) {
        throw new ConflictError('One or more emails are already bound to another member ID');
      }
      projectedEmails.set(r.email.toLowerCase(), r.id);
    }

    let created = 0;
    let updated = 0;
    for (const r of rows) {
      const prev = this.membersMap.get(r.id);
      if (prev) updated += 1;
      else created += 1;
      this.membersMap.set(r.id, {
        id: r.id,
        fullName: r.fullName,
        normalizedName: r.normalizedName,
        searchAliasesJson: r.searchAliasesJson ?? '[]',
        email: r.email,
        orgUnitId: r.orgUnitId,
        membershipStatus: r.membershipStatus,
        roleTier: prev?.roleTier ?? 'member',
        scoringEligible: r.scoringEligible,
        isActive: r.isActive,
        createdAt: prev?.createdAt ?? r.nowIso,
        updatedAt: r.nowIso,
      });
    }
    this.auditLogs.push({ ...audit });
    if (idempotency) {
      this.idempotencyMap.set(
        this.idempKey(idempotency.key, idempotency.userId, idempotency.route),
        idempotency,
      );
    }
    if (revokeSessionsForEmails && revokeSessionsForEmails.length > 0) {
      const seen = new Set<string>();
      for (const email of revokeSessionsForEmails) {
        const lower = email.trim().toLowerCase();
        if (lower && !seen.has(lower)) {
          seen.add(lower);
          this.revokedSessionEmails.push(lower);
        }
      }
    }
    return { created, updated };
  }

  async updateMemberAtomic(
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
  ): Promise<ScoringMemberRow> {
    const prev = this.membersMap.get(id);
    if (!prev) throw new NotFoundError(`Member "${id}" not found`);
    if (patch.email) {
      const lower = patch.email.toLowerCase();
      for (const other of this.membersMap.values()) {
        if (other.id !== id && other.email.toLowerCase() === lower) {
          throw new ConflictError('Email is already assigned to another member');
        }
      }
    }
    const next: ScoringMemberRow = { ...prev, ...patch };
    this.membersMap.set(id, next);
    this.auditLogs.push({ ...audit });
    if (revokeSessionsForEmail) {
      this.revokedSessionEmails.push(revokeSessionsForEmail.toLowerCase());
    }
    return { ...next };
  }

  async submitEventBatchAtomic(cmd: SubmitEventBatchAtomicCommand): Promise<ScoringEventRow> {
    const seen = new Set<string>();
    for (const e of cmd.entries) {
      if (e.eventId && e.entryType === 'STANDARD') {
        const key = `${e.eventId}::${e.memberId}::${e.ruleId}`;
        if (seen.has(key)) {
          throw new ConflictError('Duplicate member and role entry in the same event');
        }
        seen.add(key);
      }
    }
    this.eventsMap.set(cmd.event.id, { ...cmd.event });
    for (const entry of cmd.entries) {
      this.ledgerMap.set(entry.id, { ...entry });
    }
    this.auditLogs.push({ ...cmd.audit });
    if (cmd.idempotency) {
      this.idempotencyMap.set(
        this.idempKey(cmd.idempotency.key, cmd.idempotency.userId, cmd.idempotency.route),
        cmd.idempotency,
      );
    }
    return { ...cmd.event };
  }

  async approveEventBatchAtomic(cmd: ApproveEventBatchAtomicCommand): Promise<ScoringEventRow> {
    const event = this.eventsMap.get(cmd.eventId);
    if (!event) throw new NotFoundError('Scoring event not found');
    if (event.status !== 'PENDING' || event.version !== cmd.expectedVersion) {
      throw new PreconditionFailedError(
        'This event was already reviewed or updated. Refresh the queue and try again.',
      );
    }

    const updatedEvent: ScoringEventRow = {
      ...event,
      status: 'APPROVED',
      reviewedById: cmd.reviewedById,
      reviewedAt: cmd.reviewedAt,
      version: event.version + 1,
      lastMutationId: cmd.nextMutationId,
      updatedAt: cmd.reviewedAt,
    };
    this.eventsMap.set(event.id, updatedEvent);

    for (const upd of cmd.ledgerUpdates) {
      const prev = this.ledgerMap.get(upd.id);
      if (!prev || prev.eventId !== cmd.eventId) continue;
      this.ledgerMap.set(upd.id, {
        ...prev,
        ruleId: upd.ruleId,
        pillar: upd.pillar,
        modifier: upd.modifier,
        computedPointsX100: upd.computedPointsX100,
        isPrivate: upd.isPrivate,
        status: upd.status,
        notes: upd.notes,
        reviewedById: cmd.reviewedById,
        reviewedAt: cmd.reviewedAt,
      });
    }
    for (const extra of cmd.extraApprovedEntries) {
      this.ledgerMap.set(extra.id, { ...extra });
    }
    const priorDeltaByMember = new Map<string, number>();
    for (const ev of cmd.changeEvents) {
      const key = `${ev.memberId}::${ev.scoringPeriod}`;
      const priorDelta = priorDeltaByMember.get(key) ?? 0;
      const baseTotal = this.summariesMap.get(key)?.rawTotalX100 ?? 0;
      const beforeTotalX100 = baseTotal + priorDelta;
      const afterTotalX100 = beforeTotalX100 + ev.deltaPointsX100;
      this.changeEvents.push({ ...ev, beforeTotalX100, afterTotalX100 });
      priorDeltaByMember.set(key, priorDelta + ev.deltaPointsX100);
    }
    for (const delta of cmd.summaryDeltas) {
      this.applySummaryDelta(delta, cmd.reviewedAt);
    }
    this.auditLogs.push({ ...cmd.audit });
    if (cmd.idempotency) {
      this.idempotencyMap.set(
        this.idempKey(cmd.idempotency.key, cmd.idempotency.userId, cmd.idempotency.route),
        cmd.idempotency,
      );
    }
    return { ...updatedEvent };
  }

  async rejectEventBatchAtomic(cmd: RejectEventBatchAtomicCommand): Promise<ScoringEventRow> {
    const event = this.eventsMap.get(cmd.eventId);
    if (!event) throw new NotFoundError('Scoring event not found');
    if (event.status !== 'PENDING' || event.version !== cmd.expectedVersion) {
      throw new PreconditionFailedError(
        'This event was already reviewed or updated. Refresh the queue and try again.',
      );
    }

    const updatedEvent: ScoringEventRow = {
      ...event,
      status: 'REJECTED',
      reviewedById: cmd.reviewedById,
      reviewedAt: cmd.reviewedAt,
      rejectionReason: cmd.rejectionReason,
      version: event.version + 1,
      lastMutationId: cmd.nextMutationId,
      updatedAt: cmd.reviewedAt,
    };
    this.eventsMap.set(event.id, updatedEvent);
    for (const row of this.ledgerMap.values()) {
      if (row.eventId === cmd.eventId && row.status === 'PENDING') {
        this.ledgerMap.set(row.id, {
          ...row,
          status: 'REJECTED',
          reviewedById: cmd.reviewedById,
          reviewedAt: cmd.reviewedAt,
        });
      }
    }
    this.auditLogs.push({ ...cmd.audit });
    if (cmd.idempotency) {
      this.idempotencyMap.set(
        this.idempKey(cmd.idempotency.key, cmd.idempotency.userId, cmd.idempotency.route),
        cmd.idempotency,
      );
    }
    return { ...updatedEvent };
  }

  async submitClaimAtomic(
    entry: ScoreLedgerRow,
    audit: ScoringAuditLogRow,
    idempotency?: IdempotencyRecordInput,
  ): Promise<ScoreLedgerRow> {
    this.ledgerMap.set(entry.id, { ...entry });
    this.auditLogs.push({ ...audit });
    if (idempotency) {
      this.idempotencyMap.set(
        this.idempKey(idempotency.key, idempotency.userId, idempotency.route),
        idempotency,
      );
    }
    return { ...entry };
  }

  async reviewClaimAtomic(cmd: ReviewClaimAtomicCommand): Promise<ScoreLedgerRow> {
    const prev = this.ledgerMap.get(cmd.claimId);
    if (!prev) throw new NotFoundError('Claim not found');
    if (prev.entryType !== 'CLAIM' || prev.status !== 'PENDING') {
      throw new PreconditionFailedError('This claim has already been reviewed');
    }
    const nextStatus = cmd.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    const next: ScoreLedgerRow = {
      ...prev,
      status: nextStatus,
      modifier: cmd.modifier,
      computedPointsX100: cmd.computedPointsX100,
      notes: cmd.notes,
      reviewedById: cmd.reviewedById,
      reviewedAt: cmd.reviewedAt,
    };
    this.ledgerMap.set(prev.id, next);
    if (cmd.decision === 'APPROVE') {
      const key = `${cmd.changeEvent.memberId}::${cmd.changeEvent.scoringPeriod}`;
      const beforeTotalX100 = this.summariesMap.get(key)?.rawTotalX100 ?? 0;
      const afterTotalX100 = beforeTotalX100 + cmd.changeEvent.deltaPointsX100;
      this.changeEvents.push({ ...cmd.changeEvent, beforeTotalX100, afterTotalX100 });
      this.applySummaryDelta(cmd.summaryDelta, cmd.reviewedAt);
    }
    this.auditLogs.push({ ...cmd.audit });
    if (cmd.idempotency) {
      this.idempotencyMap.set(
        this.idempKey(cmd.idempotency.key, cmd.idempotency.userId, cmd.idempotency.route),
        cmd.idempotency,
      );
    }
    return { ...next };
  }

  async insertApprovedEntryAtomic(cmd: InsertApprovedEntryAtomicCommand): Promise<ScoreLedgerRow> {
    for (const row of this.ledgerMap.values()) {
      if (cmd.entry.reversedEntryId && row.reversedEntryId === cmd.entry.reversedEntryId) {
        throw new ConflictError('This ledger entry has already been reversed');
      }
      if (
        cmd.entry.streakMilestoneKey &&
        row.memberId === cmd.entry.memberId &&
        row.streakMilestoneKey === cmd.entry.streakMilestoneKey
      ) {
        throw new ConflictError('This streak milestone has already been awarded');
      }
    }
    this.ledgerMap.set(cmd.entry.id, { ...cmd.entry });
    const key = `${cmd.changeEvent.memberId}::${cmd.changeEvent.scoringPeriod}`;
    const beforeTotalX100 = this.summariesMap.get(key)?.rawTotalX100 ?? 0;
    const afterTotalX100 = beforeTotalX100 + cmd.changeEvent.deltaPointsX100;
    this.changeEvents.push({ ...cmd.changeEvent, beforeTotalX100, afterTotalX100 });
    this.applySummaryDelta(cmd.summaryDelta, cmd.entry.createdAt);
    this.auditLogs.push({ ...cmd.audit });
    if (cmd.idempotency) {
      this.idempotencyMap.set(
        this.idempKey(cmd.idempotency.key, cmd.idempotency.userId, cmd.idempotency.route),
        cmd.idempotency,
      );
    }
    return { ...cmd.entry };
  }

  async replaceLedgerEntryAtomic(
    cmd: ReplaceLedgerEntryAtomicCommand,
  ): Promise<{ reversal: ScoreLedgerRow; replacement: ScoreLedgerRow }> {
    for (const row of this.ledgerMap.values()) {
      if (cmd.reversalEntry.reversedEntryId && row.reversedEntryId === cmd.reversalEntry.reversedEntryId) {
        throw new ConflictError('This ledger entry has already been reversed');
      }
    }
    this.ledgerMap.set(cmd.reversalEntry.id, { ...cmd.reversalEntry });
    this.ledgerMap.set(cmd.replacementEntry.id, { ...cmd.replacementEntry });
    const key = `${cmd.changeEvent.memberId}::${cmd.changeEvent.scoringPeriod}`;
    const beforeTotalX100 = this.summariesMap.get(key)?.rawTotalX100 ?? 0;
    const afterTotalX100 = beforeTotalX100 + cmd.changeEvent.deltaPointsX100;
    this.changeEvents.push({ ...cmd.changeEvent, beforeTotalX100, afterTotalX100 });
    for (const d of cmd.summaryDeltas) {
      this.applySummaryDelta(d, cmd.replacementEntry.createdAt);
    }
    this.auditLogs.push({ ...cmd.audit });
    if (cmd.idempotency) {
      this.idempotencyMap.set(
        this.idempKey(cmd.idempotency.key, cmd.idempotency.userId, cmd.idempotency.route),
        cmd.idempotency,
      );
    }
    return { reversal: { ...cmd.reversalEntry }, replacement: { ...cmd.replacementEntry } };
  }

  async reconcileSummariesAtomic(
    period: string,
    nowIso: string,
    audit: ScoringAuditLogRow,
  ): Promise<ReconcileSummariesResult> {
    let repaired = 0;
    for (const m of this.membersMap.values()) {
      const b = { rep: 0, mgr: 0, core: 0, disc: 0, behav: 0, count: 0 };
      for (const row of this.ledgerMap.values()) {
        if (row.memberId !== m.id || row.scoringPeriod !== period || row.status !== 'APPROVED') {
          continue;
        }
        if (row.pillar === 'REPRESENTATION') b.rep += row.computedPointsX100;
        else if (row.pillar === 'MANAGERIAL') b.mgr += row.computedPointsX100;
        else if (row.pillar === 'CORE_WORK') b.core += row.computedPointsX100;
        else if (row.pillar === 'DISCIPLINE') b.disc += row.computedPointsX100;
        else if (row.pillar === 'BEHAVIORS') b.behav += row.computedPointsX100;
        b.count += 1;
      }
      const totals = computeSummaryTotals({
        repPointsX100: b.rep,
        mgrPointsX100: b.mgr,
        corePointsX100: b.core,
        discPointsX100: b.disc,
        behavPointsX100: b.behav,
      });
      const key = `${m.id}::${period}`;
      const prev = this.summariesMap.get(key);
      const matches =
        prev &&
        prev.repPointsX100 === b.rep &&
        prev.mgrPointsX100 === b.mgr &&
        prev.corePointsX100 === b.core &&
        prev.discPointsX100 === b.disc &&
        prev.behavPointsX100 === b.behav &&
        prev.rawTotalX100 === totals.rawTotalX100 &&
        prev.weightedTotalX100 === totals.weightedTotalX100 &&
        prev.publicTotalX100 === totals.publicTotalX100 &&
        prev.approvedEntryCount === b.count;
      if (matches || (!prev && b.count === 0)) continue;
      repaired += 1;
      this.summariesMap.set(key, {
        memberId: m.id,
        scoringPeriod: period,
        repPointsX100: b.rep,
        mgrPointsX100: b.mgr,
        corePointsX100: b.core,
        discPointsX100: b.disc,
        behavPointsX100: b.behav,
        rawTotalX100: totals.rawTotalX100,
        weightedTotalX100: totals.weightedTotalX100,
        publicTotalX100: totals.publicTotalX100,
        approvedEntryCount: b.count,
        updatedAt: nowIso,
      });
    }
    this.auditLogs.push({ ...audit });
    return { period, membersChecked: this.membersMap.size, membersRepaired: repaired };
  }

  async findEventById(id: string): Promise<ScoringEventRow | null> {
    const e = this.eventsMap.get(id);
    return e ? { ...e } : null;
  }

  async listEventsBySubmitter(seatCode: string, limit = 50): Promise<ScoringEventRow[]> {
    return [...this.eventsMap.values()]
      .filter((e) => e.submittedBySeat === seatCode)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((e) => ({ ...e }));
  }

  async listPendingEvents(period?: string): Promise<ScoringEventRow[]> {
    return [...this.eventsMap.values()]
      .filter((e) => e.status === 'PENDING' && (period ? e.scoringPeriod === period : true))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((e) => ({ ...e }));
  }

  async listEventEntries(eventId: string): Promise<EnrichedMemberLedgerRow[]> {
    return [...this.ledgerMap.values()]
      .filter((l) => l.eventId === eventId)
      .map((l) => this.enrichWithMember(l))
      .sort((a, b) => a.memberName.localeCompare(b.memberName));
  }

  async findLedgerById(id: string): Promise<EnrichedLedgerRow | null> {
    const row = this.ledgerMap.get(id);
    return row ? this.enrich(row) : null;
  }

  async findReversalForEntry(originalEntryId: string): Promise<EnrichedLedgerRow | null> {
    for (const row of this.ledgerMap.values()) {
      if (row.reversedEntryId === originalEntryId) {
        return this.enrich(row);
      }
    }
    return null;
  }

  async listMemberLedger(params: {
    memberId: string;
    period: string;
    includePrivate: boolean;
    onlyApproved?: boolean;
    limit?: number;
  }): Promise<EnrichedLedgerRow[]> {
    return [...this.ledgerMap.values()]
      .filter(
        (l) =>
          l.memberId === params.memberId &&
          l.scoringPeriod === params.period &&
          (params.includePrivate ? true : !l.isPrivate) &&
          (params.onlyApproved ? l.status === 'APPROVED' : true),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, params.limit ?? 100)
      .map((l) => this.enrich(l));
  }

  async listPendingClaims(period?: string): Promise<EnrichedMemberLedgerRow[]> {
    return [...this.ledgerMap.values()]
      .filter(
        (l) =>
          l.entryType === 'CLAIM' &&
          l.status === 'PENDING' &&
          (period ? l.scoringPeriod === period : true),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((l) => this.enrichWithMember(l));
  }

  async listApprovedEntriesForPeriod(period: string): Promise<EnrichedMemberLedgerRow[]> {
    return [...this.ledgerMap.values()]
      .filter((l) => l.scoringPeriod === period && l.status === 'APPROVED')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((l) => this.enrichWithMember(l));
  }

  async listFullLedgerForPeriod(period: string): Promise<EnrichedMemberLedgerRow[]> {
    return [...this.ledgerMap.values()]
      .filter((l) => l.scoringPeriod === period)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((l) => this.enrichWithMember(l));
  }

  async listExistingStreakMilestoneKeys(period: string): Promise<ReadonlySet<string>> {
    const set = new Set<string>();
    for (const l of this.ledgerMap.values()) {
      if (l.scoringPeriod === period && l.streakMilestoneKey) {
        set.add(l.streakMilestoneKey);
      }
    }
    return set;
  }

  async getMemberSummary(
    memberId: string,
    period: string,
  ): Promise<MemberScoreSummaryRow | null> {
    const row = this.summariesMap.get(`${memberId}::${period}`);
    return row ? { ...row } : null;
  }

  async listLeaderboard(params: {
    period: string;
    orgUnitId?: string;
    aggregationMode: 'RAW_ACCUMULATIVE' | 'WEIGHTED_PILLAR';
    limit: number;
    offset: number;
  }): Promise<{
    rows: { member: ScoringMemberRow; summary: MemberScoreSummaryRow }[];
    totalEligible: number;
  }> {
    const eligible = [...this.membersMap.values()]
      .filter((m) => m.isActive && m.scoringEligible)
      .filter((m) => (params.orgUnitId ? m.orgUnitId === params.orgUnitId : true))
      .map((member) => ({
        member: { ...member },
        summary: this.summariesMap.get(`${member.id}::${params.period}`) ?? {
          memberId: member.id,
          scoringPeriod: params.period,
          repPointsX100: 0,
          mgrPointsX100: 0,
          corePointsX100: 0,
          discPointsX100: 0,
          behavPointsX100: 0,
          rawTotalX100: 0,
          weightedTotalX100: 0,
          publicTotalX100: 0,
          approvedEntryCount: 0,
          updatedAt: '1970-01-01T00:00:00.000Z',
        },
      }))
      .sort((a, b) => {
        const av =
          params.aggregationMode === 'WEIGHTED_PILLAR'
            ? a.summary.weightedTotalX100
            : a.summary.rawTotalX100;
        const bv =
          params.aggregationMode === 'WEIGHTED_PILLAR'
            ? b.summary.weightedTotalX100
            : b.summary.rawTotalX100;
        return bv - av || a.member.fullName.localeCompare(b.member.fullName);
      });

    return {
      totalEligible: eligible.length,
      rows: eligible.slice(params.offset, params.offset + params.limit),
    };
  }

  async computeEligibleRank(
    memberId: string,
    period: string,
    aggregationMode: 'RAW_ACCUMULATIVE' | 'WEIGHTED_PILLAR',
  ): Promise<{ rank: number | null; eligibleCount: number }> {
    const m = this.membersMap.get(memberId);
    const { rows, totalEligible } = await this.listLeaderboard({
      period,
      aggregationMode,
      limit: 1000,
      offset: 0,
    });
    if (!m || !m.isActive || !m.scoringEligible) {
      return { rank: null, eligibleCount: totalEligible };
    }
    const idx = rows.findIndex((r) => r.member.id === memberId);
    return { rank: idx >= 0 ? idx + 1 : null, eligibleCount: totalEligible };
  }

  async countEntriesByEvent(
    eventIds: readonly string[],
  ): Promise<Map<string, { entryCount: number; totalPendingPointsX100: number }>> {
    const idSet = new Set(eventIds);
    const result = new Map<string, { entryCount: number; totalPendingPointsX100: number }>();
    for (const l of this.ledgerMap.values()) {
      if (!l.eventId || !idSet.has(l.eventId)) continue;
      const prev = result.get(l.eventId) ?? { entryCount: 0, totalPendingPointsX100: 0 };
      result.set(l.eventId, {
        entryCount: prev.entryCount + 1,
        totalPendingPointsX100: prev.totalPendingPointsX100 + l.computedPointsX100,
      });
    }
    return result;
  }

  async listScoreChangeEvents(params: {
    query: ScoreAuditQuery;
    includePrivate: boolean;
    viewerMemberId: string | null;
    limit: number;
  }): Promise<{ rows: EnrichedScoreChangeEventRow[]; nextCursor: string | null }> {
    const { query } = params;
    const filtered = this.changeEvents
      .filter((ev) => (query.memberId ? ev.memberId === query.memberId : true))
      .filter((ev) => (query.period ? ev.scoringPeriod === query.period : true))
      .filter((ev) => (query.actorId ? ev.actorId === query.actorId : true))
      .filter((ev) => (query.operation ? ev.operation === query.operation : true))
      .filter((ev) => (query.from ? ev.createdAt >= query.from : true))
      .filter((ev) => (query.to ? ev.createdAt <= query.to : true))
      .filter((ev) => {
        if (params.includePrivate || !ev.isPrivate) return true;
        return params.viewerMemberId !== null && ev.memberId === params.viewerMemberId;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));

    const afterCursor = (() => {
      if (!query.cursor) return filtered;
      const [cTime, cId] = query.cursor.split('|');
      if (!cTime || !cId) return filtered;
      return filtered.filter(
        (ev) => ev.createdAt < cTime || (ev.createdAt === cTime && ev.id < cId),
      );
    })();

    const hasMore = afterCursor.length > params.limit;
    const slice = hasMore ? afterCursor.slice(0, params.limit) : afterCursor;
    const last = slice[slice.length - 1];
    return {
      rows: slice.map((ev) => ({
        ...ev,
        memberName: this.membersMap.get(ev.memberId)?.fullName ?? ev.memberId,
      })),
      nextCursor: hasMore && last ? `${last.createdAt}|${last.id}` : null,
    };
  }

  async listMemberScoreChangeEventsForPeriod(
    memberId: string,
    period: string,
  ): Promise<ScoreChangeEventRow[]> {
    return this.changeEvents
      .filter((ev) => ev.memberId === memberId && ev.scoringPeriod === period)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
      .map((ev) => ({ ...ev }));
  }

  async insertAuditLog(audit: ScoringAuditLogRow): Promise<void> {
    this.auditLogs.push({ ...audit });
  }

  async listExportPeriods(): Promise<string[]> {
    const periods = new Set<string>();
    for (const s of this.summariesMap.values()) {
      if (s.scoringPeriod) periods.add(s.scoringPeriod);
    }
    for (const l of this.ledgerMap.values()) {
      if (l.scoringPeriod) periods.add(l.scoringPeriod);
    }
    return [...periods].sort((a, b) => b.localeCompare(a));
  }

  async listAllRules(): Promise<ScoringRuleRow[]> {
    return [...this.rulesMap.values()]
      .sort((a, b) => a.pillar.localeCompare(b.pillar) || a.ruleCode.localeCompare(b.ruleCode))
      .map((r) => ({ ...r }));
  }

  async listEventsForExport(period?: string): Promise<ScoringEventRow[]> {
    return [...this.eventsMap.values()]
      .filter((e) => (period ? e.scoringPeriod === period : true))
      .sort(
        (a, b) => b.eventDate.localeCompare(a.eventDate) || b.createdAt.localeCompare(a.createdAt),
      )
      .map((e) => ({ ...e }));
  }

  async listSummariesForExport(period?: string): Promise<MemberScoreSummaryRow[]> {
    return [...this.summariesMap.values()]
      .filter((s) => (period ? s.scoringPeriod === period : true))
      .map((s) => ({ ...s }));
  }

  async listFullLedgerForExport(period?: string): Promise<EnrichedMemberLedgerRow[]> {
    return [...this.ledgerMap.values()]
      .filter((l) => (period ? l.scoringPeriod === period : true))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((l) => this.enrichWithMember(l));
  }
}
