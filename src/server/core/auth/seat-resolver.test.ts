import { describe, expect, it } from 'vitest';
import type { SeatPolicySnapshot } from './seat-resolver';
import { resolveSeatUserFromSnapshot } from './seat-resolver';

describe('resolveSeatUserFromSnapshot', () => {
  it('resolves super_admin directly with all 13 immutable capabilities regardless of snapshot', () => {
    const user = resolveSeatUserFromSnapshot(
      { id: 'u-sa', name: 'Platform Dev', email: '  MOSTAFA.YASER.DEVELOPER@GMAIL.COM ' },
      { superAdminEmail: 'mostafa.yaser.developer@gmail.com', seat: null },
    );

    expect(user).not.toBeNull();
    expect(user?.seatCode).toBe('SUPER_ADMIN');
    expect(user?.tier).toBe('super_admin');
    expect(Object.keys(user!.capabilities)).toHaveLength(13);
    expect(Object.values(user!.capabilities).every(Boolean)).toBe(true);
    expect(user?.capabilities.canManagePermissions).toBe(true);
    expect(user?.capabilities.canSeeSuperAdmin).toBe(true);
    expect(user?.capabilities.canBookSlots).toBe(true);
    expect(user?.capabilities.canManageConfig).toBe(true);
  });

  it('resolves officer seat with D1 tier policy, LC freeze, and per-seat override', () => {
    const snapshot: SeatPolicySnapshot = {
      superAdminEmail: 'super@example.com',
      seat: {
        seatCode: 'LPO',
        branch: 'STANDING_COMMITTEE',
        title: 'Local Public Health Officer',
        tier: 'officer_sc',
        assignedEmail: 'lpoo.nvmsa@gmail.com',
        isActive: true,
        updatedAt: '2026-12-03T00:00:00.000Z',
      },
      allowedOrgUnits: ['SCOPH'],
      tierPolicy: {
        canBookSlots: true,
        canBookAnyUnit: false,
        canMutateAnySlot: false,
        canBackfillPastDates: false,
        canManagePermissions: false,
        canManageSeats: false,
        canManageOrgUnits: false,
        canManageConfig: false,
      },
      lcConfig: {
        officerBookingEnabled: false,
        pnsddFollowsOfficerFreeze: false,
        bookingFreezeNotice: 'EB only during exam period',
        maxAdvanceBookingDays: 30,
        relocationsEnabled: true,
        scoringAggregationMode: 'RAW_ACCUMULATIVE',
        activeScoringPeriod: 'TERM-26-27',
        scoringSubmissionsEnabled: true,
      },
      seatOverride: null,
    };

    const frozen = resolveSeatUserFromSnapshot(
      { id: 'u-lpo', name: 'Nour LPO', email: 'lpoo.nvmsa@gmail.com' },
      snapshot,
    );
    expect(frozen?.capabilities.canBookSlots).toBe(false);
    expect(frozen?.allowedOrgUnits).toEqual(['SCOPH']);
    expect(frozen?.defaultOrgUnitId).toBe('SCOPH');

    const exempted = resolveSeatUserFromSnapshot(
      { id: 'u-lpo', name: 'Nour LPO', email: 'lpoo.nvmsa@gmail.com' },
      {
        ...snapshot,
        seatOverride: { canBookSlots: true },
      },
    );
    expect(exempted?.capabilities.canBookSlots).toBe(true);
  });

  it('returns null when seat is missing or inactive', () => {
    const inactive = resolveSeatUserFromSnapshot(
      { id: 'u-1', name: 'Old LPO', email: 'lpoo.nvmsa@gmail.com' },
      {
        superAdminEmail: null,
        seat: {
          seatCode: 'LPO',
          branch: 'STANDING_COMMITTEE',
          title: 'Local Public Health Officer',
          tier: 'officer_sc',
          assignedEmail: 'lpoo.nvmsa@gmail.com',
          isActive: false,
          updatedAt: '2026-12-03T00:00:00.000Z',
        },
        allowedOrgUnits: ['SCOPH'],
      },
    );

    expect(inactive).toBeNull();
  });

  it('resolves registry member to tier member with zero seat/admin powers and grants eb_secgen exclusive scoring capabilities over eb_vp', () => {
    const member = resolveSeatUserFromSnapshot(
      { id: 'u-mem', name: 'Omar Member', email: 'omar@nvmsa.org' },
      {
        superAdminEmail: null,
        seat: null,
        registryMember: {
          id: 'NVMSA-2627-010',
          fullName: 'Omar Member',
          email: 'omar@nvmsa.org',
          orgUnitId: 'SCOME',
          isActive: true,
        },
      },
    );
    expect(member?.tier).toBe('member');
    expect(member?.seatTitle).toBe('NVMSA Member');
    expect(member?.memberId).toBe('NVMSA-2627-010');
    expect(member?.capabilities.canBookSlots).toBe(false);
    expect(member?.capabilities.canApproveScores).toBe(false);

    const secGen = resolveSeatUserFromSnapshot(
      { id: 'u-sg', name: 'SecGen', email: 'sec.gen.nvmsa@gmail.com' },
      {
        superAdminEmail: null,
        seat: {
          seatCode: 'SecGen',
          branch: 'EXECUTIVE_BOARD',
          title: 'Secretary General',
          tier: 'eb_secgen',
          assignedEmail: 'sec.gen.nvmsa@gmail.com',
          isActive: true,
          updatedAt: '2026-12-03T00:00:00.000Z',
        },
        allowedOrgUnits: ['EB'],
      },
    );
    expect(secGen?.tier).toBe('eb_secgen');
    expect(secGen?.capabilities.canApproveScores).toBe(true);
    expect(secGen?.capabilities.canLogPrivateScores).toBe(true);
    expect(secGen?.capabilities.canManagePermissions).toBe(true);
    expect(secGen?.capabilities.canSeeSuperAdmin).toBe(false);

    const vp = resolveSeatUserFromSnapshot(
      { id: 'u-vp', name: 'VP', email: 'vp.nvmsa@gmail.com' },
      {
        superAdminEmail: null,
        seat: {
          seatCode: 'VP',
          branch: 'EXECUTIVE_BOARD',
          title: 'Vice President',
          tier: 'eb_vp',
          assignedEmail: 'vp.nvmsa@gmail.com',
          isActive: true,
          updatedAt: '2026-12-03T00:00:00.000Z',
        },
        allowedOrgUnits: ['EB'],
      },
    );
    expect(vp?.tier).toBe('eb_vp');
    expect(vp?.capabilities.canApproveScores).toBe(false);
    expect(vp?.capabilities.canLogPrivateScores).toBe(false);
    expect(vp?.capabilities.canManagePermissions).toBe(false);
    expect(vp?.capabilities.canSeeSuperAdmin).toBe(false);
  });

  it('gives official seat strict precedence over registry member for dual-identity while attaching memberId', () => {
    const user = resolveSeatUserFromSnapshot(
      { id: 'u-dual', name: 'Dual Holder', email: 'dual@nvmsa.org' },
      {
        superAdminEmail: null,
        seat: {
          seatCode: 'LPO',
          branch: 'STANDING_COMMITTEE',
          title: 'Local Public Health Officer',
          tier: 'officer_sc',
          assignedEmail: 'dual@nvmsa.org',
          isActive: true,
          updatedAt: '2026-12-03T00:00:00.000Z',
        },
        allowedOrgUnits: ['SCOPH'],
        registryMember: {
          id: 'NVMSA-2627-042',
          fullName: 'Dual Holder',
          email: 'dual@nvmsa.org',
          orgUnitId: 'SCOME',
          roleTier: 'general_assistant',
          isActive: true,
        },
        memberTierPolicy: {
          canManageConfig: true,
          canApproveScores: true,
        },
        memberOverride: {
          canManageConfig: true,
          canManagePermissions: true,
          canApproveScores: true,
        },
      },
    );

    expect(user).not.toBeNull();
    expect(user?.seatCode).toBe('LPO');
    expect(user?.tier).toBe('officer_sc');
    expect(user?.memberId).toBe('NVMSA-2627-042');
    expect(user?.allowedOrgUnits).toEqual(['SCOPH']);
    expect(user?.capabilities.canBookSlots).toBe(true);
    expect(user?.capabilities.canManageConfig).toBe(false);
    expect(user?.capabilities.canManagePermissions).toBe(false);
    expect(user?.capabilities.canApproveScores).toBe(false);
    expect(user?.capabilities.canSeeSuperAdmin).toBe(false);
  });

  it('resolves general_assistant member with per-member overrides while forcing canSeeSuperAdmin false', () => {
    const user = resolveSeatUserFromSnapshot(
      { id: 'u-ga', name: 'GA User', email: 'ga@nvmsa.org' },
      {
        superAdminEmail: null,
        seat: null,
        registryMember: {
          id: 'NVMSA-2627-055',
          fullName: 'GA User',
          email: 'ga@nvmsa.org',
          orgUnitId: 'SCOPH',
          roleTier: 'general_assistant',
          isActive: true,
        },
        memberTierPolicy: {
          canSubmitScoringBatch: true,
        },
        memberOverride: {
          canBookSlots: true,
          canManageConfig: true,
        },
      },
    );

    expect(user).not.toBeNull();
    expect(user?.tier).toBe('general_assistant');
    expect(user?.seatTitle).toBe('General Assistant');
    expect(user?.memberId).toBe('NVMSA-2627-055');
    expect(user?.allowedOrgUnits).toEqual(['SCOPH']);
    expect(user?.capabilities.canBookSlots).toBe(true);
    expect(user?.capabilities.canManageConfig).toBe(true);
    expect(user?.capabilities.canSubmitScoringBatch).toBe(true);
    expect(user?.capabilities.canApproveScores).toBe(false);
    expect(user?.capabilities.canManagePermissions).toBe(false);
    expect(user?.capabilities.canSeeSuperAdmin).toBe(false);
  });

  it('resolves coordinator member with no overrides to all capabilities false', () => {
    const user = resolveSeatUserFromSnapshot(
      { id: 'u-coord', name: 'Coord User', email: 'coord@nvmsa.org' },
      {
        superAdminEmail: null,
        seat: null,
        registryMember: {
          id: 'NVMSA-2627-088',
          fullName: 'Coord User',
          email: 'coord@nvmsa.org',
          orgUnitId: 'SCOME',
          roleTier: 'coordinator',
          isActive: true,
        },
      },
    );

    expect(user).not.toBeNull();
    expect(user?.tier).toBe('coordinator');
    expect(user?.seatTitle).toBe('Coordinator');
    expect(user?.memberId).toBe('NVMSA-2627-088');
    expect(Object.keys(user!.capabilities)).toHaveLength(13);
    expect(Object.values(user!.capabilities).every((flag) => flag === false)).toBe(true);
  });
});
