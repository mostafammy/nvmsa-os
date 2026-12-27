import { describe, expect, it, vi } from 'vitest';
import {
  CANONICAL_ORG_UNITS,
  getCapabilitiesForTier,
} from '@shared/constants';
import {
  IngestAnalyzeResponseSchema,
  IngestCommitResultSchema,
} from '@shared/schemas';
import type { OrgUnit, SeatSessionUser } from '@shared/types';
import {
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
} from '../../../core/errors/domain-errors';
import { InMemoryScoringRepository } from '../repositories/in-memory-scoring.repository';
import type { ScoringMemberRow } from '../scoring.table';
import { DeterministicMemberAliasGenerator } from '../ports/member-alias-generator.port';
import {
  HybridAiMemberAliasGenerator,
  type AliasEnrichmentLlmItem,
  type IAliasEnrichmentLlmClient,
} from './enrichment/hybrid-ai-alias.generator';
import type {
  ExtractionInput,
  ExtractionResult,
  IInputExtractorStrategy,
} from './extractors/input-extractor.port';
import { InputExtractorDispatcher } from './extractors/extractor.dispatcher';
import { MemberIngestionService } from './member-ingestion.service';
import { ReconciliationChain } from './reconciliation/reconciliation.chain';

const NOW_ISO = '2026-12-26T10:00:00.000Z';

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

function makeMember(
  overrides: Partial<ScoringMemberRow> & Pick<ScoringMemberRow, 'id' | 'fullName' | 'email'>,
): ScoringMemberRow {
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

function makeActor(
  tier: SeatSessionUser['tier'],
  seatCode = 'SECGEN',
): SeatSessionUser {
  return {
    id: `user-${tier}-${seatCode}`,
    email: `${seatCode.toLowerCase()}@nvmsa.org`,
    name: `Actor ${seatCode}`,
    tier,
    seatCode,
    seatTitle: seatCode,
    allowedOrgUnits: ['SCORA', 'SCOPE'],
    defaultOrgUnitId: 'SCORA',
    memberId: null,
    capabilities: getCapabilitiesForTier(tier),
  };
}

const MANAGER_ACTOR = makeActor('eb_president', 'PRESIDENT');
const SUPER_ADMIN_ACTOR = makeActor('super_admin', 'SUPER_ADMIN');
const MEMBER_ACTOR = makeActor('member', 'MEMBER');

function makeStubExtractor(result: ExtractionResult): InputExtractorDispatcher {
  const strategy: IInputExtractorStrategy = {
    canHandle: () => true,
    extract: async () => result,
  };
  return new InputExtractorDispatcher({ strategies: [strategy] });
}

function makeStubAliasGenerator(
  aliasMap: Readonly<Record<string, readonly string[]>> = {},
  spy?: (items: readonly AliasEnrichmentLlmItem[]) => void,
): HybridAiMemberAliasGenerator {
  const llmClient: IAliasEnrichmentLlmClient = {
    async enrichAliases(items) {
      spy?.(items);
      const out = new Map<string, readonly string[]>();
      for (const item of items) {
        const mapped = aliasMap[item.fullName] ?? aliasMap[item.id];
        if (mapped) out.set(item.id, mapped);
      }
      return out;
    },
  };
  return new HybridAiMemberAliasGenerator({
    fallback: new DeterministicMemberAliasGenerator(),
    llmClient,
  });
}

describe('MemberIngestionService', () => {
  const seedMembers: ScoringMemberRow[] = [
    makeMember({
      id: 'NVMSA-2627-010',
      fullName: 'Ahmed Mohamed Hassan',
      email: 'ahmed.hassan@nvmsa.org',
      orgUnitId: 'SCORA',
      searchAliasesJson: JSON.stringify(['أحمد محمد حسن']),
    }),
    makeMember({
      id: 'NVMSA-2627-011',
      fullName: 'Sara Khaled Mansour',
      email: 'sara.mansour@nvmsa.org',
      orgUnitId: 'SCOPE',
      searchAliasesJson: JSON.stringify(['سارة خالد منصور']),
    }),
  ];

  it('rejects unauthenticated and non-manager actors on analyze, commit, and auditMissingAliases', async () => {
    const repo = new InMemoryScoringRepository({ orgUnits: SEED_UNITS, members: seedMembers });
    const service = new MemberIngestionService(
      repo,
      repo,
      repo,
      makeStubExtractor({ source: 'csv', candidates: [], aiUsed: false, aiFallbackReason: null }),
      new ReconciliationChain(),
      makeStubAliasGenerator(),
    );

    const textInput: ExtractionInput = { kind: 'text', rawText: 'x', mode: 'auto' };
    const commitInput = {
      source: 'csv' as const,
      decisions: [
        {
          clientKey: 'row-1',
          action: 'SKIP' as const,
          email: '',
          orgUnitId: '',
          fullName: '',
          membershipStatus: 'ACTIVE' as const,
          searchAliases: [],
        },
      ],
    };

    await expect(service.analyze(textInput, null)).rejects.toThrow(UnauthorizedError);
    await expect(service.analyze(textInput, MEMBER_ACTOR)).rejects.toThrow(ForbiddenError);
    await expect(
      service.commit(commitInput, null, { requestId: 'r1', routeKey: 'POST /ingest/commit' }),
    ).rejects.toThrow(UnauthorizedError);
    await expect(
      service.commit(commitInput, MEMBER_ACTOR, { requestId: 'r2', routeKey: 'POST /ingest/commit' }),
    ).rejects.toThrow(ForbiddenError);
    await expect(service.auditMissingAliases(null)).rejects.toThrow(UnauthorizedError);
    await expect(service.auditMissingAliases(MEMBER_ACTOR)).rejects.toThrow(ForbiddenError);
  });

  it('classifies rows into all 4 triage buckets and auto-assigns sequential IDs for clean new rows', async () => {
    const repo = new InMemoryScoringRepository({ orgUnits: SEED_UNITS, members: seedMembers });
    const llmSpy = vi.fn();

    const extractor = makeStubExtractor({
      source: 'csv',
      aiUsed: false,
      aiFallbackReason: null,
      candidates: [
        // 1. Missing email -> NEEDS_DECISION
        {
          fullName: 'Youssef Adel',
          orgUnitId: 'SCOME',
          rawSnippet: 'Youssef Adel, , SCOME',
        },
        // 2. Clean new row -> CREATE_NEW with NVMSA-2627-012
        {
          fullName: 'Nourhan Tarek',
          email: 'nourhan.tarek@nvmsa.org',
          orgUnitId: 'SCOPH',
          rawSnippet: 'Nourhan Tarek, nourhan.tarek@nvmsa.org, SCOPH',
        },
        // 3. Existing matched row with committee diff + new alias -> ENRICH_EXISTING
        {
          id: 'NVMSA-2627-010',
          fullName: 'Ahmed Mohamed Hassan',
          email: 'ahmed.hassan@nvmsa.org',
          orgUnitId: 'SCORP',
          searchAliases: ['احمد حسن سكورب'],
          rawSnippet: 'NVMSA-2627-010, Ahmed Mohamed Hassan, SCORP',
        },
        // 4. Exact match with zero diffs -> NO_CHANGE
        {
          id: 'NVMSA-2627-011',
          fullName: 'Sara Khaled Mansour',
          email: 'sara.mansour@nvmsa.org',
          orgUnitId: 'SCOPE',
          rawSnippet: 'NVMSA-2627-011, Sara Khaled Mansour, SCOPE',
        },
        // 5. Duplicate matched row in same batch -> NEEDS_DECISION with defaultAction SKIP
        {
          id: 'NVMSA-2627-011',
          fullName: 'Sara Khaled Mansour',
          email: 'sara.mansour@nvmsa.org',
          orgUnitId: 'SCORA',
          rawSnippet: 'duplicate row for Sara',
        },
      ],
    });

    const aliasGenerator = makeStubAliasGenerator(
      {
        'Nourhan Tarek': ['نورهان طارق'],
        'Ahmed Mohamed Hassan': ['أحمد محمد حسن'],
      },
      llmSpy,
    );

    const service = new MemberIngestionService(
      repo,
      repo,
      repo,
      extractor,
      new ReconciliationChain(),
      aliasGenerator,
    );

    const response = await service.analyze(
      { kind: 'file', filename: 'members.csv', bytes: new Uint8Array([1]) },
      MANAGER_ACTOR,
    );

    expect(() => IngestAnalyzeResponseSchema.parse(response)).not.toThrow();
    expect(response.aiUsed).toBe(true);
    expect(response.summary).toEqual({
      total: 5,
      needsDecision: 2,
      createNew: 1,
      enrichExisting: 1,
      noChange: 1,
    });

    const [missingEmail, cleanNew, enrichRow, noChangeRow, dupRow] = response.items;
    expect(missingEmail!.bucket).toBe('NEEDS_DECISION');
    expect(missingEmail!.missingFields).toContain('email');

    expect(cleanNew!.bucket).toBe('CREATE_NEW');
    expect(cleanNew!.defaultAction).toBe('CREATE');
    expect(cleanNew!.proposed.id).toBe('NVMSA-2627-012');
    expect(cleanNew!.suggestedNewAliases).toContain('نورهان طارق');

    expect(enrichRow!.bucket).toBe('ENRICH_EXISTING');
    expect(enrichRow!.defaultAction).toBe('UPDATE');
    expect(enrichRow!.fieldDiffs.some((d) => d.field === 'orgUnitId' && d.before === 'SCORA' && d.after === 'SCORP')).toBe(true);
    expect(enrichRow!.suggestedNewAliases).toContain('احمد حسن سكورب');

    expect(noChangeRow!.bucket).toBe('NO_CHANGE');
    expect(noChangeRow!.defaultAction).toBe('SKIP');
    expect(noChangeRow!.fieldDiffs).toEqual([]);

    expect(dupRow!.bucket).toBe('NEEDS_DECISION');
    expect(dupRow!.defaultAction).toBe('SKIP');
    expect(dupRow!.matchedMember?.id).toBe('NVMSA-2627-011');

    // Privacy invariant: zero emails ever sent to alias generator LLM
    expect(llmSpy).toHaveBeenCalled();
    const sentPayload = JSON.stringify(llmSpy.mock.calls);
    expect(sentPayload).not.toContain('@');
  });

  it('commits SKIP/CREATE/UPDATE atomically, union-merges aliases (capped at 12, diacritic-deduped), and writes one AI_INGEST_MEMBERS audit log', async () => {
    const existingAliases = [
      'أحمد محمد حسن',
      'Alias 2',
      'Alias 3',
      'Alias 4',
      'Alias 5',
      'Alias 6',
      'Alias 7',
      'Alias 8',
      'Alias 9',
      'Alias 10',
    ];
    const repo = new InMemoryScoringRepository({
      orgUnits: SEED_UNITS,
      members: [
        makeMember({
          id: 'NVMSA-2627-010',
          fullName: 'Ahmed Mohamed Hassan',
          email: 'ahmed.hassan@nvmsa.org',
          orgUnitId: 'SCORA',
          searchAliasesJson: JSON.stringify(existingAliases),
        }),
      ],
    });

    const service = new MemberIngestionService(
      repo,
      repo,
      repo,
      makeStubExtractor({ source: 'csv', candidates: [], aiUsed: false, aiFallbackReason: null }),
      new ReconciliationChain(),
      makeStubAliasGenerator(),
      undefined,
      () => new Date(NOW_ISO),
    );

    const result = await service.commit(
      {
        source: 'csv',
        reason: 'Term 26-27 roster sync',
        decisions: [
          {
            clientKey: 'row-skip',
            action: 'SKIP',
            email: '',
            orgUnitId: '',
            fullName: '',
            membershipStatus: 'ACTIVE',
            searchAliases: [],
          },
          {
            clientKey: 'row-create',
            action: 'CREATE',
            id: 'NVMSA-2627-011',
            fullName: 'Laila Sherif',
            email: '  LAILA.SHERIF@NVMSA.ORG ',
            orgUnitId: 'cbsd',
            membershipStatus: 'ACTIVE',
            searchAliases: ['ليلى شريف'],
          },
          {
            clientKey: 'row-update',
            action: 'UPDATE',
            targetMemberId: 'NVMSA-2627-010',
            fullName: 'Ahmed Mohamed Hassan',
            email: 'ahmed.hassan@nvmsa.org',
            orgUnitId: 'SCORP',
            membershipStatus: 'ACTIVE',
            searchAliases: [
              'احمد محمد حسن', // diacritic duplicate of existing[0]
              'New Alias A',
              'New Alias B',
              'New Alias C', // pushed past cap of 12
            ],
          },
        ],
      },
      MANAGER_ACTOR,
      { requestId: 'req-123', routeKey: 'POST /scoring/admin/registry/ingest/commit' },
    );

    expect(() => IngestCommitResultSchema.parse(result)).not.toThrow();
    expect(result.created).toBe(1);
    expect(result.updated).toBe(1);
    expect(result.skipped).toBe(1);
    expect(result.createdIds).toEqual(['NVMSA-2627-011']);
    expect(result.updatedIds).toEqual(['NVMSA-2627-010']);

    const created = await repo.findMemberById('NVMSA-2627-011');
    expect(created).not.toBeNull();
    expect(created!.email).toBe('laila.sherif@nvmsa.org');
    expect(created!.orgUnitId).toBe('CBSD');

    const updated = await repo.findMemberById('NVMSA-2627-010');
    expect(updated!.orgUnitId).toBe('SCORP');
    const mergedAliases = JSON.parse(updated!.searchAliasesJson) as string[];
    expect(mergedAliases[0]).toBe('أحمد محمد حسن');
    expect(mergedAliases).toContain('New Alias A');
    expect(mergedAliases).toContain('New Alias B');
    expect(mergedAliases).not.toContain('New Alias C');
    expect(mergedAliases).toHaveLength(12);

    expect(repo.auditLogs).toHaveLength(1);
    expect(repo.auditLogs[0]!.action).toBe('AI_INGEST_MEMBERS');
    expect(repo.auditLogs[0]!.requestId).toBe('req-123');
    const diff = JSON.parse(repo.auditLogs[0]!.diffJson) as Record<string, unknown>;
    expect(diff.source).toBe('csv');
    expect(diff.createdIds).toEqual(['NVMSA-2627-011']);
    expect(diff.updatedIds).toEqual(['NVMSA-2627-010']);
    expect(diff.skippedCount).toBe(1);
  });

  it('auto-advances colliding sequential NVMSA-2627-NNN IDs taken between analyze and commit', async () => {
    const repo = new InMemoryScoringRepository({
      orgUnits: SEED_UNITS,
      members: [
        makeMember({
          id: 'NVMSA-2627-050',
          fullName: 'Existing Member',
          email: 'existing@nvmsa.org',
        }),
      ],
    });

    const service = new MemberIngestionService(
      repo,
      repo,
      repo,
      makeStubExtractor({ source: 'csv', candidates: [], aiUsed: false, aiFallbackReason: null }),
      new ReconciliationChain(),
      makeStubAliasGenerator(),
      undefined,
      () => new Date(NOW_ISO),
    );

    const result = await service.commit(
      {
        source: 'xlsx',
        decisions: [
          {
            clientKey: 'row-1',
            action: 'CREATE',
            id: 'NVMSA-2627-050', // already taken in live DB!
            fullName: 'New Member One',
            email: 'new1@nvmsa.org',
            orgUnitId: 'SCORA',
            membershipStatus: 'ACTIVE',
            searchAliases: [],
          },
          {
            clientKey: 'row-2',
            action: 'CREATE',
            id: 'NVMSA-2627-051', // matches auto-assigned ID of row-1
            fullName: 'New Member Two',
            email: 'new2@nvmsa.org',
            orgUnitId: 'SCOPE',
            membershipStatus: 'ACTIVE',
            searchAliases: [],
          },
        ],
      },
      MANAGER_ACTOR,
      { requestId: 'req-collide', routeKey: 'POST /scoring/admin/registry/ingest/commit' },
    );

    expect(result.createdIds).toEqual(['NVMSA-2627-051', 'NVMSA-2627-052']);
    expect(await repo.findMemberById('NVMSA-2627-050')).toMatchObject({ fullName: 'Existing Member' });
    expect(await repo.findMemberById('NVMSA-2627-051')).toMatchObject({ fullName: 'New Member One' });
    expect(await repo.findMemberById('NVMSA-2627-052')).toMatchObject({ fullName: 'New Member Two' });
  });

  it('rejects invalid email, inactive orgUnitId, and missing super_admin reason on commit', async () => {
    const repo = new InMemoryScoringRepository({
      orgUnits: [
        ...SEED_UNITS,
        {
          id: 'OLDUNIT',
          code: 'OLDUNIT',
          name: 'Inactive Unit',
          kind: 'COMMITTEE',
          accentToken: 'slate',
          isActive: false,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      members: seedMembers,
    });

    const service = new MemberIngestionService(
      repo,
      repo,
      repo,
      makeStubExtractor({ source: 'csv', candidates: [], aiUsed: false, aiFallbackReason: null }),
      new ReconciliationChain(),
      makeStubAliasGenerator(),
    );

    const ctx = { requestId: 'req-err', routeKey: 'POST /scoring/admin/registry/ingest/commit' };

    await expect(
      service.commit(
        {
          source: 'csv',
          decisions: [
            {
              clientKey: 'row-bad-email',
              action: 'CREATE',
              fullName: 'Bad Email',
              email: 'not-an-email',
              orgUnitId: 'SCORA',
              membershipStatus: 'ACTIVE',
              searchAliases: [],
            },
          ],
        },
        MANAGER_ACTOR,
        ctx,
      ),
    ).rejects.toThrow(ValidationError);

    await expect(
      service.commit(
        {
          source: 'csv',
          decisions: [
            {
              clientKey: 'row-bad-unit',
              action: 'CREATE',
              fullName: 'Inactive Unit Member',
              email: 'valid@nvmsa.org',
              orgUnitId: 'OLDUNIT',
              membershipStatus: 'ACTIVE',
              searchAliases: [],
            },
          ],
        },
        MANAGER_ACTOR,
        ctx,
      ),
    ).rejects.toThrow(ValidationError);

    await expect(
      service.commit(
        {
          source: 'csv',
          reason: 'no',
          decisions: [
            {
              clientKey: 'row-skip',
              action: 'SKIP',
              email: '',
              orgUnitId: '',
              fullName: '',
              membershipStatus: 'ACTIVE',
              searchAliases: [],
            },
          ],
        },
        SUPER_ADMIN_ACTOR,
        ctx,
      ),
    ).rejects.toThrow(ValidationError);

    expect(repo.auditLogs).toHaveLength(0);
  });

  it('replays safely on duplicate Idempotency-Key without double-writing', async () => {
    const repo = new InMemoryScoringRepository({ orgUnits: SEED_UNITS, members: seedMembers });
    const service = new MemberIngestionService(
      repo,
      repo,
      repo,
      makeStubExtractor({ source: 'csv', candidates: [], aiUsed: false, aiFallbackReason: null }),
      new ReconciliationChain(),
      makeStubAliasGenerator(),
      undefined,
      () => new Date(NOW_ISO),
    );

    const payload = {
      source: 'csv' as const,
      decisions: [
        {
          clientKey: 'row-1',
          action: 'CREATE' as const,
          fullName: 'Replay Safe Member',
          email: 'replay@nvmsa.org',
          orgUnitId: 'SCORA',
          membershipStatus: 'ACTIVE' as const,
          searchAliases: ['عضو جديد'],
        },
      ],
    };
    const ctx = {
      requestId: 'req-idemp',
      idempotencyKey: 'idem-ingest-001',
      routeKey: 'POST /scoring/admin/registry/ingest/commit',
    };

    const first = await service.commit(payload, MANAGER_ACTOR, ctx);
    expect(first.created).toBe(1);
    expect(first.replayed).toBeUndefined();

    const second = await service.commit(payload, MANAGER_ACTOR, ctx);
    expect(second.replayed).toBe(true);
    expect(second.createdIds).toEqual(first.createdIds);
    expect(repo.membersMap.size).toBe(seedMembers.length + 1);
    expect(repo.auditLogs).toHaveLength(1);
  });

  it('auditMissingAliases returns ENRICH_EXISTING items for members lacking opposite-script aliases', async () => {
    const repo = new InMemoryScoringRepository({
      orgUnits: SEED_UNITS,
      members: [
        // Already covered (English + Arabic alias)
        makeMember({
          id: 'NVMSA-2627-001',
          fullName: 'Ahmed Hassan',
          email: 'ahmed@nvmsa.org',
          searchAliasesJson: JSON.stringify(['أحمد حسن']),
        }),
        // Missing Arabic alias
        makeMember({
          id: 'NVMSA-2627-002',
          fullName: 'Mona Ibrahim',
          email: 'mona@nvmsa.org',
          searchAliasesJson: JSON.stringify([]),
        }),
        // Arabic name missing English alias
        makeMember({
          id: 'NVMSA-2627-003',
          fullName: 'كريم سامي',
          email: 'karim@nvmsa.org',
          searchAliasesJson: JSON.stringify([]),
        }),
      ],
    });

    const llmSpy = vi.fn();
    const aliasGenerator = makeStubAliasGenerator(
      {
        'Mona Ibrahim': ['منى إبراهيم'],
        'كريم سامي': ['Karim Samy'],
      },
      llmSpy,
    );

    const service = new MemberIngestionService(
      repo,
      repo,
      repo,
      makeStubExtractor({ source: 'csv', candidates: [], aiUsed: false, aiFallbackReason: null }),
      new ReconciliationChain(),
      aliasGenerator,
    );

    const audit = await service.auditMissingAliases(MANAGER_ACTOR);
    expect(() => IngestAnalyzeResponseSchema.parse(audit)).not.toThrow();
    expect(audit.source).toBe('alias_audit');
    expect(audit.aiUsed).toBe(true);
    expect(audit.summary).toEqual({
      total: 2,
      needsDecision: 0,
      createNew: 0,
      enrichExisting: 2,
      noChange: 0,
    });
    expect(audit.items.map((item) => item.matchedMember?.id).sort()).toEqual([
      'NVMSA-2627-002',
      'NVMSA-2627-003',
    ]);
    expect(audit.items.every((item) => item.bucket === 'ENRICH_EXISTING')).toBe(true);
    expect(audit.items.every((item) => item.defaultAction === 'UPDATE')).toBe(true);

    // Zero email PII sent during audit
    const sentPayload = JSON.stringify(llmSpy.mock.calls);
    expect(sentPayload).not.toContain('@');
  });

  it('rejects duplicate UPDATE decisions targeting the same member ID in a single commit', async () => {
    const repo = new InMemoryScoringRepository({ orgUnits: SEED_UNITS, members: seedMembers });
    const service = new MemberIngestionService(
      repo,
      repo,
      repo,
      makeStubExtractor({ source: 'csv', candidates: [], aiUsed: false, aiFallbackReason: null }),
      new ReconciliationChain(),
      makeStubAliasGenerator(),
    );

    await expect(
      service.commit(
        {
          source: 'csv',
          decisions: [
            {
              clientKey: 'row-1',
              action: 'UPDATE',
              targetMemberId: 'NVMSA-2627-010',
              fullName: 'Ahmed Mohamed Hassan',
              email: 'ahmed.hassan@nvmsa.org',
              orgUnitId: 'SCORP',
              membershipStatus: 'ACTIVE',
              searchAliases: ['alias one'],
            },
            {
              clientKey: 'row-2',
              action: 'UPDATE',
              targetMemberId: 'nvmsa-2627-010',
              fullName: 'Ahmed Mohamed Hassan',
              email: 'ahmed.hassan@nvmsa.org',
              orgUnitId: 'SCOME',
              membershipStatus: 'ACTIVE',
              searchAliases: ['alias two'],
            },
          ],
        },
        MANAGER_ACTOR,
        { requestId: 'req-dup-upd', routeKey: 'POST /scoring/admin/registry/ingest/commit' },
      ),
    ).rejects.toThrow(ValidationError);

    expect(repo.auditLogs).toHaveLength(0);
    expect((await repo.findMemberById('NVMSA-2627-010'))!.orgUnitId).toBe('SCORA');
  });

  it('fails loudly when the member directory hits the 500-member ingestion safety cap', async () => {
    const oversized = Array.from({ length: 500 }, (_, i) =>
      makeMember({
        id: `NVMSA-2627-${String(i + 1).padStart(3, '0')}`,
        fullName: `Member ${i + 1}`,
        email: `member${i + 1}@nvmsa.org`,
      }),
    );
    const repo = new InMemoryScoringRepository({ orgUnits: SEED_UNITS, members: oversized });
    const service = new MemberIngestionService(
      repo,
      repo,
      repo,
      makeStubExtractor({ source: 'csv', candidates: [], aiUsed: false, aiFallbackReason: null }),
      new ReconciliationChain(),
      makeStubAliasGenerator(),
    );

    await expect(
      service.analyze({ kind: 'text', rawText: 'x', mode: 'auto' }, MANAGER_ACTOR),
    ).rejects.toThrow('Member directory exceeds ingestion safety cap (500 members)');
    await expect(
      service.commit(
        {
          source: 'csv',
          decisions: [
            {
              clientKey: 'row-1',
              action: 'SKIP',
              email: '',
              orgUnitId: '',
              fullName: '',
              membershipStatus: 'ACTIVE',
              searchAliases: [],
            },
          ],
        },
        MANAGER_ACTOR,
        { requestId: 'req-cap', routeKey: 'POST /scoring/admin/registry/ingest/commit' },
      ),
    ).rejects.toThrow('Member directory exceeds ingestion safety cap (500 members)');
    await expect(service.auditMissingAliases(MANAGER_ACTOR)).rejects.toThrow(
      'Member directory exceeds ingestion safety cap (500 members)',
    );
  });

  it('recomputes scoringEligible when membershipStatus changes on analyze and commit, and preserves it when unchanged', async () => {
    const repo = new InMemoryScoringRepository({
      orgUnits: SEED_UNITS,
      members: [
        makeMember({
          id: 'NVMSA-2627-020',
          fullName: 'Omar Fathy',
          email: 'omar.fathy@nvmsa.org',
          orgUnitId: 'SCORA',
          membershipStatus: 'ACTIVE',
          scoringEligible: true,
        }),
        makeMember({
          id: 'NVMSA-2627-021',
          fullName: 'Hana Mostafa',
          email: 'hana.mostafa@nvmsa.org',
          orgUnitId: 'SCOPE',
          membershipStatus: 'ACTIVE',
          scoringEligible: false,
        }),
      ],
    });

    const extractor = makeStubExtractor({
      source: 'csv',
      aiUsed: false,
      aiFallbackReason: null,
      candidates: [
        {
          id: 'NVMSA-2627-020',
          fullName: 'Omar Fathy',
          email: 'omar.fathy@nvmsa.org',
          orgUnitId: 'SCORA',
          membershipStatus: 'ALUMNI',
          rawSnippet: 'NVMSA-2627-020, Omar Fathy, ALUMNI',
        },
        {
          id: 'NVMSA-2627-021',
          fullName: 'Hana Mostafa',
          email: 'hana.mostafa@nvmsa.org',
          orgUnitId: 'SCORP',
          rawSnippet: 'NVMSA-2627-021, Hana Mostafa, SCORP',
        },
      ],
    });

    const service = new MemberIngestionService(
      repo,
      repo,
      repo,
      extractor,
      new ReconciliationChain(),
      makeStubAliasGenerator(),
      undefined,
      () => new Date(NOW_ISO),
    );

    const analysis = await service.analyze(
      { kind: 'file', filename: 'status.csv', bytes: new Uint8Array([1]) },
      MANAGER_ACTOR,
    );
    expect(analysis.items[0]!.proposed.membershipStatus).toBe('ALUMNI');
    expect(analysis.items[0]!.proposed.scoringEligible).toBe(false);
    expect(analysis.items[1]!.proposed.membershipStatus).toBe('ACTIVE');
    expect(analysis.items[1]!.proposed.scoringEligible).toBe(false);

    await service.commit(
      {
        source: 'csv',
        decisions: [
          {
            clientKey: 'row-1',
            action: 'UPDATE',
            targetMemberId: 'NVMSA-2627-020',
            fullName: 'Omar Fathy',
            email: 'omar.fathy@nvmsa.org',
            orgUnitId: 'SCORA',
            membershipStatus: 'ALUMNI',
            searchAliases: [],
          },
          {
            clientKey: 'row-2',
            action: 'UPDATE',
            targetMemberId: 'NVMSA-2627-021',
            fullName: 'Hana Mostafa',
            email: 'hana.mostafa@nvmsa.org',
            orgUnitId: 'SCORP',
            membershipStatus: 'ACTIVE',
            searchAliases: [],
          },
        ],
      },
      MANAGER_ACTOR,
      { requestId: 'req-status-flip', routeKey: 'POST /scoring/admin/registry/ingest/commit' },
    );

    const omar = await repo.findMemberById('NVMSA-2627-020');
    expect(omar!.membershipStatus).toBe('ALUMNI');
    expect(omar!.scoringEligible).toBe(false);

    const hana = await repo.findMemberById('NVMSA-2627-021');
    expect(hana!.membershipStatus).toBe('ACTIVE');
    expect(hana!.scoringEligible).toBe(false);
  });

  it('blocks non-super_admin email change on a member holding capabilities the actor lacks and aborts atomically', async () => {
    const repo = new InMemoryScoringRepository({
      orgUnits: SEED_UNITS,
      members: [
        makeMember({
          id: 'NVMSA-2627-030',
          fullName: 'Privileged Approver',
          email: 'approver@nvmsa.org',
          roleTier: 'member',
        }),
        makeMember({
          id: 'NVMSA-2627-031',
          fullName: 'Regular Member',
          email: 'regular@nvmsa.org',
          roleTier: 'member',
        }),
      ],
    });
    repo.memberSecurityContexts.set('NVMSA-2627-030', {
      activeSeatTier: null,
      effectiveCapabilities: {
        ...getCapabilitiesForTier('member'),
        canApproveScores: true,
      },
    });

    const registrarActor: SeatSessionUser = {
      ...makeActor('officer_sc', 'REGISTRAR'),
      capabilities: {
        ...getCapabilitiesForTier('officer_sc'),
        canManageScoringRegistry: true,
        canApproveScores: false,
      },
    };

    const service = new MemberIngestionService(
      repo,
      repo,
      repo,
      makeStubExtractor({ source: 'csv', candidates: [], aiUsed: false, aiFallbackReason: null }),
      new ReconciliationChain(),
      makeStubAliasGenerator(),
      undefined,
      () => new Date(NOW_ISO),
    );

    let caught: unknown;
    try {
      await service.commit(
        {
          source: 'csv',
          decisions: [
            {
              clientKey: 'row-sibling',
              action: 'UPDATE',
              targetMemberId: 'NVMSA-2627-031',
              fullName: 'Regular Member Updated',
              email: 'regular.new@nvmsa.org',
              orgUnitId: 'SCORA',
              membershipStatus: 'ACTIVE',
              searchAliases: [],
            },
            {
              clientKey: 'row-approver',
              action: 'UPDATE',
              targetMemberId: 'NVMSA-2627-030',
              fullName: 'Privileged Approver',
              email: 'hijacked@nvmsa.org',
              orgUnitId: 'SCORA',
              membershipStatus: 'ACTIVE',
              searchAliases: [],
            },
          ],
        },
        registrarActor,
        { requestId: 'req-cap-guard', routeKey: 'POST /scoring/admin/registry/ingest/commit' },
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    const errors = ((caught as ValidationError).details as { errors: Array<{ clientKey: string; memberId: string | null; message: string }> }).errors;
    expect(errors).toHaveLength(1);
    expect(errors[0]!.clientKey).toBe('row-approver');
    expect(errors[0]!.memberId).toBe('NVMSA-2627-030');
    expect(errors[0]!.message).toContain('canApproveScores');

    expect((await repo.findMemberById('NVMSA-2627-030'))!.email).toBe('approver@nvmsa.org');
    expect((await repo.findMemberById('NVMSA-2627-031'))!.email).toBe('regular@nvmsa.org');
    expect(repo.revokedSessionEmails).toEqual([]);
    expect(repo.auditLogs).toHaveLength(0);
  });

  it('blocks non-super_admin email change on a member with higher/equal roleTier or active linked seat', async () => {
    const repo = new InMemoryScoringRepository({
      orgUnits: SEED_UNITS,
      members: [
        makeMember({
          id: 'NVMSA-2627-040',
          fullName: 'Higher Ranked GA',
          email: 'ga@nvmsa.org',
          roleTier: 'general_assistant',
        }),
        makeMember({
          id: 'NVMSA-2627-042',
          fullName: 'Equal Ranked Coordinator',
          email: 'coord@nvmsa.org',
          roleTier: 'coordinator',
        }),
        makeMember({
          id: 'NVMSA-2627-041',
          fullName: 'Seat Linked Member',
          email: 'seated@nvmsa.org',
          roleTier: 'member',
        }),
      ],
    });
    repo.memberSecurityContexts.set('NVMSA-2627-041', {
      activeSeatTier: 'eb_president',
      effectiveCapabilities: getCapabilitiesForTier('eb_president'),
    });

    const coordinatorRegistrar: SeatSessionUser = {
      ...makeActor('coordinator', 'COORD_REG'),
      capabilities: {
        ...getCapabilitiesForTier('coordinator'),
        canManageScoringRegistry: true,
      },
    };

    const service = new MemberIngestionService(
      repo,
      repo,
      repo,
      makeStubExtractor({ source: 'csv', candidates: [], aiUsed: false, aiFallbackReason: null }),
      new ReconciliationChain(),
      makeStubAliasGenerator(),
      undefined,
      () => new Date(NOW_ISO),
    );

    let caught: unknown;
    try {
      await service.commit(
        {
          source: 'csv',
          decisions: [
            {
              clientKey: 'row-tier',
              action: 'UPDATE',
              targetMemberId: 'NVMSA-2627-040',
              fullName: 'Higher Ranked GA',
              email: 'ga.new@nvmsa.org',
              orgUnitId: 'SCORA',
              membershipStatus: 'ACTIVE',
              searchAliases: [],
            },
            {
              clientKey: 'row-equal-tier',
              action: 'UPDATE',
              targetMemberId: 'NVMSA-2627-042',
              fullName: 'Equal Ranked Coordinator',
              email: 'coord.new@nvmsa.org',
              orgUnitId: 'SCORA',
              membershipStatus: 'ACTIVE',
              searchAliases: [],
            },
            {
              clientKey: 'row-seat',
              action: 'UPDATE',
              targetMemberId: 'NVMSA-2627-041',
              fullName: 'Seat Linked Member',
              email: 'seated.new@nvmsa.org',
              orgUnitId: 'SCORA',
              membershipStatus: 'ACTIVE',
              searchAliases: [],
            },
          ],
        },
        coordinatorRegistrar,
        { requestId: 'req-rank-guard', routeKey: 'POST /scoring/admin/registry/ingest/commit' },
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    const errors = ((caught as ValidationError).details as { errors: Array<{ clientKey: string; memberId: string | null; message: string }> }).errors;
    expect(errors).toHaveLength(3);
    expect(errors.map((e) => e.clientKey)).toEqual(['row-tier', 'row-equal-tier', 'row-seat']);
    expect(errors[0]!.message).toContain('Insufficient rank');
    expect(errors[1]!.message).toContain('Insufficient rank');
    expect(errors[2]!.message).toContain('active seat');

    expect((await repo.findMemberById('NVMSA-2627-040'))!.email).toBe('ga@nvmsa.org');
    expect((await repo.findMemberById('NVMSA-2627-042'))!.email).toBe('coord@nvmsa.org');
    expect((await repo.findMemberById('NVMSA-2627-041'))!.email).toBe('seated@nvmsa.org');
    expect(repo.revokedSessionEmails).toEqual([]);
    expect(repo.auditLogs).toHaveLength(0);
  });

  it('revokes sessions for the previous email on a legitimate lower-ranked UPDATE email change', async () => {
    const repo = new InMemoryScoringRepository({
      orgUnits: SEED_UNITS,
      members: [
        makeMember({
          id: 'NVMSA-2627-050',
          fullName: 'Lower Ranked Member',
          email: 'Old.Email@NVMSA.org',
          roleTier: 'member',
        }),
      ],
    });

    const service = new MemberIngestionService(
      repo,
      repo,
      repo,
      makeStubExtractor({ source: 'csv', candidates: [], aiUsed: false, aiFallbackReason: null }),
      new ReconciliationChain(),
      makeStubAliasGenerator(),
      undefined,
      () => new Date(NOW_ISO),
    );

    const result = await service.commit(
      {
        source: 'csv',
        decisions: [
          {
            clientKey: 'row-legit',
            action: 'UPDATE',
            targetMemberId: 'NVMSA-2627-050',
            fullName: 'Lower Ranked Member',
            email: 'new.email@nvmsa.org',
            orgUnitId: 'SCORA',
            membershipStatus: 'ACTIVE',
            searchAliases: [],
          },
        ],
      },
      MANAGER_ACTOR,
      { requestId: 'req-legit-email', routeKey: 'POST /scoring/admin/registry/ingest/commit' },
    );

    expect(result.updated).toBe(1);
    expect(result.updatedIds).toEqual(['NVMSA-2627-050']);
    expect((await repo.findMemberById('NVMSA-2627-050'))!.email).toBe('new.email@nvmsa.org');
    expect(repo.revokedSessionEmails).toEqual(['old.email@nvmsa.org']);
    expect(repo.auditLogs).toHaveLength(1);
    const diff = JSON.parse(repo.auditLogs[0]!.diffJson) as Record<string, unknown>;
    expect(diff.revokedSessionCount).toBe(1);
  });
});
