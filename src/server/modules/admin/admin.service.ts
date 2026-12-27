import {
  canActorChangeMemberRole,
  canActorManageTargetTier,
  CONFIGURABLE_CAPABILITIES,
  findEscalatedCapabilities,
  hasAdminAccess,
  isImmutableTarget,
  MASKED_SUPER_ADMIN_ROLE,
  resolveEffectiveCapabilities,
  VISIBLE_SEAT_TIERS,
  type SeatCapabilities,
  type SeatTier,
  type VisibleSeatTier,
} from '@shared/domain/authority';
import type {
  AdminHolderView,
  AdminMemberAccessView,
  AdminMembersQuery,
  AuditLogQuery,
  GovernanceAuditTargetType,
  LcConfig,
  NullableConfigurableCapabilitiesDto,
  OfficeSeatView,
  OrgUnit,
  PatchOrgUnitInput,
  PermissionsOverviewResponse,
  SeatGovernanceAuditEntry,
  SeatOverrideView,
  SeatSessionUser,
  TierPolicyView,
  UpdateLcConfigInput,
  UpdateMemberOverrideInput,
  UpdateMemberRoleInput,
  UpdateSeatInput,
  UpdateSeatOverrideInput,
  UpdateSeatScopeInput,
  UpdateTierPolicyInput,
  UpsertOrgUnitInput,
} from '@shared/types';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../../core/errors/domain-errors';
import type {
  AdminMemberRecord,
  IAdminRepository,
  MemberOverrideRecord,
  SeatOverrideRecord,
} from './admin.repository';

type GovernanceCapability =
  | 'canManagePermissions'
  | 'canManageSeats'
  | 'canManageOrgUnits'
  | 'canManageConfig';

function assertCanManageGovernance(
  actor: SeatSessionUser | null,
  capability: GovernanceCapability,
  reason?: string,
): SeatSessionUser {
  if (!actor) {
    throw new UnauthorizedError('Sign in to access governance controls');
  }
  if (!actor.capabilities[capability]) {
    throw new ForbiddenError(`Missing governance capability: ${capability}`);
  }
  if (actor.tier === 'super_admin' && (!reason || reason.trim().length < 3)) {
    throw new ValidationError('A reason (at least 3 characters) is required for platform actions');
  }
  return actor;
}

function assertVisibleTier(rawTier: string): VisibleSeatTier {
  if ((VISIBLE_SEAT_TIERS as readonly string[]).includes(rawTier)) {
    return rawTier as VisibleSeatTier;
  }
  throw new ValidationError(`Tier "${rawTier}" cannot be configured via governance API`);
}

function assertCanMutateTarget(
  actor: SeatSessionUser,
  target: { tier: SeatTier; seatCode?: string; label: string },
): void {
  if (isImmutableTarget(target)) {
    throw new ForbiddenError(`Target "${target.label}" is immutable`);
  }
  if (!canActorManageTargetTier(actor.tier, target.tier)) {
    throw new ForbiddenError(
      `Insufficient rank to manage "${target.label}" (${target.tier})`,
    );
  }
}

function assertNoEscalation(
  actor: SeatSessionUser,
  patch: NullableConfigurableCapabilitiesDto,
): void {
  const escalated = findEscalatedCapabilities(actor.capabilities, patch);
  if (escalated.length > 0) {
    throw new ForbiddenError(
      `Cannot grant capabilities you do not hold: ${escalated.join(', ')}`,
    );
  }
}

function assertNoEffectiveEscalation(
  actor: SeatSessionUser,
  before: SeatCapabilities,
  after: SeatCapabilities,
): void {
  const newlyGranted: NullableConfigurableCapabilitiesDto = {};
  for (const { key } of CONFIGURABLE_CAPABILITIES) {
    if (!before[key] && after[key]) {
      newlyGranted[key] = true;
    }
  }
  assertNoEscalation(actor, newlyGranted);
}

function hasAnyOverrideFlag(overrides: NullableConfigurableCapabilitiesDto | undefined): boolean {
  if (!overrides) return false;
  return CONFIGURABLE_CAPABILITIES.some(({ key }) => typeof overrides[key] === 'boolean');
}

function mergeOverrides(
  current: NullableConfigurableCapabilitiesDto | undefined,
  patch: NullableConfigurableCapabilitiesDto,
): NullableConfigurableCapabilitiesDto {
  const merged: NullableConfigurableCapabilitiesDto = { ...(current ?? {}) };
  for (const { key } of CONFIGURABLE_CAPABILITIES) {
    if (patch[key] !== undefined) {
      merged[key] = patch[key];
    }
  }
  return merged;
}

function buildActiveSeatCodeByEmail(seats: OfficeSeatView[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const seat of seats) {
    if (seat.isActive && !isImmutableTarget(seat)) {
      map.set(seat.assignedEmail.toLowerCase(), seat.seatCode);
    }
  }
  return map;
}

function assertCanMutateMemberIdentity(
  actor: SeatSessionUser,
  member: AdminMemberRecord,
  seats: OfficeSeatView[],
): void {
  if (actor.tier === 'super_admin') return;
  const memberEmail = member.email.trim().toLowerCase();
  const actorEmail = actor.email.trim().toLowerCase();
  if (memberEmail === actorEmail) {
    throw new ForbiddenError('Cannot modify your own member role or permissions');
  }
  const linkedSeat = seats.find(
    (seat) =>
      seat.isActive &&
      !isImmutableTarget(seat) &&
      seat.assignedEmail.trim().toLowerCase() === memberEmail,
  );
  if (linkedSeat && !canActorManageTargetTier(actor.tier, linkedSeat.tier)) {
    throw new ForbiddenError(
      `Insufficient rank to manage member linked to "${linkedSeat.seatCode}" (${linkedSeat.tier})`,
    );
  }
}

function buildAuditEntry(params: {
  targetType: GovernanceAuditTargetType;
  targetId: string;
  actor: SeatSessionUser;
  action: string;
  diff: unknown;
  requestId: string;
  createdAt: string;
}) {
  return {
    id: crypto.randomUUID(),
    targetType: params.targetType,
    targetId: params.targetId,
    actorId: params.actor.id,
    actorRole: params.actor.tier,
    action: params.action,
    diffJson: JSON.stringify(params.diff),
    requestId: params.requestId,
    createdAt: params.createdAt,
  };
}

function buildSeatOverrideView(
  seat: OfficeSeatView,
  tierPolicy: TierPolicyView | undefined,
  overrideRecord: SeatOverrideRecord | undefined,
  lcConfig: LcConfig,
): SeatOverrideView {
  const overrides: NullableConfigurableCapabilitiesDto = overrideRecord?.overrides ?? {};
  return {
    seatCode: seat.seatCode,
    tier: seat.tier,
    overrides,
    effectiveCapabilities: resolveEffectiveCapabilities({
      tier: seat.tier,
      tierPolicy,
      seatOverride: overrides,
      lcConfig,
    }),
    updatedAt: overrideRecord?.updatedAt ?? null,
  };
}

function buildMemberAccessView(
  member: AdminMemberRecord,
  tierPolicy: TierPolicyView | undefined,
  overrideRecord: MemberOverrideRecord | undefined,
  lcConfig: LcConfig,
  activeSeatCodeByEmail: Map<string, string>,
): AdminMemberAccessView {
  const overrides: NullableConfigurableCapabilitiesDto = overrideRecord?.overrides ?? {};
  const effectiveCapabilities = resolveEffectiveCapabilities({
    tier: member.roleTier,
    tierPolicy,
    seatOverride: overrides,
    lcConfig,
  });
  return {
    memberId: member.id,
    fullName: member.fullName,
    email: member.email,
    orgUnitId: member.orgUnitId,
    isActive: member.isActive,
    roleTier: member.roleTier,
    overrides,
    effectiveCapabilities,
    hasAdminAccess: hasAdminAccess(effectiveCapabilities),
    linkedSeatCode: activeSeatCodeByEmail.get(member.email.toLowerCase()) ?? null,
    updatedAt: overrideRecord?.updatedAt ?? member.updatedAt,
  };
}

export class AdminService {
  constructor(
    private readonly repo: IAdminRepository,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async listSeats(actor: SeatSessionUser | null): Promise<OfficeSeatView[]> {
    assertCanManageGovernance(actor, 'canManageSeats', 'read');
    const seats = await this.repo.listSeats();
    return seats.filter((seat) => !isImmutableTarget(seat));
  }

  async listOrgUnits(actor: SeatSessionUser | null): Promise<OrgUnit[]> {
    assertCanManageGovernance(actor, 'canManageOrgUnits', 'read');
    return this.repo.listOrgUnits();
  }

  async updateSeat(
    seatCode: string,
    input: UpdateSeatInput,
    actor: SeatSessionUser | null,
    requestId = 'unknown',
  ): Promise<OfficeSeatView> {
    const validActor = assertCanManageGovernance(actor, 'canManageSeats', input.reason);
    if (isImmutableTarget({ seatCode })) {
      throw new ForbiddenError('Platform maintenance seat cannot be modified');
    }

    const existing = await this.repo.findSeatByCode(seatCode);
    if (!existing) {
      throw new NotFoundError(`Official seat "${seatCode}" not found`);
    }
    assertCanMutateTarget(validActor, {
      tier: existing.tier,
      seatCode: existing.seatCode,
      label: existing.seatCode,
    });

    if (existing.tier === 'eb_president' && input.isActive === false) {
      const activePresCount = await this.repo.countActivePresidents();
      if (activePresCount <= 1) {
        throw new ConflictError('Cannot deactivate the sole active President seat');
      }
    }

    const normalizedNextEmail = input.assignedEmail?.trim().toLowerCase();
    const emailChanged =
      normalizedNextEmail !== undefined && normalizedNextEmail !== existing.assignedEmail;
    const deactivated = input.isActive === false && existing.isActive;
    const revokeOldSessions = emailChanged || deactivated;
    const nowIso = this.clock().toISOString();

    return this.repo.updateSeatAtomic({
      seatCode: existing.seatCode,
      previousEmail: existing.assignedEmail,
      nextEmail: normalizedNextEmail,
      nextIsActive: input.isActive,
      revokeOldSessions,
      updatedAt: nowIso,
      audit: buildAuditEntry({
        targetType: 'SEAT',
        targetId: existing.seatCode,
        actor: validActor,
        action: 'SEAT_UPDATED',
        diff: {
          previousEmail: existing.assignedEmail,
          nextEmail: normalizedNextEmail ?? existing.assignedEmail,
          previousActive: existing.isActive,
          nextActive: input.isActive ?? existing.isActive,
          revokedSessions: revokeOldSessions,
          reason: input.reason ?? null,
        },
        requestId,
        createdAt: nowIso,
      }),
    });
  }

  async updateSeatScope(
    seatCode: string,
    input: UpdateSeatScopeInput,
    actor: SeatSessionUser | null,
    requestId = 'unknown',
  ): Promise<OfficeSeatView> {
    const validActor = assertCanManageGovernance(actor, 'canManageSeats', input.reason);
    if (isImmutableTarget({ seatCode })) {
      throw new ForbiddenError('Platform maintenance seat cannot be modified');
    }

    const existing = await this.repo.findSeatByCode(seatCode);
    if (!existing) {
      throw new NotFoundError(`Official seat "${seatCode}" not found`);
    }
    assertCanMutateTarget(validActor, {
      tier: existing.tier,
      seatCode: existing.seatCode,
      label: existing.seatCode,
    });

    const normalizedUnits = [...new Set(input.allowedOrgUnits.map((u) => u.trim().toUpperCase()))];
    if (normalizedUnits.length === 0) {
      throw new ValidationError('Assign at least one organization unit to the seat');
    }

    const allUnits = await this.repo.listOrgUnits();
    const validUnitIds = new Set(allUnits.map((unit) => unit.id));
    const unknown = normalizedUnits.filter((unitId) => !validUnitIds.has(unitId));
    if (unknown.length > 0) {
      throw new ValidationError(`Unknown organization unit(s): ${unknown.join(', ')}`);
    }

    const nowIso = this.clock().toISOString();
    return this.repo.updateSeatAllowedUnitsAtomic({
      seatCode: existing.seatCode,
      allowedOrgUnits: normalizedUnits,
      updatedAt: nowIso,
      audit: buildAuditEntry({
        targetType: 'SEAT_SCOPE',
        targetId: existing.seatCode,
        actor: validActor,
        action: 'SEAT_SCOPE_UPDATED',
        diff: {
          before: existing.allowedOrgUnits,
          after: normalizedUnits,
          reason: input.reason ?? null,
        },
        requestId,
        createdAt: nowIso,
      }),
    });
  }

  async createOrgUnit(
    input: UpsertOrgUnitInput,
    actor: SeatSessionUser | null,
    requestId = 'unknown',
  ): Promise<OrgUnit> {
    const validActor = assertCanManageGovernance(actor, 'canManageOrgUnits', input.reason);
    const code = input.code.trim().toUpperCase();
    const nowIso = this.clock().toISOString();

    return this.repo.upsertOrgUnitAtomic({
      id: code,
      code,
      name: input.name.trim(),
      kind: input.kind,
      accentToken: input.accentToken,
      isActive: input.isActive,
      isCreate: true,
      nowIso,
      audit: buildAuditEntry({
        targetType: 'ORG_UNIT',
        targetId: code,
        actor: validActor,
        action: 'ORG_UNIT_CREATED',
        diff: {
          code,
          name: input.name.trim(),
          kind: input.kind,
          accentToken: input.accentToken,
          isActive: input.isActive,
          reason: input.reason ?? null,
        },
        requestId,
        createdAt: nowIso,
      }),
    });
  }

  async updateOrgUnit(
    id: string,
    input: PatchOrgUnitInput,
    actor: SeatSessionUser | null,
    requestId = 'unknown',
  ): Promise<OrgUnit> {
    const validActor = assertCanManageGovernance(actor, 'canManageOrgUnits', input.reason);
    const existing = await this.repo.findOrgUnitById(id);
    if (!existing) {
      throw new NotFoundError(`Organization unit "${id}" not found`);
    }

    const nowIso = this.clock().toISOString();
    return this.repo.upsertOrgUnitAtomic({
      id: existing.id,
      code: existing.code,
      name: input.name?.trim() ?? existing.name,
      kind: input.kind ?? existing.kind,
      accentToken: input.accentToken ?? existing.accentToken,
      isActive: input.isActive ?? existing.isActive,
      isCreate: false,
      nowIso,
      audit: buildAuditEntry({
        targetType: 'ORG_UNIT',
        targetId: existing.id,
        actor: validActor,
        action: 'ORG_UNIT_UPDATED',
        diff: {
          before: {
            name: existing.name,
            kind: existing.kind,
            accentToken: existing.accentToken,
            isActive: existing.isActive,
          },
          after: {
            name: input.name?.trim() ?? existing.name,
            kind: input.kind ?? existing.kind,
            accentToken: input.accentToken ?? existing.accentToken,
            isActive: input.isActive ?? existing.isActive,
          },
          reason: input.reason ?? null,
        },
        requestId,
        createdAt: nowIso,
      }),
    });
  }

  async getLcConfig(actor: SeatSessionUser | null): Promise<LcConfig> {
    assertCanManageGovernance(actor, 'canManageConfig', 'read');
    return this.repo.getLcConfig();
  }

  async updateLcConfig(
    input: UpdateLcConfigInput,
    actor: SeatSessionUser | null,
    requestId = 'unknown',
  ): Promise<LcConfig> {
    const validActor = assertCanManageGovernance(actor, 'canManageConfig', input.reason);
    const current = await this.repo.getLcConfig();
    const nowIso = this.clock().toISOString();

    const normalizedNotice =
      input.bookingFreezeNotice !== undefined
        ? input.bookingFreezeNotice?.trim() || null
        : current.bookingFreezeNotice;

    const next: LcConfig = {
      id: 'default',
      officerBookingEnabled: input.officerBookingEnabled ?? current.officerBookingEnabled,
      pnsddFollowsOfficerFreeze:
        input.pnsddFollowsOfficerFreeze ?? current.pnsddFollowsOfficerFreeze,
      bookingFreezeNotice: normalizedNotice,
      maxAdvanceBookingDays:
        input.maxAdvanceBookingDays !== undefined
          ? input.maxAdvanceBookingDays
          : current.maxAdvanceBookingDays,
      relocationsEnabled: input.relocationsEnabled ?? current.relocationsEnabled,
      scoringAggregationMode: input.scoringAggregationMode ?? current.scoringAggregationMode,
      activeScoringPeriod: input.activeScoringPeriod ?? current.activeScoringPeriod,
      scoringSubmissionsEnabled:
        input.scoringSubmissionsEnabled ?? current.scoringSubmissionsEnabled,
      updatedAt: nowIso,
    };

    const clearBookingOverrides = Boolean(input.clearBookingOverrides);

    return this.repo.updateLcConfigAtomic({
      next,
      clearBookingOverrides,
      audit: buildAuditEntry({
        targetType: 'LC_CONFIG',
        targetId: 'default',
        actor: validActor,
        action: 'LC_CONFIG_UPDATED',
        diff: {
          before: current,
          after: next,
          clearBookingOverrides,
          reason: input.reason ?? null,
        },
        requestId,
        createdAt: nowIso,
      }),
    });
  }

  async getPermissionsOverview(actor: SeatSessionUser | null): Promise<PermissionsOverviewResponse> {
    assertCanManageGovernance(actor, 'canManagePermissions', 'read');
    const [lcConfig, tiers, seats, seatOverrideRecords, members, memberOverrideRecords] =
      await Promise.all([
        this.repo.getLcConfig(),
        this.repo.listTierPolicies(),
        this.repo.listSeats(),
        this.repo.listSeatOverrides(),
        this.repo.listMembersWithAccess({}),
        this.repo.listMemberOverrides(),
      ]);

    const tierByCode = new Map(tiers.map((tier) => [tier.tier, tier]));
    const overrideBySeat = new Map(seatOverrideRecords.map((record) => [record.seatCode, record]));
    const overrideByMember = new Map(
      memberOverrideRecords.map((record) => [record.memberId, record]),
    );

    const visibleSeats = seats.filter((seat) => !isImmutableTarget(seat));
    const seatViews = visibleSeats.map((seat) =>
      buildSeatOverrideView(
        seat,
        tierByCode.get(seat.tier),
        overrideBySeat.get(seat.seatCode),
        lcConfig,
      ),
    );

    const activeSeatCodeByEmail = buildActiveSeatCodeByEmail(visibleSeats);
    const adminHolders: AdminHolderView[] = [];

    for (let i = 0; i < visibleSeats.length; i += 1) {
      const seat = visibleSeats[i]!;
      const view = seatViews[i]!;
      if (!seat.isActive || !hasAdminAccess(view.effectiveCapabilities)) continue;
      adminHolders.push({
        kind: 'SEAT',
        id: seat.seatCode,
        label: seat.title,
        tier: seat.tier,
        hasCustomOverride: hasAnyOverrideFlag(overrideBySeat.get(seat.seatCode)?.overrides),
      });
    }

    for (const member of members) {
      if (!member.isActive) continue;
      // Dual-identity emails (active official seat + member row) count once under the official seat.
      if (activeSeatCodeByEmail.has(member.email.toLowerCase())) continue;
      const overrideRecord = overrideByMember.get(member.id);
      const effectiveCapabilities = resolveEffectiveCapabilities({
        tier: member.roleTier,
        tierPolicy: tierByCode.get(member.roleTier),
        seatOverride: overrideRecord?.overrides,
        lcConfig,
      });
      if (!hasAdminAccess(effectiveCapabilities)) continue;
      adminHolders.push({
        kind: 'MEMBER',
        id: member.id,
        label: member.fullName,
        tier: member.roleTier,
        hasCustomOverride: hasAnyOverrideFlag(overrideRecord?.overrides),
      });
    }

    return {
      lcConfig,
      tiers,
      seats: seatViews,
      adminHolders,
    };
  }

  async updateTierPolicy(
    rawTier: string,
    input: UpdateTierPolicyInput,
    actor: SeatSessionUser | null,
    requestId = 'unknown',
  ): Promise<TierPolicyView> {
    const validActor = assertCanManageGovernance(actor, 'canManagePermissions', input.reason);
    if (isImmutableTarget({ tier: rawTier })) {
      throw new ForbiddenError('Platform maintenance tier cannot be modified');
    }
    const tier = assertVisibleTier(rawTier);
    assertCanMutateTarget(validActor, { tier, label: tier });
    assertNoEscalation(validActor, input);

    const existing = await this.repo.findTierPolicy(tier);
    if (!existing) {
      throw new NotFoundError(`Tier policy "${tier}" not found`);
    }

    const nowIso = this.clock().toISOString();
    const next: TierPolicyView = { ...existing, updatedAt: nowIso };
    for (const { key } of CONFIGURABLE_CAPABILITIES) {
      if (input[key] !== undefined) {
        next[key] = input[key];
      }
    }

    return this.repo.updateTierPolicyAtomic({
      tier,
      next,
      audit: buildAuditEntry({
        targetType: 'TIER_POLICY',
        targetId: tier,
        actor: validActor,
        action: 'TIER_POLICY_UPDATED',
        diff: {
          before: existing,
          after: next,
          reason: input.reason ?? null,
        },
        requestId,
        createdAt: nowIso,
      }),
    });
  }

  async updateSeatOverride(
    seatCode: string,
    input: UpdateSeatOverrideInput,
    actor: SeatSessionUser | null,
    requestId = 'unknown',
  ): Promise<SeatOverrideView> {
    const validActor = assertCanManageGovernance(actor, 'canManagePermissions', input.reason);
    if (isImmutableTarget({ seatCode })) {
      throw new ForbiddenError('Platform maintenance seat cannot be modified');
    }

    const seat = await this.repo.findSeatByCode(seatCode);
    if (!seat) {
      throw new NotFoundError(`Official seat "${seatCode}" not found`);
    }
    assertCanMutateTarget(validActor, {
      tier: seat.tier,
      seatCode: seat.seatCode,
      label: seat.seatCode,
    });
    assertNoEscalation(validActor, input);

    const [currentOverride, tierPolicy, lcConfig] = await Promise.all([
      this.repo.findSeatOverride(seat.seatCode),
      this.repo.findTierPolicy(seat.tier),
      this.repo.getLcConfig(),
    ]);

    const mergedOverrides = mergeOverrides(currentOverride?.overrides, input);
    const beforeEffective = resolveEffectiveCapabilities({
      tier: seat.tier,
      tierPolicy,
      seatOverride: currentOverride?.overrides,
      lcConfig,
    });
    const afterEffective = resolveEffectiveCapabilities({
      tier: seat.tier,
      tierPolicy,
      seatOverride: mergedOverrides,
      lcConfig,
    });
    assertNoEffectiveEscalation(validActor, beforeEffective, afterEffective);

    const nowIso = this.clock().toISOString();
    const saved = await this.repo.upsertSeatOverrideAtomic({
      seatCode: seat.seatCode,
      overrides: mergedOverrides,
      updatedAt: nowIso,
      audit: buildAuditEntry({
        targetType: 'SEAT_OVERRIDE',
        targetId: seat.seatCode,
        actor: validActor,
        action: 'SEAT_OVERRIDE_UPDATED',
        diff: {
          before: currentOverride?.overrides ?? null,
          after: mergedOverrides,
          reason: input.reason ?? null,
        },
        requestId,
        createdAt: nowIso,
      }),
    });

    return buildSeatOverrideView(seat, tierPolicy ?? undefined, saved, lcConfig);
  }

  async resetSeatOverride(
    seatCode: string,
    reason: string | undefined,
    actor: SeatSessionUser | null,
    requestId = 'unknown',
  ): Promise<void> {
    const validActor = assertCanManageGovernance(actor, 'canManagePermissions', reason);
    if (isImmutableTarget({ seatCode })) {
      throw new ForbiddenError('Platform maintenance seat cannot be modified');
    }

    const seat = await this.repo.findSeatByCode(seatCode);
    if (!seat) {
      throw new NotFoundError(`Official seat "${seatCode}" not found`);
    }
    assertCanMutateTarget(validActor, {
      tier: seat.tier,
      seatCode: seat.seatCode,
      label: seat.seatCode,
    });

    const [previous, tierPolicy, lcConfig] = await Promise.all([
      this.repo.findSeatOverride(seat.seatCode),
      this.repo.findTierPolicy(seat.tier),
      this.repo.getLcConfig(),
    ]);

    const beforeEffective = resolveEffectiveCapabilities({
      tier: seat.tier,
      tierPolicy,
      seatOverride: previous?.overrides,
      lcConfig,
    });
    const afterEffective = resolveEffectiveCapabilities({
      tier: seat.tier,
      tierPolicy,
      seatOverride: null,
      lcConfig,
    });
    assertNoEffectiveEscalation(validActor, beforeEffective, afterEffective);

    const nowIso = this.clock().toISOString();
    await this.repo.deleteSeatOverrideAtomic({
      seatCode: seat.seatCode,
      audit: buildAuditEntry({
        targetType: 'SEAT_OVERRIDE',
        targetId: seat.seatCode,
        actor: validActor,
        action: 'SEAT_OVERRIDE_RESET',
        diff: {
          before: previous?.overrides ?? null,
          after: null,
          reason: reason ?? null,
        },
        requestId,
        createdAt: nowIso,
      }),
    });
  }

  async listMembersAccess(
    query: AdminMembersQuery,
    actor: SeatSessionUser | null,
  ): Promise<AdminMemberAccessView[]> {
    assertCanManageGovernance(actor, 'canManagePermissions', 'read');
    const [members, memberOverrides, tiers, seats, lcConfig] = await Promise.all([
      this.repo.listMembersWithAccess(query),
      this.repo.listMemberOverrides(),
      this.repo.listTierPolicies(),
      this.repo.listSeats(),
      this.repo.getLcConfig(),
    ]);

    const tierByCode = new Map(tiers.map((tier) => [tier.tier, tier]));
    const overrideByMember = new Map(memberOverrides.map((record) => [record.memberId, record]));
    const activeSeatCodeByEmail = buildActiveSeatCodeByEmail(seats);

    return members.map((member) =>
      buildMemberAccessView(
        member,
        tierByCode.get(member.roleTier),
        overrideByMember.get(member.id),
        lcConfig,
        activeSeatCodeByEmail,
      ),
    );
  }

  async updateMemberRole(
    memberId: string,
    input: UpdateMemberRoleInput,
    actor: SeatSessionUser | null,
    requestId = 'unknown',
  ): Promise<AdminMemberAccessView> {
    const validActor = assertCanManageGovernance(actor, 'canManagePermissions', input.reason);
    const member = await this.repo.findMemberAccessById(memberId);
    if (!member) {
      throw new NotFoundError(`Member "${memberId}" not found`);
    }

    const [currentOverride, currentTierPolicy, nextTierPolicy, lcConfig, seats] = await Promise.all(
      [
        this.repo.findMemberOverride(member.id),
        this.repo.findTierPolicy(member.roleTier),
        this.repo.findTierPolicy(input.roleTier),
        this.repo.getLcConfig(),
        this.repo.listSeats(),
      ],
    );
    assertCanMutateMemberIdentity(validActor, member, seats);
    if (!canActorChangeMemberRole(validActor.tier, member.roleTier, input.roleTier)) {
      throw new ForbiddenError(
        `Insufficient rank to change member role from "${member.roleTier}" to "${input.roleTier}"`,
      );
    }

    const beforeEffective = resolveEffectiveCapabilities({
      tier: member.roleTier,
      tierPolicy: currentTierPolicy,
      seatOverride: currentOverride?.overrides,
      lcConfig,
    });
    const afterEffective = resolveEffectiveCapabilities({
      tier: input.roleTier,
      tierPolicy: nextTierPolicy,
      seatOverride: currentOverride?.overrides,
      lcConfig,
    });
    assertNoEffectiveEscalation(validActor, beforeEffective, afterEffective);

    const nowIso = this.clock().toISOString();
    const updated = await this.repo.updateMemberRoleAtomic({
      memberId: member.id,
      roleTier: input.roleTier,
      updatedAt: nowIso,
      audit: buildAuditEntry({
        targetType: 'MEMBER_ROLE',
        targetId: member.id,
        actor: validActor,
        action: 'MEMBER_ROLE_UPDATED',
        diff: {
          before: member.roleTier,
          after: input.roleTier,
          reason: input.reason ?? null,
        },
        requestId,
        createdAt: nowIso,
      }),
    });

    return buildMemberAccessView(
      updated,
      nextTierPolicy ?? undefined,
      currentOverride ?? undefined,
      lcConfig,
      buildActiveSeatCodeByEmail(seats),
    );
  }

  async updateMemberOverride(
    memberId: string,
    input: UpdateMemberOverrideInput,
    actor: SeatSessionUser | null,
    requestId = 'unknown',
  ): Promise<AdminMemberAccessView> {
    const validActor = assertCanManageGovernance(actor, 'canManagePermissions', input.reason);
    const member = await this.repo.findMemberAccessById(memberId);
    if (!member) {
      throw new NotFoundError(`Member "${memberId}" not found`);
    }

    const [currentOverride, tierPolicy, lcConfig, seats] = await Promise.all([
      this.repo.findMemberOverride(member.id),
      this.repo.findTierPolicy(member.roleTier),
      this.repo.getLcConfig(),
      this.repo.listSeats(),
    ]);
    assertCanMutateMemberIdentity(validActor, member, seats);
    assertCanMutateTarget(validActor, { tier: member.roleTier, label: member.fullName });
    assertNoEscalation(validActor, input);

    const mergedOverrides = mergeOverrides(currentOverride?.overrides, input);
    const beforeEffective = resolveEffectiveCapabilities({
      tier: member.roleTier,
      tierPolicy,
      seatOverride: currentOverride?.overrides,
      lcConfig,
    });
    const afterEffective = resolveEffectiveCapabilities({
      tier: member.roleTier,
      tierPolicy,
      seatOverride: mergedOverrides,
      lcConfig,
    });
    assertNoEffectiveEscalation(validActor, beforeEffective, afterEffective);

    const nowIso = this.clock().toISOString();
    const saved = await this.repo.upsertMemberOverrideAtomic({
      memberId: member.id,
      overrides: mergedOverrides,
      updatedAt: nowIso,
      audit: buildAuditEntry({
        targetType: 'MEMBER_OVERRIDE',
        targetId: member.id,
        actor: validActor,
        action: 'MEMBER_OVERRIDE_UPDATED',
        diff: {
          before: currentOverride?.overrides ?? null,
          after: mergedOverrides,
          reason: input.reason ?? null,
        },
        requestId,
        createdAt: nowIso,
      }),
    });

    return buildMemberAccessView(
      member,
      tierPolicy ?? undefined,
      saved,
      lcConfig,
      buildActiveSeatCodeByEmail(seats),
    );
  }

  async resetMemberOverride(
    memberId: string,
    reason: string | undefined,
    actor: SeatSessionUser | null,
    requestId = 'unknown',
  ): Promise<void> {
    const validActor = assertCanManageGovernance(actor, 'canManagePermissions', reason);
    const member = await this.repo.findMemberAccessById(memberId);
    if (!member) {
      throw new NotFoundError(`Member "${memberId}" not found`);
    }

    const [previous, tierPolicy, lcConfig, seats] = await Promise.all([
      this.repo.findMemberOverride(member.id),
      this.repo.findTierPolicy(member.roleTier),
      this.repo.getLcConfig(),
      this.repo.listSeats(),
    ]);
    assertCanMutateMemberIdentity(validActor, member, seats);
    assertCanMutateTarget(validActor, { tier: member.roleTier, label: member.fullName });

    const beforeEffective = resolveEffectiveCapabilities({
      tier: member.roleTier,
      tierPolicy,
      seatOverride: previous?.overrides,
      lcConfig,
    });
    const afterEffective = resolveEffectiveCapabilities({
      tier: member.roleTier,
      tierPolicy,
      seatOverride: null,
      lcConfig,
    });
    assertNoEffectiveEscalation(validActor, beforeEffective, afterEffective);

    const nowIso = this.clock().toISOString();
    await this.repo.deleteMemberOverrideAtomic({
      memberId: member.id,
      audit: buildAuditEntry({
        targetType: 'MEMBER_OVERRIDE',
        targetId: member.id,
        actor: validActor,
        action: 'MEMBER_OVERRIDE_RESET',
        diff: {
          before: previous?.overrides ?? null,
          after: null,
          reason: reason ?? null,
        },
        requestId,
        createdAt: nowIso,
      }),
    });
  }

  async listAuditLogs(
    query: AuditLogQuery,
    actor: SeatSessionUser | null,
  ): Promise<SeatGovernanceAuditEntry[]> {
    const validActor = assertCanManageGovernance(actor, 'canManageConfig', 'read');
    const logs = await this.repo.listGovernanceAuditLogs(query);

    return logs.map((entry) => {
      const masked = entry.actorRole === 'super_admin' && !validActor.capabilities.canSeeSuperAdmin;
      return {
        ...entry,
        actorId: masked ? null : entry.actorId,
        actorRole: masked ? MASKED_SUPER_ADMIN_ROLE : entry.actorRole,
      };
    });
  }
}
