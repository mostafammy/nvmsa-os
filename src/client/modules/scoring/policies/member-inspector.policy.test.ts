import { describe, expect, it } from 'vitest';
import { getCapabilitiesForTier, type SeatCapabilities, type SeatTier } from '@shared/constants';
import type { PublicLedgerEntryView, SeatSessionUser } from '@shared/types';
import {
  canSubmitWithAuditReason,
  getReversedEntryIds,
  isLedgerEntryReversible,
  resolveEffectiveInspectorTab,
  resolveMemberInspectorPolicy,
} from './member-inspector.policy';

function makeUser(
  overrides: Partial<Omit<SeatSessionUser, 'capabilities'>> & {
    tier?: SeatTier;
    capabilities?: Partial<SeatCapabilities>;
  } = {},
): SeatSessionUser {
  const tier = overrides.tier ?? 'member';
  return {
    id: overrides.id ?? 'user-1',
    name: overrides.name ?? 'Test User',
    email: overrides.email ?? 'test@nvmsa.org',
    seatCode: overrides.seatCode ?? 'MEMBER',
    seatTitle: overrides.seatTitle ?? 'NVMSA Member',
    tier,
    allowedOrgUnits: overrides.allowedOrgUnits ?? ['SCOPH'],
    defaultOrgUnitId: overrides.defaultOrgUnitId ?? 'SCOPH',
    memberId: overrides.memberId !== undefined ? overrides.memberId : 'NVMSA-2627-999',
    capabilities: {
      ...getCapabilitiesForTier(tier),
      ...overrides.capabilities,
    },
  };
}

describe('resolveMemberInspectorPolicy', () => {
  it('denies all flags and restricts tabs to overview for anon (null / undefined)', () => {
    for (const anon of [null, undefined]) {
      const policy = resolveMemberInspectorPolicy(anon, 'NVMSA-2627-001');
      expect(policy).toEqual({
        canViewFull: false,
        canViewPrivatePillars: false,
        canLogDirectScore: false,
        canReverseLedger: false,
        canEditProfile: false,
        canViewAudit: false,
        canUseNour: false,
        requiresSuperAdminReason: false,
        availableTabs: ['overview'],
      });
    }
  });

  it('allows only Nour for regular member viewing another member', () => {
    const member = makeUser({ tier: 'member', memberId: 'NVMSA-2627-002' });
    const policy = resolveMemberInspectorPolicy(member, 'NVMSA-2627-001');

    expect(policy).toEqual({
      canViewFull: false,
      canViewPrivatePillars: false,
      canLogDirectScore: false,
      canReverseLedger: false,
      canEditProfile: false,
      canViewAudit: false,
      canUseNour: true,
      requiresSuperAdminReason: false,
      availableTabs: ['overview'],
    });
  });

  it('allows canViewFull and canUseNour for regular member viewing own memberId', () => {
    const member = makeUser({ tier: 'member', memberId: 'NVMSA-2627-001' });
    const policy = resolveMemberInspectorPolicy(member, 'NVMSA-2627-001');

    expect(policy).toEqual({
      canViewFull: true,
      canViewPrivatePillars: true,
      canLogDirectScore: false,
      canReverseLedger: false,
      canEditProfile: false,
      canViewAudit: false,
      canUseNour: true,
      requiresSuperAdminReason: false,
      availableTabs: ['overview'],
    });
  });

  it('grants full access without super-admin reason for SecGen', () => {
    const secGen = makeUser({
      tier: 'eb_secgen',
      seatCode: 'SecGen',
      seatTitle: 'Secretary General',
      memberId: 'NVMSA-2627-010',
      capabilities: {
        canApproveScores: true,
        canLogPrivateScores: true,
        canManageScoringRegistry: true,
      },
    });
    const policy = resolveMemberInspectorPolicy(secGen, 'NVMSA-2627-001');

    expect(policy).toEqual({
      canViewFull: true,
      canViewPrivatePillars: true,
      canLogDirectScore: true,
      canReverseLedger: true,
      canEditProfile: true,
      canViewAudit: true,
      canUseNour: true,
      requiresSuperAdminReason: false,
      availableTabs: ['overview', 'adjust', 'edit'],
    });
  });

  it('grants full access with requiresSuperAdminReason for super_admin', () => {
    const superAdmin = makeUser({
      tier: 'super_admin',
      seatCode: 'SUPER_ADMIN',
      seatTitle: 'Platform Maintenance',
      memberId: null,
    });
    const policy = resolveMemberInspectorPolicy(superAdmin, 'NVMSA-2627-001');

    expect(policy).toEqual({
      canViewFull: true,
      canViewPrivatePillars: true,
      canLogDirectScore: true,
      canReverseLedger: true,
      canEditProfile: true,
      canViewAudit: true,
      canUseNour: true,
      requiresSuperAdminReason: true,
      availableTabs: ['overview', 'adjust', 'edit'],
    });
  });

  it('grants only overview and edit tabs for officer_sc with canManageScoringRegistry', () => {
    const officer = makeUser({
      tier: 'officer_sc',
      seatCode: 'LPO',
      memberId: 'NVMSA-2627-050',
      capabilities: {
        canManageScoringRegistry: true,
      },
    });
    const policy = resolveMemberInspectorPolicy(officer, 'NVMSA-2627-001');

    expect(policy).toEqual({
      canViewFull: false,
      canViewPrivatePillars: false,
      canLogDirectScore: false,
      canReverseLedger: false,
      canEditProfile: true,
      canViewAudit: false,
      canUseNour: true,
      requiresSuperAdminReason: false,
      availableTabs: ['overview', 'edit'],
    });
  });

  it('uses pure capabilities (no seat-code gating) and gates private pillars on canLogPrivateScores', () => {
    const delegated = makeUser({
      tier: 'eb_president',
      seatCode: 'Pres',
      memberId: 'NVMSA-2627-002',
      capabilities: {
        canApproveScores: true,
        canLogPrivateScores: false,
        canManageScoringRegistry: true,
      },
    });
    const policy = resolveMemberInspectorPolicy(delegated, 'NVMSA-2627-001');

    expect(policy.canViewFull).toBe(true);
    expect(policy.canViewPrivatePillars).toBe(false);
    expect(policy.canLogDirectScore).toBe(false);
    expect(policy.canReverseLedger).toBe(true);
    expect(policy.canViewAudit).toBe(true);
    expect(policy.canEditProfile).toBe(true);
    expect(policy.availableTabs).toEqual(['overview', 'edit']);
  });
});

describe('resolveEffectiveInspectorTab', () => {
  it('falls back to overview when requested tab is unauthorized or undefined', () => {
    const policy = resolveMemberInspectorPolicy(makeUser({ tier: 'member' }), 'NVMSA-2627-001');
    expect(resolveEffectiveInspectorTab(policy, 'edit')).toBe('overview');
    expect(resolveEffectiveInspectorTab(policy, 'adjust')).toBe('overview');
    expect(resolveEffectiveInspectorTab(policy, undefined)).toBe('overview');
  });

  it('returns requested tab when authorized', () => {
    const secGen = makeUser({
      tier: 'eb_secgen',
      seatCode: 'SecGen',
      capabilities: {
        canApproveScores: true,
        canLogPrivateScores: true,
        canManageScoringRegistry: true,
      },
    });
    const policy = resolveMemberInspectorPolicy(secGen, 'NVMSA-2627-001');
    expect(resolveEffectiveInspectorTab(policy, 'edit')).toBe('edit');
    expect(resolveEffectiveInspectorTab(policy, 'adjust')).toBe('adjust');
    expect(resolveEffectiveInspectorTab(policy, 'overview')).toBe('overview');
  });
});

describe('getReversedEntryIds & isLedgerEntryReversible', () => {
  const baseEntry: Pick<PublicLedgerEntryView, 'id' | 'status' | 'entryType'> = {
    id: 'entry-1',
    status: 'APPROVED',
    entryType: 'STANDARD',
  };

  it('collects non-null reversedEntryId values into a Set', () => {
    const ids = getReversedEntryIds([
      { reversedEntryId: null },
      { reversedEntryId: 'entry-1' },
      { reversedEntryId: 'entry-3' },
    ]);
    expect(ids).toEqual(new Set(['entry-1', 'entry-3']));
  });

  it('returns true only when authorized, approved, non-reversal, and not already reversed', () => {
    const reversed = new Set<string>(['entry-reversed']);

    expect(isLedgerEntryReversible(baseEntry, reversed, true)).toBe(true);
    expect(isLedgerEntryReversible(baseEntry, reversed, false)).toBe(false);
    expect(
      isLedgerEntryReversible({ ...baseEntry, status: 'PENDING' }, reversed, true),
    ).toBe(false);
    expect(
      isLedgerEntryReversible({ ...baseEntry, status: 'REJECTED' }, reversed, true),
    ).toBe(false);
    expect(
      isLedgerEntryReversible({ ...baseEntry, entryType: 'REVERSAL' }, reversed, true),
    ).toBe(false);
    expect(
      isLedgerEntryReversible({ ...baseEntry, id: 'entry-reversed' }, reversed, true),
    ).toBe(false);
  });
});

describe('canSubmitWithAuditReason', () => {
  it('returns true regardless of reason when requiresSuperAdminReason is false', () => {
    expect(canSubmitWithAuditReason(false, '')).toBe(true);
    expect(canSubmitWithAuditReason(false, '   ')).toBe(true);
  });

  it('requires at least 3 trimmed characters when requiresSuperAdminReason is true', () => {
    expect(canSubmitWithAuditReason(true, '')).toBe(false);
    expect(canSubmitWithAuditReason(true, '  ab  ')).toBe(false);
    expect(canSubmitWithAuditReason(true, 'abc')).toBe(true);
    expect(canSubmitWithAuditReason(true, '  abc  ')).toBe(true);
  });
});
