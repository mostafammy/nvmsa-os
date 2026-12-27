import { describe, expect, it } from 'vitest';
import {
  CANONICAL_ORG_UNITS,
  DEFAULT_SCORING_PERIOD,
  getCapabilitiesForTier,
  SYSTEM_RULE_CODES,
} from '@shared/constants';
import type { OrgUnit, SeatSessionUser } from '@shared/types';
import {
  ForbiddenError,
  NotFoundError,
  PreconditionFailedError,
  ValidationError,
} from '../../core/errors/domain-errors';
import { InMemoryScoringRepository } from './repositories/in-memory-scoring.repository';
import { escapeCsvCell } from './scoring.projectors';
import { ScoringApprovalService } from './services/scoring-approval.service';
import { ScoringAuditService } from './services/scoring-audit.service';
import { ScoringDisciplineService } from './services/scoring-discipline.service';
import { ScoringQueryService } from './services/scoring-query.service';
import { ScoringRegistryService } from './services/scoring-registry.service';
import { ScoringSubmissionService } from './services/scoring-submission.service';
import type { ScoringMemberRow, ScoringRuleRow } from './scoring.table';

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

const SEED_RULES: ScoringRuleRow[] = [
  {
    id: 'r-mtg-min',
    ruleCode: 'P2_MEETING_LOCAL_MINUTES',
    pillar: 'MANAGERIAL',
    category: 'Meetings',
    level: 'LOCAL',
    roleName: 'Minutes Taker',
    levelMultiplierX100: 100,
    roleMultiplierX100: 150,
    baseUnitPointsX100: 600,
    isFlatPoints: false,
    flatPointsX100: null,
    isPrivateDefault: false,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'r-mtg-att',
    ruleCode: 'P2_MEETING_LOCAL_ATTENDEE',
    pillar: 'MANAGERIAL',
    category: 'Meetings',
    level: 'LOCAL',
    roleName: 'Attendee',
    levelMultiplierX100: 100,
    roleMultiplierX100: 100,
    baseUnitPointsX100: 600,
    isFlatPoints: false,
    flatPointsX100: null,
    isPrivateDefault: false,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'r-camp-onl',
    ruleCode: 'P3_CAMPAIGN_ONLINE_PARTICIPANT',
    pillar: 'CORE_WORK',
    category: 'Campaigns (Online)',
    level: 'LOCAL',
    roleName: 'Contributor',
    levelMultiplierX100: 100,
    roleMultiplierX100: 100,
    baseUnitPointsX100: 600,
    isFlatPoints: false,
    flatPointsX100: null,
    isPrivateDefault: false,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'r-p4-late',
    ruleCode: SYSTEM_RULE_CODES.LATE_MINUTES_PENALTY,
    pillar: 'DISCIPLINE',
    category: 'Deadlines',
    level: 'LOCAL',
    roleName: 'Missing a deadline',
    levelMultiplierX100: 100,
    roleMultiplierX100: -100,
    baseUnitPointsX100: 600,
    isFlatPoints: true,
    flatPointsX100: -600,
    isPrivateDefault: true,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'r-p4-streak5',
    ruleCode: SYSTEM_RULE_CODES.STREAK_PARTICIPATION_5,
    pillar: 'DISCIPLINE',
    category: 'Streaks',
    level: 'LOCAL',
    roleName: '5-Activity Streak',
    levelMultiplierX100: 100,
    roleMultiplierX100: 100,
    baseUnitPointsX100: 600,
    isFlatPoints: true,
    flatPointsX100: 600,
    isPrivateDefault: true,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const SEED_MEMBERS: ScoringMemberRow[] = [
  {
    id: 'NVMSA-2627-001',
    fullName: 'Sara Ahmed',
    normalizedName: 'sara ahmed',
    searchAliasesJson: '[]',
    email: 'sara@nvmsa.org',
    orgUnitId: 'SCOME',
    membershipStatus: 'ACTIVE',
    roleTier: 'member',
    scoringEligible: true,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'NVMSA-2627-002',
    fullName: 'Ali Hassan',
    normalizedName: 'ali hassan',
    searchAliasesJson: '[]',
    email: 'ali@nvmsa.org',
    orgUnitId: 'SCOME',
    membershipStatus: 'ACTIVE',
    roleTier: 'member',
    scoringEligible: true,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'NVMSA-2627-003',
    fullName: 'Dr. Alumni',
    normalizedName: 'dr. alumni',
    searchAliasesJson: '[]',
    email: 'alumni@nvmsa.org',
    orgUnitId: 'EB',
    membershipStatus: 'ALUMNI',
    roleTier: 'member',
    scoringEligible: false,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const secGenActor: SeatSessionUser = {
  id: 'u-sg',
  name: 'Secretary General',
  email: 'sec.gen.nvmsa@gmail.com',
  seatCode: 'SecGen',
  seatTitle: 'Secretary General',
  tier: 'eb_secgen',
  allowedOrgUnits: ['EB'],
  defaultOrgUnitId: 'EB',
  capabilities: {
    ...getCapabilitiesForTier('eb_secgen'),
    canApproveScores: true,
    canLogPrivateScores: true,
    canManageScoringRegistry: true,
  },
};

const vpActor: SeatSessionUser = {
  id: 'u-vp',
  name: 'Vice President',
  email: 'vp.nvmsa@gmail.com',
  seatCode: 'VP',
  seatTitle: 'Vice President',
  tier: 'eb_vp',
  allowedOrgUnits: ['EB'],
  defaultOrgUnitId: 'EB',
  capabilities: getCapabilitiesForTier('eb_vp'),
};

const lomeActor: SeatSessionUser = {
  id: 'u-lome',
  name: 'LOME Officer',
  email: 'lome.nvmsa@gmail.com',
  seatCode: 'LOME',
  seatTitle: 'Local Officer on Medical Education',
  tier: 'officer_sc',
  allowedOrgUnits: ['SCOME'],
  defaultOrgUnitId: 'SCOME',
  capabilities: getCapabilitiesForTier('officer_sc'),
};

const saraMemberActor: SeatSessionUser = {
  id: 'u-sara',
  name: 'Sara Ahmed',
  email: 'sara@nvmsa.org',
  seatCode: 'NVMSA-2627-001',
  seatTitle: 'NVMSA Member',
  tier: 'member',
  allowedOrgUnits: ['SCOME'],
  defaultOrgUnitId: 'SCOME',
  memberId: 'NVMSA-2627-001',
  capabilities: getCapabilitiesForTier('member'),
};

function setup() {
  const repo = new InMemoryScoringRepository({
    orgUnits: SEED_UNITS,
    rules: SEED_RULES,
    members: SEED_MEMBERS,
  });
  const discipline = new ScoringDisciplineService(repo, repo, repo, repo);
  const submission = new ScoringSubmissionService(repo, repo, repo, repo);
  const approval = new ScoringApprovalService(repo, repo, repo, discipline);
  const audit = new ScoringAuditService(repo);
  const query = new ScoringQueryService(repo, repo, repo, repo);
  const registry = new ScoringRegistryService(repo, repo);
  return { repo, submission, approval, audit, discipline, query, registry };
}

describe('Scoring Engine Services End-to-End', () => {
  it('enforces SecGen-only approval (blocks VP/TREAS and officers)', async () => {
    const { approval, discipline } = setup();
    await expect(approval.getSecGenQueue(undefined, vpActor)).rejects.toThrow(ForbiddenError);
    await expect(approval.getSecGenQueue(undefined, lomeActor)).rejects.toThrow(ForbiddenError);
    await expect(
      discipline.logDirectPrivateEntry(
        { memberId: 'NVMSA-2627-001', ruleId: 'r-p4-late', modifier: 'NONE' },
        vpActor,
      ),
    ).rejects.toThrow(ForbiddenError);
  });

  it('executes batch submit -> online pair (-1/3) -> approve with late minutes penalty -> OCC 412 -> reversal -> reconcile', async () => {
    const { repo, submission, approval, query } = setup();

    // Online campaign paired with physical auto-applies -1/3 modifier (600 -> 400)
    const campRes = await submission.submitEventBatch(
      {
        title: 'Online Mental Health Campaign',
        orgUnitId: 'SCOME',
        eventDate: '2026-12-20',
        category: 'Campaigns (Online)',
        level: 'LOCAL',
        hasPhysicalPair: true,
        proofUrl: 'https://drive.google.com/campaign',
        entries: [{ memberId: 'NVMSA-2627-001', ruleId: 'r-camp-onl', modifier: 'NONE' }],
      },
      lomeActor,
    );
    if ('replayed' in campRes) throw new Error('Unexpected replay');
    expect(campRes.totalPendingPointsX100).toBe(400);

    await approval.approveEventBatch(
      campRes.id,
      { expectedVersion: 1, overrides: [] },
      secGenActor,
    );

    // Meeting batch where Ali takes minutes late
    const mtgRes = await submission.submitEventBatch(
      {
        title: 'SCOME Monthly Meeting #4',
        orgUnitId: 'SCOME',
        eventDate: '2026-12-24',
        category: 'Meetings',
        level: 'LOCAL',
        hasPhysicalPair: false,
        proofUrl: 'https://drive.google.com/mtg4',
        entries: [
          { memberId: 'NVMSA-2627-001', ruleId: 'r-mtg-att', modifier: 'NONE' },
          { memberId: 'NVMSA-2627-002', ruleId: 'r-mtg-min', modifier: 'NONE' },
        ],
      },
      lomeActor,
      { requestId: 'req-1', idempotencyKey: 'idem-mtg-4', routeKey: 'POST /scoring/events/batch' },
    );
    if ('replayed' in mtgRes) throw new Error('Unexpected replay');

    // Idempotent retry replays exact response
    const replay = await submission.submitEventBatch(
      {
        title: 'SCOME Monthly Meeting #4',
        orgUnitId: 'SCOME',
        eventDate: '2026-12-24',
        category: 'Campaigns (Online)'.replace('Campaigns (Online)', 'Meetings'),
        level: 'LOCAL',
        hasPhysicalPair: false,
        proofUrl: 'https://drive.google.com/mtg4',
        entries: [
          { memberId: 'NVMSA-2627-001', ruleId: 'r-mtg-att', modifier: 'NONE' },
          { memberId: 'NVMSA-2627-002', ruleId: 'r-mtg-min', modifier: 'NONE' },
        ],
      },
      lomeActor,
      { requestId: 'req-2', idempotencyKey: 'idem-mtg-4', routeKey: 'POST /scoring/events/batch' },
    );
    expect('replayed' in replay && replay.replayed).toBe(true);

    const queue = await approval.getSecGenQueue(DEFAULT_SCORING_PERIOD, secGenActor);
    const aliEntry = queue.pendingEvents
      .find((e) => e.id === mtgRes.id)
      ?.entries.find((e) => e.memberId === 'NVMSA-2627-002');
    if (!aliEntry) throw new Error('Missing Ali entry');

    const approved = await approval.approveEventBatch(
      mtgRes.id,
      {
        expectedVersion: 1,
        overrides: [{ ledgerId: aliEntry.id, action: 'LATE_MINUTES_PENALTY' }],
      },
      secGenActor,
    );
    if ('replayed' in approved) throw new Error('Unexpected replay');
    expect(approved.approvedCount).toBe(1);
    expect(approved.rejectedCount).toBe(1);
    expect(approved.penaltiesAdded).toBe(1);

    // Concurrent stale approve returns 412
    await expect(
      approval.approveEventBatch(mtgRes.id, { expectedVersion: 1, overrides: [] }, secGenActor),
    ).rejects.toThrow(PreconditionFailedError);

    // Sara total: +400 (online pair) + 600 (meeting) = +1000
    const saraCard = await query.getMemberScorecard(DEFAULT_SCORING_PERIOD, saraMemberActor);
    expect(saraCard.totals.rawTotalX100).toBe(1000);
    expect(saraCard.rank).toBe(1);

    // Ali total: -600 penalty (private P4), hidden on leaderboard breakdown
    const leaderboard = await query.getLeaderboard({}, saraMemberActor);
    expect(leaderboard.totalEligible).toBe(2); // Alumni excluded!
    expect(leaderboard.entries.find((e) => e.memberId === 'NVMSA-2627-003')).toBeUndefined();
    const aliBoardRow = leaderboard.entries.find((e) => e.memberId === 'NVMSA-2627-002');
    expect(aliBoardRow).toBeDefined();
    expect('discPointsX100' in (aliBoardRow ?? {})).toBe(false);

    // Unauthenticated leaderboard returns identical public ranking without private breakdowns
    const publicLeaderboard = await query.getLeaderboard({}, null);
    expect(publicLeaderboard.totalEligible).toBe(2);
    expect(publicLeaderboard.entries.find((e) => e.memberId === 'NVMSA-2627-003')).toBeUndefined();
    expect(publicLeaderboard.entries).toEqual(leaderboard.entries);
    expect('discPointsX100' in (publicLeaderboard.entries[0] ?? {})).toBe(false);
    expect('behavPointsX100' in (publicLeaderboard.entries[0] ?? {})).toBe(false);

    // Reverse Sara's campaign entry and confirm summary drops to +600
    const campLedger = saraCard.history.find((h) => h.computedPointsX100 === 400);
    if (!campLedger) throw new Error('Missing campaign ledger row');
    await approval.reverseLedgerEntry(
      campLedger.id,
      { reversalReason: 'Duplicate submission' },
      secGenActor,
    );

    const saraAfter = await query.getMemberScorecard(DEFAULT_SCORING_PERIOD, saraMemberActor);
    expect(saraAfter.totals.rawTotalX100).toBe(600);

    // Corrupt summary artificially and verify reconcile repairs it
    const sKey = `NVMSA-2627-001::${DEFAULT_SCORING_PERIOD}`;
    const cur = repo.summariesMap.get(sKey)!;
    repo.summariesMap.set(sKey, { ...cur, rawTotalX100: 9999 });
    const rec = await query.reconcileSummaries(DEFAULT_SCORING_PERIOD, undefined, secGenActor);
    expect(rec.membersRepaired).toBe(1);
    expect(repo.summariesMap.get(sKey)?.rawTotalX100).toBe(600);
  });

  it('supports 150-attendee batch submissions and rejects unsafe org scope or duplicate entries', async () => {
    const { repo, submission } = setup();
    const manyIds: string[] = [];
    for (let i = 1; i <= 150; i += 1) {
      const id = `NVMSA-GA-${String(i).padStart(3, '0')}`;
      manyIds.push(id);
      repo.membersMap.set(id, {
        id,
        fullName: `Member ${i}`,
        normalizedName: `member ${i}`,
        searchAliasesJson: '[]',
        email: `member${i}@nvmsa.org`,
        orgUnitId: 'SCOME',
        membershipStatus: 'ACTIVE',
        roleTier: 'member',
        scoringEligible: true,
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      });
    }

    const res = await submission.submitEventBatch(
      {
        title: 'Large General Assembly',
        orgUnitId: 'SCOME',
        eventDate: '2026-12-24',
        category: 'Meetings',
        level: 'LOCAL',
        hasPhysicalPair: false,
        proofUrl: 'https://drive.google.com/ga',
        entries: manyIds.map((id) => ({ memberId: id, ruleId: 'r-mtg-att', modifier: 'NONE' })),
      },
      lomeActor,
    );
    if ('replayed' in res) throw new Error('Unexpected replay');
    expect(res.entryCount).toBe(150);
    expect(res.totalPendingPointsX100).toBe(150 * 600);

    // Out-of-scope org unit rejected
    await expect(
      submission.submitEventBatch(
        {
          title: 'SCOPH Event',
          orgUnitId: 'SCOPH',
          eventDate: '2026-12-24',
          category: 'Meetings',
          level: 'LOCAL',
          hasPhysicalPair: false,
          proofUrl: 'https://drive.google.com/scoph',
          entries: [{ memberId: 'NVMSA-2627-001', ruleId: 'r-mtg-att', modifier: 'NONE' }],
        },
        lomeActor,
      ),
    ).rejects.toThrow(ForbiddenError);

    // Duplicate member+role rejected
    await expect(
      submission.submitEventBatch(
        {
          title: 'Dup Event',
          orgUnitId: 'SCOME',
          eventDate: '2026-12-24',
          category: 'Meetings',
          level: 'LOCAL',
          hasPhysicalPair: false,
          proofUrl: 'https://drive.google.com/dup',
          entries: [
            { memberId: 'NVMSA-2627-001', ruleId: 'r-mtg-att', modifier: 'NONE' },
            { memberId: 'NVMSA-2627-001', ruleId: 'r-mtg-att', modifier: 'NONE' },
          ],
        },
        lomeActor,
      ),
    ).rejects.toThrow(ValidationError);
  });

  it('neutralizes CSV formula injection in exports and handles streak detection', async () => {
    expect(escapeCsvCell('=HYPERLINK("https://evil.com","click")')).toBe(
      `"'=HYPERLINK(""https://evil.com"",""click"")"`,
    );
    expect(escapeCsvCell('+1+1')).toBe(`"'+1+1"`);
    expect(escapeCsvCell('@SUM(A1)')).toBe(`"'@SUM(A1)"`);

    const { submission, approval, discipline } = setup();
    for (let i = 1; i <= 5; i += 1) {
      const ev = await submission.submitEventBatch(
        {
          title: `Event ${i}`,
          orgUnitId: 'SCOME',
          eventDate: `2026-12-0${i}`,
          category: 'Meetings',
          level: 'LOCAL',
          hasPhysicalPair: false,
          proofUrl: `https://drive.google.com/ev${i}`,
          entries: [{ memberId: 'NVMSA-2627-001', ruleId: 'r-mtg-att', modifier: 'NONE' }],
        },
        lomeActor,
      );
      if ('replayed' in ev) throw new Error('Unexpected replay');
      await approval.approveEventBatch(ev.id, { expectedVersion: 1, overrides: [] }, secGenActor);
    }

    const alerts = await discipline.detectStreakAlerts(DEFAULT_SCORING_PERIOD, secGenActor);
    const partAlert = alerts.find((a) => a.suggestedRuleCode === SYSTEM_RULE_CODES.STREAK_PARTICIPATION_5);
    expect(partAlert).toBeDefined();

    await discipline.awardStreak(
      {
        memberId: partAlert!.memberId,
        milestoneKey: partAlert!.milestoneKey,
        ruleCode: partAlert!.suggestedRuleCode,
      },
      secGenActor,
    );
    const alertsAfter = await discipline.detectStreakAlerts(DEFAULT_SCORING_PERIOD, secGenActor);
    expect(
      alertsAfter.find((a) => a.milestoneKey === partAlert!.milestoneKey),
    ).toBeUndefined();
  });

  it('writes atomic score_change_events, enforces audit privacy, and replaces entries atomically', async () => {
    const { repo, submission, approval, discipline, audit, query } = setup();

    const ev = await submission.submitEventBatch(
      {
        title: 'Audit Event',
        orgUnitId: 'SCOME',
        eventDate: '2026-12-20',
        category: 'Meetings',
        level: 'LOCAL',
        hasPhysicalPair: false,
        proofUrl: 'https://drive.google.com/audit',
        entries: [{ memberId: 'NVMSA-2627-001', ruleId: 'r-mtg-att', modifier: 'NONE' }],
      },
      lomeActor,
    );
    if ('replayed' in ev) throw new Error('Unexpected replay');
    await approval.approveEventBatch(ev.id, { expectedVersion: 1, overrides: [] }, secGenActor);

    // Log private discipline entry for Ali
    await discipline.logDirectPrivateEntry(
      { memberId: 'NVMSA-2627-002', ruleId: 'r-p4-late', modifier: 'NONE', notes: 'Secret HR note' },
      secGenActor,
    );

    // Sara cannot query Ali's audit history
    await expect(
      audit.searchAuditEvents({ memberId: 'NVMSA-2627-002' }, saraMemberActor),
    ).rejects.toThrow(ForbiddenError);

    // Sara sees her own public event
    const saraAudit = await audit.searchAuditEvents({}, saraMemberActor);
    expect(saraAudit.events).toHaveLength(1);
    expect(saraAudit.events[0]?.deltaPointsX100).toBe(600);

    // SecGen sees both including private discipline event
    const sgAudit = await audit.searchAuditEvents({}, secGenActor);
    expect(sgAudit.events).toHaveLength(2);

    // Replace Sara's Attendee (600) with Minutes Taker (900) atomically
    const origLedgerId = saraAudit.events[0]!.ledgerIds[0]!;
    const replaced = await approval.replaceLedgerEntry(
      origLedgerId,
      {
        newRuleId: 'r-mtg-min',
        newModifier: 'NONE',
        replacementReason: 'Sara actually took meeting minutes',
      },
      secGenActor,
    );
    expect(replaced.netDeltaX100).toBe(300);

    const saraAfter = await query.getMemberScorecard(DEFAULT_SCORING_PERIOD, saraMemberActor);
    expect(saraAfter.totals.rawTotalX100).toBe(900);
    expect(repo.changeEvents.some((e) => e.operation === 'REPLACE_ENTRY')).toBe(true);
  });

  it('allows capability-delegated seats and blocks actors lacking score authority capabilities', async () => {
    const { approval, discipline, audit, query } = setup();
    const superAdminActor: SeatSessionUser = {
      id: 'u-super',
      name: 'Platform Admin',
      email: 'super@nvmsa.us',
      seatCode: 'SUPER_ADMIN',
      seatTitle: 'System Administrator',
      tier: 'super_admin',
      allowedOrgUnits: [],
      defaultOrgUnitId: 'EB',
      capabilities: getCapabilitiesForTier('super_admin'),
    };
    const delegatedVp: SeatSessionUser = {
      ...vpActor,
      capabilities: {
        ...getCapabilitiesForTier('eb_vp'),
        canApproveScores: true,
        canLogPrivateScores: true,
      },
    };
    const presWithoutScoreCap: SeatSessionUser = {
      id: 'u-pres',
      name: 'President',
      email: 'president.nvmsa@gmail.com',
      seatCode: 'PRES',
      seatTitle: 'President',
      tier: 'eb_president',
      allowedOrgUnits: ['EB'],
      defaultOrgUnitId: 'EB',
      capabilities: {
        ...getCapabilitiesForTier('eb_president'),
        canApproveScores: false,
        canLogPrivateScores: false,
      },
    };

    for (const denied of [vpActor, presWithoutScoreCap, lomeActor, saraMemberActor]) {
      await expect(approval.getSecGenQueue(undefined, denied)).rejects.toThrow(ForbiddenError);
      await expect(
        discipline.logDirectPrivateEntry(
          { memberId: 'NVMSA-2627-001', ruleId: 'r-p4-late', modifier: 'NONE', reason: 'override' },
          denied,
        ),
      ).rejects.toThrow(ForbiddenError);
      await expect(
        audit.verifyMemberScoreIntegrity('NVMSA-2627-001', DEFAULT_SCORING_PERIOD, denied),
      ).rejects.toThrow(ForbiddenError);
      await expect(
        query.getMemberScorecard(DEFAULT_SCORING_PERIOD, denied, 'NVMSA-2627-002'),
      ).rejects.toThrow(ForbiddenError);
    }

    // Delegated VP holding score capabilities IS authorized
    await expect(approval.getSecGenQueue(undefined, delegatedVp)).resolves.toMatchObject({
      period: DEFAULT_SCORING_PERIOD,
    });
    await expect(
      discipline.logDirectPrivateEntry(
        { memberId: 'NVMSA-2627-002', ruleId: 'r-p4-late', modifier: 'NONE', reason: 'Delegated' },
        delegatedVp,
      ),
    ).resolves.toMatchObject({ memberId: 'NVMSA-2627-002', computedPointsX100: -600 });

    // Super Admin is allowed (with mandatory reason)
    await expect(
      discipline.logDirectPrivateEntry(
        { memberId: 'NVMSA-2627-001', ruleId: 'r-p4-late', modifier: 'NONE', reason: 'Audit fix' },
        superAdminActor,
      ),
    ).resolves.toMatchObject({ memberId: 'NVMSA-2627-001', computedPointsX100: -600 });

    // Super Admin and SecGen can inspect another member's scorecard
    const card = await query.getMemberScorecard(
      DEFAULT_SCORING_PERIOD,
      superAdminActor,
      'NVMSA-2627-001',
    );
    expect(card.member?.id).toBe('NVMSA-2627-001');
    expect(card.totals.rawTotalX100).toBe(-600);
  });

  it('resolves reversals bidirectionally and verifies score history integrity', async () => {
    const { repo, submission, approval, audit } = setup();

    const ev = await submission.submitEventBatch(
      {
        title: 'Integrity Event',
        orgUnitId: 'SCOME',
        eventDate: '2026-12-20',
        category: 'Meetings',
        level: 'LOCAL',
        hasPhysicalPair: false,
        proofUrl: 'https://drive.google.com/integrity',
        entries: [{ memberId: 'NVMSA-2627-001', ruleId: 'r-mtg-att', modifier: 'NONE' }],
      },
      lomeActor,
    );
    if ('replayed' in ev) throw new Error('Unexpected replay');
    await approval.approveEventBatch(ev.id, { expectedVersion: 1, overrides: [] }, secGenActor);

    const auditBefore = await audit.searchAuditEvents({ memberId: 'NVMSA-2627-001' }, secGenActor);
    const origLedgerId = auditBefore.events[0]!.ledgerIds[0]!;
    const rev = await approval.reverseLedgerEntry(
      origLedgerId,
      { reversalReason: 'Entered by mistake' },
      secGenActor,
    );

    // Bidirectional lookup
    const fromOriginal = await audit.getLedgerEntryWithReversal(origLedgerId, secGenActor);
    expect(fromOriginal.reversal?.id).toBe(rev.reversalId);
    const fromReversal = await audit.getLedgerEntryWithReversal(rev.reversalId, secGenActor);
    expect(fromReversal.reversal?.id).toBe(origLedgerId);

    // Clean integrity report
    const clean = await audit.verifyMemberScoreIntegrity(
      'NVMSA-2627-001',
      DEFAULT_SCORING_PERIOD,
      secGenActor,
    );
    expect(clean.isHealthy).toBe(true);
    expect(clean.summaryDriftX100).toBe(0);
    expect(clean.auditDriftX100).toBe(0);
    expect(clean.unloggedApprovedLedgerIds).toHaveLength(0);

    // Inject unlogged approved ledger row + corrupt summary
    repo.ledgerMap.set('orphan-ledger-1', {
      id: 'orphan-ledger-1',
      eventId: null,
      memberId: 'NVMSA-2627-001',
      ruleId: 'r-mtg-att',
      scoringPeriod: DEFAULT_SCORING_PERIOD,
      pillar: 'MANAGERIAL',
      entryType: 'DIRECT',
      modifier: 'NONE',
      computedPointsX100: 600,
      status: 'APPROVED',
      isPrivate: false,
      proofUrl: null,
      notes: 'Orphan',
      reversedEntryId: null,
      streakMilestoneKey: null,
      submittedById: 'u-sg',
      reviewedById: 'u-sg',
      reviewedAt: '2026-12-24T12:00:00.000Z',
      createdAt: '2026-12-24T12:00:00.000Z',
    });
    const sKey = `NVMSA-2627-001::${DEFAULT_SCORING_PERIOD}`;
    repo.summariesMap.set(sKey, { ...repo.summariesMap.get(sKey)!, rawTotalX100: 1234 });

    const broken = await audit.verifyMemberScoreIntegrity(
      'NVMSA-2627-001',
      DEFAULT_SCORING_PERIOD,
      secGenActor,
    );
    expect(broken.isHealthy).toBe(false);
    expect(broken.unloggedApprovedLedgerIds).toContain('orphan-ledger-1');
    expect(broken.summaryDriftX100).toBe(1234 - 600);
    expect(broken.auditDriftX100).toBe(-600);
  });

  it('returns public-safe profile for eligible members and excludes private, pending, rejected, email, proofUrl, and notes', async () => {
    const { repo, submission, approval, discipline, query } = setup();

    // 1. Approved public event entry with proofUrl & notes
    const approvedEv = await submission.submitEventBatch(
      {
        title: 'Public Workshop',
        orgUnitId: 'SCOME',
        eventDate: '2026-12-20',
        category: 'Meetings',
        level: 'LOCAL',
        hasPhysicalPair: false,
        proofUrl: 'https://drive.google.com/secret-proof',
        entries: [
          {
            memberId: 'NVMSA-2627-001',
            ruleId: 'r-mtg-att',
            modifier: 'NONE',
            notes: 'Internal seating note',
          },
        ],
      },
      lomeActor,
    );
    if ('replayed' in approvedEv) throw new Error('Unexpected replay');
    await approval.approveEventBatch(approvedEv.id, { expectedVersion: 1, overrides: [] }, secGenActor);

    // 2. Rejected event entry
    const rejectedEv = await submission.submitEventBatch(
      {
        title: 'Rejected Workshop',
        orgUnitId: 'SCOME',
        eventDate: '2026-12-21',
        category: 'Meetings',
        level: 'LOCAL',
        hasPhysicalPair: false,
        proofUrl: 'https://drive.google.com/rejected-proof',
        entries: [{ memberId: 'NVMSA-2627-001', ruleId: 'r-mtg-att', modifier: 'NONE' }],
      },
      lomeActor,
    );
    if ('replayed' in rejectedEv) throw new Error('Unexpected replay');
    await approval.rejectEventBatch(
      rejectedEv.id,
      { expectedVersion: 1, rejectionReason: 'Duplicate entry' },
      secGenActor,
    );

    // 3. Pending external claim
    await submission.submitExternalClaim(
      {
        ruleId: 'r-camp-onl',
        modifier: 'NONE',
        proofUrl: 'https://drive.google.com/pending-proof',
        notes: 'Pending claim note',
      },
      saraMemberActor,
    );

    // 4. Private Pillar 4 discipline entry
    await discipline.logDirectPrivateEntry(
      {
        memberId: 'NVMSA-2627-001',
        ruleId: 'r-p4-late',
        modifier: 'NONE',
        notes: 'Confidential discipline note',
        proofUrl: 'https://drive.google.com/disc-proof',
      },
      secGenActor,
    );

    // Add an inactive eligible member to verify inactive rejection
    repo.membersMap.set('NVMSA-2627-INACTIVE', {
      id: 'NVMSA-2627-INACTIVE',
      fullName: 'Inactive Member',
      normalizedName: 'inactive member',
      searchAliasesJson: '[]',
      email: 'inactive@nvmsa.org',
      orgUnitId: 'SCOME',
      membershipStatus: 'ACTIVE',
      roleTier: 'member',
      scoringEligible: true,
      isActive: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    const profile = await query.getPublicMemberProfile(
      'NVMSA-2627-001',
      DEFAULT_SCORING_PERIOD,
      lomeActor,
    );

    expect(profile.member).toEqual({
      id: 'NVMSA-2627-001',
      fullName: 'Sara Ahmed',
      orgUnitId: 'SCOME',
      membershipStatus: 'ACTIVE',
      scoringEligible: true,
    });
    expect('email' in profile.member).toBe(false);
    expect('discPointsX100' in profile.totals).toBe(false);
    expect('behavPointsX100' in profile.totals).toBe(false);
    expect('rawTotalX100' in profile.totals).toBe(false);
    expect('weightedTotalX100' in profile.totals).toBe(false);
    expect(profile.totals.mgrPointsX100).toBe(600);
    expect(profile.totals.publicTotalX100).toBe(600);
    expect(profile.activeTotalX100).toBe(0);
    expect(profile.rank).toBe(2);
    expect(profile.eligibleCount).toBe(2);

    expect(profile.history).toHaveLength(1);
    const entry = profile.history[0]!;
    expect(entry.eventTitle).toBe('Public Workshop');
    expect(entry.computedPointsX100).toBe(600);
    expect('proofUrl' in entry).toBe(false);
    expect('notes' in entry).toBe(false);
    expect('isPrivate' in entry).toBe(false);
    expect('status' in entry).toBe(false);

    // Unauthenticated caller receives the same allowlisted public profile
    const anonProfile = await query.getPublicMemberProfile(
      'NVMSA-2627-001',
      DEFAULT_SCORING_PERIOD,
      null,
    );
    expect(anonProfile).toEqual(profile);
    expect('email' in anonProfile.member).toBe(false);
    expect('discPointsX100' in anonProfile.totals).toBe(false);
    expect('behavPointsX100' in anonProfile.totals).toBe(false);

    // Ineligible alumni, missing, and inactive rejected with NotFoundError even when unauthenticated
    await expect(
      query.getPublicMemberProfile('NVMSA-2627-003', DEFAULT_SCORING_PERIOD, null),
    ).rejects.toThrow(NotFoundError);
    await expect(
      query.getPublicMemberProfile('DOES-NOT-EXIST', DEFAULT_SCORING_PERIOD, null),
    ).rejects.toThrow(NotFoundError);
    await expect(
      query.getPublicMemberProfile('NVMSA-2627-INACTIVE', DEFAULT_SCORING_PERIOD, null),
    ).rejects.toThrow(NotFoundError);
  });

  it('revokes active sessions when a member email changes or isActive becomes false', async () => {
    const { repo, registry } = setup();

    // Non-identity update must NOT revoke sessions
    await registry.updateMember(
      'NVMSA-2627-001',
      { fullName: 'Sara A. Updated' },
      secGenActor,
    );
    expect(repo.revokedSessionEmails).toEqual([]);

    // Email change MUST revoke sessions for the previous email
    await registry.updateMember(
      'NVMSA-2627-001',
      { email: 'sara.new@nvmsa.org' },
      secGenActor,
    );
    expect(repo.revokedSessionEmails).toEqual(['sara@nvmsa.org']);

    // Deactivation MUST revoke sessions for the member email
    await registry.updateMember(
      'NVMSA-2627-002',
      { isActive: false },
      secGenActor,
    );
    expect(repo.revokedSessionEmails).toEqual(['sara@nvmsa.org', 'ali@nvmsa.org']);
  });

  it('blocks non-super_admin email reassignment or deactivation on higher/equal rank or higher-capability members', async () => {
    const { repo, registry } = setup();

    // Add a coordinator member and a member holding canApproveScores
    repo.membersMap.set('NVMSA-2627-COORD', {
      id: 'NVMSA-2627-COORD',
      fullName: 'Coord Member',
      normalizedName: 'coord member',
      searchAliasesJson: '[]',
      email: 'coord@nvmsa.org',
      orgUnitId: 'SCOME',
      membershipStatus: 'ACTIVE',
      roleTier: 'coordinator',
      scoringEligible: true,
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    repo.membersMap.set('NVMSA-2627-APPROVER', {
      id: 'NVMSA-2627-APPROVER',
      fullName: 'Delegated Approver',
      normalizedName: 'delegated approver',
      searchAliasesJson: '[]',
      email: 'approver@nvmsa.org',
      orgUnitId: 'SCOME',
      membershipStatus: 'ACTIVE',
      roleTier: 'member',
      scoringEligible: true,
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    repo.memberSecurityContexts.set('NVMSA-2627-APPROVER', {
      activeSeatTier: null,
      effectiveCapabilities: {
        ...getCapabilitiesForTier('member'),
        canApproveScores: true,
      },
    });
    repo.memberSecurityContexts.set('NVMSA-2627-001', {
      activeSeatTier: 'eb_vp',
      effectiveCapabilities: getCapabilitiesForTier('eb_vp'),
    });

    const presRegistryActor: SeatSessionUser = {
      id: 'u-pres',
      name: 'President',
      email: 'pres@nvmsa.org',
      seatCode: 'PRES',
      seatTitle: 'President',
      tier: 'eb_president',
      allowedOrgUnits: ['EB'],
      defaultOrgUnitId: 'EB',
      capabilities: {
        ...getCapabilitiesForTier('eb_president'),
        canManageScoringRegistry: true,
      },
    };
    const memberRegistryActor: SeatSessionUser = {
      id: 'u-mem-reg',
      name: 'Member Registrar',
      email: 'reg@nvmsa.org',
      seatCode: 'NVMSA-2627-099',
      seatTitle: 'Member',
      tier: 'member',
      allowedOrgUnits: ['SCOME'],
      defaultOrgUnitId: 'SCOME',
      capabilities: {
        ...getCapabilitiesForTier('member'),
        canManageScoringRegistry: true,
      },
    };

    // Equal/higher roleTier blocked for non-super_admin
    await expect(
      registry.updateMember('NVMSA-2627-COORD', { email: 'hijack@evil.org' }, memberRegistryActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      registry.updateMember('NVMSA-2627-COORD', { isActive: false }, memberRegistryActor),
    ).rejects.toThrow(ForbiddenError);

    // Higher effective capability (canApproveScores) blocked even when roleTier is lower
    await expect(
      registry.updateMember('NVMSA-2627-APPROVER', { email: 'hijack@evil.org' }, presRegistryActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      registry.updateMember('NVMSA-2627-APPROVER', { isActive: false }, presRegistryActor),
    ).rejects.toThrow(ForbiddenError);

    // Active linked seat outranking actor (eb_vp > eb_secgen) blocked
    await expect(
      registry.updateMember('NVMSA-2627-001', { email: 'hijack@evil.org' }, secGenActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      registry.updateMember('NVMSA-2627-001', { isActive: false }, secGenActor),
    ).rejects.toThrow(ForbiddenError);

    // importMembers blocks entire import when any row tries to overwrite a privileged member
    const blockedImport = await registry.importMembers(
      {
        dryRun: false,
        members: [
          {
            id: 'NVMSA-2627-002',
            fullName: 'Ali Hassan',
            email: 'ali.new@nvmsa.org',
            orgUnitId: 'SCOME',
            membershipStatus: 'ACTIVE',
          },
          {
            id: 'NVMSA-2627-APPROVER',
            fullName: 'Delegated Approver',
            email: 'hijack@evil.org',
            orgUnitId: 'SCOME',
            membershipStatus: 'ACTIVE',
          },
        ],
      },
      presRegistryActor,
    );
    expect(blockedImport.errors).toHaveLength(1);
    expect(blockedImport.errors[0]?.memberId).toBe('NVMSA-2627-APPROVER');
    expect(repo.membersMap.get('NVMSA-2627-002')?.email).toBe('ali@nvmsa.org');
    expect(repo.membersMap.get('NVMSA-2627-APPROVER')?.email).toBe('approver@nvmsa.org');
    expect(repo.revokedSessionEmails).toEqual([]);

    // Legitimate importMembers email change + deactivation on lower-ranked members revokes sessions
    repo.memberSecurityContexts.delete('NVMSA-2627-001');
    const okImport = await registry.importMembers(
      {
        dryRun: false,
        members: [
          {
            id: 'NVMSA-2627-001',
            fullName: 'Sara Ahmed',
            email: 'sara.updated@nvmsa.org',
            orgUnitId: 'SCOME',
            membershipStatus: 'ACTIVE',
          },
          {
            id: 'NVMSA-2627-002',
            fullName: 'Ali Hassan',
            email: 'ali@nvmsa.org',
            orgUnitId: 'SCOME',
            membershipStatus: 'ACTIVE',
            isActive: false,
          },
        ],
      },
      secGenActor,
    );
    expect(okImport.errors).toEqual([]);
    expect(okImport.toUpdate).toBe(2);
    expect(repo.revokedSessionEmails).toEqual(['sara@nvmsa.org', 'ali@nvmsa.org']);
  });

  it('redacts private pillar totals when an approver lacks canLogPrivateScores', async () => {
    const { discipline, query } = setup();
    await discipline.logDirectPrivateEntry(
      {
        memberId: 'NVMSA-2627-001',
        ruleId: 'r-p4-late',
        modifier: 'NONE',
        notes: 'Private discipline deduction',
      },
      secGenActor,
    );

    const approverOnly: SeatSessionUser = {
      id: 'u-approver-only',
      name: 'Delegated Approver',
      email: 'approver.only@nvmsa.org',
      seatCode: 'VP',
      seatTitle: 'Vice President',
      tier: 'eb_vp',
      allowedOrgUnits: ['EB'],
      defaultOrgUnitId: 'EB',
      capabilities: {
        ...getCapabilitiesForTier('eb_vp'),
        canApproveScores: true,
        canLogPrivateScores: false,
      },
    };

    const redactedCard = await query.getMemberScorecard(undefined, approverOnly, 'NVMSA-2627-001');
    expect(redactedCard.history).toEqual([]);
    expect(redactedCard.totals.discPointsX100).toBe(0);
    expect(redactedCard.totals.behavPointsX100).toBe(0);
    expect(redactedCard.totals.rawTotalX100).toBe(redactedCard.totals.publicTotalX100);
    expect(redactedCard.totals.weightedTotalX100).toBe(redactedCard.totals.publicTotalX100);
    expect(redactedCard.activeTotalX100).toBe(redactedCard.totals.publicTotalX100);

    // SecGen (with canLogPrivateScores) and the member themselves still see private totals
    const secGenCard = await query.getMemberScorecard(undefined, secGenActor, 'NVMSA-2627-001');
    expect(secGenCard.totals.discPointsX100).toBe(-600);
    const ownCard = await query.getMemberScorecard(undefined, saraMemberActor);
    expect(ownCard.totals.discPointsX100).toBe(-600);
  });

  it('allows approvers without canSubmitScoringBatch to call searchMembers', async () => {
    const { query } = setup();
    const approverOnly: SeatSessionUser = {
      id: 'u-approver-search',
      name: 'Approver Only',
      email: 'approver.search@nvmsa.org',
      seatCode: 'TREAS',
      seatTitle: 'Treasurer',
      tier: 'eb_treasurer',
      allowedOrgUnits: ['EB'],
      defaultOrgUnitId: 'EB',
      capabilities: {
        ...getCapabilitiesForTier('eb_treasurer'),
        canSubmitScoringBatch: false,
        canManageScoringRegistry: false,
        canApproveScores: true,
        canLogPrivateScores: false,
      },
    };

    const matches = await query.searchMembers({ q: 'Sara', limit: 10 }, approverOnly);
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0]?.id).toBe('NVMSA-2627-001');
  });
});
