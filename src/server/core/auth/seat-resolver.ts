import { and, eq, sql } from 'drizzle-orm';
import {
  DEFAULT_LC_CONFIG,
  getCapabilitiesForTier,
  resolveEffectiveCapabilities,
  SUPER_ADMIN_SEAT_CODE,
  type ConfigurableCapabilities,
  type LcPolicyFlags,
  type NullableConfigurableCapabilities,
} from '@shared/constants';
import type { SeatSessionUser } from '@shared/types';
import type { Env } from '../config/env';
import type { AppDatabase } from '../db/client';
import {
  lcConfig,
  officeSeats,
  seatAllowedUnits,
  seatCapabilityOverrides,
  tierCapabilities,
} from '../db/schema';

export type OfficeSeatRecord = typeof officeSeats.$inferSelect;

export interface SeatIdentity {
  id: string;
  name: string;
  email: string;
}

export interface SeatPolicySnapshot {
  superAdminEmail: string | null;
  seat: OfficeSeatRecord | null;
  allowedOrgUnits?: string[];
  tierPolicy?: Partial<ConfigurableCapabilities> | null;
  seatOverride?: NullableConfigurableCapabilities | null;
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
      capabilities: getCapabilitiesForTier('super_admin'),
    };
  }

  const { seat } = snapshot;
  if (!seat || !seat.isActive) {
    return null;
  }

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
    capabilities: resolveEffectiveCapabilities({
      tier: seat.tier,
      tierPolicy: snapshot.tierPolicy,
      seatOverride: snapshot.seatOverride,
      lcConfig: snapshot.lcConfig,
    }),
  };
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

  return seat !== undefined;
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
  if (superAdminEmail && email === superAdminEmail) {
    return resolveSeatUserFromSnapshot(identity, { superAdminEmail, seat: null });
  }

  const [seat] = await db
    .select()
    .from(officeSeats)
    .where(and(sql`lower(${officeSeats.assignedEmail}) = ${email}`, eq(officeSeats.isActive, true)))
    .limit(1);

  if (!seat) {
    return null;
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
    allowedOrgUnits: unitRows.map((row) => row.orgUnitId),
    tierPolicy: tierPolicyRow,
    seatOverride: seatOverrideRow,
    lcConfig: lcConfigRow ?? DEFAULT_LC_CONFIG,
  });
}
