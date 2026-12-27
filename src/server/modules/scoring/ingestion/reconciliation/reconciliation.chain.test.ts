import { describe, expect, it, vi } from 'vitest';
import type { ScoringMemberRow } from '@server/modules/scoring/scoring.table';
import type { ExtractedCandidate } from '@server/modules/scoring/ingestion/extractors/input-extractor.port';
import type {
  AiMemberResolutionDecision,
  AiUnresolvedQueryRequest,
  IAiMemberResolver,
} from '@server/modules/assistant/tools/member-resolution/ai-fallback.port';
import { MemberResolutionPipeline } from '@server/modules/assistant/tools/member-resolution/member-resolution.pipeline';
import { DeterministicMemberAliasGenerator } from '@server/modules/scoring/ports/member-alias-generator.port';
import {
  HybridAiMemberAliasGenerator,
  type AliasEnrichmentLlmItem,
  type IAliasEnrichmentLlmClient,
} from '../enrichment/hybrid-ai-alias.generator';
import { ReconciliationChain } from './reconciliation.chain';

function makeMember(overrides: Partial<ScoringMemberRow> & Pick<ScoringMemberRow, 'id' | 'fullName' | 'email'>): ScoringMemberRow {
  return {
    id: overrides.id,
    fullName: overrides.fullName,
    normalizedName: overrides.normalizedName ?? overrides.fullName.toLowerCase(),
    searchAliasesJson: overrides.searchAliasesJson ?? '[]',
    email: overrides.email,
    orgUnitId: overrides.orgUnitId ?? 'SCORA',
    membershipStatus: overrides.membershipStatus ?? 'ACTIVE',
    roleTier: overrides.roleTier ?? 'member',
    scoringEligible: overrides.scoringEligible ?? true,
    isActive: overrides.isActive ?? true,
    createdAt: overrides.createdAt ?? '2026-01-01T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-01-01T00:00:00.000Z',
  };
}

function makeCandidate(overrides: Partial<ExtractedCandidate>): ExtractedCandidate {
  return {
    rawSnippet: overrides.rawSnippet ?? 'raw row',
    ...overrides,
  };
}

const DIRECTORY: ScoringMemberRow[] = [
  makeMember({
    id: 'NVMSA-2627-001',
    fullName: 'Ahmed Mohamed Hassan',
    email: 'ahmed.hassan@nvmsa.org',
    orgUnitId: 'SCORA',
    searchAliasesJson: JSON.stringify(['أحمد محمد حسن']),
  }),
  makeMember({
    id: 'NVMSA-2627-002',
    fullName: 'Omar Tarek Ali',
    email: 'omar.tarek@nvmsa.org',
    orgUnitId: 'SCOPE',
    searchAliasesJson: JSON.stringify(['عمر طارق علي']),
  }),
  makeMember({
    id: 'NVMSA-2627-003',
    fullName: 'Mohamed Ahmed Saeed',
    email: 'mohamed.saeed@nvmsa.org',
    orgUnitId: 'SCOME',
    searchAliasesJson: JSON.stringify(['محمد أحمد سعيد']),
  }),
  makeMember({
    id: 'NVMSA-2627-004',
    fullName: 'Mohamed Ahmed Kamal',
    email: 'mohamed.kamal@nvmsa.org',
    orgUnitId: 'SCOME',
    searchAliasesJson: JSON.stringify(['محمد أحمد كمال']),
  }),
  makeMember({
    id: 'NVMSA-2627-005',
    fullName: 'Sara Khaled Mansour',
    email: 'sara.mansour@nvmsa.org',
    orgUnitId: 'SCOPH',
    isActive: false,
  }),
];

describe('ReconciliationChain', () => {
  it('matches an existing member by exact ID', async () => {
    const chain = new ReconciliationChain();
    const [outcome] = await chain.reconcileBatch(
      [makeCandidate({ id: 'NVMSA-2627-001', fullName: 'Someone Else' })],
      DIRECTORY,
    );

    expect(outcome).toBeDefined();
    expect(outcome!.kind).toBe('MATCHED');
    expect(outcome!.matchedMember?.id).toBe('NVMSA-2627-001');
    expect(outcome!.candidateMatches.map((m) => m.id)).toEqual(['NVMSA-2627-001']);
    expect(outcome!.reasons.length).toBeGreaterThan(0);
  });

  it('matches an existing member by case-insensitive exact email (including inactive)', async () => {
    const chain = new ReconciliationChain();
    const [outcome] = await chain.reconcileBatch(
      [makeCandidate({ email: '  SARA.MANSOUR@NVMSA.ORG  ', fullName: 'Sara Mansour' })],
      DIRECTORY,
    );

    expect(outcome!.kind).toBe('MATCHED');
    expect(outcome!.matchedMember?.id).toBe('NVMSA-2627-005');
    expect(outcome!.candidateMatches.map((m) => m.id)).toEqual(['NVMSA-2627-005']);
  });

  it('returns CONFLICT with both members when ID matches Member A and email matches Member B', async () => {
    const chain = new ReconciliationChain();
    const [outcome] = await chain.reconcileBatch(
      [
        makeCandidate({
          id: 'NVMSA-2627-001',
          email: 'omar.tarek@nvmsa.org',
          fullName: 'Cross Match Row',
        }),
      ],
      DIRECTORY,
    );

    expect(outcome!.kind).toBe('CONFLICT');
    expect(outcome!.matchedMember).toBeNull();
    expect(outcome!.candidateMatches.map((m) => m.id)).toEqual([
      'NVMSA-2627-001',
      'NVMSA-2627-002',
    ]);
    expect(outcome!.reasons.join(' ')).toContain('NVMSA-2627-001');
    expect(outcome!.reasons.join(' ')).toContain('NVMSA-2627-002');
  });

  it('keeps MATCHED when ID and email point to the same member', async () => {
    const chain = new ReconciliationChain();
    const [outcome] = await chain.reconcileBatch(
      [
        makeCandidate({
          id: 'NVMSA-2627-001',
          email: 'AHMED.HASSAN@nvmsa.org',
          fullName: 'Ahmed Hassan',
        }),
      ],
      DIRECTORY,
    );

    expect(outcome!.kind).toBe('MATCHED');
    expect(outcome!.matchedMember?.id).toBe('NVMSA-2627-001');
    expect(outcome!.reasons.length).toBeGreaterThanOrEqual(2);
  });

  it('matches a bilingual Arabic query to an English member record with high confidence', async () => {
    const chain = new ReconciliationChain();
    const [outcome] = await chain.reconcileBatch(
      [makeCandidate({ fullName: 'عمر طارق علي', orgUnitId: 'SCOPE' })],
      DIRECTORY,
    );

    expect(outcome!.kind).toBe('MATCHED');
    expect(outcome!.matchedMember?.id).toBe('NVMSA-2627-002');
  });

  it('returns AMBIGUOUS when multiple candidates share the queried name', async () => {
    const chain = new ReconciliationChain();
    const [outcome] = await chain.reconcileBatch(
      [makeCandidate({ fullName: 'محمد أحمد' })],
      DIRECTORY,
    );

    expect(outcome!.kind).toBe('AMBIGUOUS');
    expect(outcome!.matchedMember).toBeNull();
    expect(outcome!.candidateMatches.map((m) => m.id)).toEqual(
      expect.arrayContaining(['NVMSA-2627-003', 'NVMSA-2627-004']),
    );
  });

  it('never auto-matches conflicting surnames (محمد أحمد vs محمد حسن)', async () => {
    const directory = [
      makeMember({
        id: 'NVMSA-2627-010',
        fullName: 'Mohamed Hassan',
        email: 'mohamed.hassan@nvmsa.org',
        orgUnitId: 'SCORA',
        searchAliasesJson: JSON.stringify(['محمد حسن']),
      }),
    ];
    const chain = new ReconciliationChain();
    const [outcome] = await chain.reconcileBatch(
      [makeCandidate({ fullName: 'محمد أحمد', orgUnitId: 'SCORA' })],
      directory,
    );

    expect(outcome!.kind).not.toBe('MATCHED');
    expect(['AMBIGUOUS', 'NEW']).toContain(outcome!.kind);
  });

  it('never leaks email addresses to Layer 3 AI resolver', async () => {
    let capturedRequests: readonly AiUnresolvedQueryRequest[] = [];
    const spyResolver: IAiMemberResolver = {
      providerName: 'spy',
      resolveUnresolved: vi.fn(async (requests: readonly AiUnresolvedQueryRequest[]): Promise<readonly AiMemberResolutionDecision[]> => {
        capturedRequests = requests;
        return requests.map((req) => ({
          queryIndex: req.queryIndex,
          memberId: null,
          confidence: 'low' as const,
          score: 0,
        }));
      }),
    };
    const pipeline = new MemberResolutionPipeline(undefined, spyResolver);
    const chain = new ReconciliationChain({ resolutionPipeline: pipeline });

    await chain.reconcileBatch(
      [
        makeCandidate({
          fullName: 'محمد أحمد',
          email: 'secret-new-person@example.com',
          orgUnitId: 'SCOME',
        }),
      ],
      DIRECTORY,
    );

    expect(spyResolver.resolveUnresolved).toHaveBeenCalledOnce();
    const serialized = JSON.stringify(capturedRequests);
    expect(serialized).not.toContain('@');
    expect(serialized).not.toContain('secret-new-person@example.com');
    expect(serialized).not.toContain('mohamed.saeed@nvmsa.org');
  });

  it('flags the second NEW row in a batch as BATCH_DUPLICATE when email collides', async () => {
    const chain = new ReconciliationChain();
    const outcomes = await chain.reconcileBatch(
      [
        makeCandidate({ fullName: 'Youssef Adel', email: 'new.person@nvmsa.org' }),
        makeCandidate({ fullName: 'Youssef Adel Duplicate', email: 'NEW.PERSON@nvmsa.org' }),
      ],
      DIRECTORY,
    );

    expect(outcomes[0]!.kind).toBe('NEW');
    expect(outcomes[1]!.kind).toBe('BATCH_DUPLICATE');
    expect(outcomes[1]!.matchedMember).toBeNull();
    expect(outcomes[1]!.reasons.join(' ').toLowerCase()).toContain('email');
  });

  it('flags repeated IDs and normalized full names within the same batch as BATCH_DUPLICATE', async () => {
    const chain = new ReconciliationChain();
    const outcomes = await chain.reconcileBatch(
      [
        makeCandidate({ id: 'NVMSA-2627-900', fullName: 'مريم خالد', email: 'm1@nvmsa.org' }),
        makeCandidate({ id: 'nvmsa-2627-900', fullName: 'Other Name', email: 'm2@nvmsa.org' }),
        makeCandidate({ fullName: 'مريم خالد', email: 'm3@nvmsa.org' }),
      ],
      DIRECTORY,
    );

    expect(outcomes[0]!.kind).toBe('NEW');
    expect(outcomes[1]!.kind).toBe('BATCH_DUPLICATE');
    expect(outcomes[1]!.reasons.join(' ').toLowerCase()).toContain('id');
    expect(outcomes[2]!.kind).toBe('BATCH_DUPLICATE');
    expect(outcomes[2]!.reasons.join(' ').toLowerCase()).toContain('name');
  });

  it('flags repeated DB-matched row in the same batch as BATCH_DUPLICATE while preserving match context', async () => {
    const chain = new ReconciliationChain();
    const outcomes = await chain.reconcileBatch(
      [
        makeCandidate({ id: 'NVMSA-2627-001', email: 'ahmed.hassan@nvmsa.org' }),
        makeCandidate({ id: 'NVMSA-2627-001', email: 'ahmed.hassan@nvmsa.org' }),
      ],
      DIRECTORY,
    );

    expect(outcomes[0]!.kind).toBe('MATCHED');
    expect(outcomes[1]!.kind).toBe('BATCH_DUPLICATE');
    expect(outcomes[1]!.matchedMember?.id).toBe('NVMSA-2627-001');
  });

  it('flags cross-key DB matches to the same existing member within a batch as BATCH_DUPLICATE', async () => {
    const chain = new ReconciliationChain();
    const outcomes = await chain.reconcileBatch(
      [
        makeCandidate({ fullName: 'عمر طارق علي', orgUnitId: 'SCOPE' }),
        makeCandidate({ fullName: 'Omar T. A.', email: 'omar.tarek@nvmsa.org' }),
      ],
      DIRECTORY,
    );

    expect(outcomes[0]!.kind).toBe('MATCHED');
    expect(outcomes[0]!.matchedMember?.id).toBe('NVMSA-2627-002');
    expect(outcomes[1]!.kind).toBe('BATCH_DUPLICATE');
    expect(outcomes[1]!.matchedMember?.id).toBe('NVMSA-2627-002');
    expect(outcomes[1]!.reasons.join(' ')).toContain('NVMSA-2627-002');
  });
});

describe('HybridAiMemberAliasGenerator', () => {
  it('merges deterministic and AI aliases in chunks of at most 40 without sending emails', async () => {
    const capturedBatches: Array<readonly AliasEnrichmentLlmItem[]> = [];
    const llmClient: IAliasEnrichmentLlmClient = {
      enrichAliases: vi.fn(async (items: readonly AliasEnrichmentLlmItem[]) => {
        capturedBatches.push(items);
        const out = new Map<string, readonly string[]>();
        for (const item of items) {
          out.set(item.id, [`Alias for ${item.id}`]);
        }
        return out;
      }),
    };

    const generator = new HybridAiMemberAliasGenerator({
      fallback: new DeterministicMemberAliasGenerator(),
      llmClient,
      batchSize: 40,
    });

    const items = Array.from({ length: 45 }, (_, i) => ({
      id: `NVMSA-2627-${String(i + 1).padStart(3, '0')}`,
      fullName: i === 0 ? 'عمر طارق' : `Member ${i + 1}`,
      existingAliases: i === 0 ? ['Omar T'] : [],
      // Runtime extra field simulating accidental PII leakage attempt
      email: `private${i}@nvmsa.org`,
    }));

    const result = await generator.generateAliasesBatchWithMeta(items);

    expect(result.aiUsed).toBe(true);
    expect(result.fallbackReason).toBeNull();
    expect(capturedBatches).toHaveLength(2);
    expect(capturedBatches[0]!).toHaveLength(40);
    expect(capturedBatches[1]!).toHaveLength(5);

    const payloadJson = JSON.stringify(capturedBatches);
    expect(payloadJson).not.toContain('@');
    expect(payloadJson).not.toContain('private0@nvmsa.org');
    expect(payloadJson).not.toContain('"email"');

    const firstAliases = result.aliasesById.get('NVMSA-2627-001') ?? [];
    expect(firstAliases).toContain('Omar T');
    expect(firstAliases).toContain('Alias for NVMSA-2627-001');
  });

  it('falls back cleanly to DeterministicMemberAliasGenerator when LLM client rejects', async () => {
    const llmClient: IAliasEnrichmentLlmClient = {
      enrichAliases: vi.fn(async () => {
        throw new Error('Gemini 503 unavailable');
      }),
    };

    const generator = new HybridAiMemberAliasGenerator({
      fallback: new DeterministicMemberAliasGenerator(),
      llmClient,
    });

    const result = await generator.generateAliasesBatchWithMeta([
      { id: 'M1', fullName: 'عمر طارق علي', existingAliases: [] },
    ]);

    expect(result.aiUsed).toBe(false);
    expect(result.fallbackReason).toContain('Gemini 503 unavailable');
    const aliases = result.aliasesById.get('M1') ?? [];
    expect(aliases.length).toBeGreaterThan(0);
    expect(aliases.some((a) => /[a-z]/i.test(a))).toBe(true);
  });

  it('falls back cleanly with aiUsed: false when LLM client times out', async () => {
    const llmClient: IAliasEnrichmentLlmClient = {
      enrichAliases: vi.fn(
        (_items: readonly AliasEnrichmentLlmItem[], signal: AbortSignal) =>
          new Promise<ReadonlyMap<string, readonly string[]>>((_, reject) => {
            signal.addEventListener('abort', () => {
              reject(new Error('Aborted'));
            });
          }),
      ),
    };

    const generator = new HybridAiMemberAliasGenerator({
      fallback: new DeterministicMemberAliasGenerator(),
      llmClient,
      timeoutMs: 25,
    });

    const result = await generator.generateAliasesBatchWithMeta([
      { id: 'M2', fullName: 'أحمد محمد حسن', existingAliases: [] },
    ]);

    expect(result.aiUsed).toBe(false);
    expect(result.fallbackReason).toBeTruthy();
    expect((result.aliasesById.get('M2') ?? []).length).toBeGreaterThan(0);
  });

  it('returns aiUsed: false with fallbackReason when no apiKey or llmClient is configured', async () => {
    const generator = new HybridAiMemberAliasGenerator();
    const result = await generator.generateAliasesBatchWithMeta([
      { id: 'M3', fullName: 'Sara Ali', existingAliases: [] },
    ]);

    expect(result.aiUsed).toBe(false);
    expect(result.fallbackReason).toBeTruthy();
    expect(result.aliasesById.has('M3')).toBe(true);
  });
});
