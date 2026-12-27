import { describe, expect, it, vi } from 'vitest';
import { getCapabilitiesForTier } from '@shared/constants';
import { AssistantContextSearchResponseSchema } from '@shared/schemas/assistant.schema';
import type {
  AssistantContextKind,
  AssistantContextSearchHit,
  SeatSessionUser,
} from '@shared/types';
import { InMemoryScoringRepository } from '../../scoring/repositories/in-memory-scoring.repository';
import type { ScoringMemberRow, ScoringRuleRow } from '../../scoring/scoring.table';
import type { ContextSearchProvider } from './context-search.port';
import {
  ContextSearchService,
  createDefaultContextSearchService,
  mergeBalancedHits,
} from './context-search.service';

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

function makeHit(
  kind: AssistantContextKind,
  id: string,
  label: string,
  score: number,
): AssistantContextSearchHit {
  return {
    item: {
      kind,
      id,
      label,
    },
    score,
    matchedField: kind === 'rule' ? 'code' : kind === 'unit' ? 'unit' : 'name',
  };
}

const SECGEN_ACTOR = makeActor();

describe('mergeBalancedHits', () => {
  it('balances 12 high-scoring members with 3 rules and 3 units at limit 9 (3/3/3)', () => {
    const memberHits = Array.from({ length: 12 }, (_, idx) =>
      makeHit('member', `M-${idx + 1}`, `Member ${String(idx + 1).padStart(2, '0')}`, 0.99 - idx * 0.005),
    );
    const ruleHits = [
      makeHit('rule', 'R-1', 'Rule A', 0.8),
      makeHit('rule', 'R-2', 'Rule B', 0.78),
      makeHit('rule', 'R-3', 'Rule C', 0.76),
    ];
    const unitHits = [
      makeHit('unit', 'SCOPH', 'SCOPH', 0.82),
      makeHit('unit', 'SCOME', 'SCOME', 0.79),
      makeHit('unit', 'SCORA', 'SCORA', 0.75),
    ];

    const merged = mergeBalancedHits(
      {
        member: memberHits,
        rule: ruleHits,
        unit: unitHits,
      },
      9,
    );

    expect(merged).toHaveLength(9);
    expect(merged.filter((h) => h.item.kind === 'member')).toHaveLength(3);
    expect(merged.filter((h) => h.item.kind === 'rule')).toHaveLength(3);
    expect(merged.filter((h) => h.item.kind === 'unit')).toHaveLength(3);
  });

  it('backfills remaining slots by descending score and alphabetical label tie-breaker', () => {
    const merged = mergeBalancedHits(
      {
        member: [
          makeHit('member', 'M-1', 'Zara', 0.9),
          makeHit('member', 'M-2', 'Ali', 0.9),
          makeHit('member', 'M-3', 'Nour', 0.88),
          makeHit('member', 'M-4', 'Omar', 0.85),
          makeHit('member', 'M-5', 'Lina', 0.7),
        ],
        rule: [makeHit('rule', 'R-1', 'Rule One', 0.75)],
        unit: [makeHit('unit', 'SCOPH', 'SCOPH', 0.95)],
      },
      6,
    );

    expect(merged).toHaveLength(6);
    expect(merged.map((h) => h.item.id)).toEqual([
      'SCOPH',
      'M-2',
      'M-1',
      'M-3',
      'M-4',
      'R-1',
    ]);
  });

  it('represents all active kinds even when limit is smaller than 2 * activeKindCount', () => {
    const merged = mergeBalancedHits(
      {
        member: [makeHit('member', 'M-1', 'Member 1', 0.99), makeHit('member', 'M-2', 'Member 2', 0.95)],
        rule: [makeHit('rule', 'R-1', 'Rule 1', 0.8), makeHit('rule', 'R-2', 'Rule 2', 0.75)],
        unit: [makeHit('unit', 'SCOPH', 'SCOPH', 0.7), makeHit('unit', 'SCOME', 'SCOME', 0.65)],
      },
      4,
    );

    expect(merged).toHaveLength(4);
    expect(merged.filter((h) => h.item.kind === 'member')).toHaveLength(2);
    expect(merged.filter((h) => h.item.kind === 'rule')).toHaveLength(1);
    expect(merged.filter((h) => h.item.kind === 'unit')).toHaveLength(1);
  });

  it('returns empty array when limit <= 0 or no hits exist', () => {
    expect(mergeBalancedHits({ member: [makeHit('member', 'M-1', 'A', 1)] }, 0)).toEqual([]);
    expect(mergeBalancedHits({}, 10)).toEqual([]);
  });
});

describe('ContextSearchService', () => {
  it('fans out across all authorized providers in parallel when kinds is omitted', async () => {
    const started: AssistantContextKind[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const memberProvider: ContextSearchProvider = {
      kind: 'member',
      canSearch: () => true,
      search: vi.fn(async () => {
        started.push('member');
        await gate;
        return [makeHit('member', 'M-1', 'Nour', 0.95)];
      }),
    };
    const ruleProvider: ContextSearchProvider = {
      kind: 'rule',
      canSearch: () => true,
      search: vi.fn(async () => {
        started.push('rule');
        await gate;
        return [makeHit('rule', 'R-1', 'Workshop Lead', 0.9)];
      }),
    };
    const unitProvider: ContextSearchProvider = {
      kind: 'unit',
      canSearch: () => true,
      search: vi.fn(async () => {
        started.push('unit');
        await gate;
        return [makeHit('unit', 'SCOPH', 'SCOPH', 0.88)];
      }),
    };

    const service = new ContextSearchService([memberProvider, ruleProvider, unitProvider]);
    const searchPromise = service.search({ q: '  scoph ', limit: 12 }, SECGEN_ACTOR);

    await Promise.resolve();
    expect(started).toEqual(['member', 'rule', 'unit']);

    release();
    const response = await searchPromise;

    expect(response.query).toBe('scoph');
    expect(response.items).toHaveLength(3);
    expect(response.countsByKind).toEqual({ member: 1, rule: 1, unit: 1 });
    expect(AssistantContextSearchResponseSchema.safeParse(response).success).toBe(true);
  });

  it('filters strictly to requested kinds without invoking other providers', async () => {
    const memberSearch = vi.fn(async () => [makeHit('member', 'M-1', 'Ali', 0.95)]);
    const ruleSearch = vi.fn(async () => [makeHit('rule', 'R-1', 'Session Lead', 0.92)]);
    const unitSearch = vi.fn(async () => [makeHit('unit', 'SCOME', 'SCOME', 0.9)]);

    const service = new ContextSearchService([
      { kind: 'member', canSearch: () => true, search: memberSearch },
      { kind: 'rule', canSearch: () => true, search: ruleSearch },
      { kind: 'unit', canSearch: () => true, search: unitSearch },
    ]);

    const response = await service.search({ q: 'lead', kinds: ['rule'], limit: 10 }, SECGEN_ACTOR);

    expect(ruleSearch).toHaveBeenCalledWith('lead', SECGEN_ACTOR, 10);
    expect(memberSearch).not.toHaveBeenCalled();
    expect(unitSearch).not.toHaveBeenCalled();
    expect(response.items.map((h) => h.item.id)).toEqual(['R-1']);
    expect(response.countsByKind).toEqual({ member: 0, rule: 1, unit: 0 });
  });

  it('skips providers where canSearch(actor) returns false', async () => {
    const memberSearch = vi.fn(async () => [makeHit('member', 'M-1', 'Ali', 0.95)]);
    const ruleSearch = vi.fn(async () => [makeHit('rule', 'R-1', 'Session Lead', 0.92)]);

    const service = new ContextSearchService([
      { kind: 'member', canSearch: () => false, search: memberSearch },
      { kind: 'rule', canSearch: () => true, search: ruleSearch },
    ]);

    const response = await service.search({ q: 'a', limit: 8 }, SECGEN_ACTOR);

    expect(memberSearch).not.toHaveBeenCalled();
    expect(ruleSearch).toHaveBeenCalledTimes(1);
    expect(response.countsByKind).toEqual({ member: 0, rule: 1, unit: 0 });
  });

  it('guarantees balanced multi-kind representation and reports true total countsByKind at limit 9', async () => {
    const memberHits = Array.from({ length: 12 }, (_, idx) =>
      makeHit('member', `NVMSA-2627-${idx + 1}`, `Member ${idx + 1}`, 0.99 - idx * 0.005),
    );
    const ruleHits = Array.from({ length: 3 }, (_, idx) =>
      makeHit('rule', `R-${idx + 1}`, `Rule ${idx + 1}`, 0.85 - idx * 0.01),
    );
    const unitHits = Array.from({ length: 3 }, (_, idx) =>
      makeHit('unit', `U-${idx + 1}`, `Unit ${idx + 1}`, 0.8 - idx * 0.01),
    );

    const service = new ContextSearchService([
      { kind: 'member', canSearch: () => true, search: async () => memberHits },
      { kind: 'rule', canSearch: () => true, search: async () => ruleHits },
      { kind: 'unit', canSearch: () => true, search: async () => unitHits },
    ]);

    const response = await service.search({ q: 'sc', limit: 9 }, SECGEN_ACTOR);

    expect(response.items).toHaveLength(9);
    expect(response.countsByKind).toEqual({ member: 12, rule: 3, unit: 3 });
  });

  it('uses searchWithTotal when provided so countsByKind reflects full totals beyond limit', async () => {
    const memberSlice = Array.from({ length: 4 }, (_, idx) =>
      makeHit('member', `NVMSA-2627-${idx + 1}`, `Member ${idx + 1}`, 0.99 - idx * 0.01),
    );
    const ruleSlice = Array.from({ length: 2 }, (_, idx) =>
      makeHit('rule', `R-${idx + 1}`, `Rule ${idx + 1}`, 0.85 - idx * 0.01),
    );

    const service = new ContextSearchService([
      {
        kind: 'member',
        canSearch: () => true,
        search: async () => memberSlice,
        searchWithTotal: async () => ({ hits: memberSlice, total: 142 }),
      },
      {
        kind: 'rule',
        canSearch: () => true,
        search: async () => ruleSlice,
        searchWithTotal: async () => ({ hits: ruleSlice, total: 38 }),
      },
    ]);

    const response = await service.search({ q: '', limit: 6 }, SECGEN_ACTOR);

    expect(response.items).toHaveLength(6);
    expect(response.countsByKind).toEqual({ member: 142, rule: 38, unit: 0 });
  });

  it('paginates cleanly via offset and reports hasMore without duplicates', async () => {
    const memberHits = Array.from({ length: 10 }, (_, idx) =>
      makeHit('member', `M-${idx + 1}`, `Member ${idx + 1}`, 0.99 - idx * 0.01),
    );
    const service = new ContextSearchService([
      {
        kind: 'member',
        canSearch: () => true,
        search: async (_q, _actor, limit) => memberHits.slice(0, limit),
        searchWithTotal: async (_q, _actor, limit) => ({
          hits: memberHits.slice(0, limit),
          total: memberHits.length,
        }),
      },
    ]);

    const page1 = await service.search({ q: '', limit: 4, offset: 0 }, SECGEN_ACTOR);
    const page2 = await service.search({ q: '', limit: 4, offset: 4 }, SECGEN_ACTOR);
    const page3 = await service.search({ q: '', limit: 4, offset: 8 }, SECGEN_ACTOR);

    expect(page1.items.map((h) => h.item.id)).toEqual(['M-1', 'M-2', 'M-3', 'M-4']);
    expect(page1.hasMore).toBe(true);

    expect(page2.items.map((h) => h.item.id)).toEqual(['M-5', 'M-6', 'M-7', 'M-8']);
    expect(page2.hasMore).toBe(true);

    expect(page3.items.map((h) => h.item.id)).toEqual(['M-9', 'M-10']);
    expect(page3.hasMore).toBe(false);
    expect(page3.countsByKind).toEqual({ member: 10, rule: 0, unit: 0 });
  });

  it('still returns results from healthy providers when one provider rejects', async () => {
    const service = new ContextSearchService([
      {
        kind: 'member',
        canSearch: () => true,
        search: async () => {
          throw new Error('D1 transient failure');
        },
      },
      {
        kind: 'rule',
        canSearch: () => true,
        search: async () => [makeHit('rule', 'R-1', 'Activity Host', 0.9)],
      },
      {
        kind: 'unit',
        canSearch: () => true,
        search: async () => [makeHit('unit', 'SCOPH', 'SCOPH', 0.95)],
      },
    ]);

    const response = await service.search({ q: 'scoph', limit: 12 }, SECGEN_ACTOR);

    expect(response.items.map((h) => h.item.id)).toEqual(['SCOPH', 'R-1']);
    expect(response.countsByKind).toEqual({ member: 0, rule: 1, unit: 1 });
  });

  it('createDefaultContextSearchService integrates all 3 default providers cleanly', async () => {
    const memberRow: ScoringMemberRow = {
      id: 'NVMSA-2627-019',
      fullName: 'Nour Al-Mansour',
      email: 'nour@nvmsa.org',
      orgUnitId: 'SCOPH',
      roleTier: 'member',
      membershipStatus: 'ACTIVE',
      scoringEligible: true,
      normalizedName: 'nour al-mansour',
      searchAliasesJson: JSON.stringify(['Nour Mansour', 'نور المنصور']),
      isActive: true,
      createdAt: '2026-09-01T00:00:00.000Z',
      updatedAt: '2026-09-01T00:00:00.000Z',
    };
    const ruleRow: ScoringRuleRow = {
      id: 'rule-scoph-lead',
      ruleCode: 'SCOPH-LEAD',
      pillar: 'CORE_WORK',
      category: 'LEADERSHIP',
      level: 'NATIONAL',
      roleName: 'SCOPH Project Lead',
      levelMultiplierX100: 100,
      roleMultiplierX100: 250,
      baseUnitPointsX100: 600,
      isFlatPoints: true,
      flatPointsX100: 1500,
      isPrivateDefault: false,
      isActive: true,
      createdAt: '2026-09-01T00:00:00.000Z',
      updatedAt: '2026-09-01T00:00:00.000Z',
    };
    const repo = new InMemoryScoringRepository({
      members: [memberRow],
      rules: [ruleRow],
    });

    const service = createDefaultContextSearchService({
      registryRepo: repo,
      ruleRepo: repo,
    });

    const response = await service.search({ q: 'scoph', limit: 12 }, SECGEN_ACTOR);

    expect(response.countsByKind.unit).toBeGreaterThanOrEqual(1);
    expect(response.countsByKind.rule).toBe(1);
    expect(response.items.some((h) => h.item.kind === 'unit' && h.item.id === 'SCOPH')).toBe(true);
    expect(response.items.some((h) => h.item.kind === 'rule' && h.item.id === 'rule-scoph-lead')).toBe(true);
    expect(AssistantContextSearchResponseSchema.safeParse(response).success).toBe(true);
  });
});
