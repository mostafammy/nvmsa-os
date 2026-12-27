import { describe, expect, it } from 'vitest';
import { CANONICAL_ORG_UNITS, getCapabilitiesForTier } from '@shared/constants';
import type { OfficeSeatView, OrgUnit, SeatSessionUser } from '@shared/types';
import { ConflictError, ForbiddenError, ValidationError } from '../../core/errors/domain-errors';
import { InMemoryAdminRepository, type AdminMemberRecord } from './admin.repository';
import { AdminService } from './admin.service';

const SEED_UNITS: OrgUnit[] = CANONICAL_ORG_UNITS.map((u) => ({
  id: u.code,
  code: u.code,
  name: u.name,
  kind: u.kind,
  accentToken: u.accentToken,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}));

const SEED_SEATS: OfficeSeatView[] = [
  {
    seatCode: 'PRES',
    branch: 'EXECUTIVE_BOARD',
    title: 'President',
    tier: 'eb_president',
    assignedEmail: 'president.nvmsa@gmail.com',
    isActive: true,
    allowedOrgUnits: ['EB'],
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    seatCode: 'VP',
    branch: 'EXECUTIVE_BOARD',
    title: 'Vice President',
    tier: 'eb_vp',
    assignedEmail: 'vp.nvmsa@gmail.com',
    isActive: true,
    allowedOrgUnits: ['EB'],
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    seatCode: 'SecGen',
    branch: 'EXECUTIVE_BOARD',
    title: 'Secretary General',
    tier: 'eb_secgen',
    assignedEmail: 'secgen.nvmsa@gmail.com',
    isActive: true,
    allowedOrgUnits: ['EB'],
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    seatCode: 'TREAS',
    branch: 'EXECUTIVE_BOARD',
    title: 'Treasurer',
    tier: 'eb_treasurer',
    assignedEmail: 'treasurer.nvmsa@gmail.com',
    isActive: true,
    allowedOrgUnits: ['EB'],
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    seatCode: 'LPO',
    branch: 'STANDING_COMMITTEE',
    title: 'Local Public Health Officer',
    tier: 'officer_sc',
    assignedEmail: 'lpoo.nvmsa@gmail.com',
    isActive: true,
    allowedOrgUnits: ['SCOPH'],
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const SEED_MEMBERS: AdminMemberRecord[] = [
  {
    id: 'mem-1',
    fullName: 'Sara Hassan',
    email: 'sara.hassan@example.com',
    orgUnitId: 'SCOPH',
    isActive: true,
    roleTier: 'member',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'mem-2',
    fullName: 'Omar Khaled',
    email: 'omar.khaled@example.com',
    orgUnitId: 'SCOME',
    isActive: true,
    roleTier: 'coordinator',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'mem-dual',
    fullName: 'SecGen Personal',
    email: 'SECGEN.NVMSA@gmail.com',
    orgUnitId: 'EB',
    isActive: true,
    roleTier: 'member',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const presActor: SeatSessionUser = {
  id: 'u-pres',
  name: 'NVMSA President',
  email: 'president.nvmsa@gmail.com',
  seatCode: 'PRES',
  seatTitle: 'President',
  tier: 'eb_president',
  allowedOrgUnits: ['EB'],
  defaultOrgUnitId: 'EB',
  capabilities: getCapabilitiesForTier('eb_president'),
};

const vpActor: SeatSessionUser = {
  id: 'u-vp',
  name: 'NVMSA VP',
  email: 'vp.nvmsa@gmail.com',
  seatCode: 'VP',
  seatTitle: 'Vice President',
  tier: 'eb_vp',
  allowedOrgUnits: ['EB'],
  defaultOrgUnitId: 'EB',
  capabilities: getCapabilitiesForTier('eb_vp'),
};

const secgenActor: SeatSessionUser = {
  id: 'u-secgen',
  name: 'NVMSA SecGen',
  email: 'secgen.nvmsa@gmail.com',
  seatCode: 'SecGen',
  seatTitle: 'Secretary General',
  tier: 'eb_secgen',
  allowedOrgUnits: ['EB'],
  defaultOrgUnitId: 'EB',
  capabilities: getCapabilitiesForTier('eb_secgen'),
};

const treasurerActor: SeatSessionUser = {
  id: 'u-treas',
  name: 'NVMSA Treasurer',
  email: 'treasurer.nvmsa@gmail.com',
  seatCode: 'TREAS',
  seatTitle: 'Treasurer',
  tier: 'eb_treasurer',
  allowedOrgUnits: ['EB'],
  defaultOrgUnitId: 'EB',
  capabilities: getCapabilitiesForTier('eb_treasurer'),
};

const delegatedGaActor: SeatSessionUser = {
  id: 'u-ga',
  name: 'Delegated GA',
  email: 'ga.nvmsa@gmail.com',
  seatCode: 'GA',
  seatTitle: 'General Assistant',
  tier: 'general_assistant',
  allowedOrgUnits: ['SCOPH'],
  defaultOrgUnitId: 'SCOPH',
  capabilities: {
    ...getCapabilitiesForTier('general_assistant'),
    canManagePermissions: true,
  },
};

const superAdminActor: SeatSessionUser = {
  id: 'u-sa',
  name: 'Mostafa Yaser',
  email: 'mostafa.yaser.developer@gmail.com',
  seatCode: 'SUPER_ADMIN',
  seatTitle: 'System Administrator',
  tier: 'super_admin',
  allowedOrgUnits: [],
  defaultOrgUnitId: 'EB',
  capabilities: getCapabilitiesForTier('super_admin'),
};

describe('AdminService Governance & Authority Hierarchy', () => {
  it('denies initial eb_vp and eb_treasurer from permissions, seats, tier policies, and member access', async () => {
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, SEED_MEMBERS);
    const service = new AdminService(repo);

    for (const actor of [vpActor, treasurerActor]) {
      await expect(service.getPermissionsOverview(actor)).rejects.toThrow(ForbiddenError);
      await expect(service.listSeats(actor)).rejects.toThrow(ForbiddenError);
      await expect(
        service.updateTierPolicy('officer_sc', { canBookSlots: false }, actor),
      ).rejects.toThrow(ForbiddenError);
      await expect(
        service.updateSeat('LPO', { assignedEmail: 'new.lpo@gmail.com' }, actor),
      ).rejects.toThrow(ForbiddenError);
      await expect(service.listMembersAccess({}, actor)).rejects.toThrow(ForbiddenError);
    }
  });

  it('enforces downward-only dominance for eb_secgen across seats, tiers, and member roles', async () => {
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, SEED_MEMBERS);
    const service = new AdminService(repo);

    // Allowed: TREAS (50), LPO (40), and members (10 -> 20 -> 30)
    const treasOverride = await service.updateSeatOverride(
      'TREAS',
      { canBookSlots: false },
      secgenActor,
      'req-sg-1',
    );
    expect(treasOverride.effectiveCapabilities.canBookSlots).toBe(false);

    const lpoOverride = await service.updateSeatOverride(
      'LPO',
      { canBackfillPastDates: true },
      secgenActor,
      'req-sg-2',
    );
    expect(lpoOverride.effectiveCapabilities.canBackfillPastDates).toBe(true);

    const promotedToCoord = await service.updateMemberRole(
      'mem-1',
      { roleTier: 'coordinator' },
      secgenActor,
      'req-sg-3',
    );
    expect(promotedToCoord.roleTier).toBe('coordinator');

    const promotedToGa = await service.updateMemberRole(
      'mem-1',
      { roleTier: 'general_assistant' },
      secgenActor,
      'req-sg-4',
    );
    expect(promotedToGa.roleTier).toBe('general_assistant');

    // Denied: equal or higher ranks (VP=70, PRES=80, SecGen=60, SUPER_ADMIN=100)
    await expect(
      service.updateSeatOverride('VP', { canBookSlots: false }, secgenActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.updateSeatOverride('PRES', { canBookSlots: false }, secgenActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.updateSeatOverride('SecGen', { canBookSlots: false }, secgenActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.updateSeatOverride('SUPER_ADMIN', { canBookSlots: false }, secgenActor),
    ).rejects.toThrow(ForbiddenError);

    await expect(
      service.updateTierPolicy('eb_vp', { canBookSlots: false }, secgenActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.updateTierPolicy('eb_president', { canBookSlots: false }, secgenActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.updateTierPolicy('eb_secgen', { canBookSlots: false }, secgenActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.updateTierPolicy('super_admin', { canBookSlots: false }, secgenActor),
    ).rejects.toThrow(ForbiddenError);

    await expect(
      service.updateSeat('VP', { isActive: false }, secgenActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.updateSeat('PRES', { isActive: false }, secgenActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.updateSeat('SecGen', { isActive: false }, secgenActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.updateSeat('SUPER_ADMIN', { isActive: false }, secgenActor),
    ).rejects.toThrow(ForbiddenError);
  });

  it('prevents capability escalation and self-editing for eb_president', async () => {
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, SEED_MEMBERS);
    const service = new AdminService(repo);

    // President lacks canApproveScores -> cannot grant it to TREAS or a member
    await expect(
      service.updateSeatOverride('TREAS', { canApproveScores: true }, presActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.updateMemberOverride('mem-1', { canApproveScores: true }, presActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.updateTierPolicy('eb_treasurer', { canApproveScores: true }, presActor),
    ).rejects.toThrow(ForbiddenError);

    // Error message lists the escalated capability key
    await expect(
      service.updateSeatOverride('TREAS', { canApproveScores: true }, presActor),
    ).rejects.toThrow(/canApproveScores/);

    // Revoking a capability on a strictly lower seat is allowed
    const revoked = await service.updateSeatOverride(
      'TREAS',
      { canBookSlots: false },
      presActor,
    );
    expect(revoked.effectiveCapabilities.canBookSlots).toBe(false);

    // Editing own tier/seat is forbidden
    await expect(
      service.updateTierPolicy('eb_president', { canManageConfig: false }, presActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.updateSeatOverride('PRES', { canManageSeats: false }, presActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.updateSeat('PRES', { isActive: false }, presActor),
    ).rejects.toThrow(ForbiddenError);
  });

  it('prevents a delegated general_assistant from promoting a member to general_assistant', async () => {
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, SEED_MEMBERS);
    const service = new AdminService(repo);

    // Can promote member (10) -> coordinator (20)
    const coord = await service.updateMemberRole(
      'mem-1',
      { roleTier: 'coordinator' },
      delegatedGaActor,
    );
    expect(coord.roleTier).toBe('coordinator');

    // Cannot promote member/coordinator -> general_assistant (30 == actor rank 30)
    await expect(
      service.updateMemberRole('mem-1', { roleTier: 'general_assistant' }, delegatedGaActor),
    ).rejects.toThrow(ForbiddenError);
  });

  it('allows super_admin to edit eb_president capabilities with a reason and masks identity in audit logs', async () => {
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, SEED_MEMBERS);
    const service = new AdminService(repo);

    await expect(
      service.updateSeatOverride('PRES', { canManageSeats: false }, superAdminActor),
    ).rejects.toThrow(ValidationError);

    const updated = await service.updateSeatOverride(
      'PRES',
      { canManageSeats: false, reason: 'Temporary governance hold' },
      superAdminActor,
      'req-sa-pres',
    );
    expect(updated.effectiveCapabilities.canManageSeats).toBe(false);

    const presLogs = await service.listAuditLogs({}, presActor);
    expect(presLogs).toHaveLength(1);
    expect(presLogs[0]?.actorId).toBeNull();
    expect(presLogs[0]?.actorRole).toBe('system');

    const saLogs = await service.listAuditLogs({}, superAdminActor);
    expect(saLogs[0]?.actorId).toBe('u-sa');
    expect(saLogs[0]?.actorRole).toBe('super_admin');
  });

  it('returns adminHolders with active admin seats and non-seat-linked members, never SUPER_ADMIN', async () => {
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, SEED_MEMBERS);
    const service = new AdminService(repo);

    // Grant mem-1 admin access via override; mem-dual matches SecGen email so must NOT double-count
    await service.updateMemberOverride(
      'mem-1',
      { canManageConfig: true },
      secgenActor,
      'req-mem-admin',
    );
    await service.updateMemberOverride(
      'mem-dual',
      { canManageConfig: true },
      presActor,
      'req-dual-admin',
    );

    const overview = await service.getPermissionsOverview(presActor);
    expect(overview.adminHolders.some((h) => h.id === 'SUPER_ADMIN')).toBe(false);
    expect(overview.adminHolders.some((h) => (h.tier as string) === 'super_admin')).toBe(false);

    const holderKeys = overview.adminHolders.map((h) => `${h.kind}:${h.id}`);
    expect(holderKeys).toContain('SEAT:PRES');
    expect(holderKeys).toContain('SEAT:SecGen');
    expect(holderKeys).toContain('MEMBER:mem-1');
    expect(holderKeys).not.toContain('MEMBER:mem-dual');
    expect(holderKeys).not.toContain('SEAT:VP');
    expect(holderKeys).not.toContain('SEAT:TREAS');
    expect(holderKeys).not.toContain('SEAT:LPO');

    const memHolder = overview.adminHolders.find((h) => h.kind === 'MEMBER' && h.id === 'mem-1');
    expect(memHolder?.hasCustomOverride).toBe(true);
    expect(memHolder?.tier).toBe('member');
  });

  it('marks members whose email matches an active seat with linkedSeatCode in listMembersAccess', async () => {
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, SEED_MEMBERS);
    const service = new AdminService(repo);

    const members = await service.listMembersAccess({}, presActor);
    const dual = members.find((m) => m.memberId === 'mem-dual');
    const regular = members.find((m) => m.memberId === 'mem-1');
    expect(dual?.linkedSeatCode).toBe('SecGen');
    expect(regular?.linkedSeatCode).toBeNull();
  });

  it('writes MEMBER_ROLE and MEMBER_OVERRIDE audit entries for member governance mutations', async () => {
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, SEED_MEMBERS);
    const service = new AdminService(repo, () => new Date('2026-12-27T12:00:00.000Z'));

    await service.updateMemberRole('mem-1', { roleTier: 'coordinator' }, secgenActor, 'req-role');
    const overridden = await service.updateMemberOverride(
      'mem-1',
      { canBookSlots: true },
      secgenActor,
      'req-ovr',
    );
    expect(overridden.effectiveCapabilities.canBookSlots).toBe(true);

    await service.resetMemberOverride('mem-1', undefined, secgenActor, 'req-reset');
    const afterReset = await service.listMembersAccess({ q: 'sara' }, secgenActor);
    expect(afterReset[0]?.effectiveCapabilities.canBookSlots).toBe(false);

    expect(repo.auditLogs.map((a) => ({ targetType: a.targetType, action: a.action }))).toEqual([
      { targetType: 'MEMBER_ROLE', action: 'MEMBER_ROLE_UPDATED' },
      { targetType: 'MEMBER_OVERRIDE', action: 'MEMBER_OVERRIDE_UPDATED' },
      { targetType: 'MEMBER_OVERRIDE', action: 'MEMBER_OVERRIDE_RESET' },
    ]);
  });

  it('revokes active sessions of displaced email atomically when PRES reassigns a seat', async () => {
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, SEED_MEMBERS);
    repo.activeSessionsByEmail.set('lpoo.nvmsa@gmail.com', ['sess-1', 'sess-2']);
    const service = new AdminService(repo, () => new Date('2026-11-26T12:00:00.000Z'));

    const updated = await service.updateSeat(
      'LPO',
      { assignedEmail: '  LPO.2027@gmail.com ' },
      presActor,
      'req-handover',
    );

    expect(updated.assignedEmail).toBe('lpo.2027@gmail.com');
    expect(repo.activeSessionsByEmail.has('lpoo.nvmsa@gmail.com')).toBe(false);
    expect(repo.auditLogs).toHaveLength(1);
    expect(repo.auditLogs[0]?.action).toBe('SEAT_UPDATED');
  });

  it('prevents deactivating the sole active PRES seat even for super_admin', async () => {
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, SEED_MEMBERS);
    const service = new AdminService(repo);

    await expect(
      service.updateSeat('PRES', { isActive: false, reason: 'Emergency test' }, superAdminActor),
    ).rejects.toThrow(ConflictError);
  });

  it('requires a reason when super_admin modifies governance records and keeps super_admin hidden from seat lists', async () => {
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, SEED_MEMBERS);
    const service = new AdminService(repo);

    const visibleSeats = await service.listSeats(presActor);
    expect(visibleSeats.some((s) => (s.tier as string) === 'super_admin')).toBe(false);

    await expect(
      service.createOrgUnit(
        { code: 'MEDTECH', name: 'MedTech Unit', kind: 'DIVISION', accentToken: 'teal', isActive: true },
        superAdminActor,
      ),
    ).rejects.toThrow(ValidationError);

    const created = await service.createOrgUnit(
      {
        code: 'MEDTECH',
        name: 'MedTech Unit',
        kind: 'DIVISION',
        accentToken: 'teal',
        isActive: true,
        reason: 'Approved by General Assembly',
      },
      superAdminActor,
    );
    expect(created.id).toBe('MEDTECH');
    expect(created.accentToken).toBe('teal');
  });

  it('freezes officer booking via LC config and optionally clears seat booking exceptions atomically', async () => {
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, SEED_MEMBERS);
    const service = new AdminService(repo, () => new Date('2026-12-03T10:00:00.000Z'));

    await service.updateSeatOverride('LPO', { canBookSlots: true }, presActor, 'req-ovr');
    let overview = await service.getPermissionsOverview(presActor);
    expect(overview.seats.find((s) => s.seatCode === 'LPO')?.effectiveCapabilities.canBookSlots).toBe(true);

    await service.updateLcConfig({ officerBookingEnabled: false }, presActor, 'req-freeze-1');
    overview = await service.getPermissionsOverview(presActor);
    expect(overview.lcConfig.officerBookingEnabled).toBe(false);
    expect(overview.seats.find((s) => s.seatCode === 'LPO')?.effectiveCapabilities.canBookSlots).toBe(true);

    await service.updateLcConfig(
      { officerBookingEnabled: false, clearBookingOverrides: true, bookingFreezeNotice: 'EB only' },
      presActor,
      'req-freeze-2',
    );
    overview = await service.getPermissionsOverview(presActor);
    expect(overview.lcConfig.bookingFreezeNotice).toBe('EB only');
    expect(overview.seats.find((s) => s.seatCode === 'LPO')?.effectiveCapabilities.canBookSlots).toBe(false);
    expect(overview.seats.find((s) => s.seatCode === 'PRES')?.effectiveCapabilities.canBookSlots).toBe(true);
  });

  it('allows setting and resetting seat overrides for lower seats', async () => {
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, SEED_MEMBERS);
    const service = new AdminService(repo);

    const updated = await service.updateSeatOverride(
      'LPO',
      { canBookSlots: false, canBackfillPastDates: true },
      presActor,
    );
    expect(updated.effectiveCapabilities.canBookSlots).toBe(false);
    expect(updated.effectiveCapabilities.canBackfillPastDates).toBe(true);

    await service.resetSeatOverride('LPO', undefined, presActor);
    const overview = await service.getPermissionsOverview(presActor);
    const lpo = overview.seats.find((s) => s.seatCode === 'LPO');
    expect(lpo?.effectiveCapabilities.canBookSlots).toBe(true);
    expect(lpo?.effectiveCapabilities.canBackfillPastDates).toBe(false);
  });

  it('updates seat allowed org units atomically and rejects unknown org unit codes', async () => {
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, SEED_MEMBERS);
    const service = new AdminService(repo);

    await expect(
      service.updateSeatScope('LPO', { allowedOrgUnits: ['UNKNOWN_UNIT'] }, presActor),
    ).rejects.toThrow(ValidationError);

    const updated = await service.updateSeatScope(
      'LPO',
      { allowedOrgUnits: ['SCOPH', 'SCOME'] },
      presActor,
    );
    expect(updated.allowedOrgUnits).toEqual(['SCOPH', 'SCOME']);
  });

  it('supports customOnly, roleTier, and q filters in listMembersAccess', async () => {
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, SEED_MEMBERS);
    const service = new AdminService(repo);

    await service.updateMemberOverride('mem-2', { canBookSlots: true }, secgenActor);

    const customOnly = await service.listMembersAccess({ customOnly: true }, secgenActor);
    expect(customOnly.map((m) => m.memberId)).toEqual(['mem-2']);

    const byRole = await service.listMembersAccess({ roleTier: 'coordinator' }, secgenActor);
    expect(byRole.map((m) => m.memberId)).toEqual(['mem-2']);

    const byQuery = await service.listMembersAccess({ q: 'HASSAN' }, secgenActor);
    expect(byQuery.map((m) => m.memberId)).toEqual(['mem-1']);
  });

  it('blocks single-field null override reset that would re-enable a tier-granted capability the actor lacks (seat override)', async () => {
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, SEED_MEMBERS);
    const service = new AdminService(repo);

    // SecGen (who holds canApproveScores) enables it on eb_treasurer tier, then overrides TREAS to false
    await service.updateTierPolicy('eb_treasurer', { canApproveScores: true }, secgenActor);
    await service.updateSeatOverride('TREAS', { canApproveScores: false }, secgenActor);

    // President lacks canApproveScores: clearing TREAS override with null would re-enable it from tier policy
    await expect(
      service.updateSeatOverride('TREAS', { canApproveScores: null }, presActor),
    ).rejects.toThrow(/canApproveScores/);
    await expect(
      service.updateSeatOverride('TREAS', { canApproveScores: null }, presActor),
    ).rejects.toThrow(ForbiddenError);

    // Verify override stayed false
    const overview = await service.getPermissionsOverview(presActor);
    expect(
      overview.seats.find((s) => s.seatCode === 'TREAS')?.effectiveCapabilities.canApproveScores,
    ).toBe(false);
  });

  it('blocks single-field null override reset that would re-enable a tier-granted capability the actor lacks (member override)', async () => {
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, SEED_MEMBERS);
    const service = new AdminService(repo);

    // SecGen (who holds canApproveScores) enables it on coordinator tier, then overrides mem-2 to false
    await service.updateTierPolicy('coordinator', { canApproveScores: true }, secgenActor);
    await service.updateMemberOverride('mem-2', { canApproveScores: false }, secgenActor);

    // President lacks canApproveScores: clearing mem-2 override with null would re-enable it from tier policy
    await expect(
      service.updateMemberOverride('mem-2', { canApproveScores: null }, presActor),
    ).rejects.toThrow(/canApproveScores/);
    await expect(
      service.updateMemberOverride('mem-2', { canApproveScores: null }, presActor),
    ).rejects.toThrow(ForbiddenError);

    // Verify override stayed false
    const members = await service.listMembersAccess({ q: 'omar' }, presActor);
    expect(members[0]?.effectiveCapabilities.canApproveScores).toBe(false);
  });

  it('prevents self-targeting and cross-rank tampering on dual-identity scoring_members rows', async () => {
    const seededMembers: AdminMemberRecord[] = [
      ...SEED_MEMBERS,
      {
        id: 'mem-pres',
        fullName: 'President Personal',
        email: 'president.nvmsa@gmail.com',
        orgUnitId: 'EB',
        isActive: true,
        roleTier: 'member',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'mem-vp',
        fullName: 'VP Personal',
        email: 'vp.nvmsa@gmail.com',
        orgUnitId: 'EB',
        isActive: true,
        roleTier: 'member',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, seededMembers);
    const service = new AdminService(repo);

    // Outgoing SecGen cannot promote or plant overrides on their own scoring_members row
    await expect(
      service.updateMemberRole('mem-dual', { roleTier: 'general_assistant' }, secgenActor),
    ).rejects.toThrow(/Cannot modify your own member role or permissions/);
    await expect(
      service.updateMemberOverride('mem-dual', { canBookSlots: true }, secgenActor),
    ).rejects.toThrow(/Cannot modify your own member role or permissions/);
    await expect(
      service.resetMemberOverride('mem-dual', undefined, secgenActor),
    ).rejects.toThrow(/Cannot modify your own member role or permissions/);

    // SecGen (60) cannot edit PRES (80) or VP (70)'s linked scoring_members row
    await expect(
      service.updateMemberRole('mem-pres', { roleTier: 'coordinator' }, secgenActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.updateMemberOverride('mem-pres', { canBookSlots: true }, secgenActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.resetMemberOverride('mem-pres', undefined, secgenActor),
    ).rejects.toThrow(ForbiddenError);

    await expect(
      service.updateMemberRole('mem-vp', { roleTier: 'coordinator' }, secgenActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.updateMemberOverride('mem-vp', { canBookSlots: true }, secgenActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.resetMemberOverride('mem-vp', undefined, secgenActor),
    ).rejects.toThrow(ForbiddenError);

    // super_admin can still manage any visible member's role and overrides
    const updated = await service.updateMemberRole(
      'mem-pres',
      { roleTier: 'coordinator', reason: 'Governance adjustment' },
      superAdminActor,
    );
    expect(updated.roleTier).toBe('coordinator');
    const overridden = await service.updateMemberOverride(
      'mem-pres',
      { canBookSlots: true, reason: 'Temporary delegation' },
      superAdminActor,
    );
    expect(overridden.overrides.canBookSlots).toBe(true);
    await service.resetMemberOverride('mem-pres', 'Cleanup after term', superAdminActor);
  });

  it('clears member_capability_overrides.canBookSlots alongside seat overrides when clearBookingOverrides is true', async () => {
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, SEED_MEMBERS);
    const service = new AdminService(repo, () => new Date('2026-12-03T10:00:00.000Z'));

    await service.updateSeatOverride('LPO', { canBookSlots: true }, presActor);
    await service.updateMemberOverride(
      'mem-1',
      { canBookSlots: true, canSubmitScoringBatch: true },
      presActor,
    );

    await service.updateLcConfig(
      { officerBookingEnabled: false, clearBookingOverrides: true },
      presActor,
    );

    const overview = await service.getPermissionsOverview(presActor);
    expect(
      overview.seats.find((s) => s.seatCode === 'LPO')?.overrides.canBookSlots,
    ).toBeNull();

    const members = await service.listMembersAccess({ q: 'sara' }, presActor);
    expect(members[0]?.overrides.canBookSlots).toBeNull();
    expect(members[0]?.effectiveCapabilities.canBookSlots).toBe(false);
    // Non-booking override flags remain untouched
    expect(members[0]?.overrides.canSubmitScoringBatch).toBe(true);
  });

  it('searches members by orgUnitId case-insensitively in listMembersAccess', async () => {
    const repo = new InMemoryAdminRepository(SEED_UNITS, SEED_SEATS, SEED_MEMBERS);
    const service = new AdminService(repo);

    const byUpperUnit = await service.listMembersAccess({ q: 'SCOME' }, secgenActor);
    expect(byUpperUnit.map((m) => m.memberId)).toEqual(['mem-2']);

    const byLowerUnit = await service.listMembersAccess({ q: 'scome' }, secgenActor);
    expect(byLowerUnit.map((m) => m.memberId)).toEqual(['mem-2']);
  });
});
