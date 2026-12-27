import { describe, expect, it, vi } from 'vitest';
import {
  CANONICAL_ORG_UNITS,
  getCapabilitiesForTier,
} from '@shared/constants';
import { generateDeterministicAliases } from '@shared/domain/scoring';
import type { OrgUnit, ScoringMemberView, SeatSessionUser } from '@shared/types';
import {
  InMemoryScoringRepository,
  ScoringRegistryService,
} from '../../../scoring';
import type {
  AiMemberResolutionDecision,
  AiUnresolvedQueryRequest,
  IAiMemberResolver,
} from './ai-fallback.port';
import { createAiMemberResolverFromEnv } from './ai-resolvers/composite-resolver.factory';
import { GroqMemberResolver } from './ai-resolvers/groq.resolver';
import { MAX_AI_CANDIDATES } from './candidate-prefilter';
import { MemberResolutionPipeline } from './member-resolution.pipeline';

const mk = (
  id: string,
  fullName: string,
  orgUnitId: string,
  extraAliases: string[] = [],
): ScoringMemberView => ({
  id,
  fullName,
  email: `${id.toLowerCase()}@private.nvmsa.org`,
  orgUnitId,
  membershipStatus: 'ACTIVE',
  scoringEligible: true,
  isActive: true,
  searchAliases: generateDeterministicAliases(fullName, extraAliases),
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

const DIR: ScoringMemberView[] = [
  mk('NVMSA-001', 'Mahmoud Yasser Elgamal', 'SCOME'),
  mk('NVMSA-002', 'Basmala Tarek Adel', 'RSD'),
  mk('NVMSA-003', 'Abdelrahman Saad Mohamed', 'CBSD'),
  mk('NVMSA-004', 'Kareem Ashraf Khalil', 'RSD'),
  mk('NVMSA-005', 'Mariam Khaled Saad', 'SCOME'),
  mk('NVMSA-006', 'Mariam Adel Nassar', 'SCOPH'),
  // Hard nickname not present in aliases or lexicon — perfect Layer 3 candidate
  mk('NVMSA-007', 'Abdelaziz Tamer Fouad', 'PSD'),
  ...Array.from({ length: 20 }, (_, i) =>
    mk(`NVMSA-X${i}`, `Extra${i} Member${i}`, 'SCOME'),
  ),
];

function createMockAiResolver(
  handler: (
    requests: readonly AiUnresolvedQueryRequest[],
    signal: AbortSignal,
  ) => Promise<readonly AiMemberResolutionDecision[]>,
): IAiMemberResolver & { calls: (readonly AiUnresolvedQueryRequest[])[] } {
  const calls: (readonly AiUnresolvedQueryRequest[])[] = [];
  return {
    providerName: 'mock-ai',
    calls,
    async resolveUnresolved(requests, signal) {
      calls.push(requests);
      return handler(requests, signal);
    },
  };
}

describe('MemberResolutionPipeline (Layer 3 selective AI fallback + confidence gate)', () => {
  it('never invokes Layer 3 when Layer 1+2 resolves all queries', async () => {
    const ai = createMockAiResolver(async () => []);
    const pipeline = new MemberResolutionPipeline(undefined, ai);

    const results = await pipeline.resolveBatch(DIR, [
      { query: 'محمود ياسر' },
      { query: 'Abdelrahman sa3d', orgUnitId: 'CBSD' },
    ]);

    expect(results.every((r) => r.status === 'matched')).toBe(true);
    expect(ai.calls).toHaveLength(0);
  });

  it('sends only unresolved queries and at most 12 email-redacted candidates to AI', async () => {
    const ai = createMockAiResolver(async (reqs) =>
      reqs.map((r) => ({
        queryIndex: r.queryIndex,
        memberId: 'NVMSA-007',
        confidence: 'high' as const,
        score: 0.94,
        rationale: 'Zizo is the common Egyptian nickname for Abdelaziz',
      })),
    );
    const pipeline = new MemberResolutionPipeline(undefined, ai);

    const results = await pipeline.resolveBatch(DIR, [
      { query: 'محمود ياسر' }, // resolved by Layer 1+2
      { query: 'Zizo Tamer', orgUnitId: 'PSD' }, // unresolved -> sent to Layer 3
    ]);

    expect(results[0]?.status).toBe('matched');
    expect(results[0]?.matchSource).not.toBe('ai_fallback');

    expect(ai.calls).toHaveLength(1);
    const reqs = ai.calls[0]!;
    expect(reqs).toHaveLength(1);
    expect(reqs[0]?.queryIndex).toBe(1);
    expect(reqs[0]?.candidates.length).toBeLessThanOrEqual(MAX_AI_CANDIDATES);
    // Ensure emails are never present in candidate objects sent to AI
    for (const c of reqs[0]!.candidates) {
      expect(Object.keys(c).sort()).toEqual(['fullName', 'id', 'orgUnitId']);
    }

    expect(results[1]?.status).toBe('matched');
    expect(results[1]?.matchSource).toBe('ai_fallback');
    expect(results[1]?.matches[0]?.id).toBe('NVMSA-007');
  });

  it('blocks hallucinated memberIds not present in the sent candidate list', async () => {
    const ai = createMockAiResolver(async (reqs) =>
      reqs.map((r) => ({
        queryIndex: r.queryIndex,
        memberId: 'NVMSA-HALLUCINATED-999',
        confidence: 'high' as const,
        score: 0.99,
      })),
    );
    const pipeline = new MemberResolutionPipeline(undefined, ai);

    const [result] = await pipeline.resolveBatch(DIR, [{ query: 'Zizo Tamer' }]);
    expect(result?.status).not.toBe('matched');
    expect(result?.matches.some((m) => m.id === 'NVMSA-HALLUCINATED-999')).toBe(false);
  });

  it('blocks conflicting-surname false positives even when AI returns high confidence 0.99', async () => {
    const ai = createMockAiResolver(async (reqs) =>
      reqs.map((r) => ({
        queryIndex: r.queryIndex,
        memberId: 'NVMSA-002', // Basmala Tarek Adel
        confidence: 'high' as const,
        score: 0.99,
        rationale: 'overconfident bad guess',
      })),
    );
    const pipeline = new MemberResolutionPipeline(undefined, ai);

    const [result] = await pipeline.resolveBatch(DIR, [
      { query: 'Basmala Husein', orgUnitId: 'SCOPH' },
    ]);
    expect(result?.status).toBe('ambiguous');
    expect(result?.matchSource).toBe('ai_suggested');
  });

  it('blocks ambiguous single-token AI auto-matches and keeps medium confidence as suggested', async () => {
    const ai = createMockAiResolver(async (reqs) =>
      reqs.map((r) => ({
        queryIndex: r.queryIndex,
        memberId: 'NVMSA-005', // Mariam Khaled Saad
        confidence: 'high' as const,
        score: 0.95,
        alternateIds: ['NVMSA-006'],
      })),
    );
    const pipeline = new MemberResolutionPipeline(undefined, ai);

    const [singleTok] = await pipeline.resolveBatch(DIR, [{ query: 'Mariam' }]);
    expect(singleTok?.status).toBe('ambiguous');
    expect(singleTok?.matchSource).toBe('ai_suggested');
    expect(singleTok?.matches.map((m) => m.id)).toEqual(['NVMSA-005', 'NVMSA-006']);
  });

  it('gracefully degrades to Layer 2 deterministic results when AI throws or times out', async () => {
    const ai = createMockAiResolver(async () => {
      throw new Error('429 rate limited');
    });
    const pipeline = new MemberResolutionPipeline(undefined, ai);

    const [result] = await pipeline.resolveBatch(DIR, [
      { query: 'Basmala Husein', orgUnitId: 'SCOPH' },
    ]);
    expect(result?.status).toBe('ambiguous');
    expect(result?.matchSource).toBe('deterministic');
    expect(result?.matches[0]?.id).toBe('NVMSA-002');
  });

  it('GroqMemberResolver validates JSON responses via mocked fetch', async () => {
    const mockFetch = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  decisions: [
                    {
                      queryIndex: 0,
                      memberId: 'NVMSA-007',
                      confidence: 'high',
                      score: 0.93,
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const resolver = new GroqMemberResolver({
      apiKey: 'gsk_test_key',
      fetchFn: mockFetch,
    });
    const decisions = await resolver.resolveUnresolved(
      [
        {
          queryIndex: 0,
          query: 'Zizo Tamer',
          orgUnitHint: 'PSD',
          candidates: [{ id: 'NVMSA-007', fullName: 'Abdelaziz Tamer Fouad', orgUnitId: 'PSD' }],
        },
      ],
      new AbortController().signal,
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(decisions).toHaveLength(1);
    expect(decisions[0]?.memberId).toBe('NVMSA-007');
  });

  it('createAiMemberResolverFromEnv selects provider according to MEMBER_RESOLVER_PROVIDER', () => {
    expect(createAiMemberResolverFromEnv({ MEMBER_RESOLVER_PROVIDER: 'off', GEMINI_API_KEY: 'k' })).toBeNull();
    expect(
      createAiMemberResolverFromEnv({ GEMINI_API_KEY: 'g-key', GROQ_API_KEY: 'q-key' })?.providerName,
    ).toBe('gemini-flash-lite');
    expect(
      createAiMemberResolverFromEnv({
        MEMBER_RESOLVER_PROVIDER: 'groq',
        GEMINI_API_KEY: 'g-key',
        GROQ_API_KEY: 'q-key',
      })?.providerName,
    ).toBe('groq');
    expect(createAiMemberResolverFromEnv({ GROQ_API_KEY: 'q-key' })?.providerName).toBe('groq');
  });

  it('ScoringRegistryService persists write-time bilingual aliases and supports alias search', async () => {
    const units: OrgUnit[] = CANONICAL_ORG_UNITS.map((u) => ({
      id: u.code,
      code: u.code,
      name: u.name,
      kind: u.kind,
      accentToken: u.accentToken,
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }));
    const repo = new InMemoryScoringRepository({ orgUnits: units });
    const registry = new ScoringRegistryService(repo, repo);
    const admin: SeatSessionUser = {
      id: 'u-admin',
      name: 'SecGen',
      email: 'secgen@nvmsa.org',
      seatCode: 'SecGen',
      seatTitle: 'Secretary General',
      tier: 'eb_secgen',
      allowedOrgUnits: ['EB'],
      defaultOrgUnitId: 'EB',
      capabilities: {
        ...getCapabilitiesForTier('eb_secgen'),
        canManageScoringRegistry: true,
      },
    };

    await registry.importMembers(
      {
        dryRun: false,
        members: [
          {
            id: 'NVMSA-2627-900',
            fullName: 'محمود ياسر',
            email: 'mahmoud@nvmsa.org',
            orgUnitId: 'SCOME',
            membershipStatus: 'ACTIVE',
            searchAliases: ['Hoda'],
          },
        ],
      },
      admin,
    );

    const hits = await repo.listMembers({ q: 'mahmoud' });
    expect(hits).toHaveLength(1);
    expect(hits[0]?.id).toBe('NVMSA-2627-900');

    const updated = await registry.updateMember(
      'NVMSA-2627-900',
      { searchAliases: ['Hoda', 'Mido'] },
      admin,
    );
    expect(updated.searchAliases).toContain('Mido');
  });
});
