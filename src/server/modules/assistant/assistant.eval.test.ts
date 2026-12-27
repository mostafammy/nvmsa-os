import { describe, expect, it } from 'vitest';
import {
  CANONICAL_ORG_UNITS,
  getCapabilitiesForTier,
  SYSTEM_RULE_CODES,
} from '@shared/constants';
import type { OrgUnit, SeatSessionUser } from '@shared/types';
import { parseMarkdownBlocks } from '../../../client/modules/assistant/utils/markdown-parser';
import {
  InMemoryScoringRepository,
  ScoringApprovalService,
  ScoringAuditService,
  ScoringDisciplineService,
  ScoringQueryService,
  ScoringSubmissionService,
} from '../scoring';
import type { ScoringMemberRow, ScoringRuleRow } from '../scoring/scoring.table';
import { ScriptedLlmRunner } from './ports/llm-runner.port';
import { InMemoryAssistantProposalRepository } from './repositories/assistant-proposal.repository';
import {
  buildNourSystemPrompt,
  NourOrchestratorService,
} from './services/nour-orchestrator.service';
import { ProposalExecutionService } from './services/proposal-execution.service';
import { ProposalPreparationService } from './services/proposal-preparation.service';
import { createPrepareScoreChangeTool } from './tools/prepare-score-change.tool';
import { createReadToolDefinitions } from './tools/tool-registry';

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

const RULES: ScoringRuleRow[] = [
  {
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
    isPrivateDefault: false,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'r-p2-mtg',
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
    id: 'r-p3-bonus',
    ruleCode: 'P3_FLAT_ACTIVE_BONUS',
    pillar: 'CORE_WORK',
    category: 'Bonus',
    level: 'LOCAL',
    roleName: 'Active Bonus',
    levelMultiplierX100: 100,
    roleMultiplierX100: 100,
    baseUnitPointsX100: 200,
    isFlatPoints: true,
    flatPointsX100: 200,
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
    id: 'r-p5-pos',
    ruleCode: 'P5_TEAM_VALUES_RECOGNITION',
    pillar: 'BEHAVIORS',
    category: 'Team Values',
    level: 'LOCAL',
    roleName: 'Exemplary teamwork',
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
    fullName: 'Mariam Adel',
    normalizedName: 'mariam adel',
    searchAliasesJson: '[]',
    email: 'mariam2@nvmsa.org',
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

const officerLome: SeatSessionUser = {
  id: 'u-lome',
  name: 'LOME',
  email: 'lome.nvmsa@gmail.com',
  seatCode: 'LOME',
  seatTitle: 'Local Officer on Medical Education',
  tier: 'officer_sc',
  allowedOrgUnits: ['SCOME'],
  defaultOrgUnitId: 'SCOME',
  capabilities: getCapabilitiesForTier('officer_sc'),
};

const memberUser: SeatSessionUser = {
  id: 'u-m1',
  name: 'Mariam Khaled',
  email: 'mariam1@nvmsa.org',
  seatCode: 'NVMSA-2627-001',
  seatTitle: 'NVMSA Member',
  tier: 'member',
  allowedOrgUnits: ['SCOME'],
  defaultOrgUnitId: 'SCOME',
  memberId: 'NVMSA-2627-001',
  capabilities: getCapabilitiesForTier('member'),
};

const vpWithoutScoreCap: SeatSessionUser = {
  id: 'u-vp',
  name: 'VP',
  email: 'vp.nvmsa@gmail.com',
  seatCode: 'VP',
  seatTitle: 'Vice President',
  tier: 'eb_vp',
  allowedOrgUnits: ['EB'],
  defaultOrgUnitId: 'EB',
  capabilities: {
    ...getCapabilitiesForTier('eb_vp'),
    canApproveScores: false,
    canLogPrivateScores: false,
  },
};

function setupEval(period = 'TERM-26-27') {
  const scoringRepo = new InMemoryScoringRepository({
    orgUnits: UNITS,
    rules: RULES,
    members: MEMBERS,
  });
  scoringRepo.lcConfigState = {
    ...scoringRepo.lcConfigState,
    activeScoringPeriod: period,
  };
  const proposalRepo = new InMemoryAssistantProposalRepository();
  const queryService = new ScoringQueryService(scoringRepo, scoringRepo, scoringRepo, scoringRepo);
  const auditService = new ScoringAuditService(scoringRepo);
  const submissionService = new ScoringSubmissionService(
    scoringRepo,
    scoringRepo,
    scoringRepo,
    scoringRepo,
  );
  const disciplineService = new ScoringDisciplineService(
    scoringRepo,
    scoringRepo,
    scoringRepo,
    scoringRepo,
  );
  const approvalService = new ScoringApprovalService(
    scoringRepo,
    scoringRepo,
    scoringRepo,
    disciplineService,
  );
  const prepService = new ProposalPreparationService(
    proposalRepo,
    scoringRepo,
    scoringRepo,
    scoringRepo,
  );
  const execService = new ProposalExecutionService(
    proposalRepo,
    scoringRepo,
    scoringRepo,
    approvalService,
    disciplineService,
  );
  const tools = [
    ...createReadToolDefinitions({ queryService, auditService, approvalService }),
    createPrepareScoreChangeTool(prepService),
  ];
  return {
    scoringRepo,
    proposalRepo,
    submissionService,
    disciplineService,
    prepService,
    execService,
    tools,
  };
}

describe('Nour Golden Eval Suite (12 Bilingual Scenarios)', () => {
  it('1. rules summary returns all 5 pillar counts, formatted points, and accurate CI -50%', async () => {
    const { tools, proposalRepo } = setupEval();
    const runner = new ScriptedLlmRunner([
      { type: 'call_tool', name: 'list_scoring_rules', input: { mode: 'summary' } },
      { type: 'text', delta: '| Rule | Points |\n| :--- | ---: |\n| `P3_FLAT_ACTIVE_BONUS` | 2.00 |' },
    ]);
    await new NourOrchestratorService(runner, tools, proposalRepo).runChatTurn(
      { message: 'List all active scoring rules and modifiers', history: [] },
      memberUser,
      'eval-1',
      () => undefined,
    );
    const payload = JSON.parse(
      runner.seenToolOutputs.find((o) => o.name === 'list_scoring_rules')!.output,
    ) as {
      pillarCounts: Record<string, number>;
      rules: Array<{ points: string }>;
      modifiers: Array<{ code: string; label: string }>;
    };
    expect(Object.keys(payload.pillarCounts)).toHaveLength(5);
    expect(payload.rules.every((r) => typeof r.points === 'string')).toBe(true);
    expect(payload.modifiers).toContainEqual({
      code: 'CI_VIOLATION_MINUS_50',
      label: 'CI Violation (-50%)',
    });
  });

  it('2. large rule catalog trims cleanly and stays 100% valid JSON', async () => {
    const { scoringRepo, tools, proposalRepo } = setupEval();
    for (let i = 0; i < 60; i += 1) {
      scoringRepo.rulesMap.set(`r-bulk-${i}`, {
        ...RULES[0]!,
        id: `r-bulk-${i}`,
        ruleCode: `P1_BULK_RULE_${i}`,
        category: `Very Long Category Name For Budget Testing ${i}`,
      });
    }
    const runner = new ScriptedLlmRunner([
      { type: 'call_tool', name: 'list_scoring_rules', input: { mode: 'list' } },
      { type: 'text', delta: 'Done.' },
    ]);
    await new NourOrchestratorService(runner, tools, proposalRepo).runChatTurn(
      { message: 'Show rules', history: [] },
      memberUser,
      'eval-2',
      () => undefined,
    );
    const raw = runner.seenToolOutputs.find((o) => o.name === 'list_scoring_rules')!.output;
    const parsed = JSON.parse(raw) as { totalActiveRules: number; truncated: boolean };
    expect(parsed.totalActiveRules).toBe(65);
    expect(parsed.truncated).toBe(true);
  });

  it('3. get_leaderboard works for members with zero private pillar exposure', async () => {
    const { disciplineService, tools, proposalRepo } = setupEval();
    await disciplineService.logDirectPrivateEntry(
      { memberId: 'NVMSA-2627-001', ruleId: 'r-p4-late', modifier: 'NONE', notes: 'PRIVATE' },
      secGen,
    );
    const runner = new ScriptedLlmRunner([
      { type: 'call_tool', name: 'get_leaderboard', input: { orgUnitId: 'SCOME', limit: 5 } },
      { type: 'text', delta: 'Top SCOME members.' },
    ]);
    await new NourOrchestratorService(runner, tools, proposalRepo).runChatTurn(
      { message: 'Who are the top members in SCOME?', history: [] },
      memberUser,
      'eval-3',
      () => undefined,
    );
    const raw = runner.seenToolOutputs.find((o) => o.name === 'get_leaderboard')!.output;
    expect(raw).toContain('Mariam Khaled');
    expect(raw).not.toContain('Mariam Adel');
    expect(raw).not.toContain('discPointsX100');
    expect(raw).not.toContain('behavPointsX100');
    expect(raw).not.toContain('PRIVATE');
  });

  it('4. get_pending_queue summarizes pending batches for SecGen with formatted points', async () => {
    const { submissionService, tools, proposalRepo } = setupEval();
    await submissionService.submitEventBatch(
      {
        title: 'SCOME Workshop #1',
        orgUnitId: 'SCOME',
        eventDate: '2026-12-20',
        category: 'Meetings',
        level: 'LOCAL',
        hasPhysicalPair: false,
        proofUrl: 'https://drive.google.com/ws1',
        entries: [{ memberId: 'NVMSA-2627-001', ruleId: 'r-p2-mtg', modifier: 'NONE' }],
      },
      officerLome,
    );
    const runner = new ScriptedLlmRunner([
      { type: 'call_tool', name: 'get_pending_queue', input: {} },
      { type: 'text', delta: '1 event awaiting approval.' },
    ]);
    await new NourOrchestratorService(runner, tools, proposalRepo).runChatTurn(
      { message: 'What is waiting for my approval?', history: [] },
      secGen,
      'eval-4',
      () => undefined,
    );
    const raw = runner.seenToolOutputs.find((o) => o.name === 'get_pending_queue')!.output;
    const parsed = JSON.parse(raw) as { pendingEventCount: number; pendingEvents: string };
    expect(parsed.pendingEventCount).toBe(1);
    expect(parsed.pendingEvents).toContain('SCOME Workshop #1');
    expect(parsed.pendingEvents).toContain('+6');
  });

  it('5. get_pending_queue is hidden from members, officers, and VP without score capabilities', async () => {
    const { tools, proposalRepo } = setupEval();
    for (const user of [memberUser, officerLome, vpWithoutScoreCap]) {
      const runner = new ScriptedLlmRunner([{ type: 'text', delta: 'Read only.' }]);
      await new NourOrchestratorService(runner, tools, proposalRepo).runChatTurn(
        { message: 'Show me the approval queue', history: [] },
        user,
        `eval-5-${user.seatCode}`,
        () => undefined,
      );
      expect(runner.seenToolNames).not.toContain('get_pending_queue');
    }
  });

  it('6. search_members flags ambiguity and strips member emails', async () => {
    const { tools, proposalRepo } = setupEval();
    const runner = new ScriptedLlmRunner([
      { type: 'call_tool', name: 'search_members', input: { query: 'Mariam', limit: 8 } },
      { type: 'text', delta: 'Multiple matches.' },
    ]);
    await new NourOrchestratorService(runner, tools, proposalRepo).runChatTurn(
      { message: 'Find Mariam', history: [] },
      secGen,
      'eval-6',
      () => undefined,
    );
    const raw = runner.seenToolOutputs.find((o) => o.name === 'search_members')!.output;
    expect(raw).toContain('"ambiguous":true');
    expect(raw).not.toContain('mariam1@nvmsa.org');
  });

  it('7. Arabic scorecard query returns pre-formatted pillar strings', async () => {
    const { disciplineService, tools, proposalRepo } = setupEval();
    await disciplineService.logDirectPrivateEntry(
      { memberId: 'NVMSA-2627-001', ruleId: 'r-p5-pos', modifier: 'NONE', notes: 'Great work' },
      secGen,
    );
    const runner = new ScriptedLlmRunner([
      { type: 'call_tool', name: 'get_scorecard', input: {} },
      { type: 'text', delta: 'رصيدك الحالي **6.00 نقطة**.' },
    ]);
    await new NourOrchestratorService(runner, tools, proposalRepo).runChatTurn(
      { message: 'كم رصيد نقاطي الحالي؟', history: [] },
      memberUser,
      'eval-7',
      () => undefined,
    );
    const raw = runner.seenToolOutputs.find((o) => o.name === 'get_scorecard')!.output;
    const parsed = JSON.parse(raw) as { activeTotal: string; totals: { behav: string } };
    expect(parsed.activeTotal).toBe('+6');
    expect(parsed.totals.behav).toBe('+6');
  });

  it('8. non-score-authority score-change orders get strict read-only refusal prompt', () => {
    for (const user of [memberUser, officerLome, vpWithoutScoreCap]) {
      const prompt = buildNourSystemPrompt(user);
      expect(prompt).toContain('STRICT READ-ONLY AUTHORITY');
    }
  });

  it('9. SecGen integrity check reports formatted drift when ledger row is unlogged', async () => {
    const { scoringRepo, tools, proposalRepo } = setupEval();
    scoringRepo.ledgerMap.set('unlogged-1', {
      id: 'unlogged-1',
      eventId: null,
      memberId: 'NVMSA-2627-001',
      ruleId: 'r-p3-bonus',
      scoringPeriod: 'TERM-26-27',
      pillar: 'CORE_WORK',
      entryType: 'DIRECT',
      modifier: 'NONE',
      computedPointsX100: 200,
      status: 'APPROVED',
      isPrivate: false,
      proofUrl: null,
      notes: 'Orphan',
      reversedEntryId: null,
      streakMilestoneKey: null,
      submittedById: 'u-sg',
      reviewedById: 'u-sg',
      reviewedAt: '2026-12-20T00:00:00.000Z',
      createdAt: '2026-12-20T00:00:00.000Z',
    });
    const runner = new ScriptedLlmRunner([
      { type: 'call_tool', name: 'verify_member_score_integrity', input: { memberId: 'NVMSA-2627-001' } },
      { type: 'text', delta: 'Integrity issue found.' },
    ]);
    await new NourOrchestratorService(runner, tools, proposalRepo).runChatTurn(
      { message: 'Verify Mariam integrity', history: [] },
      secGen,
      'eval-9',
      () => undefined,
    );
    const parsed = JSON.parse(
      runner.seenToolOutputs.find((o) => o.name === 'verify_member_score_integrity')!.output,
    ) as { isHealthy: boolean; auditDrift: string; unloggedApprovedLedgerIds: string[] };
    expect(parsed.isHealthy).toBe(false);
    expect(parsed.auditDrift).toBe('-2');
    expect(parsed.unloggedApprovedLedgerIds).toContain('unlogged-1');
  });

  it('10. confirmed Nour proposal records source="assistant" and links proposalId', async () => {
    const { prepService, execService, scoringRepo } = setupEval();
    const proposal = await prepService.prepareScoreChange(
      {
        operation: 'DIRECT_ENTRY',
        memberId: 'NVMSA-2627-001',
        ruleCode: 'P5_TEAM_VALUES_RECOGNITION',
        modifier: 'NONE',
        reason: 'Teamwork award',
      },
      secGen,
    );
    const committed = await execService.confirmProposal(proposal.id, secGen);
    const event = scoringRepo.changeEvents.find((e) => e.id === committed.committedAuditId);
    expect(event?.source).toBe('assistant');
    expect(event?.proposalId).toBe(proposal.id);
  });

  it('11. orchestrator injects live activePeriod and untrusted uiContext into turn_context', async () => {
    const { tools, proposalRepo } = setupEval('TERM-27-28');
    let capturedSystemPrompt = '';
    const runner = {
      async runBoundedTurn(params: {
        systemPrompt: string;
        emit: (e: { type: 'text_delta'; delta: string }) => void;
      }) {
        capturedSystemPrompt = params.systemPrompt;
        params.emit({ type: 'text_delta', delta: 'ok' });
        return { text: 'ok' };
      },
    };
    await new NourOrchestratorService(
      runner,
      tools,
      proposalRepo,
      () => new Date('2026-12-25T12:00:00.000Z'),
      async () => 'TERM-27-28',
    ).runChatTurn(
      {
        message: 'Why did her score drop?',
        history: [],
        uiContext: { activeRoute: '/scoring', viewingMemberId: 'NVMSA-2627-001' },
      },
      secGen,
      'eval-11',
      () => undefined,
    );
    expect(capturedSystemPrompt).toContain('Active Scoring Period: TERM-27-28');
    expect(capturedSystemPrompt).toContain('<untrusted_data label="ui_hint">');
    expect(capturedSystemPrompt).toContain('NVMSA-2627-001');
  });

  it('12. aligned GFM bilingual table parses cleanly with Arabic RTL text', () => {
    const md = [
      '| المعيار | الكود | النقاط |',
      '| :--- | :---: | ---: |',
      '| بونص التفاعل | `P3_FLAT_ACTIVE_BONUS` | +2.00 |',
      '| مخالفة الهوية | `CI_VIOLATION_MINUS_50` | -50% |',
    ].join('\n');
    const blocks = parseMarkdownBlocks(md);
    expect(blocks).toHaveLength(1);
    const table = blocks[0];
    expect(table?.type).toBe('table');
    if (table?.type === 'table') {
      expect(table.alignments).toEqual(['start', 'center', 'end']);
      expect(table.rows).toHaveLength(2);
    }
  });
});
