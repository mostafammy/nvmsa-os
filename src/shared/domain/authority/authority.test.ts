import { describe, expect, it } from 'vitest';
import {
  ADMIN_DASHBOARD_CAPABILITIES,
  CONFIGURABLE_CAPABILITIES,
  DEFAULT_LC_CONFIG,
  MEMBER_ROLE_TIERS,
  OFFICIAL_SEAT_TIERS,
  SEAT_TIERS,
  SUPER_ADMIN_SEAT_CODE,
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
} from './index';

describe('Authority Domain — Ranks & Tiers', () => {
  it('defines the exact 11 tiers (no legacy eb), 10 visible tiers, 7 official seat tiers, and 3 member role tiers', () => {
    expect(SEAT_TIERS).toEqual([
      'super_admin',
      'eb_president',
      'eb_vp',
      'eb_secgen',
      'eb_treasurer',
      'officer_sd_ops',
      'officer_sc',
      'officer_sd',
      'general_assistant',
      'coordinator',
      'member',
    ]);
    expect(VISIBLE_SEAT_TIERS).toEqual([
      'eb_president',
      'eb_vp',
      'eb_secgen',
      'eb_treasurer',
      'officer_sd_ops',
      'officer_sc',
      'officer_sd',
      'general_assistant',
      'coordinator',
      'member',
    ]);
    expect(OFFICIAL_SEAT_TIERS).toEqual([
      'eb_president',
      'eb_vp',
      'eb_secgen',
      'eb_treasurer',
      'officer_sd_ops',
      'officer_sc',
      'officer_sd',
    ]);
    expect(MEMBER_ROLE_TIERS).toEqual([
      'general_assistant',
      'coordinator',
      'member',
    ]);
  });

  it('matches exact numeric TIER_RANKS and relative ordering', () => {
    expect(TIER_RANKS).toEqual({
      super_admin: 100,
      eb_president: 80,
      eb_vp: 70,
      eb_secgen: 60,
      eb_treasurer: 50,
      officer_sd_ops: 40,
      officer_sc: 40,
      officer_sd: 40,
      general_assistant: 30,
      coordinator: 20,
      member: 10,
    });

    expect(getTierRank('general_assistant')).toBeGreaterThan(getTierRank('coordinator'));
    expect(getTierRank('coordinator')).toBeGreaterThan(getTierRank('member'));
    expect(getTierRank('officer_sd_ops')).toBe(40);
    expect(getTierRank('officer_sc')).toBe(40);
    expect(getTierRank('officer_sd')).toBe(40);
  });

  it('identifies official seat tiers and member role tiers accurately', () => {
    expect(isOfficialSeatTier('eb_president')).toBe(true);
    expect(isOfficialSeatTier('eb_secgen')).toBe(true);
    expect(isOfficialSeatTier('officer_sd')).toBe(true);
    expect(isOfficialSeatTier('super_admin')).toBe(false);
    expect(isOfficialSeatTier('general_assistant')).toBe(false);
    expect(isOfficialSeatTier('coordinator')).toBe(false);
    expect(isOfficialSeatTier('member')).toBe(false);

    expect(isMemberRoleTier('general_assistant')).toBe(true);
    expect(isMemberRoleTier('coordinator')).toBe(true);
    expect(isMemberRoleTier('member')).toBe(true);
    expect(isMemberRoleTier('officer_sc')).toBe(false);
    expect(isMemberRoleTier('eb')).toBe(false);
  });
});

describe('Authority Domain — Capabilities & Policy Resolution', () => {
  it('exposes all 12 configurable capabilities including canManagePermissions under Governance', () => {
    expect(CONFIGURABLE_CAPABILITIES.map((c) => c.key)).toEqual([
      'canBookSlots',
      'canBookAnyUnit',
      'canMutateAnySlot',
      'canBackfillPastDates',
      'canManagePermissions',
      'canManageSeats',
      'canManageOrgUnits',
      'canManageConfig',
      'canSubmitScoringBatch',
      'canApproveScores',
      'canLogPrivateScores',
      'canManageScoringRegistry',
    ]);
    const permDescriptor = CONFIGURABLE_CAPABILITIES.find((c) => c.key === 'canManagePermissions');
    expect(permDescriptor?.category).toBe('Governance');
    expect(ADMIN_DASHBOARD_CAPABILITIES).toEqual([
      'canManagePermissions',
      'canManageSeats',
      'canManageOrgUnits',
      'canManageConfig',
    ]);
  });

  it('grants initial Admin Dashboard access ONLY to super_admin, eb_president, and eb_secgen', () => {
    for (const tier of SEAT_TIERS) {
      const expected = tier === 'super_admin' || tier === 'eb_president' || tier === 'eb_secgen';
      expect(hasAdminAccess(getCapabilitiesForTier(tier)), tier).toBe(expected);
    }
  });

  it('gives eb_secgen all 4 Governance, 4 Calendar, and 4 Scoring capabilities, and eb_president all except approve/private scores', () => {
    const secgen = getCapabilitiesForTier('eb_secgen');
    expect(secgen).toEqual({
      canBookSlots: true,
      canBookAnyUnit: true,
      canMutateAnySlot: true,
      canBackfillPastDates: true,
      canManagePermissions: true,
      canManageSeats: true,
      canManageOrgUnits: true,
      canManageConfig: true,
      canSubmitScoringBatch: true,
      canApproveScores: true,
      canLogPrivateScores: true,
      canManageScoringRegistry: true,
      canSeeSuperAdmin: false,
    });

    const pres = getCapabilitiesForTier('eb_president');
    expect(pres).toEqual({
      canBookSlots: true,
      canBookAnyUnit: true,
      canMutateAnySlot: true,
      canBackfillPastDates: true,
      canManagePermissions: true,
      canManageSeats: true,
      canManageOrgUnits: true,
      canManageConfig: true,
      canSubmitScoringBatch: true,
      canApproveScores: false,
      canLogPrivateScores: false,
      canManageScoringRegistry: true,
      canSeeSuperAdmin: false,
    });
  });

  it('allows member, coordinator, and general_assistant to receive explicit overrides while keeping super_admin immutable', () => {
    for (const tier of MEMBER_ROLE_TIERS) {
      const resolved = resolveEffectiveCapabilities({
        tier,
        tierPolicy: { canSubmitScoringBatch: true },
        seatOverride: { canBookSlots: true, canManageConfig: true },
        lcConfig: DEFAULT_LC_CONFIG,
      });
      expect(resolved.canSubmitScoringBatch, tier).toBe(true);
      expect(resolved.canBookSlots, tier).toBe(true);
      expect(resolved.canManageConfig, tier).toBe(true);
      expect(resolved.canSeeSuperAdmin, tier).toBe(false);
    }

    const superResolved = resolveEffectiveCapabilities({
      tier: 'super_admin',
      tierPolicy: { canBookSlots: false, canManagePermissions: false, canManageConfig: false },
      seatOverride: { canBookSlots: false, canManageSeats: false, canApproveScores: false },
      lcConfig: { ...DEFAULT_LC_CONFIG, officerBookingEnabled: false, pnsddFollowsOfficerFreeze: true },
    });
    expect(superResolved).toEqual(getCapabilitiesForTier('super_admin'));
    expect(Object.values(superResolved).every(Boolean)).toBe(true);
  });

  it('does NOT lock eb_president governance capabilities when overridden, and always forces canSeeSuperAdmin false for non-super_admin', () => {
    const presResolved = resolveEffectiveCapabilities({
      tier: 'eb_president',
      tierPolicy: { canManageConfig: false },
      seatOverride: { canManagePermissions: false, canManageSeats: false, canManageOrgUnits: false },
      lcConfig: DEFAULT_LC_CONFIG,
    });
    expect(presResolved.canManagePermissions).toBe(false);
    expect(presResolved.canManageSeats).toBe(false);
    expect(presResolved.canManageOrgUnits).toBe(false);
    expect(presResolved.canManageConfig).toBe(false);
    expect(presResolved.canSeeSuperAdmin).toBe(false);

    const officerEscalated = resolveEffectiveCapabilities({
      tier: 'officer_sc',
      tierPolicy: { canSeeSuperAdmin: true } as never,
      seatOverride: { canSeeSuperAdmin: true } as never,
      lcConfig: DEFAULT_LC_CONFIG,
    });
    expect(officerEscalated.canSeeSuperAdmin).toBe(false);
  });

  it('applies officer freeze guard accurately', () => {
    const frozenConfig = { ...DEFAULT_LC_CONFIG, officerBookingEnabled: false };
    expect(isTierAffectedByOfficerFreeze('officer_sc', frozenConfig)).toBe(true);
    expect(isTierAffectedByOfficerFreeze('officer_sd', frozenConfig)).toBe(true);
    expect(isTierAffectedByOfficerFreeze('officer_sd_ops', frozenConfig)).toBe(false);
    expect(
      isTierAffectedByOfficerFreeze('officer_sd_ops', { pnsddFollowsOfficerFreeze: true }),
    ).toBe(true);
    expect(isTierAffectedByOfficerFreeze('eb_secgen', frozenConfig)).toBe(false);
    expect(isTierAffectedByOfficerFreeze('general_assistant', frozenConfig)).toBe(false);
  });
});

describe('Authority Domain — Dominance & Escalation Guards', () => {
  it('enforces strict downward-only dominance in canActorManageTargetTier', () => {
    for (const tier of VISIBLE_SEAT_TIERS) {
      expect(canActorManageTargetTier('super_admin', tier)).toBe(true);
    }
    expect(canActorManageTargetTier('super_admin', 'super_admin')).toBe(false);

    expect(canActorManageTargetTier('eb_secgen', 'eb_treasurer')).toBe(true);
    expect(canActorManageTargetTier('eb_secgen', 'officer_sd_ops')).toBe(true);
    expect(canActorManageTargetTier('eb_secgen', 'officer_sc')).toBe(true);
    expect(canActorManageTargetTier('eb_secgen', 'officer_sd')).toBe(true);
    expect(canActorManageTargetTier('eb_secgen', 'general_assistant')).toBe(true);
    expect(canActorManageTargetTier('eb_secgen', 'coordinator')).toBe(true);
    expect(canActorManageTargetTier('eb_secgen', 'member')).toBe(true);

    expect(canActorManageTargetTier('eb_secgen', 'eb_secgen')).toBe(false);
    expect(canActorManageTargetTier('eb_secgen', 'eb_vp')).toBe(false);
    expect(canActorManageTargetTier('eb_secgen', 'eb_president')).toBe(false);
    expect(canActorManageTargetTier('eb_secgen', 'super_admin')).toBe(false);

    expect(canActorManageTargetTier('officer_sc', 'officer_sd')).toBe(false);
    expect(canActorManageTargetTier('officer_sc', 'officer_sd_ops')).toBe(false);
    expect(canActorManageTargetTier('officer_sc', 'general_assistant')).toBe(true);
  });

  it('requires actor to outrank both current and target tier in canActorChangeMemberRole', () => {
    expect(canActorChangeMemberRole('general_assistant', 'member', 'general_assistant')).toBe(false);
    expect(canActorChangeMemberRole('general_assistant', 'member', 'coordinator')).toBe(true);
    expect(canActorChangeMemberRole('general_assistant', 'general_assistant', 'member')).toBe(false);
    expect(canActorChangeMemberRole('officer_sc', 'member', 'general_assistant')).toBe(true);
    expect(canActorChangeMemberRole('eb_secgen', 'general_assistant', 'coordinator')).toBe(true);
    expect(canActorChangeMemberRole('super_admin', 'member', 'general_assistant')).toBe(true);
  });

  it('detects escalated capability grants without blocking revocations or resets', () => {
    const presCaps = getCapabilitiesForTier('eb_president');
    expect(findEscalatedCapabilities(presCaps, { canApproveScores: true })).toEqual([
      'canApproveScores',
    ]);
    expect(findEscalatedCapabilities(presCaps, { canApproveScores: false })).toEqual([]);
    expect(findEscalatedCapabilities(presCaps, { canApproveScores: null })).toEqual([]);
    expect(findEscalatedCapabilities(presCaps, { canManageConfig: true })).toEqual([]);

    const superCaps = getCapabilitiesForTier('super_admin');
    expect(
      findEscalatedCapabilities(superCaps, { canApproveScores: true, canLogPrivateScores: true }),
    ).toEqual([]);
  });

  it('flags super_admin tier and SUPER_ADMIN seatCode as immutable targets', () => {
    expect(isImmutableTarget({ seatCode: SUPER_ADMIN_SEAT_CODE })).toBe(true);
    expect(isImmutableTarget({ tier: 'super_admin' })).toBe(true);
    expect(isImmutableTarget({ tier: 'eb_president', seatCode: 'PRES' })).toBe(false);
    expect(isImmutableTarget({})).toBe(false);
  });
});
