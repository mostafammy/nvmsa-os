import { describe, expect, it } from 'vitest';
import { getCapabilitiesForTier } from '@shared/constants';
import { generateDeterministicAliases } from '@shared/domain/scoring';
import type { SeatSessionUser } from '@shared/types';
import { InMemoryScoringRepository } from '../../scoring/repositories/in-memory-scoring.repository';
import type { ScoringMemberRow, ScoringRuleRow } from '../../scoring/scoring.table';
import {
  canViewMemberEmails,
  MemberContextSearchProvider,
} from './member-context.provider';
import { ScoringRuleContextSearchProvider } from './rule-context.provider';
import { OrgUnitContextSearchProvider } from './unit-context.provider';

function makeActor(overrides: Partial<SeatSessionUser> = {}): SeatSessionUser {
  const tier = overrides.tier ?? 'eb_secgen';
  return {
    id: overrides.id ?? 'user-secgen',
    email: overrides.email ?? 'secgen@nvmsa.org',
    name: overrides.name ?? 'Secretary General',
    seatCode: overrides.seatCode ?? 'SecGen',
    tier,
    defaultOrgUnitId: overrides.defaultOrgUnitId ?? 'EB',
    allowedOrgUnits: overrides.allowedOrgUnits ?? ['EB'],
    seatTitle: overrides.seatTitle ?? 'Secretary General',
    capabilities: overrides.capabilities ?? getCapabilitiesForTier(tier),
  };
}

const SECGEN_ACTOR = makeActor({
  id: 'user-secgen',
  seatCode: 'SecGen',
  tier: 'eb_secgen',
  capabilities: {
    ...getCapabilitiesForTier('eb_secgen'),
    canApproveScores: true,
    canLogPrivateScores: true,
    canManageScoringRegistry: true,
  },
});

const REGULAR_MEMBER_ACTOR = makeActor({
  id: 'user-member',
  email: 'regular@nvmsa.org',
  name: 'Regular Member',
  seatCode: 'MEMBER',
  tier: 'member',
  defaultOrgUnitId: 'SCOPH',
  allowedOrgUnits: ['SCOPH'],
  seatTitle: 'Member',
  capabilities: getCapabilitiesForTier('member'),
});

const OFFICER_ACTOR = makeActor({
  id: 'user-officer',
  email: 'officer@nvmsa.org',
  name: 'Committee Officer',
  seatCode: 'LOME',
  tier: 'officer_sc',
  defaultOrgUnitId: 'SCOME',
  allowedOrgUnits: ['SCOME'],
  seatTitle: 'Local Officer',
  capabilities: getCapabilitiesForTier('officer_sc'),
});

function makeMemberRow(
  overrides: Partial<ScoringMemberRow> & { id: string; fullName: string; email: string },
): ScoringMemberRow {
  return {
    orgUnitId: 'SCOME',
    roleTier: 'member',
    membershipStatus: 'ACTIVE',
    scoringEligible: true,
    isActive: true,
    normalizedName: overrides.fullName.toLowerCase(),
    searchAliasesJson: JSON.stringify(generateDeterministicAliases(overrides.fullName)),
    createdAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeRuleRow(
  overrides: Partial<ScoringRuleRow> & { id: string; ruleCode: string; roleName: string },
): ScoringRuleRow {
  return {
    pillar: 'CORE_WORK',
    category: 'Workshops',
    level: 'LOCAL',
    levelMultiplierX100: 100,
    roleMultiplierX100: 250,
    baseUnitPointsX100: 600,
    isFlatPoints: false,
    flatPointsX100: null,
    isPrivateDefault: false,
    isActive: true,
    createdAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
  };
}

const TEST_MEMBERS: ScoringMemberRow[] = [
  makeMemberRow({
    id: 'NVMSA-2627-019',
    fullName: 'Ahmed Ali',
    email: 'ahmed.ali@gmail.com',
    orgUnitId: 'SCOME',
    searchAliasesJson: JSON.stringify(generateDeterministicAliases('Ahmed Ali', ['أحمد علي', 'حمادة'])),
  }),
  makeMemberRow({
    id: 'NVMSA-2627-025',
    fullName: 'Zeinab Mahmoud',
    email: 'zeinab.m@nvmsa.org',
    orgUnitId: 'SCOPH',
  }),
  makeMemberRow({
    id: 'NVMSA-2627-031',
    fullName: 'Mona Hassan',
    email: 'secret.person@gmail.com',
    orgUnitId: 'SCORA',
  }),
  makeMemberRow({
    id: 'NVMSA-2627-099',
    fullName: 'Inactive Member',
    email: 'inactive@gmail.com',
    orgUnitId: 'EB',
    isActive: false,
  }),
];

const TEST_RULES: ScoringRuleRow[] = [
  makeRuleRow({
    id: 'rule-oc',
    ruleCode: 'CORE_OC_LOCAL',
    pillar: 'CORE_WORK',
    category: 'Organizing Committee',
    level: 'LOCAL',
    roleName: 'Local OC Member',
    isFlatPoints: true,
    flatPointsX100: 1500,
  }),
  makeRuleRow({
    id: 'rule-penalty',
    ruleCode: 'DISC_ABSENCE',
    pillar: 'DISCIPLINE',
    category: 'Attendance Penalty',
    level: 'LOCAL',
    roleName: 'Unexcused Absence',
    isFlatPoints: true,
    flatPointsX100: -500,
    isPrivateDefault: true,
  }),
  makeRuleRow({
    id: 'rule-inactive',
    ruleCode: 'OLD_ARCHIVED',
    pillar: 'MANAGERIAL',
    category: 'Legacy',
    level: 'NATIONAL',
    roleName: 'Archived Rule',
    isFlatPoints: true,
    flatPointsX100: 1000,
    isActive: false,
  }),
];

describe('canViewMemberEmails', () => {
  it('allows SecGen, officers with batch submit, and registry managers', () => {
    expect(canViewMemberEmails(SECGEN_ACTOR)).toBe(true);
    expect(canViewMemberEmails(OFFICER_ACTOR)).toBe(true);
    expect(
      canViewMemberEmails(
        makeActor({
          seatCode: 'SecGen',
          tier: 'eb_secgen',
          capabilities: {
            ...getCapabilitiesForTier('member'),
            canApproveScores: true,
          },
        }),
      ),
    ).toBe(true);
    expect(
      canViewMemberEmails(
        makeActor({
          seatCode: 'MEMBER',
          tier: 'member',
          capabilities: {
            ...getCapabilitiesForTier('member'),
            canManageScoringRegistry: true,
          },
        }),
      ),
    ).toBe(true);
  });

  it('denies regular member without scoring authority', () => {
    expect(canViewMemberEmails(REGULAR_MEMBER_ACTOR)).toBe(false);
    expect(
      canViewMemberEmails(
        makeActor({
          seatCode: 'VP',
          tier: 'eb_secgen',
          capabilities: {
            ...getCapabilitiesForTier('member'),
            canApproveScores: true,
          },
        }),
      ),
    ).toBe(true);
  });
});

describe('MemberContextSearchProvider', () => {
  const createProvider = () => {
    const repo = new InMemoryScoringRepository({
      members: TEST_MEMBERS,
      rules: TEST_RULES,
    });
    return new MemberContextSearchProvider(repo);
  };

  it('returns active members sorted by fullName with email in subtitle for SecGen on empty query', async () => {
    const provider = createProvider();
    expect(provider.kind).toBe('member');
    expect(provider.canSearch(SECGEN_ACTOR)).toBe(true);

    const hits = await provider.search('', SECGEN_ACTOR, 2);
    expect(hits).toHaveLength(2);
    expect(hits.map((h) => h.item.label)).toEqual(['Ahmed Ali', 'Mona Hassan']);
    expect(hits[0]!.item.subtitle).toContain('ahmed.ali@gmail.com');
    expect(hits[1]!.item.subtitle).toContain('secret.person@gmail.com');
    expect(hits.every((h) => h.item.id !== 'NVMSA-2627-099')).toBe(true);
  });

  it('matches exact ID with score 1.0 and prefix ID with score 0.97', async () => {
    const provider = createProvider();

    const exact = await provider.search('NVMSA-2627-019', SECGEN_ACTOR, 5);
    expect(exact[0]?.item.id).toBe('NVMSA-2627-019');
    expect(exact[0]?.score).toBe(1.0);
    expect(exact[0]?.matchedField).toBe('id');

    const prefix = await provider.search('NVMSA-2627', SECGEN_ACTOR, 5);
    expect(prefix.length).toBeGreaterThanOrEqual(3);
    expect(prefix.every((h) => h.score === 0.97 && h.matchedField === 'id')).toBe(true);
  });

  it('matches email prefix and substring for authorized actor', async () => {
    const provider = createProvider();

    const prefixHits = await provider.search('ahmed.ali@', SECGEN_ACTOR, 5);
    expect(prefixHits[0]?.item.id).toBe('NVMSA-2627-019');
    expect(prefixHits[0]?.matchedField).toBe('email');
    expect(prefixHits[0]?.item.subtitle).toContain('ahmed.ali@gmail.com');

    const subHits = await provider.search('gmail.com', SECGEN_ACTOR, 5);
    expect(subHits.map((h) => h.item.id)).toEqual(
      expect.arrayContaining(['NVMSA-2627-019', 'NVMSA-2627-031']),
    );
    expect(subHits.every((h) => h.matchedField === 'email')).toBe(true);
  });

  it('matches Arabic first name against bilingual name or alias', async () => {
    const provider = createProvider();

    const hits = await provider.search('أحمد', SECGEN_ACTOR, 5);
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0]?.item.id).toBe('NVMSA-2627-019');
    expect(['name', 'alias']).toContain(hits[0]?.matchedField);
  });

  it('matches slight English typo via deterministic matcher fallback', async () => {
    const provider = createProvider();

    const hits = await provider.search('ahmad', SECGEN_ACTOR, 5);
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0]?.item.id).toBe('NVMSA-2627-019');
    expect(['name', 'alias']).toContain(hits[0]?.matchedField);
  });

  it('blocks email-based matching and omits emails for regular member', async () => {
    const provider = createProvider();
    expect(provider.canSearch(REGULAR_MEMBER_ACTOR)).toBe(true);

    const bySecretEmail = await provider.search(
      'secret.person@gmail.com',
      REGULAR_MEMBER_ACTOR,
      5,
    );
    expect(bySecretEmail).toEqual([]);

    const byKnownNameEmail = await provider.search(
      'ahmed.ali@gmail.com',
      REGULAR_MEMBER_ACTOR,
      5,
    );
    expect(byKnownNameEmail).toEqual([]);

    const byName = await provider.search('Mona Hassan', REGULAR_MEMBER_ACTOR, 5);
    expect(byName).toHaveLength(1);
    expect(byName[0]?.item.subtitle).toBe('NVMSA-2627-031 · ACTIVE');
    expect(JSON.stringify(byName[0])).not.toContain('@');
  });

  it('returns empty results for diacritic or tatweel-only queries that normalize to empty string', async () => {
    const provider = createProvider();

    expect(await provider.search('ـ', SECGEN_ACTOR, 10)).toEqual([]);
  });

  it('enriches member hits with rank and privacy-safe pointsX100 from readRepo', async () => {
    const repo = new InMemoryScoringRepository({
      members: TEST_MEMBERS,
      rules: TEST_RULES,
    });
    const mockReadRepo = {
      getLcPolicy: async () => ({
        id: 'default',
        officerBookingEnabled: true,
        pnsddFollowsOfficerFreeze: false,
        bookingFreezeNotice: null,
        maxAdvanceBookingDays: 14,
        relocationsEnabled: true,
        scoringAggregationMode: 'WEIGHTED_PILLAR' as const,
        activeScoringPeriod: '2026-27',
        scoringSubmissionsEnabled: true,
        updatedAt: '2026-09-01T00:00:00.000Z',
      }),
      listLeaderboard: async () => ({
        rows: [
          {
            member: {
              id: 'NVMSA-2627-019',
              fullName: 'Ahmed Ali',
              email: 'ahmed.ali@gmail.com',
              orgUnitId: 'SCOME',
              membershipStatus: 'ACTIVE' as const,
              scoringEligible: true,
              isActive: true,
            },
            summary: {
              publicTotalX100: 1500,
              rawTotalX100: 1200,
              weightedTotalX100: 950,
            },
          },
        ],
        total: 1,
      }),
    };
    const provider = new MemberContextSearchProvider(
      repo,
      mockReadRepo as unknown as ConstructorParameters<typeof MemberContextSearchProvider>[1],
    );

    const memberHits = await provider.search('Ahmed', REGULAR_MEMBER_ACTOR, 5);
    expect(memberHits[0]?.item.meta?.rank).toBe(1);
    expect(memberHits[0]?.item.meta?.pointsX100).toBe(1500);

    const secgenHits = await provider.search('Ahmed', SECGEN_ACTOR, 5);
    expect(secgenHits[0]?.item.meta?.rank).toBe(1);
    expect(secgenHits[0]?.item.meta?.pointsX100).toBe(950);
  });

  it('uses rawTotalX100 for authority when scoringAggregationMode is RAW_SUM', async () => {
    const repo = new InMemoryScoringRepository({
      members: TEST_MEMBERS,
      rules: TEST_RULES,
    });
    const mockReadRepo = {
      getLcPolicy: async () => ({
        scoringAggregationMode: 'RAW_SUM' as const,
        activeScoringPeriod: '2026-27',
      }),
      listLeaderboard: async () => ({
        rows: [
          {
            member: { id: 'NVMSA-2627-019' },
            summary: {
              publicTotalX100: 1500,
              rawTotalX100: 1100,
              weightedTotalX100: 900,
            },
          },
        ],
        total: 1,
      }),
    };
    const provider = new MemberContextSearchProvider(
      repo,
      mockReadRepo as unknown as ConstructorParameters<typeof MemberContextSearchProvider>[1],
    );

    const secgenHits = await provider.search('Ahmed', SECGEN_ACTOR, 5);
    expect(secgenHits[0]?.item.meta?.rank).toBe(1);
    expect(secgenHits[0]?.item.meta?.pointsX100).toBe(1100);
  });

  it('gracefully skips standing enrichment when readRepo rejects', async () => {
    const repo = new InMemoryScoringRepository({
      members: TEST_MEMBERS,
      rules: TEST_RULES,
    });
    const failingReadRepo = {
      getLcPolicy: async () => {
        throw new Error('D1 temporary failure');
      },
      listLeaderboard: async () => {
        throw new Error('D1 temporary failure');
      },
    };
    const provider = new MemberContextSearchProvider(
      repo,
      failingReadRepo as unknown as ConstructorParameters<typeof MemberContextSearchProvider>[1],
    );

    const hits = await provider.search('Ahmed', SECGEN_ACTOR, 5);
    expect(hits[0]?.item.id).toBe('NVMSA-2627-019');
    expect(hits[0]?.item.meta?.rank).toBeUndefined();
    expect(hits[0]?.item.meta?.pointsX100).toBeUndefined();
  });
});

describe('ScoringRuleContextSearchProvider', () => {
  const createProvider = () => {
    const repo = new InMemoryScoringRepository({
      members: TEST_MEMBERS,
      rules: TEST_RULES,
    });
    return new ScoringRuleContextSearchProvider(repo);
  };

  it('returns active rules with formatted points badge on empty query', async () => {
    const provider = createProvider();
    expect(provider.kind).toBe('rule');
    expect(provider.canSearch(REGULAR_MEMBER_ACTOR)).toBe(true);

    const hits = await provider.search('', REGULAR_MEMBER_ACTOR, 10);
    expect(hits).toHaveLength(2);
    expect(hits.every((h) => h.item.id !== 'rule-inactive')).toBe(true);

    const byCode = new Map(hits.map((h) => [h.item.meta?.ruleCode, h]));
    expect(byCode.get('CORE_OC_LOCAL')?.item.badge).toBe('+15');
    expect(byCode.get('DISC_ABSENCE')?.item.badge).toBe('-5');
  });

  it('searches across ruleCode, roleName, category, pillar, and level case-insensitively and excludes inactive rules', async () => {
    const provider = createProvider();

    expect((await provider.search('core_oc_local', REGULAR_MEMBER_ACTOR, 5))[0]?.item.id).toBe(
      'rule-oc',
    );
    expect((await provider.search('unexcused absence', REGULAR_MEMBER_ACTOR, 5))[0]?.item.id).toBe(
      'rule-penalty',
    );
    expect((await provider.search('organizing', REGULAR_MEMBER_ACTOR, 5))[0]?.item.id).toBe(
      'rule-oc',
    );
    expect((await provider.search('discipline', REGULAR_MEMBER_ACTOR, 5))[0]?.item.id).toBe(
      'rule-penalty',
    );
    expect((await provider.search('local', REGULAR_MEMBER_ACTOR, 5)).map((h) => h.item.id)).toEqual(
      expect.arrayContaining(['rule-oc', 'rule-penalty']),
    );
    expect(await provider.search('archived', REGULAR_MEMBER_ACTOR, 5)).toEqual([]);
  });
});

describe('OrgUnitContextSearchProvider', () => {
  const provider = new OrgUnitContextSearchProvider();

  it('matches canonical code, alias, full name, and branch', async () => {
    expect(provider.kind).toBe('unit');
    expect(provider.canSearch(REGULAR_MEMBER_ACTOR)).toBe(true);

    const byCode = await provider.search('SCOME', REGULAR_MEMBER_ACTOR, 5);
    expect(byCode[0]?.item.id).toBe('SCOME');

    const byAlias = await provider.search('RSDD', REGULAR_MEMBER_ACTOR, 5);
    expect(byAlias[0]?.item.id).toBe('RSD');
    expect(byAlias[0]?.matchedField).toBe('alias');

    const byName = await provider.search('Medical Education', REGULAR_MEMBER_ACTOR, 5);
    expect(byName[0]?.item.id).toBe('SCOME');
    expect(byName[0]?.matchedField).toBe('name');

    const byBranch = await provider.search('STANDING_COMMITTEE', REGULAR_MEMBER_ACTOR, 10);
    expect(byBranch.length).toBe(6);
    expect(byBranch.map((h) => h.item.id)).toEqual(
      expect.arrayContaining(['SCOPH', 'SCORP', 'SCOME', 'SCORA', 'SCOPE', 'SCORE']),
    );
  });
});
