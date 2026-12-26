import {
  CONFIGURABLE_CAPABILITIES,
  MASKED_SUPER_ADMIN_ROLE,
  PRESIDENT_LOCKED_CAPABILITIES,
  resolveEffectiveCapabilities,
  SUPER_ADMIN_SEAT_CODE,
  VISIBLE_SEAT_TIERS,
  type ConfigurableCapabilityKey,
  type VisibleSeatTier,
} from '@shared/constants';
import type {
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
import type { IAdminRepository, SeatOverrideRecord } from './admin.repository';

type GovernanceCapability = 'canManageSeats' | 'canManageOrgUnits' | 'canManageConfig';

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

function assertPresidentCapabilitiesNotDisabled(
  patch: Partial<Record<ConfigurableCapabilityKey, boolean | null | undefined>>,
): void {
  for (const lockedKey of PRESIDENT_LOCKED_CAPABILITIES) {
    if (patch[lockedKey] === false) {
      throw new ConflictError(
        `Cannot disable "${lockedKey}" for the President seat or tier`,
      );
    }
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

export class AdminService {
  constructor(
    private readonly repo: IAdminRepository,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async listSeats(actor: SeatSessionUser | null): Promise<OfficeSeatView[]> {
    assertCanManageGovernance(actor, 'canManageSeats', 'read');
    return this.repo.listSeats();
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
    const existing = await this.repo.findSeatByCode(seatCode);
    if (!existing) {
      throw new NotFoundError(`Official seat "${seatCode}" not found`);
    }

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
    const existing = await this.repo.findSeatByCode(seatCode);
    if (!existing) {
      throw new NotFoundError(`Official seat "${seatCode}" not found`);
    }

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
    assertCanManageGovernance(actor, 'canManageConfig', 'read');
    const [lcConfig, tiers, seats, overrideRecords] = await Promise.all([
      this.repo.getLcConfig(),
      this.repo.listTierPolicies(),
      this.repo.listSeats(),
      this.repo.listSeatOverrides(),
    ]);

    const tierByCode = new Map(tiers.map((tier) => [tier.tier, tier]));
    const overrideBySeat = new Map(overrideRecords.map((record) => [record.seatCode, record]));

    return {
      lcConfig,
      tiers,
      seats: seats.map((seat) =>
        buildSeatOverrideView(
          seat,
          tierByCode.get(seat.tier),
          overrideBySeat.get(seat.seatCode),
          lcConfig,
        ),
      ),
    };
  }

  async updateTierPolicy(
    rawTier: string,
    input: UpdateTierPolicyInput,
    actor: SeatSessionUser | null,
    requestId = 'unknown',
  ): Promise<TierPolicyView> {
    const validActor = assertCanManageGovernance(actor, 'canManageConfig', input.reason);
    const tier = assertVisibleTier(rawTier);

    if (tier === 'eb_president') {
      assertPresidentCapabilitiesNotDisabled(input);
    }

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
    const validActor = assertCanManageGovernance(actor, 'canManageConfig', input.reason);
    if (seatCode === SUPER_ADMIN_SEAT_CODE) {
      throw new ValidationError('Platform maintenance capabilities cannot be overridden');
    }

    const seat = await this.repo.findSeatByCode(seatCode);
    if (!seat) {
      throw new NotFoundError(`Official seat "${seatCode}" not found`);
    }
    if (seat.tier === 'eb_president') {
      assertPresidentCapabilitiesNotDisabled(input);
    }

    const [currentOverride, tierPolicy, lcConfig] = await Promise.all([
      this.repo.findSeatOverride(seat.seatCode),
      this.repo.findTierPolicy(seat.tier),
      this.repo.getLcConfig(),
    ]);

    const mergedOverrides: NullableConfigurableCapabilitiesDto = {
      ...(currentOverride?.overrides ?? {}),
    };
    for (const { key } of CONFIGURABLE_CAPABILITIES) {
      if (input[key] !== undefined) {
        mergedOverrides[key] = input[key];
      }
    }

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
    const validActor = assertCanManageGovernance(actor, 'canManageConfig', reason);
    const seat = await this.repo.findSeatByCode(seatCode);
    if (!seat) {
      throw new NotFoundError(`Official seat "${seatCode}" not found`);
    }

    const previous = await this.repo.findSeatOverride(seat.seatCode);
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
