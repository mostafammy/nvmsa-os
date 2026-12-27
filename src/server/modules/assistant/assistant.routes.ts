import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import {
  AppendProposalMembersInputSchema,
  AssistantChatInputSchema,
  AssistantContextSearchQuerySchema,
  ConfirmProposalInputSchema,
} from '@shared/schemas';
import type { AssistantStreamEvent } from '@shared/types';
import type { AppEnv, Env } from '../../core/config/env';
import { createDb } from '../../core/db/client';
import { ForbiddenError } from '../../core/errors/domain-errors';
import { requireAuthenticated } from '../../core/middleware/require-role';
import { requireSameOrigin } from '../../core/middleware/security-headers';
import {
  createAiDuplicateAdjudicatorFromEnv,
  D1ScoringRepository,
  defaultScoringPolicy,
  HybridAiMemberAliasGenerator,
  HybridDuplicateAwardGuard,
  InputExtractorDispatcher,
  MemberIngestionService,
  ReconciliationChain,
  ScoringApprovalService,
  ScoringAuditService,
  ScoringDisciplineService,
  ScoringQueryService,
} from '../scoring';
import { VercelAiGeminiRunner } from './adapters/vercel-ai-gemini.adapter';
import { createDefaultContextSearchService } from './context-search';
import { D1AssistantProposalRepository } from './repositories/assistant-proposal.repository';
import { NourOrchestratorService } from './services/nour-orchestrator.service';
import { ProposalExecutionService } from './services/proposal-execution.service';
import { ProposalPreparationService } from './services/proposal-preparation.service';
import {
  createAiMemberResolverFromEnv,
  defaultDeterministicMatcher,
  MemberResolutionPipeline,
} from './tools/member-resolution';
import { createPrepareMemberIngestionTool } from './tools/prepare-member-ingestion.tool';
import { createPrepareScoreChangeTool } from './tools/prepare-score-change.tool';
import { createReadToolDefinitions } from './tools/tool-registry';

function createAssistantContainer(env: Env) {
  const db = createDb(env.DB);
  const scoringRepo = new D1ScoringRepository(db, env.DB);
  const proposalRepo = new D1AssistantProposalRepository(db, env.DB);
  const queryService = new ScoringQueryService(
    scoringRepo,
    scoringRepo,
    scoringRepo,
    scoringRepo,
    defaultScoringPolicy,
  );
  const auditService = new ScoringAuditService(scoringRepo, defaultScoringPolicy);
  const disciplineService = new ScoringDisciplineService(
    scoringRepo,
    scoringRepo,
    scoringRepo,
    scoringRepo,
    defaultScoringPolicy,
  );
  const approvalService = new ScoringApprovalService(
    scoringRepo,
    scoringRepo,
    scoringRepo,
    disciplineService,
    defaultScoringPolicy,
  );
  const memberResolver = new MemberResolutionPipeline(
    defaultDeterministicMatcher,
    createAiMemberResolverFromEnv(env),
  );
  const ingestionExtractor = new InputExtractorDispatcher({
    aiConfig: {
      apiKey: env.GEMINI_API_KEY,
      modelId: env.GEMINI_FAST_MODEL_ID,
      aiGatewayBaseUrl: env.AI_GATEWAY_BASE_URL,
    },
  });
  const ingestionReconciler = new ReconciliationChain({
    resolutionPipeline: memberResolver,
  });
  const ingestionAliasGenerator = new HybridAiMemberAliasGenerator({
    apiKey: env.GEMINI_API_KEY,
    modelId: env.GEMINI_FAST_MODEL_ID,
    aiGatewayBaseUrl: env.AI_GATEWAY_BASE_URL,
  });
  const ingestionService = new MemberIngestionService(
    scoringRepo,
    scoringRepo,
    scoringRepo,
    ingestionExtractor,
    ingestionReconciler,
    ingestionAliasGenerator,
    defaultScoringPolicy,
  );
  const duplicateGuard = new HybridDuplicateAwardGuard(
    undefined,
    createAiDuplicateAdjudicatorFromEnv(env),
  );
  const prepService = new ProposalPreparationService(
    proposalRepo,
    scoringRepo,
    scoringRepo,
    scoringRepo,
    undefined,
    undefined,
    duplicateGuard,
    ingestionService,
  );
  const execService = new ProposalExecutionService(
    proposalRepo,
    scoringRepo,
    scoringRepo,
    approvalService,
    disciplineService,
    undefined,
    scoringRepo.supportsAtomicProposalClaim,
    ingestionService,
  );
  const contextSearchService = createDefaultContextSearchService({
    registryRepo: scoringRepo,
    ruleRepo: scoringRepo,
    readRepo: scoringRepo,
  });

  return {
    scoringRepo,
    proposalRepo,
    queryService,
    auditService,
    approvalService,
    memberResolver,
    prepService,
    execService,
    contextSearchService,
  };
}

function encodeSse(event: AssistantStreamEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

export const assistantRoutes = new Hono<AppEnv>()
  .post(
    '/chat',
    requireAuthenticated(),
    requireSameOrigin(),
    zValidator('json', AssistantChatInputSchema),
    async (c) => {
      const actor = c.get('user')!;
      const input = c.req.valid('json');
      const requestId = c.get('requestId');
      const apiKey = c.env.GEMINI_API_KEY?.trim();

      if (input.threadId) {
        const { proposalRepo } = createAssistantContainer(c.env);
        const existingThread = await proposalRepo.findThreadById(input.threadId);
        if (existingThread && existingThread.userId !== actor.id) {
          throw new ForbiddenError('You do not have access to this conversation thread');
        }
      }

      if (!apiKey) {
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                encodeSse({
                  type: 'error',
                  code: 'ASSISTANT_NOT_CONFIGURED',
                  message:
                    'Nour is not configured yet (missing GEMINI_API_KEY secret). Manual scoring controls remain available.',
                }),
              ),
            );
            controller.close();
          },
        });
        return new Response(stream, {
          status: 200,
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'private, no-store',
          },
        });
      }

      const {
        scoringRepo,
        proposalRepo,
        queryService,
        auditService,
        approvalService,
        memberResolver,
        prepService,
      } = createAssistantContainer(c.env);
      const llmRunner = new VercelAiGeminiRunner({
        apiKey,
        modelId: c.env.GEMINI_MODEL_ID,
        aiGatewayBaseUrl: c.env.AI_GATEWAY_BASE_URL,
      });
      const tools = [
        ...createReadToolDefinitions({
          queryService,
          auditService,
          approvalService,
          memberResolver,
        }),
        createPrepareScoreChangeTool(prepService),
        createPrepareMemberIngestionTool(prepService),
      ];
      const orchestrator = new NourOrchestratorService(
        llmRunner,
        tools,
        proposalRepo,
        undefined,
        async () => (await scoringRepo.getLcPolicy()).activeScoringPeriod,
      );

      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          const emit = (event: AssistantStreamEvent) => {
            try {
              controller.enqueue(encoder.encode(encodeSse(event)));
            } catch {
              // Client disconnected
            }
          };
          try {
            await orchestrator.runChatTurn(input, actor, requestId, emit, c.req.raw.signal);
          } finally {
            try {
              controller.close();
            } catch {
              // Already closed
            }
          }
        },
      });

      return new Response(stream, {
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    },
  )
  .post(
    '/proposals/:id/confirm',
    requireAuthenticated(),
    requireSameOrigin(),
    zValidator('json', ConfirmProposalInputSchema),
    async (c) => {
      const proposalId = c.req.param('id');
      const body = c.req.valid('json');
      const { execService } = createAssistantContainer(c.env);
      const rawKey = c.req.header('idempotency-key')?.trim();
      const proposal = await execService.confirmProposal(
        proposalId,
        c.get('user'),
        {
          requestId: c.get('requestId'),
          idempotencyKey: rawKey || undefined,
          routeKey: `POST /assistant/proposals/${proposalId}/confirm`,
        },
        body?.reason,
      );
      c.set('telemetryOutcome', 'committed');
      c.header('Cache-Control', 'private, no-store');
      return c.json({ proposal });
    },
  )
  .post(
    '/proposals/:id/members',
    requireAuthenticated(),
    requireSameOrigin(),
    zValidator('json', AppendProposalMembersInputSchema),
    async (c) => {
      const proposalId = c.req.param('id');
      const body = c.req.valid('json');
      const { prepService } = createAssistantContainer(c.env);
      const proposal = await prepService.appendMembersToProposal(
        proposalId,
        body.addMemberIds,
        c.get('user')!,
      );
      c.header('Cache-Control', 'private, no-store');
      return c.json({ proposal });
    },
  )
  .post(
    '/proposals/:id/cancel',
    requireAuthenticated(),
    requireSameOrigin(),
    async (c) => {
      const proposalId = c.req.param('id');
      const { execService } = createAssistantContainer(c.env);
      const proposal = await execService.cancelProposal(proposalId, c.get('user'));
      c.header('Cache-Control', 'private, no-store');
      return c.json({ proposal });
    },
  )
  .get('/threads', requireAuthenticated(), async (c) => {
    const actor = c.get('user')!;
    const { proposalRepo } = createAssistantContainer(c.env);
    const threads = await proposalRepo.listThreadsForUser(actor.id, 20);
    c.header('Cache-Control', 'private, no-store');
    return c.json({ threads });
  })
  .get('/threads/:id/messages', requireAuthenticated(), async (c) => {
    const actor = c.get('user')!;
    const threadId = c.req.param('id');
    const { proposalRepo } = createAssistantContainer(c.env);
    const thread = await proposalRepo.findThreadById(threadId);
    if (!thread || thread.userId !== actor.id) {
      return c.json({ error: 'Thread not found' }, 404);
    }
    const messages = await proposalRepo.listMessagesForThread(threadId, 40);
    c.header('Cache-Control', 'private, no-store');
    return c.json({ thread, messages });
  })
  .delete('/threads/:id', requireAuthenticated(), requireSameOrigin(), async (c) => {
    const actor = c.get('user')!;
    const { proposalRepo } = createAssistantContainer(c.env);
    const deleted = await proposalRepo.deleteThreadForUser(c.req.param('id'), actor.id);
    c.header('Cache-Control', 'private, no-store');
    return c.json({ deleted });
  })
  .get(
    '/context/search',
    requireAuthenticated(),
    zValidator('query', AssistantContextSearchQuerySchema),
    async (c) => {
      const actor = c.get('user')!;
      const query = c.req.valid('query');
      const { contextSearchService } = createAssistantContainer(c.env);
      const result = await contextSearchService.search(query, actor);
      c.header('Cache-Control', 'private, no-store');
      return c.json(result);
    },
  );
