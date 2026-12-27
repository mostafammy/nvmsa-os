import { describe, expect, it } from 'vitest';
import {
  CANONICAL_ORG_UNITS,
  DEFAULT_SCORING_PERIOD,
  getCapabilitiesForTier,
} from '@shared/constants';
import type { OrgUnit, SeatSessionUser } from '@shared/types';
import {
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
} from '../../../core/errors/domain-errors';
import { InMemoryScoringRepository } from '../repositories/in-memory-scoring.repository';
import { defaultScoringPolicy } from '../scoring.policy';
import type { ScoringMemberRow, ScoringRuleRow } from '../scoring.table';
import { ScoringExportService } from './scoring-export.service';

const SEED_UNITS: OrgUnit[] = CANONICAL_ORG_UNITS.slice(0, 2).map((u) => ({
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
    id: 'r-rep',
    ruleCode: 'P1_REP_LOCAL',
    pillar: 'REPRESENTATION',
    category: 'Representation',
    level: 'LOCAL',
    roleName: 'Delegate',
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
    id: 'r-disc',
    ruleCode: 'P4_DISC_LATE',
    pillar: 'DISCIPLINE',
    category: 'Discipline',
    level: 'LOCAL',
    roleName: 'Late',
    levelMultiplierX100: 100,
    roleMultiplierX100: 100,
    baseUnitPointsX100: -200,
    isFlatPoints: true,
    flatPointsX100: -200,
    isPrivateDefault: true,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const MEMBERS: ScoringMemberRow[] = [
  {
    id: 'NVMSA-2627-001',
    fullName: 'أحمد علي',
    normalizedName: 'ahmed ali',
    searchAliasesJson: '["Ahmed Ali"]',
    email: 'ahmed@nvmsa.us',
    orgUnitId: SEED_UNITS[0]!.id,
    membershipStatus: 'ACTIVE',
    roleTier: 'member',
    scoringEligible: true,
    isActive: true,
    createdAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-09-01T00:00:00.000Z',
  },
  {
    id: 'NVMSA-2627-002',
    fullName: 'Sara Hassan',
    normalizedName: 'sara hassan',
    searchAliasesJson: '[]',
    email: 'sara@nvmsa.us',
    orgUnitId: SEED_UNITS[1]!.id,
    membershipStatus: 'ACTIVE',
    roleTier: 'member',
    scoringEligible: true,
    isActive: true,
    createdAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-09-01T00:00:00.000Z',
  },
  {
    id: 'NVMSA-2627-003',
    fullName: 'Alumni Member',
    normalizedName: 'alumni member',
    searchAliasesJson: '[]',
    email: 'alumni@nvmsa.us',
    orgUnitId: SEED_UNITS[0]!.id,
    membershipStatus: 'ALUMNI',
    roleTier: 'member',
    scoringEligible: false,
    isActive: false,
    createdAt: '2025-09-01T00:00:00.000Z',
    updatedAt: '2026-09-01T00:00:00.000Z',
  },
];

const presidentActor: SeatSessionUser = {
  id: 'u-pres',
  email: 'president@nvmsa.us',
  name: 'President',
  seatCode: 'PRESIDENT',
  seatTitle: 'President',
  tier: 'eb_president',
  defaultOrgUnitId: 'EB',
  allowedOrgUnits: [],
  capabilities: getCapabilitiesForTier('eb_president'),
  memberId: null,
};

const secGenActor: SeatSessionUser = {
  id: 'u-secgen',
  email: 'secgen@nvmsa.us',
  name: 'Secretary General',
  seatCode: 'SecGen',
  seatTitle: 'Secretary General',
  tier: 'eb_secgen',
  defaultOrgUnitId: 'EB',
  allowedOrgUnits: [],
  capabilities: {
    ...getCapabilitiesForTier('eb_secgen'),
    canApproveScores: true,
    canLogPrivateScores: true,
    canManageScoringRegistry: true,
  },
  memberId: null,
};

function setup() {
  const repo = new InMemoryScoringRepository({
    orgUnits: SEED_UNITS,
    rules: SEED_RULES,
    members: MEMBERS,
  });

  // Seed summaries for 2026-2027 (active) and 2025-2026 (prior)
  repo.summariesMap.set(`NVMSA-2627-001::${DEFAULT_SCORING_PERIOD}`, {
    memberId: 'NVMSA-2627-001',
    scoringPeriod: DEFAULT_SCORING_PERIOD,
    repPointsX100: 1200,
    mgrPointsX100: 0,
    corePointsX100: 0,
    discPointsX100: -200,
    behavPointsX100: 300,
    rawTotalX100: 1300,
    weightedTotalX100: 1400,
    publicTotalX100: 1200,
    approvedEntryCount: 3,
    updatedAt: '2026-10-01T00:00:00.000Z',
  });
  repo.summariesMap.set('NVMSA-2627-001::2025-2026', {
    memberId: 'NVMSA-2627-001',
    scoringPeriod: '2025-2026',
    repPointsX100: 600,
    mgrPointsX100: 0,
    corePointsX100: 0,
    discPointsX100: 0,
    behavPointsX100: 0,
    rawTotalX100: 600,
    weightedTotalX100: 600,
    publicTotalX100: 600,
    approvedEntryCount: 1,
    updatedAt: '2026-06-01T00:00:00.000Z',
  });

  const service = new ScoringExportService(
    repo,
    repo,
    repo,
    defaultScoringPolicy,
    () => new Date('2026-12-27T06:00:00.000Z'),
  );
  return { repo, service };
}

describe('ScoringExportService', () => {
  it('rejects unauthenticated callers', async () => {
    const { service } = setup();
    await expect(service.listAvailablePeriods(null)).rejects.toThrow(UnauthorizedError);
    await expect(service.exportData({ scope: 'standard', format: 'json' }, null)).rejects.toThrow(
      UnauthorizedError,
    );
  });

  it('lists active period first merged with historical periods', async () => {
    const { service } = setup();
    const res = await service.listAvailablePeriods(presidentActor);
    expect(res.activePeriod).toBe(DEFAULT_SCORING_PERIOD);
    expect(res.periods).toEqual([DEFAULT_SCORING_PERIOD, '2025-2026']);
  });

  it('allows President standard exports with ZERO private P4/P5 leakage and writes audit log', async () => {
    const { service, repo } = setup();
    const artifact = await service.exportData(
      { scope: 'standard', format: 'json', orgUnitId: SEED_UNITS[0]!.id },
      presidentActor,
      'req-1',
    );
    expect(artifact.filename).toBe(
      `nvmsa-leaderboard-${DEFAULT_SCORING_PERIOD}-${SEED_UNITS[0]!.id}.json`,
    );
    const parsed = JSON.parse(artifact.body as string);
    expect(parsed.leaderboard).toHaveLength(1);
    expect(parsed.leaderboard[0].memberId).toBe('NVMSA-2627-001');
    expect(parsed.leaderboard[0].discPointsX100).toBeUndefined();
    expect(parsed.leaderboard[0].behavPointsX100).toBeUndefined();
    expect(parsed.leaderboard[0].rawTotalX100).toBeUndefined();
    expect(parsed.leaderboard[0].weightedTotalX100).toBeUndefined();
    expect(parsed.members).toHaveLength(2); // filtered to SEED_UNITS[0] (active + alumni)

    expect(repo.auditLogs).toHaveLength(1);
    expect(repo.auditLogs[0]).toMatchObject({
      action: 'EXPORT_SCORING_DATA',
      actorSeat: 'PRESIDENT',
      requestId: 'req-1',
    });
  });

  it('forbids President from full migration exports and legacy type=ledger', async () => {
    const { service } = setup();
    await expect(
      service.exportData({ scope: 'full', format: 'xlsx' }, presidentActor),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.exportData({ type: 'ledger' }, presidentActor),
    ).rejects.toThrow(ForbiddenError);
  });

  it('rejects period=ALL on standard scope', async () => {
    const { service } = setup();
    await expect(
      service.exportData({ scope: 'standard', format: 'json', period: 'ALL' }, secGenActor),
    ).rejects.toThrow(ValidationError);
  });

  it('allows SecGen full migration export across ALL periods including private pillars and inactive members', async () => {
    const { service, repo } = setup();
    const artifact = await service.exportData(
      { scope: 'full', format: 'json', period: 'ALL' },
      secGenActor,
      'req-full',
    );
    expect(artifact.filename).toBe('nvmsa-scoring-migration-ALL.json');
    const parsed = JSON.parse(artifact.body as string);
    expect(parsed.members).toHaveLength(3);
    expect(parsed.rules).toHaveLength(2);
    expect(parsed.orgUnits).toHaveLength(2);
    // 3 members × 2 periods = 6 leaderboard rows
    expect(parsed.leaderboard).toHaveLength(6);
    const ahmedCurrent = parsed.leaderboard.find(
      (r: { memberId: string; period: string }) =>
        r.memberId === 'NVMSA-2627-001' && r.period === DEFAULT_SCORING_PERIOD,
    );
    expect(ahmedCurrent).toMatchObject({
      rank: 1,
      discPointsX100: -200,
      behavPointsX100: 300,
      rawTotalX100: 1300,
      weightedTotalX100: 1400,
    });
    const alumniRow = parsed.leaderboard.find(
      (r: { memberId: string; period: string }) =>
        r.memberId === 'NVMSA-2627-003' && r.period === DEFAULT_SCORING_PERIOD,
    );
    expect(alumniRow.rank).toBeNull();
    expect(repo.auditLogs).toHaveLength(1);
    expect(repo.auditLogs[0]?.action).toBe('EXPORT_SCORING_DATA');
  });
});
