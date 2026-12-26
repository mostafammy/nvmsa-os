import { describe, expect, it } from 'vitest';
import {
  CONFIGURABLE_CAPABILITIES,
  DEFAULT_LC_CONFIG,
  getCapabilitiesForTier,
  resolveEffectiveCapabilities,
} from './roles';

describe('Capability Registry & Policy Resolution', () => {
  it('exposes explicit booking, governance, and scoring capability descriptors', () => {
    expect(CONFIGURABLE_CAPABILITIES.map((c) => c.key)).toEqual([
      'canBookSlots',
      'canBookAnyUnit',
      'canMutateAnySlot',
      'canBackfillPastDates',
      'canManageSeats',
      'canManageOrgUnits',
      'canManageConfig',
      'canSubmitScoringBatch',
      'canApproveScores',
      'canLogPrivateScores',
      'canManageScoringRegistry',
    ]);

    expect(getCapabilitiesForTier('officer_sc').canBookSlots).toBe(true);
    expect(getCapabilitiesForTier('officer_sc').canManageConfig).toBe(false);
    expect(getCapabilitiesForTier('eb').canBookSlots).toBe(true);
    expect(getCapabilitiesForTier('eb').canManageConfig).toBe(false);
    expect(getCapabilitiesForTier('eb').canApproveScores).toBe(false);
    expect(getCapabilitiesForTier('eb').canLogPrivateScores).toBe(false);
    expect(getCapabilitiesForTier('eb_president').canManageConfig).toBe(true);
    expect(getCapabilitiesForTier('eb_president').canApproveScores).toBe(false);
    expect(getCapabilitiesForTier('super_admin').canManageConfig).toBe(true);
    expect(getCapabilitiesForTier('super_admin').canApproveScores).toBe(true);
    expect(getCapabilitiesForTier('member').canBookSlots).toBe(false);
    expect(getCapabilitiesForTier('member').canSubmitScoringBatch).toBe(false);
  });

  it('never escalates member tier capabilities even with DB overrides', () => {
    const resolved = resolveEffectiveCapabilities({
      tier: 'member',
      tierPolicy: { canApproveScores: true, canBookSlots: true },
      seatOverride: { canApproveScores: true, canLogPrivateScores: true },
      lcConfig: DEFAULT_LC_CONFIG,
    });
    expect(resolved).toEqual(getCapabilitiesForTier('member'));
  });

  it('freezes officer_sc and officer_sd booking when officerBookingEnabled is false, while leaving EB and PNSDD enabled by default', () => {
    const frozenConfig = { ...DEFAULT_LC_CONFIG, officerBookingEnabled: false };

    expect(resolveEffectiveCapabilities({ tier: 'officer_sc', lcConfig: frozenConfig }).canBookSlots).toBe(false);
    expect(resolveEffectiveCapabilities({ tier: 'officer_sd', lcConfig: frozenConfig }).canBookSlots).toBe(false);
    expect(resolveEffectiveCapabilities({ tier: 'officer_sd_ops', lcConfig: frozenConfig }).canBookSlots).toBe(true);
    expect(resolveEffectiveCapabilities({ tier: 'eb', lcConfig: frozenConfig }).canBookSlots).toBe(true);
    expect(resolveEffectiveCapabilities({ tier: 'eb_president', lcConfig: frozenConfig }).canBookSlots).toBe(true);
  });

  it('freezes officer_sd_ops (PNSDD) when pnsddFollowsOfficerFreeze is true alongside officerBookingEnabled false', () => {
    const frozenAll = {
      ...DEFAULT_LC_CONFIG,
      officerBookingEnabled: false,
      pnsddFollowsOfficerFreeze: true,
    };

    expect(resolveEffectiveCapabilities({ tier: 'officer_sd_ops', lcConfig: frozenAll }).canBookSlots).toBe(false);
    expect(resolveEffectiveCapabilities({ tier: 'eb', lcConfig: frozenAll }).canBookSlots).toBe(true);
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

  it('enforces super_admin immutability and eb_president governance invariants', () => {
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
      seatOverride: { canManageSeats: false, canManageConfig: false },
      lcConfig: DEFAULT_LC_CONFIG,
    });
    expect(presResolved.canManageSeats).toBe(true);
    expect(presResolved.canManageOrgUnits).toBe(true);
    expect(presResolved.canManageConfig).toBe(true);
    expect(presResolved.canSeeSuperAdmin).toBe(false);
  });
});
