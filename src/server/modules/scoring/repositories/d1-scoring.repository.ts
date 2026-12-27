import type { D1Database, D1PreparedStatement, D1Result } from '@cloudflare/workers-types';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import {
  CONFIGURABLE_CAPABILITIES,
  DEFAULT_LC_CONFIG,
  isImmutableTarget,
  isOfficialSeatTier,
  resolveEffectiveCapabilities,
  type MembershipStatus,
  type OfficialSeatTier,
  type SeatCapabilities,
} from '@shared/constants';
import { computeSummaryTotals } from '@shared/domain/scoring';
import type {
  LcConfigPublic,
  OrgUnit,
  ReconcileSummariesResult,
  ScoreAuditQuery,
} from '@shared/types';
import type { AppDatabase } from '../../../core/db/client';
import {
  idempotencyKeys,
  lcConfig,
  memberCapabilityOverrides,
  officeSeats,
  orgUnits,
  seatCapabilityOverrides,
  sessions,
  tierCapabilities,
  users,
} from '../../../core/db/schema';
import type {
  IdempotencyRecordInput,
  StoredIdempotencyRecord,
} from '../../../core/idempotency/idempotency.service';
import {
  ConflictError,
  NotFoundError,
  PreconditionFailedError,
} from '../../../core/errors/domain-errors';
import {
  memberScoreSummaries,
  scoreChangeEvents,
  scoreLedger,
  scoringAuditLogs,
  scoringEvents,
  scoringMembers,
  scoringRules,
  type MemberScoreSummaryRow,
  type ScoreChangeEventRow,
  type ScoreLedgerRow,
  type ScoringAuditLogRow,
  type ScoringEventRow,
  type ScoringMemberRow,
  type ScoringRuleRow,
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
  ProposalClaimGuard,
  RejectEventBatchAtomicCommand,
  ReplaceLedgerEntryAtomicCommand,
  ReviewClaimAtomicCommand,
  SubmitEventBatchAtomicCommand,
  UpsertMemberRecord,
} from './scoring.repository.types';

function isUniqueConstraintError(error: unknown, marker: string): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  return msg.includes(marker.toLowerCase()) || msg.includes('unique constraint failed');
}

function mapOrgUnitRow(row: typeof orgUnits.$inferSelect): OrgUnit {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    kind: row.kind,
    accentToken: row.accentToken,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

interface SqlGuardClause {
  readonly sqlFromWhere: string;
  readonly bindings: readonly (string | number)[];
}

function eventGuardClause(eventId: string, mutationId: string): SqlGuardClause {
  return {
    sqlFromWhere: 'FROM scoring_events WHERE id = ? AND last_mutation_id = ?',
    bindings: [eventId, mutationId],
  };
}

function proposalGuardClause(proposalId: string, mutationId: string): SqlGuardClause {
  return {
    sqlFromWhere: 'FROM assistant_proposals WHERE id = ? AND last_mutation_id = ?',
    bindings: [proposalId, mutationId],
  };
}

function ledgerReviewGuardClause(
  claimId: string,
  status: 'APPROVED' | 'REJECTED',
  reviewedAt: string,
): SqlGuardClause {
  return {
    sqlFromWhere: 'FROM score_ledger WHERE id = ? AND status = ? AND reviewed_at = ?',
    bindings: [claimId, status, reviewedAt],
  };
}

export class D1ScoringRepository implements IScoringRepository {
  readonly supportsAtomicProposalClaim = true;

  constructor(
    private readonly db: AppDatabase,
    private readonly d1: D1Database,
  ) {}

  private buildAuditStmt(audit: ScoringAuditLogRow, guard?: SqlGuardClause): D1PreparedStatement {
    const baseBindings: (string | number | null)[] = [
      audit.id,
      audit.entityType,
      audit.entityId,
      audit.actorId,
      audit.actorSeat,
      audit.actorRole,
      audit.action,
      audit.diffJson,
      audit.requestId,
      audit.createdAt,
    ];
    if (guard) {
      return this.d1
        .prepare(
          `INSERT INTO scoring_audit_log (id, entity_type, entity_id, actor_id, actor_seat, actor_role, action, diff_json, request_id, created_at)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
           ${guard.sqlFromWhere}`,
        )
        .bind(...baseBindings, ...guard.bindings);
    }
    return this.d1
      .prepare(
        `INSERT INTO scoring_audit_log (id, entity_type, entity_id, actor_id, actor_seat, actor_role, action, diff_json, request_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(...baseBindings);
  }

  private buildScoreChangeEventStmt(
    ev: ScoreChangeEventRow,
    opts?: { priorDeltaX100?: number; guard?: SqlGuardClause },
  ): D1PreparedStatement {
    const priorDelta = opts?.priorDeltaX100 ?? 0;
    const afterDelta = priorDelta + ev.deltaPointsX100;
    const bindings: (string | number | null)[] = [
      ev.id,
      ev.memberId,
      ev.scoringPeriod,
      ev.eventId,
      ev.ledgerIdsJson,
      ev.operation,
      ev.pillar,
      ev.isPrivate ? 1 : 0,
      ev.memberId,
      ev.scoringPeriod,
      priorDelta,
      ev.deltaPointsX100,
      ev.memberId,
      ev.scoringPeriod,
      afterDelta,
      ev.reason,
      ev.source,
      ev.actorId,
      ev.actorSeat,
      ev.actorRole,
      ev.requestId,
      ev.proposalId,
      ev.createdAt,
    ];
    const fromWhere = opts?.guard ? ` ${opts.guard.sqlFromWhere}` : '';
    if (opts?.guard) {
      bindings.push(...opts.guard.bindings);
    }
    return this.d1
      .prepare(
        `INSERT INTO score_change_events (
          id, member_id, scoring_period, event_id, ledger_ids_json, operation, pillar,
          is_private, before_total_x100, delta_points_x100, after_total_x100, reason,
          source, actor_id, actor_seat, actor_role, request_id, proposal_id, created_at
        ) SELECT ?, ?, ?, ?, ?, ?, ?, ?,
                 COALESCE((SELECT raw_total_x100 FROM member_score_summaries WHERE member_id = ? AND scoring_period = ?), 0) + ?,
                 ?,
                 COALESCE((SELECT raw_total_x100 FROM member_score_summaries WHERE member_id = ? AND scoring_period = ?), 0) + ?,
                 ?, ?, ?, ?, ?, ?, ?, ?${fromWhere}`,
      )
      .bind(...bindings);
  }

  private buildProposalClaimStmt(
    claim: ProposalClaimGuard,
    auditId: string,
    ledgerIds: readonly string[],
  ): D1PreparedStatement {
    return this.d1
      .prepare(
        `UPDATE assistant_proposals
         SET status = 'CONFIRMED', committed_audit_id = ?, committed_ledger_ids = ?,
             last_mutation_id = ?, updated_at = ?
         WHERE id = ? AND actor_id = ? AND status = 'PENDING'
           AND expires_at > ? AND state_fingerprint = ?`,
      )
      .bind(
        auditId,
        JSON.stringify(ledgerIds),
        claim.nextMutationId,
        claim.nowIso,
        claim.proposalId,
        claim.actorId,
        claim.nowIso,
        claim.stateFingerprint,
      );
  }

  private buildGuardedAuditStmt(
    eventId: string,
    mutationId: string,
    audit: ScoringAuditLogRow,
  ): D1PreparedStatement {
    return this.d1
      .prepare(
        `INSERT INTO scoring_audit_log (id, entity_type, entity_id, actor_id, actor_seat, actor_role, action, diff_json, request_id, created_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
         FROM scoring_events WHERE id = ? AND last_mutation_id = ?`,
      )
      .bind(
        audit.id,
        audit.entityType,
        audit.entityId,
        audit.actorId,
        audit.actorSeat,
        audit.actorRole,
        audit.action,
        audit.diffJson,
        audit.requestId,
        audit.createdAt,
        eventId,
        mutationId,
      );
  }

  private buildIdempotencyStmt(
    idemp: IdempotencyRecordInput,
    guard?: SqlGuardClause,
  ): D1PreparedStatement {
    const baseBindings: (string | number)[] = [
      idemp.key,
      idemp.userId,
      idemp.route,
      idemp.requestHash,
      idemp.responseCode,
      idemp.responseBody,
      idemp.createdAt,
      idemp.expiresAt,
    ];
    if (guard) {
      return this.d1
        .prepare(
          `INSERT INTO idempotency_keys (key, user_id, route, request_hash, response_code, response_body, created_at, expires_at)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?
           ${guard.sqlFromWhere}`,
        )
        .bind(...baseBindings, ...guard.bindings);
    }
    return this.d1
      .prepare(
        `INSERT INTO idempotency_keys (key, user_id, route, request_hash, response_code, response_body, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(...baseBindings);
  }

  private buildGuardedIdempotencyStmt(
    eventId: string,
    mutationId: string,
    idemp: IdempotencyRecordInput,
  ): D1PreparedStatement {
    return this.buildIdempotencyStmt(idemp, eventGuardClause(eventId, mutationId));
  }

  private buildInsertLedgerStmt(e: ScoreLedgerRow, guard?: SqlGuardClause): D1PreparedStatement {
    const baseBindings: (string | number | null)[] = [
      e.id,
      e.eventId,
      e.memberId,
      e.ruleId,
      e.scoringPeriod,
      e.pillar,
      e.entryType,
      e.modifier,
      e.computedPointsX100,
      e.status,
      e.isPrivate ? 1 : 0,
      e.proofUrl,
      e.notes,
      e.reversedEntryId,
      e.streakMilestoneKey,
      e.submittedById,
      e.reviewedById,
      e.reviewedAt,
      e.createdAt,
    ];
    if (guard) {
      return this.d1
        .prepare(
          `INSERT INTO score_ledger (
            id, event_id, member_id, rule_id, scoring_period, pillar, entry_type, modifier,
            computed_points_x100, status, is_private, proof_url, notes, reversed_entry_id,
            streak_milestone_key, submitted_by_id, reviewed_by_id, reviewed_at, created_at
          ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
            ${guard.sqlFromWhere}`,
        )
        .bind(...baseBindings, ...guard.bindings);
    }

    return this.d1
      .prepare(
        `INSERT INTO score_ledger (
          id, event_id, member_id, rule_id, scoring_period, pillar, entry_type, modifier,
          computed_points_x100, status, is_private, proof_url, notes, reversed_entry_id,
          streak_milestone_key, submitted_by_id, reviewed_by_id, reviewed_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(...baseBindings);
  }

  private buildSummaryDeltaStmt(
    d: PillarDelta,
    updatedAt: string,
    guard?: SqlGuardClause,
  ): D1PreparedStatement {
    const rawDelta =
      d.repDeltaX100 + d.mgrDeltaX100 + d.coreDeltaX100 + d.discDeltaX100 + d.behavDeltaX100;
    const weightedDelta = Math.round(
      (d.repDeltaX100 * 3000 +
        d.mgrDeltaX100 * 2000 +
        d.coreDeltaX100 * 4000 +
        d.discDeltaX100 * 500 +
        d.behavDeltaX100 * 500) /
        10_000,
    );
    const publicDelta = d.repDeltaX100 + d.mgrDeltaX100 + d.coreDeltaX100;

    const selectPart = guard
      ? `SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? ${guard.sqlFromWhere}`
      : `SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?`;

    const bindings: (string | number)[] = [
      d.memberId,
      d.scoringPeriod,
      d.repDeltaX100,
      d.mgrDeltaX100,
      d.coreDeltaX100,
      d.discDeltaX100,
      d.behavDeltaX100,
      rawDelta,
      weightedDelta,
      publicDelta,
      d.countDelta,
      updatedAt,
    ];
    if (guard) {
      bindings.push(...guard.bindings);
    }

    return this.d1
      .prepare(
        `INSERT INTO member_score_summaries (
          member_id, scoring_period, rep_points_x100, mgr_points_x100, core_points_x100,
          disc_points_x100, behav_points_x100, raw_total_x100, weighted_total_x100,
          public_total_x100, approved_entry_count, updated_at
        ) ${selectPart}
        ON CONFLICT(member_id, scoring_period) DO UPDATE SET
          rep_points_x100 = rep_points_x100 + excluded.rep_points_x100,
          mgr_points_x100 = mgr_points_x100 + excluded.mgr_points_x100,
          core_points_x100 = core_points_x100 + excluded.core_points_x100,
          disc_points_x100 = disc_points_x100 + excluded.disc_points_x100,
          behav_points_x100 = behav_points_x100 + excluded.behav_points_x100,
          raw_total_x100 = raw_total_x100 + excluded.raw_total_x100,
          weighted_total_x100 = CAST(ROUND(
            ((rep_points_x100 + excluded.rep_points_x100) * 3000 +
             (mgr_points_x100 + excluded.mgr_points_x100) * 2000 +
             (core_points_x100 + excluded.core_points_x100) * 4000 +
             (disc_points_x100 + excluded.disc_points_x100) * 500 +
             (behav_points_x100 + excluded.behav_points_x100) * 500) / 10000.0
          ) AS INTEGER),
          public_total_x100 = public_total_x100 + excluded.public_total_x100,
          approved_entry_count = approved_entry_count + excluded.approved_entry_count,
          updated_at = excluded.updated_at`,
      )
      .bind(...bindings);
  }

  async findIdempotencyRecord(
    key: string,
    userId: string,
    route: string,
    nowIso: string,
  ): Promise<StoredIdempotencyRecord | null> {
    const [row] = await this.db
      .select({
        requestHash: idempotencyKeys.requestHash,
        responseCode: idempotencyKeys.responseCode,
        responseBody: idempotencyKeys.responseBody,
      })
      .from(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.key, key),
          eq(idempotencyKeys.userId, userId),
          eq(idempotencyKeys.route, route),
          sql`${idempotencyKeys.expiresAt} >= ${nowIso}`,
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async pruneExpiredIdempotencyKeys(nowIso: string, limit = 20): Promise<void> {
    await this.d1
      .prepare(
        'DELETE FROM idempotency_keys WHERE rowid IN (SELECT rowid FROM idempotency_keys WHERE expires_at < ? LIMIT ?)',
      )
      .bind(nowIso, limit)
      .run();
  }

  async getLcPolicy(): Promise<LcConfigPublic> {
    const [row] = await this.db.select().from(lcConfig).where(eq(lcConfig.id, 'default')).limit(1);
    if (!row) return { ...DEFAULT_LC_CONFIG };
    return {
      officerBookingEnabled: row.officerBookingEnabled,
      pnsddFollowsOfficerFreeze: row.pnsddFollowsOfficerFreeze,
      bookingFreezeNotice: row.bookingFreezeNotice,
      maxAdvanceBookingDays: row.maxAdvanceBookingDays,
      relocationsEnabled: row.relocationsEnabled,
      scoringAggregationMode: row.scoringAggregationMode,
      activeScoringPeriod: row.activeScoringPeriod,
      scoringSubmissionsEnabled: row.scoringSubmissionsEnabled,
    };
  }

  async findOrgUnitById(id: string): Promise<OrgUnit | null> {
    const [row] = await this.db.select().from(orgUnits).where(eq(orgUnits.id, id)).limit(1);
    return row ? mapOrgUnitRow(row) : null;
  }

  async listOrgUnits(): Promise<OrgUnit[]> {
    const rows = await this.db
      .select()
      .from(orgUnits)
      .where(eq(orgUnits.isActive, true))
      .orderBy(asc(orgUnits.kind), asc(orgUnits.code));
    return rows.map(mapOrgUnitRow);
  }

  async listActiveRules(): Promise<ScoringRuleRow[]> {
    return this.db
      .select()
      .from(scoringRules)
      .where(eq(scoringRules.isActive, true))
      .orderBy(asc(scoringRules.pillar), asc(scoringRules.category), asc(scoringRules.level));
  }

  async findRuleById(id: string): Promise<ScoringRuleRow | null> {
    const [row] = await this.db.select().from(scoringRules).where(eq(scoringRules.id, id)).limit(1);
    return row ?? null;
  }

  async findRuleByCode(code: string): Promise<ScoringRuleRow | null> {
    const [row] = await this.db
      .select()
      .from(scoringRules)
      .where(eq(scoringRules.ruleCode, code))
      .limit(1);
    return row ?? null;
  }

  async findRulesByIds(ids: readonly string[]): Promise<ScoringRuleRow[]> {
    if (ids.length === 0) return [];
    const unique = [...new Set(ids)];
    const results: ScoringRuleRow[] = [];
    for (let i = 0; i < unique.length; i += 80) {
      const chunk = unique.slice(i, i + 80);
      const rows = await this.db.select().from(scoringRules).where(inArray(scoringRules.id, chunk));
      results.push(...rows);
    }
    return results;
  }

  async listMembers(params: {
    q?: string;
    orgUnitId?: string;
    includeInactive?: boolean;
    limit?: number;
  }): Promise<ScoringMemberRow[]> {
    const conditions = [];
    if (!params.includeInactive) {
      conditions.push(eq(scoringMembers.isActive, true));
    }
    if (params.orgUnitId) {
      conditions.push(eq(scoringMembers.orgUnitId, params.orgUnitId));
    }
    if (params.q && params.q.trim().length > 0) {
      const needle = `%${params.q.trim().toLowerCase()}%`;
      conditions.push(
        or(
          sql`lower(${scoringMembers.id}) LIKE ${needle}`,
          sql`${scoringMembers.normalizedName} LIKE ${needle}`,
          sql`lower(${scoringMembers.searchAliasesJson}) LIKE ${needle}`,
          sql`lower(${scoringMembers.email}) LIKE ${needle}`,
        ),
      );
    }
    const base = this.db.select().from(scoringMembers);
    const filtered = conditions.length > 0 ? base.where(and(...conditions)) : base;
    return filtered.orderBy(asc(scoringMembers.fullName)).limit(params.limit ?? 100);
  }

  async findMemberById(id: string): Promise<ScoringMemberRow | null> {
    const [row] = await this.db
      .select()
      .from(scoringMembers)
      .where(eq(scoringMembers.id, id))
      .limit(1);
    return row ?? null;
  }

  async findMembersByIds(ids: readonly string[]): Promise<ScoringMemberRow[]> {
    if (ids.length === 0) return [];
    const unique = [...new Set(ids)];
    const results: ScoringMemberRow[] = [];
    for (let i = 0; i < unique.length; i += 80) {
      const chunk = unique.slice(i, i + 80);
      const rows = await this.db
        .select()
        .from(scoringMembers)
        .where(inArray(scoringMembers.id, chunk));
      results.push(...rows);
    }
    return results;
  }

  async findMemberByEmail(email: string): Promise<ScoringMemberRow | null> {
    const [row] = await this.db
      .select()
      .from(scoringMembers)
      .where(sql`lower(${scoringMembers.email}) = ${email.trim().toLowerCase()}`)
      .limit(1);
    return row ?? null;
  }

  async getMemberSecurityContext(memberId: string): Promise<MemberSecurityContext | null> {
    const member = await this.findMemberById(memberId);
    if (!member) return null;

    const normalizedEmail = member.email.trim().toLowerCase();
    const [lcConfigRow, memberTierPolicyRow, memberOverrideRow, activeSeatRow] =
      await Promise.all([
        this.db.select().from(lcConfig).where(eq(lcConfig.id, 'default')).limit(1).then((r) => r[0] ?? null),
        this.db
          .select()
          .from(tierCapabilities)
          .where(eq(tierCapabilities.tier, member.roleTier))
          .limit(1)
          .then((r) => r[0] ?? null),
        this.db
          .select()
          .from(memberCapabilityOverrides)
          .where(eq(memberCapabilityOverrides.memberId, member.id))
          .limit(1)
          .then((r) => r[0] ?? null),
        this.db
          .select()
          .from(officeSeats)
          .where(and(sql`lower(${officeSeats.assignedEmail}) = ${normalizedEmail}`, eq(officeSeats.isActive, true)))
          .limit(1)
          .then((r) => r[0] ?? null),
      ]);

    const memberEffective = resolveEffectiveCapabilities({
      tier: member.roleTier,
      tierPolicy: memberTierPolicyRow,
      seatOverride: memberOverrideRow,
      lcConfig: lcConfigRow ?? DEFAULT_LC_CONFIG,
    });

    if (!activeSeatRow || isImmutableTarget(activeSeatRow) || !isOfficialSeatTier(activeSeatRow.tier)) {
      return {
        activeSeatTier: null,
        effectiveCapabilities: memberEffective,
      };
    }

    const activeSeatTier: OfficialSeatTier = activeSeatRow.tier;
    const [seatTierPolicyRow, seatOverrideRow] = await Promise.all([
      this.db
        .select()
        .from(tierCapabilities)
        .where(eq(tierCapabilities.tier, activeSeatTier))
        .limit(1)
        .then((r) => r[0] ?? null),
      this.db
        .select()
        .from(seatCapabilityOverrides)
        .where(eq(seatCapabilityOverrides.seatCode, activeSeatRow.seatCode))
        .limit(1)
        .then((r) => r[0] ?? null),
    ]);

    const seatEffective = resolveEffectiveCapabilities({
      tier: activeSeatTier,
      tierPolicy: seatTierPolicyRow,
      seatOverride: seatOverrideRow,
      lcConfig: lcConfigRow ?? DEFAULT_LC_CONFIG,
    });

    const effectiveCapabilities: SeatCapabilities = { ...memberEffective };
    for (const { key } of CONFIGURABLE_CAPABILITIES) {
      effectiveCapabilities[key] = memberEffective[key] || seatEffective[key];
    }

    return {
      activeSeatTier,
      effectiveCapabilities,
    };
  }

  async upsertMembersAtomic(
    rows: readonly UpsertMemberRecord[],
    audit: ScoringAuditLogRow,
    idempotency?: IdempotencyRecordInput,
    revokeSessionsForEmails?: readonly string[],
  ): Promise<{ created: number; updated: number }> {
    const existingIds = new Set<string>();
    const existingRows = await this.findMembersByIds(rows.map((r) => r.id));
    for (const row of existingRows) {
      existingIds.add(row.id);
    }

    const statements: D1PreparedStatement[] = rows.map((r) =>
      this.d1
        .prepare(
          `INSERT INTO scoring_members (id, full_name, normalized_name, search_aliases_json, email, org_unit_id, membership_status, scoring_eligible, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             full_name = excluded.full_name,
             normalized_name = excluded.normalized_name,
             search_aliases_json = excluded.search_aliases_json,
             email = excluded.email,
             org_unit_id = excluded.org_unit_id,
             membership_status = excluded.membership_status,
             scoring_eligible = excluded.scoring_eligible,
             is_active = excluded.is_active,
             updated_at = excluded.updated_at`,
        )
        .bind(
          r.id,
          r.fullName,
          r.normalizedName,
          r.searchAliasesJson ?? '[]',
          r.email,
          r.orgUnitId,
          r.membershipStatus,
          r.scoringEligible ? 1 : 0,
          r.isActive ? 1 : 0,
          r.nowIso,
          r.nowIso,
        ),
    );
    statements.push(this.buildAuditStmt(audit));
    if (idempotency) statements.push(this.buildIdempotencyStmt(idempotency));

    const uniqueEmails = [
      ...new Set(
        (revokeSessionsForEmails ?? [])
          .map((e) => e.trim().toLowerCase())
          .filter((e) => e.length > 0),
      ),
    ];
    for (let i = 0; i < uniqueEmails.length; i += 80) {
      const chunk = uniqueEmails.slice(i, i + 80);
      const placeholders = chunk.map(() => '?').join(', ');
      statements.push(
        this.d1
          .prepare(
            `DELETE FROM session WHERE user_id IN (SELECT id FROM user WHERE lower(email) IN (${placeholders}))`,
          )
          .bind(...chunk),
      );
    }

    try {
      await this.d1.batch(statements);
    } catch (error) {
      if (isUniqueConstraintError(error, 'scoring_members.email')) {
        throw new ConflictError('One or more emails are already bound to another member ID');
      }
      throw error;
    }

    const updated = rows.filter((r) => existingIds.has(r.id)).length;
    return { created: rows.length - updated, updated };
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
    const updateOp = this.db.update(scoringMembers).set(patch).where(eq(scoringMembers.id, id));
    const auditOp = this.db.insert(scoringAuditLogs).values(audit);

    try {
      if (revokeSessionsForEmail) {
        const userSubquery = this.db
          .select({ id: users.id })
          .from(users)
          .where(sql`lower(${users.email}) = ${revokeSessionsForEmail.toLowerCase()}`);
        const revokeOp = this.db.delete(sessions).where(inArray(sessions.userId, userSubquery));
        await this.db.batch([updateOp, auditOp, revokeOp]);
      } else {
        await this.db.batch([updateOp, auditOp]);
      }
    } catch (error) {
      if (isUniqueConstraintError(error, 'scoring_members.email')) {
        throw new ConflictError('Email is already assigned to another member');
      }
      throw error;
    }
    const updated = await this.findMemberById(id);
    if (!updated) throw new NotFoundError(`Member "${id}" not found`);
    return updated;
  }

  async submitEventBatchAtomic(cmd: SubmitEventBatchAtomicCommand): Promise<ScoringEventRow> {
    const ev = cmd.event;
    const statements: D1PreparedStatement[] = [
      this.d1
        .prepare(
          `INSERT INTO scoring_events (
            id, title, org_unit_id, event_date, scoring_period, category, level, has_physical_pair,
            proof_url, submitted_by_id, submitted_by_seat, status, reviewed_by_id, reviewed_at,
            rejection_reason, version, last_mutation_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          ev.id,
          ev.title,
          ev.orgUnitId,
          ev.eventDate,
          ev.scoringPeriod,
          ev.category,
          ev.level,
          ev.hasPhysicalPair ? 1 : 0,
          ev.proofUrl,
          ev.submittedById,
          ev.submittedBySeat,
          ev.status,
          ev.reviewedById,
          ev.reviewedAt,
          ev.rejectionReason,
          ev.version,
          ev.lastMutationId,
          ev.createdAt,
          ev.updatedAt,
        ),
    ];

    for (const entry of cmd.entries) {
      statements.push(this.buildInsertLedgerStmt(entry));
    }
    statements.push(this.buildAuditStmt(cmd.audit));
    if (cmd.idempotency) {
      statements.push(this.buildIdempotencyStmt(cmd.idempotency));
    }

    try {
      await this.d1.batch(statements);
    } catch (error) {
      if (isUniqueConstraintError(error, 'uq_ledger_event_member_rule')) {
        throw new ConflictError('Duplicate member and role entry in the same event');
      }
      throw error;
    }

    const loaded = await this.findEventById(ev.id);
    if (!loaded) throw new Error('Failed to load scoring event after batch commit');
    return loaded;
  }

  async approveEventBatchAtomic(cmd: ApproveEventBatchAtomicCommand): Promise<ScoringEventRow> {
    const guard = eventGuardClause(cmd.eventId, cmd.nextMutationId);
    const statements: D1PreparedStatement[] = [];
    const proposalOffset = cmd.proposalClaim ? 1 : 0;

    if (cmd.proposalClaim) {
      const committedLedgerIds = cmd.changeEvents.flatMap((ev) => {
        try {
          return JSON.parse(ev.ledgerIdsJson) as string[];
        } catch {
          return [];
        }
      });
      statements.push(
        this.buildProposalClaimStmt(
          cmd.proposalClaim,
          cmd.changeEvents[0]?.id ?? cmd.eventId,
          committedLedgerIds,
        ),
      );
    }

    const updateEventSql = cmd.proposalClaim
      ? `UPDATE scoring_events
         SET status = 'APPROVED', reviewed_by_id = ?, reviewed_at = ?, version = version + 1,
             last_mutation_id = ?, updated_at = ?
         WHERE id = ? AND status = 'PENDING' AND version = ?
           AND EXISTS (SELECT 1 FROM assistant_proposals WHERE id = ? AND last_mutation_id = ?)`
      : `UPDATE scoring_events
         SET status = 'APPROVED', reviewed_by_id = ?, reviewed_at = ?, version = version + 1,
             last_mutation_id = ?, updated_at = ?
         WHERE id = ? AND status = 'PENDING' AND version = ?`;
    const updateEventBindings: (string | number)[] = [
      cmd.reviewedById,
      cmd.reviewedAt,
      cmd.nextMutationId,
      cmd.reviewedAt,
      cmd.eventId,
      cmd.expectedVersion,
    ];
    if (cmd.proposalClaim) {
      updateEventBindings.push(cmd.proposalClaim.proposalId, cmd.proposalClaim.nextMutationId);
    }
    statements.push(this.d1.prepare(updateEventSql).bind(...updateEventBindings));

    for (const upd of cmd.ledgerUpdates) {
      statements.push(
        this.d1
          .prepare(
            `UPDATE score_ledger
             SET rule_id = ?, pillar = ?, modifier = ?, computed_points_x100 = ?,
                 is_private = ?, status = ?, notes = ?, reviewed_by_id = ?, reviewed_at = ?
             WHERE id = ? AND event_id = ? AND EXISTS (
               SELECT 1 FROM scoring_events WHERE id = ? AND last_mutation_id = ?
             )`,
          )
          .bind(
            upd.ruleId,
            upd.pillar,
            upd.modifier,
            upd.computedPointsX100,
            upd.isPrivate ? 1 : 0,
            upd.status,
            upd.notes,
            cmd.reviewedById,
            cmd.reviewedAt,
            upd.id,
            cmd.eventId,
            cmd.eventId,
            cmd.nextMutationId,
          ),
      );
    }

    for (const extra of cmd.extraApprovedEntries) {
      statements.push(this.buildInsertLedgerStmt(extra, guard));
    }

    // Insert score_change_events BEFORE member_score_summaries upserts so SQL reads pre-commit totals
    const priorDeltaByMember = new Map<string, number>();
    for (const changeEv of cmd.changeEvents) {
      const key = `${changeEv.memberId}::${changeEv.scoringPeriod}`;
      const priorDeltaX100 = priorDeltaByMember.get(key) ?? 0;
      statements.push(this.buildScoreChangeEventStmt(changeEv, { priorDeltaX100, guard }));
      priorDeltaByMember.set(key, priorDeltaX100 + changeEv.deltaPointsX100);
    }

    for (const delta of cmd.summaryDeltas) {
      statements.push(this.buildSummaryDeltaStmt(delta, cmd.reviewedAt, guard));
    }
    statements.push(this.buildGuardedAuditStmt(cmd.eventId, cmd.nextMutationId, cmd.audit));
    if (cmd.idempotency) {
      statements.push(
        this.buildGuardedIdempotencyStmt(cmd.eventId, cmd.nextMutationId, cmd.idempotency),
      );
    }

    const results: D1Result[] = await this.d1.batch(statements);
    if (cmd.proposalClaim && (results[0]?.meta?.changes ?? 0) === 0) {
      throw new ConflictError('Proposal is expired, cancelled, already confirmed, or stale');
    }
    const updatedChanges = results[proposalOffset]?.meta?.changes ?? 0;
    const current = await this.findEventById(cmd.eventId);
    if (updatedChanges === 0) {
      if (!current) throw new NotFoundError('Scoring event not found');
      throw new PreconditionFailedError(
        'This event was already reviewed or updated. Refresh the queue and try again.',
      );
    }
    if (!current) throw new Error('Event vanished after approval commit');
    return current;
  }

  async rejectEventBatchAtomic(cmd: RejectEventBatchAtomicCommand): Promise<ScoringEventRow> {
    const statements: D1PreparedStatement[] = [];
    const proposalOffset = cmd.proposalClaim ? 1 : 0;

    if (cmd.proposalClaim) {
      statements.push(this.buildProposalClaimStmt(cmd.proposalClaim, cmd.eventId, []));
    }

    const updateEventSql = cmd.proposalClaim
      ? `UPDATE scoring_events
         SET status = 'REJECTED', reviewed_by_id = ?, reviewed_at = ?, rejection_reason = ?,
             version = version + 1, last_mutation_id = ?, updated_at = ?
         WHERE id = ? AND status = 'PENDING' AND version = ?
           AND EXISTS (SELECT 1 FROM assistant_proposals WHERE id = ? AND last_mutation_id = ?)`
      : `UPDATE scoring_events
         SET status = 'REJECTED', reviewed_by_id = ?, reviewed_at = ?, rejection_reason = ?,
             version = version + 1, last_mutation_id = ?, updated_at = ?
         WHERE id = ? AND status = 'PENDING' AND version = ?`;
    const updateEventBindings: (string | number)[] = [
      cmd.reviewedById,
      cmd.reviewedAt,
      cmd.rejectionReason,
      cmd.nextMutationId,
      cmd.reviewedAt,
      cmd.eventId,
      cmd.expectedVersion,
    ];
    if (cmd.proposalClaim) {
      updateEventBindings.push(cmd.proposalClaim.proposalId, cmd.proposalClaim.nextMutationId);
    }

    statements.push(
      this.d1.prepare(updateEventSql).bind(...updateEventBindings),
      this.d1
        .prepare(
          `UPDATE score_ledger
           SET status = 'REJECTED', reviewed_by_id = ?, reviewed_at = ?
           WHERE event_id = ? AND status = 'PENDING' AND EXISTS (
             SELECT 1 FROM scoring_events WHERE id = ? AND last_mutation_id = ?
           )`,
        )
        .bind(cmd.reviewedById, cmd.reviewedAt, cmd.eventId, cmd.eventId, cmd.nextMutationId),
      this.buildGuardedAuditStmt(cmd.eventId, cmd.nextMutationId, cmd.audit),
    );

    if (cmd.idempotency) {
      statements.push(
        this.buildGuardedIdempotencyStmt(cmd.eventId, cmd.nextMutationId, cmd.idempotency),
      );
    }

    const results = await this.d1.batch(statements);
    if (cmd.proposalClaim && (results[0]?.meta?.changes ?? 0) === 0) {
      throw new ConflictError('Proposal is expired, cancelled, already confirmed, or stale');
    }
    const updatedChanges = results[proposalOffset]?.meta?.changes ?? 0;
    const current = await this.findEventById(cmd.eventId);
    if (updatedChanges === 0) {
      if (!current) throw new NotFoundError('Scoring event not found');
      throw new PreconditionFailedError(
        'This event was already reviewed or updated. Refresh the queue and try again.',
      );
    }
    if (!current) throw new Error('Event vanished after rejection commit');
    return current;
  }

  async submitClaimAtomic(
    entry: ScoreLedgerRow,
    audit: ScoringAuditLogRow,
    idempotency?: IdempotencyRecordInput,
  ): Promise<ScoreLedgerRow> {
    const statements: D1PreparedStatement[] = [
      this.buildInsertLedgerStmt(entry),
      this.buildAuditStmt(audit),
    ];
    if (idempotency) statements.push(this.buildIdempotencyStmt(idempotency));
    await this.d1.batch(statements);
    return entry;
  }

  async reviewClaimAtomic(cmd: ReviewClaimAtomicCommand): Promise<ScoreLedgerRow> {
    const nextStatus: 'APPROVED' | 'REJECTED' = cmd.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    const claimGuard = ledgerReviewGuardClause(cmd.claimId, nextStatus, cmd.reviewedAt);
    const statements: D1PreparedStatement[] = [];
    const proposalOffset = cmd.proposalClaim ? 1 : 0;

    if (cmd.proposalClaim) {
      statements.push(
        this.buildProposalClaimStmt(
          cmd.proposalClaim,
          cmd.decision === 'APPROVE' ? cmd.changeEvent.id : cmd.claimId,
          [cmd.claimId],
        ),
      );
    }

    const updateClaimSql = cmd.proposalClaim
      ? `UPDATE score_ledger
         SET status = ?, modifier = ?, computed_points_x100 = ?, notes = ?,
             reviewed_by_id = ?, reviewed_at = ?
         WHERE id = ? AND entry_type = 'CLAIM' AND status = 'PENDING'
           AND EXISTS (SELECT 1 FROM assistant_proposals WHERE id = ? AND last_mutation_id = ?)`
      : `UPDATE score_ledger
         SET status = ?, modifier = ?, computed_points_x100 = ?, notes = ?,
             reviewed_by_id = ?, reviewed_at = ?
         WHERE id = ? AND entry_type = 'CLAIM' AND status = 'PENDING'`;
    const updateClaimBindings: (string | number | null)[] = [
      nextStatus,
      cmd.modifier,
      cmd.computedPointsX100,
      cmd.notes,
      cmd.reviewedById,
      cmd.reviewedAt,
      cmd.claimId,
    ];
    if (cmd.proposalClaim) {
      updateClaimBindings.push(cmd.proposalClaim.proposalId, cmd.proposalClaim.nextMutationId);
    }
    statements.push(this.d1.prepare(updateClaimSql).bind(...updateClaimBindings));

    if (cmd.decision === 'APPROVE') {
      // Insert score_change_events BEFORE member_score_summaries upsert, both guarded on claim update
      statements.push(this.buildScoreChangeEventStmt(cmd.changeEvent, { guard: claimGuard }));
      statements.push(this.buildSummaryDeltaStmt(cmd.summaryDelta, cmd.reviewedAt, claimGuard));
    }

    statements.push(this.buildAuditStmt(cmd.audit, claimGuard));
    if (cmd.idempotency) {
      statements.push(this.buildIdempotencyStmt(cmd.idempotency, claimGuard));
    }

    const results = await this.d1.batch(statements);
    if (cmd.proposalClaim && (results[0]?.meta?.changes ?? 0) === 0) {
      throw new ConflictError('Proposal is expired, cancelled, already confirmed, or stale');
    }
    const changes = results[proposalOffset]?.meta?.changes ?? 0;
    const [row] = await this.db
      .select()
      .from(scoreLedger)
      .where(eq(scoreLedger.id, cmd.claimId))
      .limit(1);
    if (changes === 0) {
      if (!row) throw new NotFoundError('Claim not found');
      throw new PreconditionFailedError('This claim has already been reviewed');
    }
    if (!row) throw new Error('Claim vanished after review');
    return row;
  }

  async insertApprovedEntryAtomic(cmd: InsertApprovedEntryAtomicCommand): Promise<ScoreLedgerRow> {
    const proposalGuard = cmd.proposalClaim
      ? proposalGuardClause(cmd.proposalClaim.proposalId, cmd.proposalClaim.nextMutationId)
      : undefined;
    const statements: D1PreparedStatement[] = [];
    if (cmd.proposalClaim) {
      statements.push(
        this.buildProposalClaimStmt(cmd.proposalClaim, cmd.changeEvent.id, [cmd.entry.id]),
      );
    }
    // Insert ledger + score_change_events BEFORE summary upsert so SQL captures pre-commit balance
    statements.push(
      this.buildInsertLedgerStmt(cmd.entry, proposalGuard),
      this.buildScoreChangeEventStmt(cmd.changeEvent, { guard: proposalGuard }),
      this.buildSummaryDeltaStmt(cmd.summaryDelta, cmd.entry.createdAt, proposalGuard),
      this.buildAuditStmt(cmd.audit, proposalGuard),
    );
    if (cmd.idempotency) {
      statements.push(this.buildIdempotencyStmt(cmd.idempotency, proposalGuard));
    }

    try {
      const results = await this.d1.batch(statements);
      if (cmd.proposalClaim && (results[0]?.meta?.changes ?? 0) === 0) {
        throw new ConflictError('Proposal is expired, cancelled, already confirmed, or stale');
      }
    } catch (error) {
      if (isUniqueConstraintError(error, 'uq_ledger_single_reversal')) {
        throw new ConflictError('This ledger entry has already been reversed');
      }
      if (isUniqueConstraintError(error, 'uq_ledger_streak_milestone')) {
        throw new ConflictError('This streak milestone has already been awarded');
      }
      throw error;
    }

    return cmd.entry;
  }

  async replaceLedgerEntryAtomic(
    cmd: ReplaceLedgerEntryAtomicCommand,
  ): Promise<{ reversal: ScoreLedgerRow; replacement: ScoreLedgerRow }> {
    const proposalGuard = cmd.proposalClaim
      ? proposalGuardClause(cmd.proposalClaim.proposalId, cmd.proposalClaim.nextMutationId)
      : undefined;
    const statements: D1PreparedStatement[] = [];
    if (cmd.proposalClaim) {
      statements.push(
        this.buildProposalClaimStmt(cmd.proposalClaim, cmd.changeEvent.id, [
          cmd.reversalEntry.id,
          cmd.replacementEntry.id,
        ]),
      );
    }
    // Insert ledger + score_change_events BEFORE summary upserts so SQL captures pre-commit balance
    statements.push(
      this.buildInsertLedgerStmt(cmd.reversalEntry, proposalGuard),
      this.buildInsertLedgerStmt(cmd.replacementEntry, proposalGuard),
      this.buildScoreChangeEventStmt(cmd.changeEvent, { guard: proposalGuard }),
      ...cmd.summaryDeltas.map((d) =>
        this.buildSummaryDeltaStmt(d, cmd.replacementEntry.createdAt, proposalGuard),
      ),
      this.buildAuditStmt(cmd.audit, proposalGuard),
    );
    if (cmd.idempotency) {
      statements.push(this.buildIdempotencyStmt(cmd.idempotency, proposalGuard));
    }

    try {
      const results = await this.d1.batch(statements);
      if (cmd.proposalClaim && (results[0]?.meta?.changes ?? 0) === 0) {
        throw new ConflictError('Proposal is expired, cancelled, already confirmed, or stale');
      }
    } catch (error) {
      if (isUniqueConstraintError(error, 'uq_ledger_single_reversal')) {
        throw new ConflictError('This ledger entry has already been reversed');
      }
      throw error;
    }

    return { reversal: cmd.reversalEntry, replacement: cmd.replacementEntry };
  }

  async reconcileSummariesAtomic(
    period: string,
    nowIso: string,
    audit: ScoringAuditLogRow,
  ): Promise<ReconcileSummariesResult> {
    const [allMembers, approvedRows, existingSummaries] = await Promise.all([
      this.db.select({ id: scoringMembers.id }).from(scoringMembers),
      this.db
        .select({
          memberId: scoreLedger.memberId,
          pillar: scoreLedger.pillar,
          points: scoreLedger.computedPointsX100,
        })
        .from(scoreLedger)
        .where(and(eq(scoreLedger.scoringPeriod, period), eq(scoreLedger.status, 'APPROVED'))),
      this.db
        .select()
        .from(memberScoreSummaries)
        .where(eq(memberScoreSummaries.scoringPeriod, period)),
    ]);

    const accum = new Map<
      string,
      { rep: number; mgr: number; core: number; disc: number; behav: number; count: number }
    >();
    for (const row of approvedRows) {
      const bucket = accum.get(row.memberId) ?? {
        rep: 0,
        mgr: 0,
        core: 0,
        disc: 0,
        behav: 0,
        count: 0,
      };
      if (row.pillar === 'REPRESENTATION') bucket.rep += row.points;
      else if (row.pillar === 'MANAGERIAL') bucket.mgr += row.points;
      else if (row.pillar === 'CORE_WORK') bucket.core += row.points;
      else if (row.pillar === 'DISCIPLINE') bucket.disc += row.points;
      else if (row.pillar === 'BEHAVIORS') bucket.behav += row.points;
      bucket.count += 1;
      accum.set(row.memberId, bucket);
    }

    const existingMap = new Map(existingSummaries.map((s) => [s.memberId, s]));
    const statements: D1PreparedStatement[] = [];
    let repaired = 0;

    for (const m of allMembers) {
      const b = accum.get(m.id) ?? { rep: 0, mgr: 0, core: 0, disc: 0, behav: 0, count: 0 };
      const totals = computeSummaryTotals({
        repPointsX100: b.rep,
        mgrPointsX100: b.mgr,
        corePointsX100: b.core,
        discPointsX100: b.disc,
        behavPointsX100: b.behav,
      });
      const prev = existingMap.get(m.id);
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

      if (matches) continue;
      if (!prev && b.count === 0) continue;

      repaired += 1;
      statements.push(
        this.d1
          .prepare(
            `INSERT INTO member_score_summaries (
              member_id, scoring_period, rep_points_x100, mgr_points_x100, core_points_x100,
              disc_points_x100, behav_points_x100, raw_total_x100, weighted_total_x100,
              public_total_x100, approved_entry_count, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(member_id, scoring_period) DO UPDATE SET
              rep_points_x100 = excluded.rep_points_x100,
              mgr_points_x100 = excluded.mgr_points_x100,
              core_points_x100 = excluded.core_points_x100,
              disc_points_x100 = excluded.disc_points_x100,
              behav_points_x100 = excluded.behav_points_x100,
              raw_total_x100 = excluded.raw_total_x100,
              weighted_total_x100 = excluded.weighted_total_x100,
              public_total_x100 = excluded.public_total_x100,
              approved_entry_count = excluded.approved_entry_count,
              updated_at = excluded.updated_at`,
          )
          .bind(
            m.id,
            period,
            b.rep,
            b.mgr,
            b.core,
            b.disc,
            b.behav,
            totals.rawTotalX100,
            totals.weightedTotalX100,
            totals.publicTotalX100,
            b.count,
            nowIso,
          ),
      );
    }

    statements.push(this.buildAuditStmt(audit));
    await this.d1.batch(statements);
    return { period, membersChecked: allMembers.length, membersRepaired: repaired };
  }

  async findEventById(id: string): Promise<ScoringEventRow | null> {
    const [row] = await this.db
      .select()
      .from(scoringEvents)
      .where(eq(scoringEvents.id, id))
      .limit(1);
    return row ?? null;
  }

  async listEventsBySubmitter(seatCode: string, limit = 50): Promise<ScoringEventRow[]> {
    return this.db
      .select()
      .from(scoringEvents)
      .where(eq(scoringEvents.submittedBySeat, seatCode))
      .orderBy(desc(scoringEvents.createdAt))
      .limit(limit);
  }

  async listPendingEvents(period?: string): Promise<ScoringEventRow[]> {
    const conditions = [eq(scoringEvents.status, 'PENDING')];
    if (period) conditions.push(eq(scoringEvents.scoringPeriod, period));
    return this.db
      .select()
      .from(scoringEvents)
      .where(and(...conditions))
      .orderBy(desc(scoringEvents.createdAt));
  }

  async listEventEntries(eventId: string): Promise<EnrichedMemberLedgerRow[]> {
    const rows = await this.db
      .select({
        ledger: scoreLedger,
        eventTitle: scoringEvents.title,
        ruleCode: scoringRules.ruleCode,
        category: scoringRules.category,
        roleName: scoringRules.roleName,
        level: scoringRules.level,
        memberName: scoringMembers.fullName,
        memberOrgUnitId: scoringMembers.orgUnitId,
      })
      .from(scoreLedger)
      .innerJoin(scoringRules, eq(scoreLedger.ruleId, scoringRules.id))
      .innerJoin(scoringMembers, eq(scoreLedger.memberId, scoringMembers.id))
      .leftJoin(scoringEvents, eq(scoreLedger.eventId, scoringEvents.id))
      .where(eq(scoreLedger.eventId, eventId))
      .orderBy(asc(scoringMembers.fullName));

    return rows.map((r) => ({
      ...r.ledger,
      eventTitle: r.eventTitle,
      ruleCode: r.ruleCode,
      category: r.category,
      roleName: r.roleName,
      level: r.level,
      memberName: r.memberName,
      memberOrgUnitId: r.memberOrgUnitId,
    }));
  }

  async findLedgerById(id: string): Promise<EnrichedLedgerRow | null> {
    const [r] = await this.db
      .select({
        ledger: scoreLedger,
        eventTitle: scoringEvents.title,
        ruleCode: scoringRules.ruleCode,
        category: scoringRules.category,
        roleName: scoringRules.roleName,
        level: scoringRules.level,
      })
      .from(scoreLedger)
      .innerJoin(scoringRules, eq(scoreLedger.ruleId, scoringRules.id))
      .leftJoin(scoringEvents, eq(scoreLedger.eventId, scoringEvents.id))
      .where(eq(scoreLedger.id, id))
      .limit(1);
    if (!r) return null;
    return {
      ...r.ledger,
      eventTitle: r.eventTitle,
      ruleCode: r.ruleCode,
      category: r.category,
      roleName: r.roleName,
      level: r.level,
    };
  }

  async findReversalForEntry(originalEntryId: string): Promise<EnrichedLedgerRow | null> {
    const [r] = await this.db
      .select({
        ledger: scoreLedger,
        eventTitle: scoringEvents.title,
        ruleCode: scoringRules.ruleCode,
        category: scoringRules.category,
        roleName: scoringRules.roleName,
        level: scoringRules.level,
      })
      .from(scoreLedger)
      .innerJoin(scoringRules, eq(scoreLedger.ruleId, scoringRules.id))
      .leftJoin(scoringEvents, eq(scoreLedger.eventId, scoringEvents.id))
      .where(eq(scoreLedger.reversedEntryId, originalEntryId))
      .limit(1);
    if (!r) return null;
    return {
      ...r.ledger,
      eventTitle: r.eventTitle,
      ruleCode: r.ruleCode,
      category: r.category,
      roleName: r.roleName,
      level: r.level,
    };
  }

  async listMemberLedger(params: {
    memberId: string;
    period: string;
    includePrivate: boolean;
    onlyApproved?: boolean;
    limit?: number;
  }): Promise<EnrichedLedgerRow[]> {
    const conditions = [
      eq(scoreLedger.memberId, params.memberId),
      eq(scoreLedger.scoringPeriod, params.period),
    ];
    if (!params.includePrivate) {
      conditions.push(eq(scoreLedger.isPrivate, false));
    }
    if (params.onlyApproved) {
      conditions.push(eq(scoreLedger.status, 'APPROVED'));
    }

    const rows = await this.db
      .select({
        ledger: scoreLedger,
        eventTitle: scoringEvents.title,
        ruleCode: scoringRules.ruleCode,
        category: scoringRules.category,
        roleName: scoringRules.roleName,
        level: scoringRules.level,
      })
      .from(scoreLedger)
      .innerJoin(scoringRules, eq(scoreLedger.ruleId, scoringRules.id))
      .leftJoin(scoringEvents, eq(scoreLedger.eventId, scoringEvents.id))
      .where(and(...conditions))
      .orderBy(desc(scoreLedger.createdAt))
      .limit(params.limit ?? 100);

    return rows.map((r) => ({
      ...r.ledger,
      eventTitle: r.eventTitle,
      ruleCode: r.ruleCode,
      category: r.category,
      roleName: r.roleName,
      level: r.level,
    }));
  }

  async listPendingClaims(period?: string): Promise<EnrichedMemberLedgerRow[]> {
    const conditions = [eq(scoreLedger.entryType, 'CLAIM'), eq(scoreLedger.status, 'PENDING')];
    if (period) conditions.push(eq(scoreLedger.scoringPeriod, period));

    const rows = await this.db
      .select({
        ledger: scoreLedger,
        eventTitle: scoringEvents.title,
        ruleCode: scoringRules.ruleCode,
        category: scoringRules.category,
        roleName: scoringRules.roleName,
        level: scoringRules.level,
        memberName: scoringMembers.fullName,
        memberOrgUnitId: scoringMembers.orgUnitId,
      })
      .from(scoreLedger)
      .innerJoin(scoringRules, eq(scoreLedger.ruleId, scoringRules.id))
      .innerJoin(scoringMembers, eq(scoreLedger.memberId, scoringMembers.id))
      .leftJoin(scoringEvents, eq(scoreLedger.eventId, scoringEvents.id))
      .where(and(...conditions))
      .orderBy(desc(scoreLedger.createdAt));

    return rows.map((r) => ({
      ...r.ledger,
      eventTitle: r.eventTitle,
      ruleCode: r.ruleCode,
      category: r.category,
      roleName: r.roleName,
      level: r.level,
      memberName: r.memberName,
      memberOrgUnitId: r.memberOrgUnitId,
    }));
  }

  async listApprovedEntriesForPeriod(period: string): Promise<EnrichedMemberLedgerRow[]> {
    const rows = await this.db
      .select({
        ledger: scoreLedger,
        eventTitle: scoringEvents.title,
        ruleCode: scoringRules.ruleCode,
        category: scoringRules.category,
        roleName: scoringRules.roleName,
        level: scoringRules.level,
        memberName: scoringMembers.fullName,
        memberOrgUnitId: scoringMembers.orgUnitId,
      })
      .from(scoreLedger)
      .innerJoin(scoringRules, eq(scoreLedger.ruleId, scoringRules.id))
      .innerJoin(scoringMembers, eq(scoreLedger.memberId, scoringMembers.id))
      .leftJoin(scoringEvents, eq(scoreLedger.eventId, scoringEvents.id))
      .where(and(eq(scoreLedger.scoringPeriod, period), eq(scoreLedger.status, 'APPROVED')))
      .orderBy(asc(scoreLedger.createdAt));

    return rows.map((r) => ({
      ...r.ledger,
      eventTitle: r.eventTitle,
      ruleCode: r.ruleCode,
      category: r.category,
      roleName: r.roleName,
      level: r.level,
      memberName: r.memberName,
      memberOrgUnitId: r.memberOrgUnitId,
    }));
  }

  async listFullLedgerForPeriod(period: string): Promise<EnrichedMemberLedgerRow[]> {
    const rows = await this.db
      .select({
        ledger: scoreLedger,
        eventTitle: scoringEvents.title,
        ruleCode: scoringRules.ruleCode,
        category: scoringRules.category,
        roleName: scoringRules.roleName,
        level: scoringRules.level,
        memberName: scoringMembers.fullName,
        memberOrgUnitId: scoringMembers.orgUnitId,
      })
      .from(scoreLedger)
      .innerJoin(scoringRules, eq(scoreLedger.ruleId, scoringRules.id))
      .innerJoin(scoringMembers, eq(scoreLedger.memberId, scoringMembers.id))
      .leftJoin(scoringEvents, eq(scoreLedger.eventId, scoringEvents.id))
      .where(eq(scoreLedger.scoringPeriod, period))
      .orderBy(desc(scoreLedger.createdAt));

    return rows.map((r) => ({
      ...r.ledger,
      eventTitle: r.eventTitle,
      ruleCode: r.ruleCode,
      category: r.category,
      roleName: r.roleName,
      level: r.level,
      memberName: r.memberName,
      memberOrgUnitId: r.memberOrgUnitId,
    }));
  }

  async listExistingStreakMilestoneKeys(period: string): Promise<ReadonlySet<string>> {
    const rows = await this.db
      .select({ key: scoreLedger.streakMilestoneKey })
      .from(scoreLedger)
      .where(
        and(
          eq(scoreLedger.scoringPeriod, period),
          sql`${scoreLedger.streakMilestoneKey} IS NOT NULL`,
        ),
      );
    const set = new Set<string>();
    for (const r of rows) {
      if (r.key) set.add(r.key);
    }
    return set;
  }

  async getMemberSummary(
    memberId: string,
    period: string,
  ): Promise<MemberScoreSummaryRow | null> {
    const [row] = await this.db
      .select()
      .from(memberScoreSummaries)
      .where(
        and(
          eq(memberScoreSummaries.memberId, memberId),
          eq(memberScoreSummaries.scoringPeriod, period),
        ),
      )
      .limit(1);
    return row ?? null;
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
    const conditions = [
      eq(scoringMembers.isActive, true),
      eq(scoringMembers.scoringEligible, true),
    ];
    if (params.orgUnitId) {
      conditions.push(eq(scoringMembers.orgUnitId, params.orgUnitId));
    }

    const orderExpr =
      params.aggregationMode === 'WEIGHTED_PILLAR'
        ? sql`COALESCE(${memberScoreSummaries.weightedTotalX100}, 0) DESC`
        : sql`COALESCE(${memberScoreSummaries.rawTotalX100}, 0) DESC`;

    const [countRow] = await this.db
      .select({ count: sql<number>`COUNT(*)` })
      .from(scoringMembers)
      .where(and(...conditions));

    const joined = await this.db
      .select({
        member: scoringMembers,
        summary: memberScoreSummaries,
      })
      .from(scoringMembers)
      .leftJoin(
        memberScoreSummaries,
        and(
          eq(memberScoreSummaries.memberId, scoringMembers.id),
          eq(memberScoreSummaries.scoringPeriod, params.period),
        ),
      )
      .where(and(...conditions))
      .orderBy(orderExpr, asc(scoringMembers.fullName))
      .limit(params.limit)
      .offset(params.offset);

    return {
      totalEligible: Number(countRow?.count ?? 0),
      rows: joined.map((j) => ({
        member: j.member,
        summary: j.summary ?? {
          memberId: j.member.id,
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
      })),
    };
  }

  async computeEligibleRank(
    memberId: string,
    period: string,
    aggregationMode: 'RAW_ACCUMULATIVE' | 'WEIGHTED_PILLAR',
  ): Promise<{ rank: number | null; eligibleCount: number }> {
    const member = await this.findMemberById(memberId);
    const { rows, totalEligible } = await this.listLeaderboard({
      period,
      aggregationMode,
      limit: 1000,
      offset: 0,
    });
    if (!member || !member.scoringEligible || !member.isActive) {
      return { rank: null, eligibleCount: totalEligible };
    }
    const idx = rows.findIndex((r) => r.member.id === memberId);
    return { rank: idx >= 0 ? idx + 1 : null, eligibleCount: totalEligible };
  }

  async countEntriesByEvent(
    eventIds: readonly string[],
  ): Promise<Map<string, { entryCount: number; totalPendingPointsX100: number }>> {
    const result = new Map<string, { entryCount: number; totalPendingPointsX100: number }>();
    if (eventIds.length === 0) return result;
    const rows = await this.db
      .select({
        eventId: scoreLedger.eventId,
        entryCount: sql<number>`COUNT(*)`,
        totalPendingPointsX100: sql<number>`COALESCE(SUM(${scoreLedger.computedPointsX100}), 0)`,
      })
      .from(scoreLedger)
      .where(inArray(scoreLedger.eventId, [...eventIds]))
      .groupBy(scoreLedger.eventId);

    for (const r of rows) {
      if (r.eventId) {
        result.set(r.eventId, {
          entryCount: Number(r.entryCount),
          totalPendingPointsX100: Number(r.totalPendingPointsX100),
        });
      }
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
    const conditions = [];
    if (query.memberId) conditions.push(eq(scoreChangeEvents.memberId, query.memberId));
    if (query.period) conditions.push(eq(scoreChangeEvents.scoringPeriod, query.period));
    if (query.actorId) conditions.push(eq(scoreChangeEvents.actorId, query.actorId));
    if (query.operation) conditions.push(eq(scoreChangeEvents.operation, query.operation));
    if (query.from) conditions.push(sql`${scoreChangeEvents.createdAt} >= ${query.from}`);
    if (query.to) conditions.push(sql`${scoreChangeEvents.createdAt} <= ${query.to}`);

    if (!params.includePrivate) {
      if (params.viewerMemberId) {
        conditions.push(
          or(
            eq(scoreChangeEvents.isPrivate, false),
            eq(scoreChangeEvents.memberId, params.viewerMemberId),
          ),
        );
      } else {
        conditions.push(eq(scoreChangeEvents.isPrivate, false));
      }
    }

    if (query.cursor) {
      const [cursorTime, cursorId] = query.cursor.split('|');
      if (cursorTime && cursorId) {
        conditions.push(
          sql`(${scoreChangeEvents.createdAt} < ${cursorTime} OR (${scoreChangeEvents.createdAt} = ${cursorTime} AND ${scoreChangeEvents.id} < ${cursorId}))`,
        );
      }
    }

    const base = this.db
      .select({
        event: scoreChangeEvents,
        memberName: scoringMembers.fullName,
      })
      .from(scoreChangeEvents)
      .innerJoin(scoringMembers, eq(scoreChangeEvents.memberId, scoringMembers.id));

    const filtered = conditions.length > 0 ? base.where(and(...conditions)) : base;
    const fetched = await filtered
      .orderBy(desc(scoreChangeEvents.createdAt), desc(scoreChangeEvents.id))
      .limit(params.limit + 1);

    const hasMore = fetched.length > params.limit;
    const slice = hasMore ? fetched.slice(0, params.limit) : fetched;
    const last = slice[slice.length - 1];
    const nextCursor = hasMore && last ? `${last.event.createdAt}|${last.event.id}` : null;

    return {
      rows: slice.map((r) => ({ ...r.event, memberName: r.memberName })),
      nextCursor,
    };
  }

  async listMemberScoreChangeEventsForPeriod(
    memberId: string,
    period: string,
  ): Promise<ScoreChangeEventRow[]> {
    return this.db
      .select()
      .from(scoreChangeEvents)
      .where(
        and(
          eq(scoreChangeEvents.memberId, memberId),
          eq(scoreChangeEvents.scoringPeriod, period),
        ),
      )
      .orderBy(asc(scoreChangeEvents.createdAt), asc(scoreChangeEvents.id));
  }

  async insertAuditLog(audit: ScoringAuditLogRow): Promise<void> {
    await this.db.insert(scoringAuditLogs).values(audit);
  }

  async listExportPeriods(): Promise<string[]> {
    const [summaryRows, ledgerRows] = await Promise.all([
      this.db
        .selectDistinct({ period: memberScoreSummaries.scoringPeriod })
        .from(memberScoreSummaries),
      this.db.selectDistinct({ period: scoreLedger.scoringPeriod }).from(scoreLedger),
    ]);
    const periods = new Set<string>();
    for (const r of summaryRows) {
      if (r.period) periods.add(r.period);
    }
    for (const r of ledgerRows) {
      if (r.period) periods.add(r.period);
    }
    return [...periods].sort((a, b) => b.localeCompare(a));
  }

  async listAllRules(): Promise<ScoringRuleRow[]> {
    return this.db
      .select()
      .from(scoringRules)
      .orderBy(asc(scoringRules.pillar), asc(scoringRules.ruleCode));
  }

  async listEventsForExport(period?: string): Promise<ScoringEventRow[]> {
    const base = this.db.select().from(scoringEvents);
    const filtered = period ? base.where(eq(scoringEvents.scoringPeriod, period)) : base;
    return filtered.orderBy(desc(scoringEvents.eventDate), desc(scoringEvents.createdAt));
  }

  async listSummariesForExport(period?: string): Promise<MemberScoreSummaryRow[]> {
    const base = this.db.select().from(memberScoreSummaries);
    const filtered = period
      ? base.where(eq(memberScoreSummaries.scoringPeriod, period))
      : base;
    return filtered;
  }

  async listFullLedgerForExport(period?: string): Promise<EnrichedMemberLedgerRow[]> {
    const base = this.db
      .select({
        ledger: scoreLedger,
        eventTitle: scoringEvents.title,
        ruleCode: scoringRules.ruleCode,
        category: scoringRules.category,
        roleName: scoringRules.roleName,
        level: scoringRules.level,
        memberName: scoringMembers.fullName,
        memberOrgUnitId: scoringMembers.orgUnitId,
      })
      .from(scoreLedger)
      .innerJoin(scoringRules, eq(scoreLedger.ruleId, scoringRules.id))
      .innerJoin(scoringMembers, eq(scoreLedger.memberId, scoringMembers.id))
      .leftJoin(scoringEvents, eq(scoreLedger.eventId, scoringEvents.id));

    const filtered = period ? base.where(eq(scoreLedger.scoringPeriod, period)) : base;
    const rows = await filtered.orderBy(desc(scoreLedger.createdAt));

    return rows.map((r) => ({
      ...r.ledger,
      eventTitle: r.eventTitle,
      ruleCode: r.ruleCode,
      category: r.category,
      roleName: r.roleName,
      level: r.level,
      memberName: r.memberName,
      memberOrgUnitId: r.memberOrgUnitId,
    }));
  }
}
