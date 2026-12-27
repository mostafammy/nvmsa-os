import {
  SCORE_AUTHORITY_SEAT_CODE,
  type ConfigurableCapabilityKey,
  type SeatCapabilities,
  type SeatTier,
} from '../domain/authority';

export {
  ADMIN_DASHBOARD_CAPABILITIES,
  CONFIGURABLE_CAPABILITIES,
  DEFAULT_LC_CONFIG,
  MASKED_SUPER_ADMIN_LABEL,
  MASKED_SUPER_ADMIN_ROLE,
  MEMBER_ROLE_TIERS,
  OFFICIAL_SEAT_TIERS,
  SCORE_AUTHORITY_SEAT_CODE,
  SEAT_BRANCHES,
  SEAT_TIERS,
  SUPER_ADMIN_SEAT_CODE,
  TIER_LABELS,
  TIER_RANKS,
  VISIBLE_SEAT_TIERS,
  canActorChangeMemberRole,
  canActorManageTargetTier,
  findEscalatedCapabilities,
  getCapabilitiesForTier,
  getTierRank,
  hasAdminAccess,
  isImmutableTarget,
  isMemberRoleTier,
  isOfficialSeatTier,
  isTierAffectedByOfficerFreeze,
  resolveEffectiveCapabilities,
  type CapabilityCategory,
  type CapabilityDescriptor,
  type ConfigurableCapabilities,
  type ConfigurableCapabilityKey,
  type LcPolicyFlags,
  type MemberRoleTier,
  type NullableConfigurableCapabilities,
  type OfficialSeatTier,
  type ResolveCapabilitiesInput,
  type SeatBranch,
  type SeatCapabilities,
  type SeatTier,
  type VisibleSeatTier,
} from '../domain/authority';

/**
 * @deprecated No capabilities are locked on President anymore; downward-only
 * dominance handles self-lockout prevention. Removed in Task 7.
 */
export const PRESIDENT_LOCKED_CAPABILITIES: readonly ConfigurableCapabilityKey[] = [];

/**
 * @deprecated Use capability checks (`canApproveScores` / `canLogPrivateScores`)
 * directly. Retained only until Tasks 5 & 6 remove remaining callers.
 */
export function isScoreAuthoritySeat(
  user:
    | { tier: SeatTier; seatCode: string; capabilities?: Partial<SeatCapabilities> }
    | null
    | undefined,
): boolean {
  if (!user) return false;
  if (user.tier === 'super_admin') return true;
  if (user.capabilities) {
    return Boolean(user.capabilities.canApproveScores || user.capabilities.canLogPrivateScores);
  }
  return user.seatCode === SCORE_AUTHORITY_SEAT_CODE;
}
