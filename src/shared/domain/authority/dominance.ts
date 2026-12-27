import {
  CONFIGURABLE_CAPABILITIES,
  type ConfigurableCapabilityKey,
  type NullableConfigurableCapabilities,
  type SeatCapabilities,
} from './capabilities';
import {
  getTierRank,
  SUPER_ADMIN_SEAT_CODE,
  type MemberRoleTier,
  type SeatTier,
} from './ranks';

export function canActorManageTargetTier(actorTier: SeatTier, targetTier: SeatTier): boolean {
  if (targetTier === 'super_admin') {
    return false;
  }
  if (actorTier === 'super_admin') {
    return true;
  }
  return getTierRank(actorTier) > getTierRank(targetTier);
}

export function canActorChangeMemberRole(
  actorTier: SeatTier,
  currentTier: MemberRoleTier,
  nextTier: MemberRoleTier,
): boolean {
  return (
    canActorManageTargetTier(actorTier, currentTier) &&
    canActorManageTargetTier(actorTier, nextTier)
  );
}

export function findEscalatedCapabilities(
  actorCapabilities: SeatCapabilities,
  patch: NullableConfigurableCapabilities,
): ConfigurableCapabilityKey[] {
  if (actorCapabilities.canSeeSuperAdmin) {
    return [];
  }
  const escalated: ConfigurableCapabilityKey[] = [];
  for (const { key } of CONFIGURABLE_CAPABILITIES) {
    if (patch[key] === true && !actorCapabilities[key]) {
      escalated.push(key);
    }
  }
  return escalated;
}

export function isImmutableTarget(target: { tier?: string; seatCode?: string }): boolean {
  return target.tier === 'super_admin' || target.seatCode === SUPER_ADMIN_SEAT_CODE;
}
