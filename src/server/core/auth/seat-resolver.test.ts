import { describe, expect, it } from 'vitest';
import type { SeatPolicySnapshot } from './seat-resolver';
import { resolveSeatUserFromSnapshot } from './seat-resolver';

describe('resolveSeatUserFromSnapshot', () => {
  it('resolves super_admin directly with immutable capabilities regardless of snapshot', () => {
    const user = resolveSeatUserFromSnapshot(
      { id: 'u-sa', name: 'Platform Dev', email: '  MOSTAFA.YASER.DEVELOPER@GMAIL.COM ' },
      { superAdminEmail: 'mostafa.yaser.developer@gmail.com', seat: null },
    );

    expect(user).not.toBeNull();
    expect(user?.seatCode).toBe('SUPER_ADMIN');
    expect(user?.tier).toBe('super_admin');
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

  it('resolves registry member to tier member with zero seat/admin powers and grants SecGen exclusive scoring override', () => {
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
          tier: 'eb',
          assignedEmail: 'sec.gen.nvmsa@gmail.com',
          isActive: true,
          updatedAt: '2026-12-03T00:00:00.000Z',
        },
        allowedOrgUnits: ['EB'],
        seatOverride: {
          canApproveScores: true,
          canLogPrivateScores: true,
          canManageScoringRegistry: true,
        },
      },
    );
    expect(secGen?.capabilities.canApproveScores).toBe(true);
    expect(secGen?.capabilities.canLogPrivateScores).toBe(true);

    const vp = resolveSeatUserFromSnapshot(
      { id: 'u-vp', name: 'VP', email: 'vp.nvmsa@gmail.com' },
      {
        superAdminEmail: null,
        seat: {
          seatCode: 'VP',
          branch: 'EXECUTIVE_BOARD',
          title: 'Vice President',
          tier: 'eb',
          assignedEmail: 'vp.nvmsa@gmail.com',
          isActive: true,
          updatedAt: '2026-12-03T00:00:00.000Z',
        },
        allowedOrgUnits: ['EB'],
      },
    );
    expect(vp?.capabilities.canApproveScores).toBe(false);
    expect(vp?.capabilities.canLogPrivateScores).toBe(false);
  });
});
