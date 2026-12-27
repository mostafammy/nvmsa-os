import { and, eq, sql } from 'drizzle-orm';
import {
  DEFAULT_LC_CONFIG,
  getCapabilitiesForTier,
  resolveEffectiveCapabilities,
  SUPER_ADMIN_SEAT_CODE,
  TIER_LABELS,
  type ConfigurableCapabilities,
  type LcPolicyFlags,
  type MemberRoleTier,
  type NullableConfigurableCapabilities,
} from '@shared/constants';
import type { SeatSessionUser } from '@shared/types';
import type { Env } from '../config/env';
import type { AppDatabase } from '../db/client';
import {
  lcConfig,
  memberCapabilityOverrides,
  officeSeats,
  scoringMembers,
  seatAllowedUnits,
  seatCapabilityOverrides,
  tierCapabilities,
} from '../db/schema';

export type OfficeSeatRecord = typeof officeSeats.$inferSelect;
export type RegistryMemberSnapshot = {
  id: string;
  fullName: string;
  email: string;
  orgUnitId: string;
  roleTier?: MemberRoleTier;
  isActive: boolean;
};

export interface SeatIdentity {
  id: string;
  name: string;
  email: string;
}

export interface SeatPolicySnapshot {
  superAdminEmail: string | null;
  seat: OfficeSeatRecord | null;
  registryMember?: RegistryMemberSnapshot | null;
  allowedOrgUnits?: string[];
  tierPolicy?: Partial<ConfigurableCapabilities> | null;
  seatOverride?: NullableConfigurableCapabilities | null;
  memberTierPolicy?: Partial<ConfigurableCapabilities> | null;
  memberOverride?: NullableConfigurableCapabilities | null;
  lcConfig?: LcPolicyFlags | null;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function resolveSuperAdminEmail(env: Env): string | null {
  const raw = env.SUPER_ADMIN_EMAIL?.trim();
  return raw ? raw.toLowerCase() : null;
}

function isMissingPolicyTableError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  return msg.includes('no such table');
}

async function queryOptionalPolicy<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (isMissingPolicyTableError(error)) {
      return fallback;
    }
    throw error;
  }
}

export function resolveSeatUserFromSnapshot(
  identity: SeatIdentity,
  snapshot: SeatPolicySnapshot,
): SeatSessionUser | null {
  const email = normalizeEmail(identity.email);
  if (!email) {
    return null;
  }

  if (snapshot.superAdminEmail && email === snapshot.superAdminEmail) {
    return {
      id: identity.id,
      name: identity.name,
      email,
      seatCode: SUPER_ADMIN_SEAT_CODE,
      seatTitle: 'System Administrator',
      tier: 'super_admin',
      allowedOrgUnits: [],
      defaultOrgUnitId: 'EB',
      memberId: snapshot.registryMember?.id ?? null,
      capabilities: getCapabilitiesForTier('super_admin'),
    };
  }

  const { seat } = snapshot;
  if (seat && seat.isActive) {
    const allowedOrgUnits = snapshot.allowedOrgUnits ?? [];
    const defaultOrgUnitId = allowedOrgUnits[0] ?? 'EB';

    return {
      id: identity.id,
      name: identity.name,
      email,
      seatCode: seat.seatCode,
      seatTitle: seat.title,
      tier: seat.tier,
      allowedOrgUnits,
      defaultOrgUnitId,
      memberId: snapshot.registryMember?.id ?? null,
      capabilities: resolveEffectiveCapabilities({
        tier: seat.tier,
        tierPolicy: snapshot.tierPolicy,
        seatOverride: snapshot.seatOverride,
        lcConfig: snapshot.lcConfig,
      }),
    };
  }

  const member = snapshot.registryMember;
  if (member && member.isActive) {
    const memberRoleTier: MemberRoleTier = member.roleTier ?? 'member';
    return {
      id: identity.id,
      name: member.fullName || identity.name,
      email,
      seatCode: member.id,
      seatTitle: memberRoleTier === 'member' ? 'NVMSA Member' : TIER_LABELS[memberRoleTier],
      tier: memberRoleTier,
      allowedOrgUnits: [member.orgUnitId],
      defaultOrgUnitId: member.orgUnitId,
      memberId: member.id,
      capabilities: resolveEffectiveCapabilities({
        tier: memberRoleTier,
        tierPolicy: snapshot.memberTierPolicy,
        seatOverride: snapshot.memberOverride,
        lcConfig: snapshot.lcConfig,
      }),
    };
  }

  return null;
}

export async function isEmailAllowlistedForSeat(
  db: AppDatabase,
  env: Env,
  rawEmail: string,
): Promise<boolean> {
  const email = normalizeEmail(rawEmail);
  if (!email) {
    return false;
  }

  const superAdminEmail = resolveSuperAdminEmail(env);
  if (superAdminEmail && email === superAdminEmail) {
    return true;
  }

  const [seat] = await db
    .select({ seatCode: officeSeats.seatCode })
    .from(officeSeats)
    .where(and(sql`lower(${officeSeats.assignedEmail}) = ${email}`, eq(officeSeats.isActive, true)))
    .limit(1);

  if (seat !== undefined) {
    return true;
  }

  const member = await queryOptionalPolicy(
    async () =>
      (
        await db
          .select({ id: scoringMembers.id })
          .from(scoringMembers)
          .where(and(sql`lower(${scoringMembers.email}) = ${email}`, eq(scoringMembers.isActive, true)))
          .limit(1)
      )[0] ?? null,
    null,
  );

  return member !== null;
}

export async function resolveSeatUser(
  db: AppDatabase,
  env: Env,
  identity: SeatIdentity,
): Promise<SeatSessionUser | null> {
  const email = normalizeEmail(identity.email);
  if (!email) {
    return null;
  }

  const superAdminEmail = resolveSuperAdminEmail(env);
  const registryMember = await queryOptionalPolicy(
    async () =>
      (
        await db
          .select({
            id: scoringMembers.id,
            fullName: scoringMembers.fullName,
            email: scoringMembers.email,
            orgUnitId: scoringMembers.orgUnitId,
            roleTier: scoringMembers.roleTier,
            isActive: scoringMembers.isActive,
          })
          .from(scoringMembers)
          .where(and(sql`lower(${scoringMembers.email}) = ${email}`, eq(scoringMembers.isActive, true)))
          .limit(1)
      )[0] ?? null,
    null,
  );

  if (superAdminEmail && email === superAdminEmail) {
    return resolveSeatUserFromSnapshot(identity, {
      superAdminEmail,
      seat: null,
      registryMember,
    });
  }

  const [seat] = await db
    .select()
    .from(officeSeats)
    .where(and(sql`lower(${officeSeats.assignedEmail}) = ${email}`, eq(officeSeats.isActive, true)))
    .limit(1);

  if (!seat) {
    if (!registryMember) {
      return resolveSeatUserFromSnapshot(identity, {
        superAdminEmail,
        seat: null,
        registryMember: null,
      });
    }

    const memberRoleTier: MemberRoleTier = registryMember.roleTier ?? 'member';
    const [memberTierPolicyRow, memberOverrideRow, lcConfigRow] = await Promise.all([
      queryOptionalPolicy(
        async () =>
          (
            await db
              .select()
              .from(tierCapabilities)
              .where(eq(tierCapabilities.tier, memberRoleTier))
              .limit(1)
          )[0] ?? null,
        null,
      ),
      queryOptionalPolicy(
        async () =>
          (
            await db
              .select()
              .from(memberCapabilityOverrides)
              .where(eq(memberCapabilityOverrides.memberId, registryMember.id))
              .limit(1)
          )[0] ?? null,
        null,
      ),
      queryOptionalPolicy(
        async () =>
          (await db.select().from(lcConfig).where(eq(lcConfig.id, 'default')).limit(1))[0] ?? null,
        null,
      ),
    ]);

    return resolveSeatUserFromSnapshot(identity, {
      superAdminEmail,
      seat: null,
      registryMember,
      memberTierPolicy: memberTierPolicyRow,
      memberOverride: memberOverrideRow,
      lcConfig: lcConfigRow ?? DEFAULT_LC_CONFIG,
    });
  }

  const [unitRows, tierPolicyRow, seatOverrideRow, lcConfigRow] = await Promise.all([
    db
      .select({ orgUnitId: seatAllowedUnits.orgUnitId })
      .from(seatAllowedUnits)
      .where(eq(seatAllowedUnits.seatCode, seat.seatCode)),
    queryOptionalPolicy(
      async () =>
        (
          await db
            .select()
            .from(tierCapabilities)
            .where(eq(tierCapabilities.tier, seat.tier))
            .limit(1)
        )[0] ?? null,
      null,
    ),
    queryOptionalPolicy(
      async () =>
        (
          await db
            .select()
            .from(seatCapabilityOverrides)
            .where(eq(seatCapabilityOverrides.seatCode, seat.seatCode))
            .limit(1)
        )[0] ?? null,
      null,
    ),
    queryOptionalPolicy(
      async () =>
        (await db.select().from(lcConfig).where(eq(lcConfig.id, 'default')).limit(1))[0] ?? null,
      null,
    ),
  ]);

  return resolveSeatUserFromSnapshot(identity, {
    superAdminEmail,
    seat,
    registryMember,
    allowedOrgUnits: unitRows.map((row) => row.orgUnitId),
    tierPolicy: tierPolicyRow,
    seatOverride: seatOverrideRow,
    lcConfig: lcConfigRow ?? DEFAULT_LC_CONFIG,
  });
}
