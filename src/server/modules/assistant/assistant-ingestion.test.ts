import { describe, expect, it } from 'vitest';
import {
  CANONICAL_ORG_UNITS,
  getCapabilitiesForTier,
} from '@shared/constants';
import type {
  AssistantUiArtifact,
  IngestAnalyzeResponse,
  OrgUnit,
  PrepareMemberIngestionToolInput,
  SeatSessionUser,
} from '@shared/types';
import {
  ForbiddenError,
  ValidationError,
} from '../../core/errors/domain-errors';
import {
  HybridAiMemberAliasGenerator,
  InMemoryScoringRepository,
  InputExtractorDispatcher,
  MemberIngestionService,
  ReconciliationChain,
  ScoringApprovalService,
  ScoringDisciplineService,
  type ExtractionResult,
  type IInputExtractorStrategy,
} from '../scoring';
import { DeterministicMemberAliasGenerator } from '../scoring/ports/member-alias-generator.port';
import type { ScoringMemberRow } from '../scoring/scoring.table';
import { canConfirmProposal, canPrepareMemberIngestion, canUseTool } from './assistant.policy';
import { InMemoryAssistantProposalRepository } from './repositories/assistant-proposal.repository';
import { ProposalExecutionService } from './services/proposal-execution.service';
import {
  NOUR_INLINE_INGEST_MAX_ITEMS,
  ProposalPreparationService,
} from './services/proposal-preparation.service';
import { createPrepareMemberIngestionTool } from './tools/prepare-member-ingestion.tool';
import type { AssistantToolDefinition } from './tools/tool-registry';

const NOW_ISO = '2026-12-26T10:00:00.000Z';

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

const SEED_MEMBERS: ScoringMemberRow[] = [
  {
    id: 'NVMSA-2627-001',
    fullName: 'Salma Hassan',
    normalizedName: 'salma hassan',
    searchAliasesJson: '[]',
    email: 'salma.hassan@nvmsa.org',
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
    fullName: 'Omar Tarek',
    normalizedName: 'omar tarek',
    searchAliasesJson: '[]',
    email: 'omar.tarek@nvmsa.org',
    orgUnitId: 'SCOPH',
    membershipStatus: 'ACTIVE',
    roleTier: 'member',
    scoringEligible: true,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const secGenUser: SeatSessionUser = {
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

const otherManagerUser: SeatSessionUser = {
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
    canManageScoringRegistry: true,
  },
};

const memberUser: SeatSessionUser = {
  id: 'u-m1',
  name: 'Salma Hassan',
  email: 'salma.hassan@nvmsa.org',
  seatCode: 'NVMSA-2627-001',
  seatTitle: 'NVMSA Member',
  tier: 'member',
  allowedOrgUnits: ['SCOME'],
  defaultOrgUnitId: 'SCOME',
  memberId: 'NVMSA-2627-001',
  capabilities: getCapabilitiesForTier('member'),
};

function makeStubExtractor(result: ExtractionResult): InputExtractorDispatcher {
  const strategy: IInputExtractorStrategy = {
    canHandle: () => true,
    extract: async () => result,
  };
  return new InputExtractorDispatcher({ strategies: [strategy] });
}

function setupIngestion(
  extraction: ExtractionResult,
  members: ScoringMemberRow[] = SEED_MEMBERS,
) {
  let currentTime = new Date(NOW_ISO);
  const clock = () => currentTime;
  const setClock = (iso: string) => {
    currentTime = new Date(iso);
  };

  const scoringRepo = new InMemoryScoringRepository({
    orgUnits: UNITS,
    rules: [],
    members: members.map((m) => ({ ...m })),
  });
  const proposalRepo = new InMemoryAssistantProposalRepository();
  const extractor = makeStubExtractor(extraction);
  const reconciler = new ReconciliationChain();
  const aliasGenerator = new HybridAiMemberAliasGenerator({
    fallback: new DeterministicMemberAliasGenerator(),
  });
  const ingestionService = new MemberIngestionService(
    scoringRepo,
    scoringRepo,
    scoringRepo,
    extractor,
    reconciler,
    aliasGenerator,
    undefined,
    clock,
  );
  const disciplineService = new ScoringDisciplineService(
    scoringRepo,
    scoringRepo,
    scoringRepo,
    scoringRepo,
    undefined,
    undefined,
    clock,
  );
  const approvalService = new ScoringApprovalService(
    scoringRepo,
    scoringRepo,
    scoringRepo,
    disciplineService,
    undefined,
    clock,
  );
  const prepService = new ProposalPreparationService(
    proposalRepo,
    scoringRepo,
    scoringRepo,
    scoringRepo,
    clock,
    undefined,
    undefined,
    ingestionService,
  );
  const execService = new ProposalExecutionService(
    proposalRepo,
    scoringRepo,
    scoringRepo,
    approvalService,
    disciplineService,
    clock,
    false,
    ingestionService,
  );
  const tool = createPrepareMemberIngestionTool(
    prepService,
  ) as unknown as AssistantToolDefinition<PrepareMemberIngestionToolInput>;

  return {
    scoringRepo,
    proposalRepo,
    ingestionService,
    prepService,
    execService,
    tool,
    clock,
    setClock,
  };
}

describe('Nour Conversational Member Ingestion (prepare_member_ingestion)', () => {
  it('enforces canManageScoringRegistry policy on tool access and proposal confirmation', () => {
    expect(canPrepareMemberIngestion(memberUser)).toBe(false);
    expect(canUseTool(memberUser, 'prepare_member_ingestion')).toBe(false);
    expect(canPrepareMemberIngestion(secGenUser)).toBe(true);
    expect(canUseTool(secGenUser, 'prepare_member_ingestion')).toBe(true);
    expect(
      canConfirmProposal(secGenUser, { actorId: secGenUser.id, operation: 'INGEST_MEMBERS' }),
    ).toBe(true);
    expect(
      canConfirmProposal(otherManagerUser, {
        actorId: secGenUser.id,
        operation: 'INGEST_MEMBERS',
      }),
    ).toBe(false);
    expect(
      canConfirmProposal(otherManagerUser, {
        actorId: otherManagerUser.id,
        operation: 'INGEST_MEMBERS',
      }),
    ).toBe(true);
    expect(
      canConfirmProposal(memberUser, { actorId: memberUser.id, operation: 'INGEST_MEMBERS' }),
    ).toBe(false);
  });

  it('creates an INGEST_MEMBERS proposal for a clean small batch and commits on confirm', async () => {
    const { prepService, execService, proposalRepo, scoringRepo, tool } = setupIngestion({
      source: 'unstructured_text',
      aiUsed: false,
      aiFallbackReason: null,
      candidates: [
        {
          fullName: 'Salma Hassan',
          email: 'salma.hassan@nvmsa.org',
          orgUnitId: 'SCORA',
          rawSnippet: 'Salma Hassan moved to SCORA',
        },
        {
          fullName: 'Youssef Nabil',
          email: 'youssef.nabil@nvmsa.org',
          orgUnitId: 'SCOPE',
          rawSnippet: 'New member Youssef Nabil SCOPE',
        },
      ],
    });

    const artifacts: AssistantUiArtifact[] = [];
    const result = await tool.execute(
      {
        rawText: 'Salma Hassan moved to SCORA\nNew member Youssef Nabil SCOPE',
        reason: 'Register new member and update committee',
      },
      {
        actor: secGenUser,
        requestId: 'req-ing-1',
        onStatus: () => undefined,
        onArtifact: (a) => artifacts.push(a),
        dedupeCache: new Map(),
      },
    );

    expect(result.uiArtifacts).toHaveLength(1);
    expect(result.uiArtifacts?.[0]?.type).toBe('proposal');
    const proposalArtifact = result.uiArtifacts![0]!;
    if (proposalArtifact.type !== 'proposal') throw new Error('Expected proposal artifact');

    expect(proposalArtifact.proposal.status).toBe('PENDING');
    expect(proposalArtifact.proposal.preview.operation).toBe('INGEST_MEMBERS');
    expect(proposalArtifact.proposal.preview.ingestionPreview).toMatchObject({
      source: 'unstructured_text',
      total: 2,
      createCount: 1,
      updateCount: 1,
    });

    const persisted = await proposalRepo.findProposalById(proposalArtifact.proposal.id);
    expect(persisted?.operation).toBe('INGEST_MEMBERS');

    // Before confirmation, DB must remain untouched
    expect(scoringRepo.membersMap.get('NVMSA-2627-001')?.orgUnitId).toBe('SCOME');
    expect(scoringRepo.membersMap.size).toBe(2);

    const confirmed = await execService.confirmProposal(
      proposalArtifact.proposal.id,
      secGenUser,
      { requestId: 'req-ing-confirm-1', routeKey: 'POST /assistant/proposals/confirm' },
    );
    expect(confirmed.status).toBe('CONFIRMED');
    expect(confirmed.committedLedgerIds).toHaveLength(2);

    // After confirmation, existing member updated and new member created
    expect(scoringRepo.membersMap.get('NVMSA-2627-001')?.orgUnitId).toBe('SCORA');
    expect(scoringRepo.membersMap.size).toBe(3);
    const createdMember = [...scoringRepo.membersMap.values()].find(
      (m) => m.email === 'youssef.nabil@nvmsa.org',
    );
    expect(createdMember?.orgUnitId).toBe('SCOPE');

    // Re-confirming is idempotent
    const second = await execService.confirmProposal(proposalArtifact.proposal.id, secGenUser);
    expect(second.status).toBe('CONFIRMED');
    expect(scoringRepo.membersMap.size).toBe(3);

    // prepareScoreChange rejects INGEST_MEMBERS
    await expect(
      prepService.prepareScoreChange(
        { operation: 'INGEST_MEMBERS', modifier: 'NONE', reason: 'wrong tool' },
        secGenUser,
      ),
    ).rejects.toThrow(ValidationError);
  });

  it('rejects confirmProposal with STALE_PROPOSAL when a matched member updatedAt changes', async () => {
    const { prepService, execService, proposalRepo, scoringRepo } = setupIngestion({
      source: 'csv',
      aiUsed: false,
      aiFallbackReason: null,
      candidates: [
        {
          fullName: 'Salma Hassan',
          email: 'salma.hassan@nvmsa.org',
          orgUnitId: 'SCORA',
          rawSnippet: 'Salma Hassan,salma.hassan@nvmsa.org,SCORA',
        },
      ],
    });

    const outcome = await prepService.prepareMemberIngestion(
      {
        rawText: 'fullName,email,orgUnitId\nSalma Hassan,salma.hassan@nvmsa.org,SCORA',
        reason: 'Move Salma to SCORA',
      },
      secGenUser,
    );
    expect(outcome.mode).toBe('proposal');
    if (outcome.mode !== 'proposal') throw new Error('Expected proposal mode');

    // Simulate concurrent update to the matched member
    const live = scoringRepo.membersMap.get('NVMSA-2627-001')!;
    scoringRepo.membersMap.set('NVMSA-2627-001', {
      ...live,
      updatedAt: '2026-12-26T10:05:00.000Z',
    });

    await expect(execService.confirmProposal(outcome.proposal.id, secGenUser)).rejects.toThrow(
      /STALE_PROPOSAL/,
    );
    expect((await proposalRepo.findProposalById(outcome.proposal.id))?.status).toBe('SUPERSEDED');
  });

  it('rejects confirmProposal with STALE_PROPOSAL when a matched member is deleted', async () => {
    const { prepService, execService, proposalRepo, scoringRepo } = setupIngestion({
      source: 'csv',
      aiUsed: false,
      aiFallbackReason: null,
      candidates: [
        {
          fullName: 'Omar Tarek',
          email: 'omar.tarek@nvmsa.org',
          orgUnitId: 'SCORE',
          rawSnippet: 'Omar Tarek,omar.tarek@nvmsa.org,SCORE',
        },
      ],
    });

    const outcome = await prepService.prepareMemberIngestion(
      {
        rawText: 'fullName,email,orgUnitId\nOmar Tarek,omar.tarek@nvmsa.org,SCORE',
        reason: 'Move Omar to SCORE',
      },
      secGenUser,
    );
    if (outcome.mode !== 'proposal') throw new Error('Expected proposal mode');

    scoringRepo.membersMap.delete('NVMSA-2627-002');

    await expect(execService.confirmProposal(outcome.proposal.id, secGenUser)).rejects.toThrow(
      /STALE_PROPOSAL/,
    );
    expect((await proposalRepo.findProposalById(outcome.proposal.id))?.status).toBe('SUPERSEDED');
  });

  it('rejects confirming another actor INGEST_MEMBERS proposal with ForbiddenError', async () => {
    const { prepService, execService } = setupIngestion({
      source: 'unstructured_text',
      aiUsed: false,
      aiFallbackReason: null,
      candidates: [
        {
          fullName: 'Mona Ibrahim',
          email: 'mona.ibrahim@nvmsa.org',
          orgUnitId: 'SCOME',
          rawSnippet: 'Mona Ibrahim SCOME',
        },
      ],
    });

    const outcome = await prepService.prepareMemberIngestion(
      { rawText: 'Mona Ibrahim mona.ibrahim@nvmsa.org SCOME', reason: 'Add Mona' },
      secGenUser,
    );
    if (outcome.mode !== 'proposal') throw new Error('Expected proposal mode');

    await expect(
      execService.confirmProposal(outcome.proposal.id, otherManagerUser),
    ).rejects.toThrow(ForbiddenError);
  });

  it('returns handoff without persisting proposal when needsDecision > 0 and redacts emails from modelPayload', async () => {
    const { proposalRepo, tool } = setupIngestion({
      source: 'unstructured_text',
      aiUsed: false,
      aiFallbackReason: null,
      candidates: [
        {
          fullName: 'Karim Adel',
          email: 'karim.adel@gmial.com',
          orgUnitId: undefined,
          rawSnippet: 'Karim Adel karim.adel@gmial.com',
        },
      ],
    });

    const result = await tool.execute(
      { rawText: 'Karim Adel karim.adel@gmial.com', reason: 'Add Karim' },
      {
        actor: secGenUser,
        requestId: 'req-ing-handoff-1',
        onStatus: () => undefined,
        onArtifact: () => undefined,
        dedupeCache: new Map(),
      },
    );

    expect(result.uiArtifacts).toHaveLength(1);
    expect(result.uiArtifacts?.[0]?.type).toBe('ingestion_handoff');
    const handoffArtifact = result.uiArtifacts![0]!;
    if (handoffArtifact.type !== 'ingestion_handoff') throw new Error('Expected handoff');
    const handoff: IngestAnalyzeResponse = handoffArtifact.handoff;
    expect(handoff.summary.needsDecision).toBe(1);
    expect(proposalRepo.proposals.size).toBe(0);

    const payloadJson = JSON.stringify(result.modelPayload);
    expect(payloadJson).toContain('"mode":"handoff"');
    expect(payloadJson).toContain('orgUnitId');
    expect(payloadJson).toContain('Review & Resolve in Smart Ingest');
    // Zero email PII sent to the LLM
    expect(payloadJson).not.toContain('karim.adel@gmial.com');
    expect(payloadJson).not.toContain('karim.adel@gmail.com');
  });

  it('returns handoff without persisting proposal when batch exceeds NOUR_INLINE_INGEST_MAX_ITEMS', async () => {
    const candidates = Array.from({ length: NOUR_INLINE_INGEST_MAX_ITEMS + 1 }, (_, i) => ({
      fullName: `New Member ${i + 1}`,
      email: `new.member.${i + 1}@nvmsa.org`,
      orgUnitId: 'SCOME',
      rawSnippet: `New Member ${i + 1}`,
    }));
    const { proposalRepo, tool } = setupIngestion({
      source: 'csv',
      aiUsed: false,
      aiFallbackReason: null,
      candidates,
    });

    const result = await tool.execute(
      { rawText: 'bulk csv text', reason: 'Bulk import' },
      {
        actor: secGenUser,
        requestId: 'req-ing-handoff-bulk',
        onStatus: () => undefined,
        onArtifact: () => undefined,
        dedupeCache: new Map(),
      },
    );

    expect(proposalRepo.proposals.size).toBe(0);
    expect(result.uiArtifacts?.[0]?.type).toBe('ingestion_handoff');
    const handoffArtifact = result.uiArtifacts![0]!;
    if (handoffArtifact.type !== 'ingestion_handoff') throw new Error('Expected handoff');
    expect(handoffArtifact.handoff.summary.total).toBe(6);

    const payloadJson = JSON.stringify(result.modelPayload);
    expect(payloadJson).toContain('"mode":"handoff"');
    expect(payloadJson).toContain('Review & Resolve in Smart Ingest');
    expect(payloadJson).not.toContain('new.member.1@nvmsa.org');
  });
});
