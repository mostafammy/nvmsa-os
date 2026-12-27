import { and, asc, desc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { type AccentToken } from '@shared/constants';
import {
  CONFIGURABLE_CAPABILITIES,
  DEFAULT_LC_CONFIG,
  getCapabilitiesForTier,
  VISIBLE_SEAT_TIERS,
  type ConfigurableCapabilityKey,
  type MemberRoleTier,
  type VisibleSeatTier,
} from '@shared/domain/authority';
import type {
  AdminMembersQuery,
  AuditLogQuery,
  LcConfig,
  NullableConfigurableCapabilitiesDto,
  OfficeSeatView,
  OrgUnit,
  OrgUnitKind,
  SeatGovernanceAuditEntry,
  TierPolicyView,
} from '@shared/types';
import type { AppDatabase } from '../../core/db/client';
import { sessions, users } from '../../core/db/schema';
import { ConflictError } from '../../core/errors/domain-errors';
import { scoringMembers, type ScoringMemberRow } from '../scoring/scoring.table';
import {
  lcConfig,
  memberCapabilityOverrides,
  officeSeats,
  orgUnits,
  seatAllowedUnits,
  seatAuditLogs,
  seatCapabilityOverrides,
  tierCapabilities,
  type LcConfigRow,
  type MemberCapabilityOverrideRow,
  type NewSeatAuditLogRow,
  type OfficeSeatRow,
  type OrgUnitRow,
  type SeatCapabilityOverrideRow,
  type TierCapabilitiesRow,
} from './admin.table';

export interface AdminMemberRecord {
  id: string;
  fullName: string;
  email: string;
  orgUnitId: string;
  isActive: boolean;
  roleTier: MemberRoleTier;
  updatedAt: string;
}

export interface SeatOverrideRecord {
  seatCode: string;
  overrides: NullableConfigurableCapabilitiesDto;
  updatedAt: string | null;
}

export interface MemberOverrideRecord {
  memberId: string;
  overrides: NullableConfigurableCapabilitiesDto;
  updatedAt: string | null;
}

export interface UpdateMemberRoleAtomicCommand {
  memberId: string;
  roleTier: MemberRoleTier;
  updatedAt: string;
  audit: NewSeatAuditLogRow;
}

export interface UpsertMemberOverrideAtomicCommand {
  memberId: string;
  overrides: NullableConfigurableCapabilitiesDto;
  updatedAt: string;
  audit: NewSeatAuditLogRow;
}

export interface DeleteMemberOverrideAtomicCommand {
  memberId: string;
  audit: NewSeatAuditLogRow;
}

export interface UpdateSeatAtomicCommand {
  seatCode: string;
  previousEmail: string;
  nextEmail?: string;
  nextIsActive?: boolean;
  revokeOldSessions: boolean;
  updatedAt: string;
  audit: NewSeatAuditLogRow;
}

export interface UpdateSeatScopeAtomicCommand {
  seatCode: string;
  allowedOrgUnits: string[];
  updatedAt: string;
  audit: NewSeatAuditLogRow;
}

export interface UpsertOrgUnitAtomicCommand {
  id: string;
  code: string;
  name: string;
  kind: OrgUnitKind;
  accentToken: AccentToken;
  isActive: boolean;
  isCreate: boolean;
  nowIso: string;
  audit: NewSeatAuditLogRow;
}

export interface UpdateLcConfigAtomicCommand {
  next: LcConfig;
  clearBookingOverrides: boolean;
  audit: NewSeatAuditLogRow;
}

export interface UpdateTierPolicyAtomicCommand {
  tier: VisibleSeatTier;
  next: TierPolicyView;
  audit: NewSeatAuditLogRow;
}

export interface UpsertSeatOverrideAtomicCommand {
  seatCode: string;
  overrides: NullableConfigurableCapabilitiesDto;
  updatedAt: string;
  audit: NewSeatAuditLogRow;
}

export interface DeleteSeatOverrideAtomicCommand {
  seatCode: string;
  audit: NewSeatAuditLogRow;
}

export interface IAdminRepository {
  listOrgUnits(): Promise<OrgUnit[]>;
  findOrgUnitById(id: string): Promise<OrgUnit | null>;
  upsertOrgUnitAtomic(cmd: UpsertOrgUnitAtomicCommand): Promise<OrgUnit>;
  listSeats(): Promise<OfficeSeatView[]>;
  findSeatByCode(seatCode: string): Promise<OfficeSeatView | null>;
  countActivePresidents(): Promise<number>;
  updateSeatAtomic(cmd: UpdateSeatAtomicCommand): Promise<OfficeSeatView>;
  updateSeatAllowedUnitsAtomic(cmd: UpdateSeatScopeAtomicCommand): Promise<OfficeSeatView>;
  getLcConfig(): Promise<LcConfig>;
  updateLcConfigAtomic(cmd: UpdateLcConfigAtomicCommand): Promise<LcConfig>;
  listTierPolicies(): Promise<TierPolicyView[]>;
  findTierPolicy(tier: VisibleSeatTier): Promise<TierPolicyView | null>;
  updateTierPolicyAtomic(cmd: UpdateTierPolicyAtomicCommand): Promise<TierPolicyView>;
  listSeatOverrides(): Promise<SeatOverrideRecord[]>;
  findSeatOverride(seatCode: string): Promise<SeatOverrideRecord | null>;
  upsertSeatOverrideAtomic(cmd: UpsertSeatOverrideAtomicCommand): Promise<SeatOverrideRecord>;
  deleteSeatOverrideAtomic(cmd: DeleteSeatOverrideAtomicCommand): Promise<void>;
  listMembersWithAccess(query: AdminMembersQuery): Promise<AdminMemberRecord[]>;
  findMemberAccessById(memberId: string): Promise<AdminMemberRecord | null>;
  updateMemberRoleAtomic(cmd: UpdateMemberRoleAtomicCommand): Promise<AdminMemberRecord>;
  listMemberOverrides(): Promise<MemberOverrideRecord[]>;
  findMemberOverride(memberId: string): Promise<MemberOverrideRecord | null>;
  upsertMemberOverrideAtomic(
    cmd: UpsertMemberOverrideAtomicCommand,
  ): Promise<MemberOverrideRecord>;
  deleteMemberOverrideAtomic(cmd: DeleteMemberOverrideAtomicCommand): Promise<void>;
  listGovernanceAuditLogs(query: AuditLogQuery): Promise<SeatGovernanceAuditEntry[]>;
}

function mapOrgUnitRow(row: OrgUnitRow): OrgUnit {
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

function mapSeatRow(row: OfficeSeatRow, allowedOrgUnits: string[]): OfficeSeatView {
  return {
    seatCode: row.seatCode,
    branch: row.branch,
    title: row.title,
    tier: row.tier,
    assignedEmail: row.assignedEmail,
    isActive: row.isActive,
    allowedOrgUnits,
    updatedAt: row.updatedAt,
  };
}

function mapLcConfigRow(row: LcConfigRow): LcConfig {
  return {
    id: row.id,
    officerBookingEnabled: row.officerBookingEnabled,
    pnsddFollowsOfficerFreeze: row.pnsddFollowsOfficerFreeze,
    bookingFreezeNotice: row.bookingFreezeNotice,
    maxAdvanceBookingDays: row.maxAdvanceBookingDays,
    relocationsEnabled: row.relocationsEnabled,
    scoringAggregationMode: row.scoringAggregationMode,
    activeScoringPeriod: row.activeScoringPeriod,
    scoringSubmissionsEnabled: row.scoringSubmissionsEnabled,
    updatedAt: row.updatedAt,
  };
}

function buildDefaultTierPolicy(tier: VisibleSeatTier): TierPolicyView {
  const base = getCapabilitiesForTier(tier);
  return {
    tier,
    canBookSlots: base.canBookSlots,
    canBookAnyUnit: base.canBookAnyUnit,
    canMutateAnySlot: base.canMutateAnySlot,
    canBackfillPastDates: base.canBackfillPastDates,
    canManagePermissions: base.canManagePermissions,
    canManageSeats: base.canManageSeats,
    canManageOrgUnits: base.canManageOrgUnits,
    canManageConfig: base.canManageConfig,
    canSubmitScoringBatch: base.canSubmitScoringBatch,
    canApproveScores: base.canApproveScores,
    canLogPrivateScores: base.canLogPrivateScores,
    canManageScoringRegistry: base.canManageScoringRegistry,
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function mapTierCapabilitiesRow(row: TierCapabilitiesRow): TierPolicyView {
  return {
    tier: row.tier,
    canBookSlots: row.canBookSlots,
    canBookAnyUnit: row.canBookAnyUnit,
    canMutateAnySlot: row.canMutateAnySlot,
    canBackfillPastDates: row.canBackfillPastDates,
    canManagePermissions: row.canManagePermissions,
    canManageSeats: row.canManageSeats,
    canManageOrgUnits: row.canManageOrgUnits,
    canManageConfig: row.canManageConfig,
    canSubmitScoringBatch: row.canSubmitScoringBatch,
    canApproveScores: row.canApproveScores,
    canLogPrivateScores: row.canLogPrivateScores,
    canManageScoringRegistry: row.canManageScoringRegistry,
    updatedAt: row.updatedAt,
  };
}

function mapOverrideColumns(
  row: SeatCapabilityOverrideRow | MemberCapabilityOverrideRow,
): NullableConfigurableCapabilitiesDto {
  const overrides: NullableConfigurableCapabilitiesDto = {};
  for (const { key } of CONFIGURABLE_CAPABILITIES) {
    overrides[key] = row[key] ?? null;
  }
  return overrides;
}

function extractOverrideColumns(overrides: NullableConfigurableCapabilitiesDto) {
  return {
    canBookSlots: overrides.canBookSlots ?? null,
    canBookAnyUnit: overrides.canBookAnyUnit ?? null,
    canMutateAnySlot: overrides.canMutateAnySlot ?? null,
    canBackfillPastDates: overrides.canBackfillPastDates ?? null,
    canManagePermissions: overrides.canManagePermissions ?? null,
    canManageSeats: overrides.canManageSeats ?? null,
    canManageOrgUnits: overrides.canManageOrgUnits ?? null,
    canManageConfig: overrides.canManageConfig ?? null,
    canSubmitScoringBatch: overrides.canSubmitScoringBatch ?? null,
    canApproveScores: overrides.canApproveScores ?? null,
    canLogPrivateScores: overrides.canLogPrivateScores ?? null,
    canManageScoringRegistry: overrides.canManageScoringRegistry ?? null,
  };
}

function mapSeatOverrideRow(row: SeatCapabilityOverrideRow): SeatOverrideRecord {
  return {
    seatCode: row.seatCode,
    overrides: mapOverrideColumns(row),
    updatedAt: row.updatedAt,
  };
}

function mapMemberOverrideRow(row: MemberCapabilityOverrideRow): MemberOverrideRecord {
  return {
    memberId: row.memberId,
    overrides: mapOverrideColumns(row),
    updatedAt: row.updatedAt,
  };
}

function mapMemberAccessRow(row: ScoringMemberRow): AdminMemberRecord {
  return {
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    orgUnitId: row.orgUnitId,
    isActive: row.isActive,
    roleTier: row.roleTier,
    updatedAt: row.updatedAt,
  };
}

function hasAnyOverrideValue(overrides: NullableConfigurableCapabilitiesDto | undefined): boolean {
  if (!overrides) return false;
  return CONFIGURABLE_CAPABILITIES.some(({ key }) => typeof overrides[key] === 'boolean');
}

function escapeLikePattern(raw: string): string {
  return raw.toLowerCase().replace(/[\\%_]/g, '\\$&');
}

function emptyOverrides(): NullableConfigurableCapabilitiesDto {
  const result: NullableConfigurableCapabilitiesDto = {};
  for (const { key } of CONFIGURABLE_CAPABILITIES) {
    result[key] = null;
  }
  return result;
}

function isUniqueConstraintFailure(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  return msg.includes('unique constraint failed') || msg.includes('sqlite_constraint_unique');
}

export class D1AdminRepository implements IAdminRepository {
  constructor(private readonly db: AppDatabase) {}

  async listOrgUnits(): Promise<OrgUnit[]> {
    const rows = await this.db.select().from(orgUnits).orderBy(asc(orgUnits.kind), asc(orgUnits.code));
    return rows.map(mapOrgUnitRow);
  }

  async findOrgUnitById(id: string): Promise<OrgUnit | null> {
    const [row] = await this.db.select().from(orgUnits).where(eq(orgUnits.id, id)).limit(1);
    return row ? mapOrgUnitRow(row) : null;
  }

  async upsertOrgUnitAtomic(cmd: UpsertOrgUnitAtomicCommand): Promise<OrgUnit> {
    try {
      const writeOp = cmd.isCreate
        ? this.db.insert(orgUnits).values({
            id: cmd.id,
            code: cmd.code,
            name: cmd.name,
            kind: cmd.kind,
            accentToken: cmd.accentToken,
            isActive: cmd.isActive,
            createdAt: cmd.nowIso,
            updatedAt: cmd.nowIso,
          })
        : this.db
            .update(orgUnits)
            .set({
              name: cmd.name,
              kind: cmd.kind,
              accentToken: cmd.accentToken,
              isActive: cmd.isActive,
              updatedAt: cmd.nowIso,
            })
            .where(eq(orgUnits.id, cmd.id));

      await this.db.batch([writeOp, this.db.insert(seatAuditLogs).values(cmd.audit)]);
    } catch (error) {
      if (isUniqueConstraintFailure(error)) {
        throw new ConflictError(`Organization unit code "${cmd.code}" already exists`);
      }
      throw error;
    }

    const saved = await this.findOrgUnitById(cmd.id);
    if (!saved) {
      throw new Error(`Failed to reload org unit ${cmd.id} after atomic write`);
    }
    return saved;
  }

  async listSeats(): Promise<OfficeSeatView[]> {
    const [seatRows, scopeRows] = await Promise.all([
      this.db.select().from(officeSeats).orderBy(asc(officeSeats.branch), asc(officeSeats.seatCode)),
      this.db.select().from(seatAllowedUnits),
    ]);

    const scopesBySeat = new Map<string, string[]>();
    for (const scope of scopeRows) {
      const existing = scopesBySeat.get(scope.seatCode) ?? [];
      existing.push(scope.orgUnitId);
      scopesBySeat.set(scope.seatCode, existing);
    }

    return seatRows.map((seat) => mapSeatRow(seat, scopesBySeat.get(seat.seatCode) ?? []));
  }

  async findSeatByCode(seatCode: string): Promise<OfficeSeatView | null> {
    const [seat] = await this.db
      .select()
      .from(officeSeats)
      .where(eq(officeSeats.seatCode, seatCode))
      .limit(1);
    if (!seat) {
      return null;
    }

    const scopeRows = await this.db
      .select({ orgUnitId: seatAllowedUnits.orgUnitId })
      .from(seatAllowedUnits)
      .where(eq(seatAllowedUnits.seatCode, seatCode));

    return mapSeatRow(
      seat,
      scopeRows.map((row) => row.orgUnitId),
    );
  }

  async countActivePresidents(): Promise<number> {
    const rows = await this.db
      .select({ seatCode: officeSeats.seatCode })
      .from(officeSeats)
      .where(sql`${officeSeats.tier} = 'eb_president' AND ${officeSeats.isActive} = 1`);
    return rows.length;
  }

  async updateSeatAtomic(cmd: UpdateSeatAtomicCommand): Promise<OfficeSeatView> {
    const patch: Partial<typeof officeSeats.$inferInsert> = {
      updatedAt: cmd.updatedAt,
      ...(cmd.nextEmail !== undefined ? { assignedEmail: cmd.nextEmail } : {}),
      ...(cmd.nextIsActive !== undefined ? { isActive: cmd.nextIsActive } : {}),
    };

    try {
      const updateOp = this.db
        .update(officeSeats)
        .set(patch)
        .where(eq(officeSeats.seatCode, cmd.seatCode));

      const auditOp = this.db.insert(seatAuditLogs).values(cmd.audit);

      if (cmd.revokeOldSessions) {
        const oldUserSubquery = this.db
          .select({ id: users.id })
          .from(users)
          .where(sql`lower(${users.email}) = ${cmd.previousEmail.toLowerCase()}`);

        const revokeOp = this.db.delete(sessions).where(inArray(sessions.userId, oldUserSubquery));
        await this.db.batch([updateOp, auditOp, revokeOp]);
      } else {
        await this.db.batch([updateOp, auditOp]);
      }
    } catch (error) {
      if (isUniqueConstraintFailure(error)) {
        throw new ConflictError(
          `Email "${cmd.nextEmail ?? ''}" is already assigned to another official seat`,
        );
      }
      throw error;
    }

    const updated = await this.findSeatByCode(cmd.seatCode);
    if (!updated) {
      throw new Error(`Seat ${cmd.seatCode} vanished after update`);
    }
    return updated;
  }

  async updateSeatAllowedUnitsAtomic(cmd: UpdateSeatScopeAtomicCommand): Promise<OfficeSeatView> {
    const deleteOp = this.db
      .delete(seatAllowedUnits)
      .where(eq(seatAllowedUnits.seatCode, cmd.seatCode));
    const insertOp = this.db.insert(seatAllowedUnits).values(
      cmd.allowedOrgUnits.map((orgUnitId) => ({
        seatCode: cmd.seatCode,
        orgUnitId,
      })),
    );
    const touchSeatOp = this.db
      .update(officeSeats)
      .set({ updatedAt: cmd.updatedAt })
      .where(eq(officeSeats.seatCode, cmd.seatCode));
    const auditOp = this.db.insert(seatAuditLogs).values(cmd.audit);

    await this.db.batch([deleteOp, insertOp, touchSeatOp, auditOp]);

    const updated = await this.findSeatByCode(cmd.seatCode);
    if (!updated) {
      throw new Error(`Seat ${cmd.seatCode} vanished after scope update`);
    }
    return updated;
  }

  async getLcConfig(): Promise<LcConfig> {
    const [row] = await this.db.select().from(lcConfig).where(eq(lcConfig.id, 'default')).limit(1);
    if (!row) {
      return {
        id: 'default',
        ...DEFAULT_LC_CONFIG,
        updatedAt: '2026-01-01T00:00:00.000Z',
      };
    }
    return mapLcConfigRow(row);
  }

  async updateLcConfigAtomic(cmd: UpdateLcConfigAtomicCommand): Promise<LcConfig> {
    const upsertOp = this.db
      .insert(lcConfig)
      .values(cmd.next)
      .onConflictDoUpdate({
        target: lcConfig.id,
        set: {
          officerBookingEnabled: cmd.next.officerBookingEnabled,
          pnsddFollowsOfficerFreeze: cmd.next.pnsddFollowsOfficerFreeze,
          bookingFreezeNotice: cmd.next.bookingFreezeNotice,
          maxAdvanceBookingDays: cmd.next.maxAdvanceBookingDays,
          relocationsEnabled: cmd.next.relocationsEnabled,
          scoringAggregationMode: cmd.next.scoringAggregationMode,
          activeScoringPeriod: cmd.next.activeScoringPeriod,
          scoringSubmissionsEnabled: cmd.next.scoringSubmissionsEnabled,
          updatedAt: cmd.next.updatedAt,
        },
      });

    const auditOp = this.db.insert(seatAuditLogs).values(cmd.audit);

    if (cmd.clearBookingOverrides) {
      const clearSeatOverridesOp = this.db
        .update(seatCapabilityOverrides)
        .set({ canBookSlots: null, updatedAt: cmd.next.updatedAt });
      const clearMemberOverridesOp = this.db
        .update(memberCapabilityOverrides)
        .set({ canBookSlots: null, updatedAt: cmd.next.updatedAt });
      await this.db.batch([upsertOp, clearSeatOverridesOp, clearMemberOverridesOp, auditOp]);
    } else {
      await this.db.batch([upsertOp, auditOp]);
    }

    return this.getLcConfig();
  }

  async listTierPolicies(): Promise<TierPolicyView[]> {
    const rows = await this.db.select().from(tierCapabilities);
    const byTier = new Map<VisibleSeatTier, TierPolicyView>();
    for (const row of rows) {
      byTier.set(row.tier, mapTierCapabilitiesRow(row));
    }
    return VISIBLE_SEAT_TIERS.map((tier) => byTier.get(tier) ?? buildDefaultTierPolicy(tier));
  }

  async findTierPolicy(tier: VisibleSeatTier): Promise<TierPolicyView | null> {
    const [row] = await this.db
      .select()
      .from(tierCapabilities)
      .where(eq(tierCapabilities.tier, tier))
      .limit(1);
    return row ? mapTierCapabilitiesRow(row) : buildDefaultTierPolicy(tier);
  }

  async updateTierPolicyAtomic(cmd: UpdateTierPolicyAtomicCommand): Promise<TierPolicyView> {
    const upsertOp = this.db
      .insert(tierCapabilities)
      .values(cmd.next)
      .onConflictDoUpdate({
        target: tierCapabilities.tier,
        set: {
          canBookSlots: cmd.next.canBookSlots,
          canBookAnyUnit: cmd.next.canBookAnyUnit,
          canMutateAnySlot: cmd.next.canMutateAnySlot,
          canBackfillPastDates: cmd.next.canBackfillPastDates,
          canManagePermissions: cmd.next.canManagePermissions,
          canManageSeats: cmd.next.canManageSeats,
          canManageOrgUnits: cmd.next.canManageOrgUnits,
          canManageConfig: cmd.next.canManageConfig,
          canSubmitScoringBatch: cmd.next.canSubmitScoringBatch,
          canApproveScores: cmd.next.canApproveScores,
          canLogPrivateScores: cmd.next.canLogPrivateScores,
          canManageScoringRegistry: cmd.next.canManageScoringRegistry,
          updatedAt: cmd.next.updatedAt,
        },
      });
    const auditOp = this.db.insert(seatAuditLogs).values(cmd.audit);

    await this.db.batch([upsertOp, auditOp]);
    return (await this.findTierPolicy(cmd.tier)) ?? cmd.next;
  }

  async listSeatOverrides(): Promise<SeatOverrideRecord[]> {
    const rows = await this.db.select().from(seatCapabilityOverrides);
    return rows.map(mapSeatOverrideRow);
  }

  async findSeatOverride(seatCode: string): Promise<SeatOverrideRecord | null> {
    const [row] = await this.db
      .select()
      .from(seatCapabilityOverrides)
      .where(eq(seatCapabilityOverrides.seatCode, seatCode))
      .limit(1);
    return row ? mapSeatOverrideRow(row) : null;
  }

  async upsertSeatOverrideAtomic(cmd: UpsertSeatOverrideAtomicCommand): Promise<SeatOverrideRecord> {
    const columns = extractOverrideColumns(cmd.overrides);
    const values = {
      seatCode: cmd.seatCode,
      ...columns,
      updatedAt: cmd.updatedAt,
    };

    const upsertOp = this.db
      .insert(seatCapabilityOverrides)
      .values(values)
      .onConflictDoUpdate({
        target: seatCapabilityOverrides.seatCode,
        set: {
          ...columns,
          updatedAt: cmd.updatedAt,
        },
      });
    const auditOp = this.db.insert(seatAuditLogs).values(cmd.audit);

    await this.db.batch([upsertOp, auditOp]);
    return {
      seatCode: cmd.seatCode,
      overrides: { ...emptyOverrides(), ...cmd.overrides },
      updatedAt: cmd.updatedAt,
    };
  }

  async deleteSeatOverrideAtomic(cmd: DeleteSeatOverrideAtomicCommand): Promise<void> {
    const deleteOp = this.db
      .delete(seatCapabilityOverrides)
      .where(eq(seatCapabilityOverrides.seatCode, cmd.seatCode));
    const auditOp = this.db.insert(seatAuditLogs).values(cmd.audit);
    await this.db.batch([deleteOp, auditOp]);
  }

  async listMembersWithAccess(query: AdminMembersQuery): Promise<AdminMemberRecord[]> {
    const conditions = [];
    if (query.roleTier) {
      conditions.push(eq(scoringMembers.roleTier, query.roleTier));
    }
    const trimmedQuery = query.q?.trim();
    if (trimmedQuery) {
      const pattern = `%${escapeLikePattern(trimmedQuery)}%`;
      conditions.push(
        or(
          sql`lower(${scoringMembers.fullName}) like ${pattern} escape '\\'`,
          sql`lower(${scoringMembers.normalizedName}) like ${pattern} escape '\\'`,
          sql`lower(${scoringMembers.email}) like ${pattern} escape '\\'`,
          sql`lower(${scoringMembers.orgUnitId}) like ${pattern} escape '\\'`,
        ),
      );
    }
    if (query.customOnly) {
      const anyOverrideCondition = or(
        ...CONFIGURABLE_CAPABILITIES.map(({ key }) => isNotNull(memberCapabilityOverrides[key])),
      );
      const customMemberIds = this.db
        .select({ memberId: memberCapabilityOverrides.memberId })
        .from(memberCapabilityOverrides)
        .where(anyOverrideCondition);
      conditions.push(inArray(scoringMembers.id, customMemberIds));
    }

    const base = this.db.select().from(scoringMembers);
    const filtered = conditions.length > 0 ? base.where(and(...conditions)) : base;
    const ordered = filtered.orderBy(asc(scoringMembers.fullName));
    const rows = query.limit !== undefined ? await ordered.limit(query.limit) : await ordered;
    return rows.map(mapMemberAccessRow);
  }

  async findMemberAccessById(memberId: string): Promise<AdminMemberRecord | null> {
    const [row] = await this.db
      .select()
      .from(scoringMembers)
      .where(eq(scoringMembers.id, memberId))
      .limit(1);
    return row ? mapMemberAccessRow(row) : null;
  }

  async updateMemberRoleAtomic(cmd: UpdateMemberRoleAtomicCommand): Promise<AdminMemberRecord> {
    const updateOp = this.db
      .update(scoringMembers)
      .set({ roleTier: cmd.roleTier, updatedAt: cmd.updatedAt })
      .where(eq(scoringMembers.id, cmd.memberId));
    const auditOp = this.db.insert(seatAuditLogs).values(cmd.audit);
    await this.db.batch([updateOp, auditOp]);

    const updated = await this.findMemberAccessById(cmd.memberId);
    if (!updated) {
      throw new Error(`Member ${cmd.memberId} vanished after role update`);
    }
    return updated;
  }

  async listMemberOverrides(): Promise<MemberOverrideRecord[]> {
    const rows = await this.db.select().from(memberCapabilityOverrides);
    return rows.map(mapMemberOverrideRow);
  }

  async findMemberOverride(memberId: string): Promise<MemberOverrideRecord | null> {
    const [row] = await this.db
      .select()
      .from(memberCapabilityOverrides)
      .where(eq(memberCapabilityOverrides.memberId, memberId))
      .limit(1);
    return row ? mapMemberOverrideRow(row) : null;
  }

  async upsertMemberOverrideAtomic(
    cmd: UpsertMemberOverrideAtomicCommand,
  ): Promise<MemberOverrideRecord> {
    const columns = extractOverrideColumns(cmd.overrides);
    const values = {
      memberId: cmd.memberId,
      ...columns,
      updatedAt: cmd.updatedAt,
    };

    const upsertOp = this.db
      .insert(memberCapabilityOverrides)
      .values(values)
      .onConflictDoUpdate({
        target: memberCapabilityOverrides.memberId,
        set: {
          ...columns,
          updatedAt: cmd.updatedAt,
        },
      });
    const auditOp = this.db.insert(seatAuditLogs).values(cmd.audit);
    await this.db.batch([upsertOp, auditOp]);

    return {
      memberId: cmd.memberId,
      overrides: { ...emptyOverrides(), ...cmd.overrides },
      updatedAt: cmd.updatedAt,
    };
  }

  async deleteMemberOverrideAtomic(cmd: DeleteMemberOverrideAtomicCommand): Promise<void> {
    const deleteOp = this.db
      .delete(memberCapabilityOverrides)
      .where(eq(memberCapabilityOverrides.memberId, cmd.memberId));
    const auditOp = this.db.insert(seatAuditLogs).values(cmd.audit);
    await this.db.batch([deleteOp, auditOp]);
  }

  async listGovernanceAuditLogs(query: AuditLogQuery): Promise<SeatGovernanceAuditEntry[]> {
    const conditions = [];
    if (query.targetType) {
      conditions.push(eq(seatAuditLogs.targetType, query.targetType));
    }
    if (query.targetId) {
      conditions.push(eq(seatAuditLogs.targetId, query.targetId));
    }
    const limit = query.limit ?? 50;

    const base = this.db.select().from(seatAuditLogs);
    const filtered = conditions.length > 0 ? base.where(and(...conditions)) : base;
    const rows = await filtered.orderBy(desc(seatAuditLogs.createdAt)).limit(limit);

    return rows.map((row) => ({
      id: row.id,
      targetType: row.targetType,
      targetId: row.targetId,
      actorId: row.actorId,
      actorRole: row.actorRole,
      action: row.action,
      diffJson: row.diffJson,
      requestId: row.requestId,
      createdAt: row.createdAt,
    }));
  }
}

export class InMemoryAdminRepository implements IAdminRepository {
  private readonly unitsMap = new Map<string, OrgUnit>();
  private readonly seatsMap = new Map<string, OfficeSeatView>();
  private readonly tierPoliciesMap = new Map<VisibleSeatTier, TierPolicyView>();
  private readonly seatOverridesMap = new Map<string, SeatOverrideRecord>();
  private readonly membersMap = new Map<string, AdminMemberRecord>();
  private readonly memberOverridesMap = new Map<string, MemberOverrideRecord>();
  private lcConfigState: LcConfig = {
    id: 'default',
    ...DEFAULT_LC_CONFIG,
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  readonly auditLogs: NewSeatAuditLogRow[] = [];
  readonly activeSessionsByEmail = new Map<string, string[]>();

  constructor(
    seedUnits: OrgUnit[] = [],
    seedSeats: OfficeSeatView[] = [],
    seedMembers: AdminMemberRecord[] = [],
  ) {
    for (const unit of seedUnits) {
      this.unitsMap.set(unit.id, { ...unit });
    }
    for (const seat of seedSeats) {
      this.seatsMap.set(seat.seatCode, { ...seat, allowedOrgUnits: [...seat.allowedOrgUnits] });
    }
    for (const member of seedMembers) {
      this.membersMap.set(member.id, { ...member });
    }
    for (const tier of VISIBLE_SEAT_TIERS) {
      this.tierPoliciesMap.set(tier, buildDefaultTierPolicy(tier));
    }
  }

  async listOrgUnits(): Promise<OrgUnit[]> {
    return [...this.unitsMap.values()]
      .sort((a, b) => a.kind.localeCompare(b.kind) || a.code.localeCompare(b.code))
      .map((u) => ({ ...u }));
  }

  async findOrgUnitById(id: string): Promise<OrgUnit | null> {
    const unit = this.unitsMap.get(id);
    return unit ? { ...unit } : null;
  }

  async upsertOrgUnitAtomic(cmd: UpsertOrgUnitAtomicCommand): Promise<OrgUnit> {
    if (cmd.isCreate) {
      for (const existing of this.unitsMap.values()) {
        if (existing.code === cmd.code || existing.id === cmd.id) {
          throw new ConflictError(`Organization unit code "${cmd.code}" already exists`);
        }
      }
    }

    const existing = this.unitsMap.get(cmd.id);
    const saved: OrgUnit = {
      id: cmd.id,
      code: cmd.code,
      name: cmd.name,
      kind: cmd.kind,
      accentToken: cmd.accentToken,
      isActive: cmd.isActive,
      createdAt: existing?.createdAt ?? cmd.nowIso,
      updatedAt: cmd.nowIso,
    };
    this.unitsMap.set(saved.id, saved);
    this.auditLogs.push({ ...cmd.audit });
    return { ...saved };
  }

  async listSeats(): Promise<OfficeSeatView[]> {
    return [...this.seatsMap.values()]
      .sort((a, b) => a.branch.localeCompare(b.branch) || a.seatCode.localeCompare(b.seatCode))
      .map((s) => ({ ...s, allowedOrgUnits: [...s.allowedOrgUnits] }));
  }

  async findSeatByCode(seatCode: string): Promise<OfficeSeatView | null> {
    const seat = this.seatsMap.get(seatCode);
    return seat ? { ...seat, allowedOrgUnits: [...seat.allowedOrgUnits] } : null;
  }

  async countActivePresidents(): Promise<number> {
    return [...this.seatsMap.values()].filter(
      (s) => s.tier === 'eb_president' && s.isActive,
    ).length;
  }

  async updateSeatAtomic(cmd: UpdateSeatAtomicCommand): Promise<OfficeSeatView> {
    const current = this.seatsMap.get(cmd.seatCode);
    if (!current) {
      throw new Error(`Seat ${cmd.seatCode} not found`);
    }

    if (cmd.nextEmail !== undefined) {
      for (const other of this.seatsMap.values()) {
        if (other.seatCode !== cmd.seatCode && other.assignedEmail === cmd.nextEmail) {
          throw new ConflictError(
            `Email "${cmd.nextEmail}" is already assigned to another official seat`,
          );
        }
      }
    }

    const updated: OfficeSeatView = {
      ...current,
      assignedEmail: cmd.nextEmail ?? current.assignedEmail,
      isActive: cmd.nextIsActive ?? current.isActive,
      updatedAt: cmd.updatedAt,
    };

    if (cmd.revokeOldSessions) {
      this.activeSessionsByEmail.delete(cmd.previousEmail.toLowerCase());
    }
    this.seatsMap.set(cmd.seatCode, updated);
    this.auditLogs.push({ ...cmd.audit });
    return { ...updated, allowedOrgUnits: [...updated.allowedOrgUnits] };
  }

  async updateSeatAllowedUnitsAtomic(cmd: UpdateSeatScopeAtomicCommand): Promise<OfficeSeatView> {
    const current = this.seatsMap.get(cmd.seatCode);
    if (!current) {
      throw new Error(`Seat ${cmd.seatCode} not found`);
    }
    const updated: OfficeSeatView = {
      ...current,
      allowedOrgUnits: [...cmd.allowedOrgUnits],
      updatedAt: cmd.updatedAt,
    };
    this.seatsMap.set(cmd.seatCode, updated);
    this.auditLogs.push({ ...cmd.audit });
    return { ...updated, allowedOrgUnits: [...updated.allowedOrgUnits] };
  }

  async getLcConfig(): Promise<LcConfig> {
    return { ...this.lcConfigState };
  }

  async updateLcConfigAtomic(cmd: UpdateLcConfigAtomicCommand): Promise<LcConfig> {
    this.lcConfigState = { ...cmd.next };
    if (cmd.clearBookingOverrides) {
      for (const [seatCode, record] of this.seatOverridesMap.entries()) {
        this.seatOverridesMap.set(seatCode, {
          ...record,
          overrides: {
            ...record.overrides,
            canBookSlots: null,
          },
          updatedAt: cmd.next.updatedAt,
        });
      }
      for (const [memberId, record] of this.memberOverridesMap.entries()) {
        this.memberOverridesMap.set(memberId, {
          ...record,
          overrides: {
            ...record.overrides,
            canBookSlots: null,
          },
          updatedAt: cmd.next.updatedAt,
        });
      }
    }
    this.auditLogs.push({ ...cmd.audit });
    return { ...this.lcConfigState };
  }

  async listTierPolicies(): Promise<TierPolicyView[]> {
    return VISIBLE_SEAT_TIERS.map(
      (tier) => ({ ...(this.tierPoliciesMap.get(tier) ?? buildDefaultTierPolicy(tier)) }),
    );
  }

  async findTierPolicy(tier: VisibleSeatTier): Promise<TierPolicyView | null> {
    const found = this.tierPoliciesMap.get(tier);
    return found ? { ...found } : null;
  }

  async updateTierPolicyAtomic(cmd: UpdateTierPolicyAtomicCommand): Promise<TierPolicyView> {
    this.tierPoliciesMap.set(cmd.tier, { ...cmd.next });
    this.auditLogs.push({ ...cmd.audit });
    return { ...cmd.next };
  }

  async listSeatOverrides(): Promise<SeatOverrideRecord[]> {
    return [...this.seatOverridesMap.values()].map((entry) => ({
      seatCode: entry.seatCode,
      overrides: { ...entry.overrides },
      updatedAt: entry.updatedAt,
    }));
  }

  async findSeatOverride(seatCode: string): Promise<SeatOverrideRecord | null> {
    const found = this.seatOverridesMap.get(seatCode);
    return found
      ? {
          seatCode: found.seatCode,
          overrides: { ...found.overrides },
          updatedAt: found.updatedAt,
        }
      : null;
  }

  async upsertSeatOverrideAtomic(cmd: UpsertSeatOverrideAtomicCommand): Promise<SeatOverrideRecord> {
    const saved: SeatOverrideRecord = {
      seatCode: cmd.seatCode,
      overrides: { ...emptyOverrides(), ...cmd.overrides },
      updatedAt: cmd.updatedAt,
    };
    this.seatOverridesMap.set(cmd.seatCode, saved);
    this.auditLogs.push({ ...cmd.audit });
    return {
      seatCode: saved.seatCode,
      overrides: { ...saved.overrides },
      updatedAt: saved.updatedAt,
    };
  }

  async deleteSeatOverrideAtomic(cmd: DeleteSeatOverrideAtomicCommand): Promise<void> {
    this.seatOverridesMap.delete(cmd.seatCode);
    this.auditLogs.push({ ...cmd.audit });
  }

  async listMembersWithAccess(query: AdminMembersQuery): Promise<AdminMemberRecord[]> {
    const trimmedQuery = query.q?.trim().toLowerCase();
    const filtered = [...this.membersMap.values()]
      .filter((member) => {
        if (query.roleTier && member.roleTier !== query.roleTier) {
          return false;
        }
        if (trimmedQuery) {
          const matchesName = member.fullName.toLowerCase().includes(trimmedQuery);
          const matchesNormalizedName = member.fullName
            .normalize('NFKD')
            .toLowerCase()
            .includes(trimmedQuery);
          const matchesEmail = member.email.toLowerCase().includes(trimmedQuery);
          const matchesOrgUnit = member.orgUnitId.toLowerCase().includes(trimmedQuery);
          if (!matchesName && !matchesNormalizedName && !matchesEmail && !matchesOrgUnit) {
            return false;
          }
        }
        if (query.customOnly) {
          const ovr = this.memberOverridesMap.get(member.id);
          if (!hasAnyOverrideValue(ovr?.overrides)) return false;
        }
        return true;
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName));

    const sliced = query.limit !== undefined ? filtered.slice(0, query.limit) : filtered;
    return sliced.map((member) => ({ ...member }));
  }

  async findMemberAccessById(memberId: string): Promise<AdminMemberRecord | null> {
    const found = this.membersMap.get(memberId);
    return found ? { ...found } : null;
  }

  async updateMemberRoleAtomic(cmd: UpdateMemberRoleAtomicCommand): Promise<AdminMemberRecord> {
    const current = this.membersMap.get(cmd.memberId);
    if (!current) {
      throw new Error(`Member ${cmd.memberId} not found`);
    }
    const updated: AdminMemberRecord = {
      ...current,
      roleTier: cmd.roleTier,
      updatedAt: cmd.updatedAt,
    };
    this.membersMap.set(cmd.memberId, updated);
    this.auditLogs.push({ ...cmd.audit });
    return { ...updated };
  }

  async listMemberOverrides(): Promise<MemberOverrideRecord[]> {
    return [...this.memberOverridesMap.values()].map((entry) => ({
      memberId: entry.memberId,
      overrides: { ...entry.overrides },
      updatedAt: entry.updatedAt,
    }));
  }

  async findMemberOverride(memberId: string): Promise<MemberOverrideRecord | null> {
    const found = this.memberOverridesMap.get(memberId);
    return found
      ? {
          memberId: found.memberId,
          overrides: { ...found.overrides },
          updatedAt: found.updatedAt,
        }
      : null;
  }

  async upsertMemberOverrideAtomic(
    cmd: UpsertMemberOverrideAtomicCommand,
  ): Promise<MemberOverrideRecord> {
    const saved: MemberOverrideRecord = {
      memberId: cmd.memberId,
      overrides: { ...emptyOverrides(), ...cmd.overrides },
      updatedAt: cmd.updatedAt,
    };
    this.memberOverridesMap.set(cmd.memberId, saved);
    this.auditLogs.push({ ...cmd.audit });
    return {
      memberId: saved.memberId,
      overrides: { ...saved.overrides },
      updatedAt: saved.updatedAt,
    };
  }

  async deleteMemberOverrideAtomic(cmd: DeleteMemberOverrideAtomicCommand): Promise<void> {
    this.memberOverridesMap.delete(cmd.memberId);
    this.auditLogs.push({ ...cmd.audit });
  }

  async listGovernanceAuditLogs(query: AuditLogQuery): Promise<SeatGovernanceAuditEntry[]> {
    const limit = query.limit ?? 50;
    return this.auditLogs
      .filter((row) => {
        if (query.targetType && row.targetType !== query.targetType) return false;
        if (query.targetId && row.targetId !== query.targetId) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((row) => ({
        id: row.id,
        targetType: row.targetType,
        targetId: row.targetId,
        actorId: row.actorId,
        actorRole: row.actorRole,
        action: row.action,
        diffJson: row.diffJson,
        requestId: row.requestId,
        createdAt: row.createdAt,
      }));
  }
}

export function extractConfigurablePatch(
  input: Partial<Record<ConfigurableCapabilityKey, boolean | null | undefined>>,
): Partial<Record<ConfigurableCapabilityKey, boolean | null>> {
  const patch: Partial<Record<ConfigurableCapabilityKey, boolean | null>> = {};
  for (const { key } of CONFIGURABLE_CAPABILITIES) {
    if (input[key] !== undefined) {
      patch[key] = input[key];
    }
  }
  return patch;
}
