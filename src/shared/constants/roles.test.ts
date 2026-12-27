import { describe, expect, it } from 'vitest';
import {
  CONFIGURABLE_CAPABILITIES,
  DEFAULT_LC_CONFIG,
  PRESIDENT_LOCKED_CAPABILITIES,
  getCapabilitiesForTier,
  hasAdminAccess,
  isScoreAuthoritySeat,
  resolveEffectiveCapabilities,
} from './roles';

describe('Capability Registry & Policy Resolution (re-exports)', () => {
  it('exposes explicit booking, governance, and scoring capability descriptors', () => {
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

    expect(PRESIDENT_LOCKED_CAPABILITIES).toEqual([]);
    expect(getCapabilitiesForTier('officer_sc').canBookSlots).toBe(true);
    expect(getCapabilitiesForTier('officer_sc').canManageConfig).toBe(false);
    expect(getCapabilitiesForTier('eb_vp').canBookSlots).toBe(true);
    expect(getCapabilitiesForTier('eb_vp').canManageConfig).toBe(false);
    expect(getCapabilitiesForTier('eb_secgen').canManagePermissions).toBe(true);
    expect(getCapabilitiesForTier('eb_secgen').canApproveScores).toBe(true);
    expect(getCapabilitiesForTier('eb_secgen').canLogPrivateScores).toBe(true);
    expect(getCapabilitiesForTier('eb_treasurer').canManageConfig).toBe(false);
    expect(getCapabilitiesForTier('eb_president').canManageConfig).toBe(true);
    expect(getCapabilitiesForTier('eb_president').canApproveScores).toBe(false);
    expect(getCapabilitiesForTier('super_admin').canManageConfig).toBe(true);
    expect(getCapabilitiesForTier('super_admin').canApproveScores).toBe(true);
    expect(getCapabilitiesForTier('general_assistant').canBookSlots).toBe(false);
    expect(getCapabilitiesForTier('coordinator').canBookSlots).toBe(false);
    expect(getCapabilitiesForTier('member').canBookSlots).toBe(false);
    expect(getCapabilitiesForTier('member').canSubmitScoringBatch).toBe(false);
    expect(hasAdminAccess(getCapabilitiesForTier('eb_secgen'))).toBe(true);
    expect(hasAdminAccess(getCapabilitiesForTier('eb_vp'))).toBe(false);
  });

  it('allows member tier capabilities to be granted via explicit overrides', () => {
    const resolved = resolveEffectiveCapabilities({
      tier: 'member',
      tierPolicy: { canApproveScores: true, canBookSlots: true },
      seatOverride: { canApproveScores: false, canLogPrivateScores: true },
      lcConfig: DEFAULT_LC_CONFIG,
    });
    expect(resolved.canBookSlots).toBe(true);
    expect(resolved.canApproveScores).toBe(false);
    expect(resolved.canLogPrivateScores).toBe(true);
    expect(resolved.canSeeSuperAdmin).toBe(false);
  });

  it('freezes officer_sc and officer_sd booking when officerBookingEnabled is false, while leaving EB and PNSDD enabled by default', () => {
    const frozenConfig = { ...DEFAULT_LC_CONFIG, officerBookingEnabled: false };

    expect(resolveEffectiveCapabilities({ tier: 'officer_sc', lcConfig: frozenConfig }).canBookSlots).toBe(false);
    expect(resolveEffectiveCapabilities({ tier: 'officer_sd', lcConfig: frozenConfig }).canBookSlots).toBe(false);
    expect(resolveEffectiveCapabilities({ tier: 'officer_sd_ops', lcConfig: frozenConfig }).canBookSlots).toBe(true);
    expect(resolveEffectiveCapabilities({ tier: 'eb_vp', lcConfig: frozenConfig }).canBookSlots).toBe(true);
    expect(resolveEffectiveCapabilities({ tier: 'eb_secgen', lcConfig: frozenConfig }).canBookSlots).toBe(true);
    expect(resolveEffectiveCapabilities({ tier: 'eb_treasurer', lcConfig: frozenConfig }).canBookSlots).toBe(true);
    expect(resolveEffectiveCapabilities({ tier: 'eb_president', lcConfig: frozenConfig }).canBookSlots).toBe(true);
  });

  it('freezes officer_sd_ops (PNSDD) when pnsddFollowsOfficerFreeze is true alongside officerBookingEnabled false', () => {
    const frozenAll = {
      ...DEFAULT_LC_CONFIG,
      officerBookingEnabled: false,
      pnsddFollowsOfficerFreeze: true,
    };

    expect(resolveEffectiveCapabilities({ tier: 'officer_sd_ops', lcConfig: frozenAll }).canBookSlots).toBe(false);
    expect(resolveEffectiveCapabilities({ tier: 'eb_vp', lcConfig: frozenAll }).canBookSlots).toBe(true);
  });

  it('applies tier overrides and per-seat overrides in deterministic order', () => {
    const resolved = resolveEffectiveCapabilities({
      tier: 'officer_sc',
      tierPolicy: { canBackfillPastDates: true },
      seatOverride: { canBookSlots: true, canMutateAnySlot: true },
      lcConfig: { ...DEFAULT_LC_CONFIG, officerBookingEnabled: false },
    });

    expect(resolved.canBackfillPastDates).toBe(true);
    expect(resolved.canBookSlots).toBe(true);
    expect(resolved.canMutateAnySlot).toBe(true);
    expect(resolved.canSeeSuperAdmin).toBe(false);
  });

  it('enforces super_admin immutability and removes eb_president governance locks', () => {
    const superResolved = resolveEffectiveCapabilities({
      tier: 'super_admin',
      tierPolicy: { canBookSlots: false, canManageConfig: false },
      seatOverride: { canBookSlots: false, canManageSeats: false },
      lcConfig: { ...DEFAULT_LC_CONFIG, officerBookingEnabled: false, pnsddFollowsOfficerFreeze: true },
    });
    expect(superResolved).toEqual(getCapabilitiesForTier('super_admin'));

    const presResolved = resolveEffectiveCapabilities({
      tier: 'eb_president',
      tierPolicy: { canManageSeats: false, canManageOrgUnits: false, canManageConfig: false },
      seatOverride: { canManageSeats: false, canManageConfig: false, canManagePermissions: false },
      lcConfig: DEFAULT_LC_CONFIG,
    });
    expect(presResolved.canManagePermissions).toBe(false);
    expect(presResolved.canManageSeats).toBe(false);
    expect(presResolved.canManageOrgUnits).toBe(false);
    expect(presResolved.canManageConfig).toBe(false);
    expect(presResolved.canSeeSuperAdmin).toBe(false);
  });

  it('keeps deprecated isScoreAuthoritySeat working via capabilities with seatCode fallback', () => {
    expect(isScoreAuthoritySeat(null)).toBe(false);
    expect(isScoreAuthoritySeat({ tier: 'super_admin', seatCode: 'SUPER_ADMIN' })).toBe(true);
    expect(
      isScoreAuthoritySeat({
        tier: 'eb_president',
        seatCode: 'PRES',
        capabilities: { canApproveScores: true, canLogPrivateScores: false },
      }),
    ).toBe(true);
    expect(
      isScoreAuthoritySeat({
        tier: 'eb_secgen',
        seatCode: 'SecGen',
        capabilities: { canApproveScores: false, canLogPrivateScores: false },
      }),
    ).toBe(false);
    expect(isScoreAuthoritySeat({ tier: 'eb_secgen', seatCode: 'SecGen' })).toBe(true);
  });
});
