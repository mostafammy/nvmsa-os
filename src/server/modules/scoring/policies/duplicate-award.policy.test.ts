import { describe, expect, it, vi } from 'vitest';
import {
  CANONICAL_ORG_UNITS,
  getCapabilitiesForTier,
} from '@shared/constants';
import { normalizeEventOccasion } from '@shared/domain/scoring';
import type { OrgUnit, SeatSessionUser } from '@shared/types';
import { InMemoryAssistantProposalRepository } from '../../assistant/repositories/assistant-proposal.repository';
import { ProposalExecutionService } from '../../assistant/services/proposal-execution.service';
import {
  DuplicateScoreProposalError,
  ProposalPreparationService,
} from '../../assistant/services/proposal-preparation.service';
import { createPrepareScoreChangeTool } from '../../assistant/tools/prepare-score-change.tool';
import { InMemoryScoringRepository } from '../repositories/in-memory-scoring.repository';
import type { EnrichedLedgerRow } from '../repositories/scoring.repository.types';
import type { ScoringMemberRow, ScoringRuleRow } from '../scoring.table';
import { ScoringApprovalService } from '../services/scoring-approval.service';
import { ScoringDisciplineService } from '../services/scoring-discipline.service';
import type {
  AiDuplicateCheckItem,
  AiDuplicateDecision,
  IAiDuplicateAdjudicator,
} from './ai-duplicate-adjudicator.port';
import { createAiDuplicateAdjudicatorFromEnv } from './ai-adjudicators/duplicate-adjudicator.factory';
import { GroqDuplicateAdjudicator } from './ai-adjudicators/groq-duplicate.adjudicator';
import { SemanticDuplicateAwardDetector } from './duplicate-award.policy';
import { HybridDuplicateAwardGuard } from './hybrid-duplicate-guard.service';

const UNITS: OrgUnit[] = CANONICAL_ORG_UNITS.map((u) => ({
  id: u.code,
  code: u.code,
  name: u.name,
  kind: u.kind,
  accentToken: u.accentToken,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}));

const LGA_RULE: ScoringRuleRow = {
  id: 'r-p1-ga',
  ruleCode: 'P1_GA_LOCAL_ATTENDEE',
  pillar: 'REPRESENTATION',
  category: 'General Assembly',
  level: 'LOCAL',
  roleName: 'Attendee',
  levelMultiplierX100: 100,
  roleMultiplierX100: 100,
  baseUnitPointsX100: 600,
  isFlatPoints: false,
  flatPointsX100: null,
  isPrivateDefault: true,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const MEMBERS: ScoringMemberRow[] = [
  {
    id: 'NVMSA-2627-001',
    fullName: 'Mariam Khaled',
    normalizedName: 'mariam khaled',
    searchAliasesJson: '[]',
    email: 'mariam1@nvmsa.org',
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
    fullName: 'Ahmed Yasser',
    normalizedName: 'ahmed yasser',
    searchAliasesJson: '[]',
    email: 'ahmed2@nvmsa.org',
    orgUnitId: 'SCOPH',
    membershipStatus: 'ACTIVE',
    roleTier: 'member',
    scoringEligible: true,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const secGen: SeatSessionUser = {
  id: 'u-sg',
  name: 'SecGen',
  email: 'secgen@nvmsa.org',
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

function makeLedgerRow(overrides: Partial<EnrichedLedgerRow>): EnrichedLedgerRow {
  return {
    id: 'l-1',
    eventId: null,
    eventTitle: null,
    memberId: 'NVMSA-2627-001',
    ruleId: 'r-p1-ga',
    ruleCode: 'P1_GA_LOCAL_ATTENDEE',
    category: 'General Assembly',
    roleName: 'Attendee',
    level: 'LOCAL',
    scoringPeriod: 'TERM-26-27',
    pillar: 'REPRESENTATION',
    entryType: 'DIRECT',
    modifier: 'NONE',
    computedPointsX100: 600,
    status: 'APPROVED',
    isPrivate: true,
    proofUrl: null,
    notes: 'Attendance of NVMSA 1st Local General Assembly (LGA)',
    reversedEntryId: null,
    streakMilestoneKey: null,
    submittedById: 'u-sg',
    reviewedById: 'u-sg',
    reviewedAt: '2026-12-20T10:00:00.000Z',
    createdAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

function setup() {
  const scoringRepo = new InMemoryScoringRepository({
    orgUnits: UNITS,
    rules: [LGA_RULE],
    members: MEMBERS,
  });
  const proposalRepo = new InMemoryAssistantProposalRepository();
  const discipline = new ScoringDisciplineService(
    scoringRepo,
    scoringRepo,
    scoringRepo,
    scoringRepo,
  );
  const approval = new ScoringApprovalService(
    scoringRepo,
    scoringRepo,
    scoringRepo,
    discipline,
  );
  const prep = new ProposalPreparationService(
    proposalRepo,
    scoringRepo,
    scoringRepo,
    scoringRepo,
  );
  const exec = new ProposalExecutionService(
    proposalRepo,
    scoringRepo,
    scoringRepo,
    approval,
    discipline,
  );
  return { scoringRepo, discipline, approval, prep, exec };
}

describe('normalizeEventOccasion & SemanticDuplicateAwardDetector', () => {
  const detector = new SemanticDuplicateAwardDetector();

  it('collapses exact user LGA phrasing and bilingual Arabic phrasing to identical canonical keys', () => {
    const a = normalizeEventOccasion('Attendance of NVMSA 1st Local General Assembly (LGA)');
    const b = normalizeEventOccasion('Attending NVMSA 1st Local GA');
    const c = normalizeEventOccasion('حضور الجمعية العمومية المحلية الأولى');
    expect(a.canonicalKey).toBe('1 assembly general local');
    expect(b.canonicalKey).toBe('1 assembly general local');
    expect(c.canonicalKey).toBe('1 assembly general local');
  });

  it('blocks exact user duplicate and bilingual duplicate', () => {
    const existing = [
      makeLedgerRow({ notes: 'Attendance of NVMSA 1st Local General Assembly (LGA)' }),
    ];
    const enDup = detector.detect(existing, {
      ruleId: 'r-p1-ga',
      notes: 'Attending NVMSA 1st Local GA',
      nowIso: '2026-12-26T10:00:00.000Z',
    });
    expect(enDup.isDuplicate).toBe(true);
    expect(enDup.severity).toBe('EXACT');

    const arDup = detector.detect(existing, {
      ruleId: 'r-p1-ga',
      notes: 'حضور الجمعية العمومية المحلية الأولى',
      nowIso: '2026-12-26T10:00:00.000Z',
    });
    expect(arDup.isDuplicate).toBe(true);
    expect(arDup.severity).toBe('EXACT');
  });

  it('blocks cross-channel duplicate against an approved STANDARD event batch', () => {
    const existing = [
      makeLedgerRow({
        entryType: 'STANDARD',
        eventId: 'ev-1',
        eventTitle: 'NVMSA 1st Local General Assembly',
        notes: null,
      }),
    ];
    const dup = detector.detect(existing, {
      ruleId: 'r-p1-ga',
      eventTitle: '1st Local GA',
      notes: 'Attending NVMSA 1st Local GA',
      nowIso: '2026-12-26T10:00:00.000Z',
    });
    expect(dup.isDuplicate).toBe(true);
    expect(dup.severity).toBe('EXACT');
  });

  it('allows distinct recurring events (different ordinals or months)', () => {
    const firstGa = [makeLedgerRow({ notes: 'Attendance of NVMSA 1st Local GA' })];
    expect(
      detector.detect(firstGa, {
        ruleId: 'r-p1-ga',
        notes: 'Attending NVMSA 2nd Local GA',
        nowIso: '2026-12-26T10:00:00.000Z',
      }).isDuplicate,
    ).toBe(false);

    const mm1 = [makeLedgerRow({ notes: 'Monthly Meeting #1' })];
    expect(
      detector.detect(mm1, {
        ruleId: 'r-p1-ga',
        notes: 'Monthly Meeting #2',
        nowIso: '2026-12-26T10:00:00.000Z',
      }).isDuplicate,
    ).toBe(false);

    const oct = [makeLedgerRow({ notes: 'October General Meeting' })];
    expect(
      detector.detect(oct, {
        ruleId: 'r-p1-ga',
        notes: 'November General Meeting',
        nowIso: '2026-12-26T10:00:00.000Z',
      }).isDuplicate,
    ).toBe(false);
  });

  it('allows re-awarding after an entry has been reversed', () => {
    const existing = [
      makeLedgerRow({ id: 'l-orig', notes: 'Attendance of NVMSA 1st Local General Assembly (LGA)' }),
      makeLedgerRow({
        id: 'l-rev',
        entryType: 'REVERSAL',
        reversedEntryId: 'l-orig',
        computedPointsX100: -600,
        notes: 'Reversal: wrong rule',
      }),
    ];
    expect(
      detector.detect(existing, {
        ruleId: 'r-p1-ga',
        notes: 'Attending NVMSA 1st Local GA',
        nowIso: '2026-12-26T10:00:00.000Z',
      }).isDuplicate,
    ).toBe(false);
  });
});

describe('Duplicate-Award Guard End-to-End (Preparation, Tool, Execution, Discipline)', () => {
  it('blocks single duplicate proposal and returns DUPLICATE_BLOCKED tool payload with no card', async () => {
    const { discipline, prep } = setup();
    await discipline.logDirectPrivateEntry(
      {
        memberId: 'NVMSA-2627-001',
        ruleId: 'r-p1-ga',
        modifier: 'NONE',
        notes: 'Attendance of NVMSA 1st Local General Assembly (LGA)',
      },
      secGen,
    );

    await expect(
      prep.prepareScoreChange(
        {
          operation: 'DIRECT_ENTRY',
          memberId: 'NVMSA-2627-001',
          ruleCode: 'P1_GA_LOCAL_ATTENDEE',
          modifier: 'NONE',
          eventTitle: 'NVMSA 1st Local GA',
          reason: 'Attending NVMSA 1st Local GA',
          allowDuplicates: false,
        },
        secGen,
      ),
    ).rejects.toBeInstanceOf(DuplicateScoreProposalError);

    const tool = createPrepareScoreChangeTool(prep);
    const res = await tool.execute(
      {
        operation: 'DIRECT_ENTRY',
        memberId: 'NVMSA-2627-001',
        ruleCode: 'P1_GA_LOCAL_ATTENDEE',
        modifier: 'NONE',
        eventTitle: 'NVMSA 1st Local GA',
        reason: 'Attending NVMSA 1st Local GA',
        allowDuplicates: false,
      } as never,
      {
        actor: secGen,
        requestId: 'req-1',
        onStatus: () => undefined,
        onArtifact: () => undefined,
        dedupeCache: new Map(),
      },
    );
    expect((res.modelPayload as { status?: string }).status).toBe('DUPLICATE_BLOCKED');
    expect(res.uiArtifacts).toEqual([]);
  });

  it('filters partial-duplicate batch so only net-new members are committed', async () => {
    const { scoringRepo, discipline, prep, exec } = setup();
    await discipline.logDirectPrivateEntry(
      {
        memberId: 'NVMSA-2627-001',
        ruleId: 'r-p1-ga',
        modifier: 'NONE',
        notes: 'Attendance of NVMSA 1st Local General Assembly (LGA)',
      },
      secGen,
    );

    const proposal = await prep.prepareScoreChange(
      {
        operation: 'DIRECT_ENTRY',
        memberIds: ['NVMSA-2627-001', 'NVMSA-2627-002'],
        ruleCode: 'P1_GA_LOCAL_ATTENDEE',
        modifier: 'NONE',
        eventTitle: 'NVMSA 1st Local GA',
        reason: 'Attending NVMSA 1st Local GA',
        allowDuplicates: false,
      },
      secGen,
    );

    expect(proposal.preview.skippedDuplicatesCount).toBe(1);
    expect(proposal.preview.items?.map((i) => ({ id: i.memberId, status: i.status }))).toEqual([
      { id: 'NVMSA-2627-002', status: 'PENDING' },
      { id: 'NVMSA-2627-001', status: 'SKIPPED_DUPLICATE' },
    ]);

    const confirmed = await exec.confirmProposal(proposal.id, secGen);
    expect(confirmed.status).toBe('CONFIRMED');
    expect(confirmed.commitResults?.map((i) => ({ id: i.memberId, status: i.status }))).toEqual([
      { id: 'NVMSA-2627-002', status: 'UPDATED' },
      { id: 'NVMSA-2627-001', status: 'SKIPPED_DUPLICATE' },
    ]);

    // Member 1 stayed at +6 (never double-counted to +12); Member 2 got +6
    expect((await scoringRepo.getMemberSummary('NVMSA-2627-001', 'TERM-26-27'))?.rawTotalX100).toBe(600);
    expect((await scoringRepo.getMemberSummary('NVMSA-2627-002', 'TERM-26-27'))?.rawTotalX100).toBe(600);
  });

  it('defends in depth at ScoringDisciplineService and permits explicit allowDuplicateOverride', async () => {
    const { scoringRepo, discipline } = setup();
    await discipline.logDirectPrivateEntry(
      {
        memberId: 'NVMSA-2627-001',
        ruleId: 'r-p1-ga',
        modifier: 'NONE',
        notes: 'Attendance of NVMSA 1st Local General Assembly (LGA)',
      },
      secGen,
    );

    await expect(
      discipline.logDirectPrivateEntry(
        {
          memberId: 'NVMSA-2627-001',
          ruleId: 'r-p1-ga',
          modifier: 'NONE',
          notes: 'Attending NVMSA 1st Local GA',
        },
        secGen,
      ),
    ).rejects.toThrow('DUPLICATE_LEDGER_ENTRY');

    await discipline.logDirectPrivateEntry(
      {
        memberId: 'NVMSA-2627-001',
        ruleId: 'r-p1-ga',
        modifier: 'NONE',
        notes: 'Attending NVMSA 1st Local GA',
        allowDuplicateOverride: true,
      },
      secGen,
    );

    const lastAudit = scoringRepo.auditLogs[scoringRepo.auditLogs.length - 1];
    expect(JSON.parse(lastAudit?.diffJson ?? '{}').allowDuplicateOverride).toBe(true);
  });
});

function createMockAdjudicator(
  handler: (
    items: readonly AiDuplicateCheckItem[],
    signal: AbortSignal,
  ) => Promise<readonly AiDuplicateDecision[]>,
): IAiDuplicateAdjudicator & { calls: (readonly AiDuplicateCheckItem[])[] } {
  const calls: (readonly AiDuplicateCheckItem[])[] = [];
  return {
    providerName: 'mock-ai-dup',
    calls,
    async adjudicateBatch(items, signal) {
      calls.push(items);
      return handler(items, signal);
    },
  };
}

describe('HybridDuplicateAwardGuard (Layer 1 Deterministic + Layer 2 AI Adjudicator)', () => {
  it('never calls AI for fresh members, exact canonical matches, or ordinal/month conflicts', async () => {
    const ai = createMockAdjudicator(async () => []);
    const guard = new HybridDuplicateAwardGuard(new SemanticDuplicateAwardDetector(), ai);

    const existing = [
      makeLedgerRow({ id: 'l-lga1', notes: 'Attendance of NVMSA 1st Local General Assembly (LGA)' }),
    ];

    const verdicts = await guard.checkBatch([
      {
        memberId: 'NVMSA-2627-002',
        memberName: 'Ahmed',
        ruleId: 'r-p1-ga',
        ruleLabel: 'GA — Attendee',
        notes: 'Attending NVMSA 1st Local GA',
        existingLedger: [],
        nowIso: '2026-12-26T10:00:00.000Z',
      },
      {
        memberId: 'NVMSA-2627-001',
        memberName: 'Mariam',
        ruleId: 'r-p1-ga',
        ruleLabel: 'GA — Attendee',
        notes: 'Attending NVMSA 1st Local GA',
        existingLedger: existing,
        nowIso: '2026-12-26T10:00:00.000Z',
      },
      {
        memberId: 'NVMSA-2627-001',
        memberName: 'Mariam',
        ruleId: 'r-p1-ga',
        ruleLabel: 'GA — Attendee',
        notes: 'Attending 2nd NVMSA LGA',
        existingLedger: existing,
        nowIso: '2026-12-26T10:00:00.000Z',
      },
    ]);

    expect(ai.calls).toHaveLength(0);
    expect(verdicts.map((v) => v.status)).toEqual(['DISTINCT', 'DUPLICATE', 'DISTINCT']);
    if (verdicts[1]?.status === 'DUPLICATE') {
      expect(verdicts[1].source).toBe('deterministic');
    }
  });

  it('routes shared-template distinct workshops to GRAY_ZONE and allows them when AI says DIFFERENT_EVENT', async () => {
    const detector = new SemanticDuplicateAwardDetector();
    const existing = [
      makeLedgerRow({ id: 'l-ws1', notes: 'CB Workshop — Leadership' }),
      makeLedgerRow({ id: 'l-sc1', notes: 'SCOPH Breast Cancer Awareness' }),
    ];

    expect(
      detector.evaluateWithGrayZone(existing, {
        ruleId: 'r-p1-ga',
        notes: 'CB Workshop — Communication',
        nowIso: '2026-12-26T10:00:00.000Z',
      }).outcome,
    ).toBe('GRAY_ZONE');

    const ai = createMockAdjudicator(async (items) =>
      items.map((item) => ({
        itemIndex: item.itemIndex,
        verdict: 'DIFFERENT_EVENT' as const,
        matchedLedgerId: null,
        confidence: 'high' as const,
        score: 0.96,
        rationale: 'Distinct topic/campaign',
      })),
    );
    const guard = new HybridDuplicateAwardGuard(detector, ai);

    const verdicts = await guard.checkBatch([
      {
        memberId: 'NVMSA-2627-001',
        memberName: 'Mariam',
        ruleId: 'r-p1-ga',
        ruleLabel: 'Workshop — Attendee',
        notes: 'CB Workshop — Communication',
        existingLedger: [existing[0]!],
        nowIso: '2026-12-26T10:00:00.000Z',
      },
      {
        memberId: 'NVMSA-2627-001',
        memberName: 'Mariam',
        ruleId: 'r-p1-ga',
        ruleLabel: 'Campaign — Attendee',
        notes: 'SCOPH Diabetes Awareness',
        existingLedger: [existing[1]!],
        nowIso: '2026-12-26T10:00:00.000Z',
      },
    ]);

    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]).toHaveLength(2);
    expect(verdicts.every((v) => v.status === 'DISTINCT')).toBe(true);
  });

  it('catches semantic synonyms like "Midyear LGA" vs "Opening Local General Assembly" via Layer 2 AI', async () => {
    const existing = [makeLedgerRow({ id: 'l-syn1', notes: 'Opening Local General Assembly' })];
    const ai = createMockAdjudicator(async (items) =>
      items.map((item) => ({
        itemIndex: item.itemIndex,
        verdict: 'SAME_EVENT' as const,
        matchedLedgerId: 'l-syn1',
        confidence: 'high' as const,
        score: 0.94,
        rationale: 'Same assembly event',
      })),
    );
    const guard = new HybridDuplicateAwardGuard(new SemanticDuplicateAwardDetector(), ai);

    const [verdict] = await guard.checkBatch([
      {
        memberId: 'NVMSA-2627-001',
        memberName: 'Mariam',
        ruleId: 'r-p1-ga',
        ruleLabel: 'GA — Attendee',
        notes: 'Midyear LGA',
        existingLedger: existing,
        nowIso: '2026-12-26T10:00:00.000Z',
      },
    ]);

    expect(verdict?.status).toBe('DUPLICATE');
    if (verdict?.status === 'DUPLICATE') {
      expect(verdict.source).toBe('ai');
      expect(verdict.existingEntry.ledgerId).toBe('l-syn1');
    }
  });

  it('rejects hallucinated matchedLedgerId and degrades gracefully to POSSIBLE_OVERLAP on AI error', async () => {
    const existing = [makeLedgerRow({ id: 'l-real', notes: 'CB Workshop — Leadership' })];

    const hallucinatingAi = createMockAdjudicator(async (items) =>
      items.map((item) => ({
        itemIndex: item.itemIndex,
        verdict: 'SAME_EVENT' as const,
        matchedLedgerId: 'l-hallucinated-999',
        confidence: 'high' as const,
        score: 0.99,
      })),
    );
    const [hallucinated] = await new HybridDuplicateAwardGuard(
      new SemanticDuplicateAwardDetector(),
      hallucinatingAi,
    ).checkBatch([
      {
        memberId: 'NVMSA-2627-001',
        memberName: 'Mariam',
        ruleId: 'r-p1-ga',
        ruleLabel: 'Workshop',
        notes: 'CB Workshop — Negotiation',
        existingLedger: existing,
        nowIso: '2026-12-26T10:00:00.000Z',
      },
    ]);
    expect(hallucinated?.status).toBe('POSSIBLE_OVERLAP');

    const failingAi = createMockAdjudicator(async () => {
      throw new Error('timeout');
    });
    const [degraded] = await new HybridDuplicateAwardGuard(
      new SemanticDuplicateAwardDetector(),
      failingAi,
    ).checkBatch([
      {
        memberId: 'NVMSA-2627-001',
        memberName: 'Mariam',
        ruleId: 'r-p1-ga',
        ruleLabel: 'Workshop',
        notes: 'CB Workshop — Negotiation',
        existingLedger: existing,
        nowIso: '2026-12-26T10:00:00.000Z',
      },
    ]);
    expect(degraded?.status).toBe('POSSIBLE_OVERLAP');
  });

  it('GroqDuplicateAdjudicator validates JSON via mocked fetch and factory respects env mode', async () => {
    const mockFetch = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  decisions: [
                    {
                      itemIndex: 0,
                      verdict: 'DIFFERENT_EVENT',
                      matchedLedgerId: null,
                      confidence: 'high',
                      score: 0.95,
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
    const groq = new GroqDuplicateAdjudicator({ apiKey: 'gsk_test', fetchFn: mockFetch });
    const out = await groq.adjudicateBatch(
      [
        {
          itemIndex: 0,
          ruleLabel: 'Workshop',
          incomingOccasion: 'Leadership Workshop',
          existingEntries: [
            { ledgerId: 'l-1', occasionText: 'Communication Workshop', createdAt: '2026-12-20T00:00:00Z' },
          ],
        },
      ],
      new AbortController().signal,
    );
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(out[0]?.verdict).toBe('DIFFERENT_EVENT');

    expect(createAiDuplicateAdjudicatorFromEnv({ MEMBER_RESOLVER_PROVIDER: 'off', GEMINI_API_KEY: 'k' })).toBeNull();
    expect(createAiDuplicateAdjudicatorFromEnv({ GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' })?.providerName).toBe('gemini-flash-lite');
    expect(createAiDuplicateAdjudicatorFromEnv({ MEMBER_RESOLVER_PROVIDER: 'groq', GROQ_API_KEY: 'q' })?.providerName).toBe('groq');
  });

  it('catches cross-rule duplicate events (P1_GA vs P2_MEETING) and supports in-place appendMembersToProposal', async () => {
    const p2Rule: ScoringRuleRow = {
      ...LGA_RULE,
      id: 'r-p2-mtg',
      ruleCode: 'P2_MEETING_LOCAL_ATTENDEE',
      pillar: 'MANAGERIAL',
      category: 'Meetings',
      roleName: 'Attendee',
    };
    const member3: ScoringMemberRow = {
      ...MEMBERS[0]!,
      id: 'NVMSA-2627-003',
      fullName: 'Hanaa Amr',
      normalizedName: 'hanaa amr',
      email: 'hanaa3@nvmsa.org',
      orgUnitId: 'SCORP',
    };

    const scoringRepo = new InMemoryScoringRepository({
      orgUnits: UNITS,
      rules: [LGA_RULE, p2Rule],
      members: [...MEMBERS, member3],
    });
    const proposalRepo = new InMemoryAssistantProposalRepository();
    const discipline = new ScoringDisciplineService(
      scoringRepo,
      scoringRepo,
      scoringRepo,
      scoringRepo,
    );
    const approval = new ScoringApprovalService(
      scoringRepo,
      scoringRepo,
      scoringRepo,
      discipline,
    );
    const prep = new ProposalPreparationService(
      proposalRepo,
      scoringRepo,
      scoringRepo,
      scoringRepo,
    );
    const exec = new ProposalExecutionService(
      proposalRepo,
      scoringRepo,
      scoringRepo,
      approval,
      discipline,
    );

    // Existing credit under P1_GA_LOCAL_ATTENDEE
    await discipline.logDirectPrivateEntry(
      {
        memberId: 'NVMSA-2627-001',
        ruleId: 'r-p1-ga',
        modifier: 'NONE',
        notes: 'Attendance of NVMSA 1st Local General Assembly (LGA)',
      },
      secGen,
    );

    // Cross-rule commit-time guard under P2_MEETING_LOCAL_ATTENDEE must block
    await expect(
      discipline.logDirectPrivateEntry(
        {
          memberId: 'NVMSA-2627-001',
          ruleId: 'r-p2-mtg',
          modifier: 'NONE',
          eventTitle: '1st NVMSA Local Assembly (LGA)',
          notes: 'Attending 1st NVMSA Local Assembly (LGA)',
        },
        secGen,
      ),
    ).rejects.toThrow('DUPLICATE_LEDGER_ENTRY');

    // Initial proposal with 1 net-new member (NVMSA-2627-002)
    const initial = await prep.prepareScoreChange(
      {
        operation: 'DIRECT_ENTRY',
        memberIds: ['NVMSA-2627-002'],
        ruleCode: 'P2_MEETING_LOCAL_ATTENDEE',
        modifier: 'NONE',
        eventTitle: '1st NVMSA Local Assembly (LGA)',
        reason: 'Attending 1st NVMSA Local Assembly (LGA)',
      },
      secGen,
    );
    expect(initial.preview.items).toHaveLength(1);

    // In-place merge of disambiguated selections: 1 duplicate (001 under P1_GA!) + 1 net-new (003)
    const updated = await prep.appendMembersToProposal(
      initial.id,
      ['NVMSA-2627-001', 'NVMSA-2627-003'],
      secGen,
    );
    expect(updated.id).toBe(initial.id);
    expect(updated.preview.skippedDuplicatesCount).toBe(1);
    expect(updated.preview.items?.map((i) => ({ id: i.memberId, status: i.status }))).toEqual([
      { id: 'NVMSA-2627-002', status: 'PENDING' },
      { id: 'NVMSA-2627-003', status: 'PENDING' },
      { id: 'NVMSA-2627-001', status: 'SKIPPED_DUPLICATE' },
    ]);

    // Confirm updates ONLY 002 and 003; 001 remains at +6 (never double-counted!)
    const confirmed = await exec.confirmProposal(updated.id, secGen);
    expect(confirmed.status).toBe('CONFIRMED');
    expect((await scoringRepo.getMemberSummary('NVMSA-2627-001', 'TERM-26-27'))?.rawTotalX100).toBe(600);
    expect((await scoringRepo.getMemberSummary('NVMSA-2627-002', 'TERM-26-27'))?.rawTotalX100).toBe(600);
    expect((await scoringRepo.getMemberSummary('NVMSA-2627-003', 'TERM-26-27'))?.rawTotalX100).toBe(600);
  });
});
