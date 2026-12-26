import type { D1Database } from '@cloudflare/workers-types';
import { zValidator } from '@hono/zod-validator';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { z } from 'zod';
import {
  ApproveEventBatchInputSchema,
  AwardStreakInputSchema,
  DirectLedgerEntryInputSchema,
  ExportCsvQuerySchema,
  ImportMembersInputSchema,
  LeaderboardQuerySchema,
  MemberSearchQuerySchema,
  RejectEventBatchInputSchema,
  ReplaceLedgerEntryInputSchema,
  ReverseLedgerEntryInputSchema,
  ReviewClaimInputSchema,
  ScoreAuditQuerySchema,
  ScoringPeriodQuerySchema,
  SubmitClaimInputSchema,
  SubmitEventBatchInputSchema,
  UpdateScoringMemberInputSchema,
} from '@shared/schemas';
import type { AppEnv } from '../../core/config/env';
import { createDb } from '../../core/db/client';
import type { MutationContext } from '../../core/idempotency/idempotency.service';
import { requireAuthenticated, requireCapability } from '../../core/middleware/require-role';
import { defaultScoringPolicy } from './scoring.policy';
import { D1ScoringRepository } from './repositories/d1-scoring.repository';
import { ScoringApprovalService } from './services/scoring-approval.service';
import { ScoringAuditService } from './services/scoring-audit.service';
import { ScoringDisciplineService } from './services/scoring-discipline.service';
import { ScoringQueryService } from './services/scoring-query.service';
import { ScoringRegistryService } from './services/scoring-registry.service';
import { ScoringSubmissionService } from './services/scoring-submission.service';

function createScoringServices(d1: D1Database) {
  const repo = new D1ScoringRepository(createDb(d1), d1);
  const discipline = new ScoringDisciplineService(repo, repo, repo, repo, defaultScoringPolicy);
  return {
    submission: new ScoringSubmissionService(repo, repo, repo, repo, defaultScoringPolicy),
    approval: new ScoringApprovalService(repo, repo, repo, discipline, defaultScoringPolicy),
    audit: new ScoringAuditService(repo, defaultScoringPolicy),
    discipline,
    query: new ScoringQueryService(repo, repo, repo, repo, defaultScoringPolicy),
    registry: new ScoringRegistryService(repo, repo, defaultScoringPolicy),
  };
}

function scheduleBackground(c: Context<AppEnv>, work: Promise<unknown>): void {
  try {
    c.executionCtx.waitUntil(work.catch(() => undefined));
  } catch {
    void work.catch(() => undefined);
  }
}

function buildMutationContext(c: Context<AppEnv>, routeKey: string): MutationContext {
  const rawKey = c.req.header('idempotency-key')?.trim();
  return {
    requestId: c.get('requestId'),
    idempotencyKey: rawKey && rawKey.length > 0 ? rawKey : undefined,
    routeKey,
    scheduleBackground: (work) => scheduleBackground(c, work),
  };
}

const reconcileBodySchema = z
  .object({
    period: z.string().trim().min(2).max(32).optional(),
    reason: z.string().trim().max(280).optional(),
  })
  .optional();

export const scoringRoutes = new Hono<AppEnv>()
  .get('/rules', requireAuthenticated(), async (c) => {
    const { query } = createScoringServices(c.env.DB);
    const rules = await query.listActiveRules(c.get('user'));
    c.header('Cache-Control', 'private, max-age=300');
    return c.json({ rules });
  })
  .get(
    '/members/search',
    requireAuthenticated(),
    zValidator('query', MemberSearchQuerySchema),
    async (c) => {
      const { query } = createScoringServices(c.env.DB);
      const members = await query.searchMembers(c.req.valid('query'), c.get('user'));
      c.header('Cache-Control', 'private, no-store');
      return c.json({ members });
    },
  )
  .get(
    '/members/:memberId/scorecard',
    requireAuthenticated(),
    zValidator('query', ScoringPeriodQuerySchema),
    async (c) => {
      const { query } = createScoringServices(c.env.DB);
      const scorecard = await query.getMemberScorecard(
        c.req.valid('query').period,
        c.get('user'),
        c.req.param('memberId'),
      );
      c.header('Cache-Control', 'private, no-store');
      return c.json(scorecard);
    },
  )
  .get(
    '/me',
    requireAuthenticated(),
    zValidator('query', ScoringPeriodQuerySchema),
    async (c) => {
      const { query } = createScoringServices(c.env.DB);
      const scorecard = await query.getMemberScorecard(c.req.valid('query').period, c.get('user'));
      c.header('Cache-Control', 'private, no-store');
      return c.json(scorecard);
    },
  )
  .get(
    '/leaderboard',
    requireAuthenticated(),
    zValidator('query', LeaderboardQuerySchema),
    async (c) => {
      const { query } = createScoringServices(c.env.DB);
      const leaderboard = await query.getLeaderboard(c.req.valid('query'), c.get('user'));
      c.header('Cache-Control', 'private, no-store');
      return c.json(leaderboard);
    },
  )
  .get(
    '/leaderboard/:memberId/profile',
    requireAuthenticated(),
    zValidator('query', ScoringPeriodQuerySchema),
    async (c) => {
      const memberId = c.req.param('memberId');
      const { query } = createScoringServices(c.env.DB);
      const profile = await query.getPublicMemberProfile(
        memberId,
        c.req.valid('query').period,
        c.get('user'),
      );
      c.header('Cache-Control', 'private, no-store');
      return c.json(profile);
    },
  )
  .post(
    '/claims',
    requireAuthenticated(),
    zValidator('json', SubmitClaimInputSchema),
    async (c) => {
      const { submission } = createScoringServices(c.env.DB);
      const result = await submission.submitExternalClaim(
        c.req.valid('json'),
        c.get('user'),
        buildMutationContext(c, 'POST /scoring/claims'),
      );
      c.set('telemetryOutcome', 'committed');
      return c.json(result, 201);
    },
  )
  .post(
    '/events/batch',
    requireCapability('canSubmitScoringBatch'),
    zValidator('json', SubmitEventBatchInputSchema),
    async (c) => {
      const { submission } = createScoringServices(c.env.DB);
      const result = await submission.submitEventBatch(
        c.req.valid('json'),
        c.get('user'),
        buildMutationContext(c, 'POST /scoring/events/batch'),
      );
      if ('replayed' in result) {
        c.set('telemetryOutcome', 'idempotency_replay');
        return c.json(result.body, result.statusCode as 201);
      }
      c.set('telemetryOutcome', 'committed');
      c.set('telemetryOrgUnitId', result.orgUnitId);
      return c.json({ event: result }, 201);
    },
  )
  .get('/events/mine', requireCapability('canSubmitScoringBatch'), async (c) => {
    const { submission } = createScoringServices(c.env.DB);
    const events = await submission.listMySubmittedEvents(c.get('user'));
    c.header('Cache-Control', 'private, no-store');
    return c.json({ events });
  })
  .get(
    '/admin/queue',
    requireCapability('canApproveScores'),
    zValidator('query', ScoringPeriodQuerySchema),
    async (c) => {
      const { approval } = createScoringServices(c.env.DB);
      const queue = await approval.getSecGenQueue(c.req.valid('query').period, c.get('user'));
      c.header('Cache-Control', 'private, no-store');
      return c.json(queue);
    },
  )
  .post(
    '/admin/events/:id/approve',
    requireCapability('canApproveScores'),
    zValidator('json', ApproveEventBatchInputSchema),
    async (c) => {
      const id = c.req.param('id');
      const { approval } = createScoringServices(c.env.DB);
      const result = await approval.approveEventBatch(
        id,
        c.req.valid('json'),
        c.get('user'),
        buildMutationContext(c, `POST /scoring/admin/events/${id}/approve`),
      );
      if ('replayed' in result) {
        c.set('telemetryOutcome', 'idempotency_replay');
        return c.json(result.body, 200);
      }
      c.set('telemetryOutcome', 'committed');
      return c.json(result);
    },
  )
  .post(
    '/admin/events/:id/reject',
    requireCapability('canApproveScores'),
    zValidator('json', RejectEventBatchInputSchema),
    async (c) => {
      const id = c.req.param('id');
      const { approval } = createScoringServices(c.env.DB);
      const result = await approval.rejectEventBatch(
        id,
        c.req.valid('json'),
        c.get('user'),
        buildMutationContext(c, `POST /scoring/admin/events/${id}/reject`),
      );
      c.set('telemetryOutcome', 'committed');
      return c.json(result);
    },
  )
  .post(
    '/admin/claims/:id/review',
    requireCapability('canApproveScores'),
    zValidator('json', ReviewClaimInputSchema),
    async (c) => {
      const id = c.req.param('id');
      const { approval } = createScoringServices(c.env.DB);
      const result = await approval.reviewClaim(
        id,
        c.req.valid('json'),
        c.get('user'),
        buildMutationContext(c, `POST /scoring/admin/claims/${id}/review`),
      );
      c.set('telemetryOutcome', 'committed');
      return c.json(result);
    },
  )
  .post(
    '/admin/ledger/direct',
    requireCapability('canLogPrivateScores'),
    zValidator('json', DirectLedgerEntryInputSchema),
    async (c) => {
      const { discipline } = createScoringServices(c.env.DB);
      const result = await discipline.logDirectPrivateEntry(
        c.req.valid('json'),
        c.get('user'),
        buildMutationContext(c, 'POST /scoring/admin/ledger/direct'),
      );
      c.set('telemetryOutcome', 'committed');
      return c.json(result, 201);
    },
  )
  .post(
    '/admin/ledger/:id/reverse',
    requireCapability('canApproveScores'),
    zValidator('json', ReverseLedgerEntryInputSchema),
    async (c) => {
      const id = c.req.param('id');
      const { approval } = createScoringServices(c.env.DB);
      const result = await approval.reverseLedgerEntry(
        id,
        c.req.valid('json'),
        c.get('user'),
        buildMutationContext(c, `POST /scoring/admin/ledger/${id}/reverse`),
      );
      c.set('telemetryOutcome', 'committed');
      return c.json(result, 201);
    },
  )
  .post(
    '/admin/streaks/award',
    requireCapability('canApproveScores'),
    zValidator('json', AwardStreakInputSchema),
    async (c) => {
      const { discipline } = createScoringServices(c.env.DB);
      const result = await discipline.awardStreak(
        c.req.valid('json'),
        c.get('user'),
        buildMutationContext(c, 'POST /scoring/admin/streaks/award'),
      );
      c.set('telemetryOutcome', 'committed');
      return c.json(result, 201);
    },
  )
  .get('/admin/registry/members', requireCapability('canManageScoringRegistry'), async (c) => {
    const { registry } = createScoringServices(c.env.DB);
    const members = await registry.listMembers(c.get('user'));
    c.header('Cache-Control', 'private, no-store');
    return c.json({ members });
  })
  .post(
    '/admin/registry/import',
    requireCapability('canManageScoringRegistry'),
    zValidator('json', ImportMembersInputSchema),
    async (c) => {
      const { registry } = createScoringServices(c.env.DB);
      const result = await registry.importMembers(
        c.req.valid('json'),
        c.get('user'),
        c.get('requestId'),
      );
      c.set('telemetryOutcome', 'committed');
      return c.json(result);
    },
  )
  .patch(
    '/admin/registry/members/:memberId',
    requireCapability('canManageScoringRegistry'),
    zValidator('json', UpdateScoringMemberInputSchema),
    async (c) => {
      const memberId = decodeURIComponent(c.req.param('memberId'));
      const { registry } = createScoringServices(c.env.DB);
      const member = await registry.updateMember(
        memberId,
        c.req.valid('json'),
        c.get('user'),
        c.get('requestId'),
      );
      c.set('telemetryOutcome', 'committed');
      return c.json({ member });
    },
  )
  .get(
    '/admin/export',
    requireCapability('canManageScoringRegistry'),
    zValidator('query', ExportCsvQuerySchema),
    async (c) => {
      const { query } = createScoringServices(c.env.DB);
      const { filename, csv } = await query.exportCsv(c.req.valid('query'), c.get('user'));
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, no-store',
        },
      });
    },
  )
  .get(
    '/audit',
    requireAuthenticated(),
    zValidator('query', ScoreAuditQuerySchema),
    async (c) => {
      const { audit } = createScoringServices(c.env.DB);
      const result = await audit.searchAuditEvents(c.req.valid('query'), c.get('user'));
      c.header('Cache-Control', 'private, no-store');
      return c.json(result);
    },
  )
  .get(
    '/admin/integrity/:memberId',
    requireCapability('canApproveScores'),
    zValidator('query', ScoringPeriodQuerySchema),
    async (c) => {
      const memberId = decodeURIComponent(c.req.param('memberId'));
      const { audit } = createScoringServices(c.env.DB);
      const report = await audit.verifyMemberScoreIntegrity(
        memberId,
        c.req.valid('query').period,
        c.get('user'),
      );
      c.header('Cache-Control', 'private, no-store');
      return c.json(report);
    },
  )
  .post(
    '/admin/ledger/:id/replace',
    requireCapability('canApproveScores'),
    zValidator('json', ReplaceLedgerEntryInputSchema),
    async (c) => {
      const id = c.req.param('id');
      const { approval } = createScoringServices(c.env.DB);
      const result = await approval.replaceLedgerEntry(
        id,
        c.req.valid('json'),
        c.get('user'),
        buildMutationContext(c, `POST /scoring/admin/ledger/${id}/replace`),
      );
      c.set('telemetryOutcome', 'committed');
      return c.json(result, 201);
    },
  )
  .post('/admin/summaries/reconcile', requireCapability('canApproveScores'), async (c) => {
    const raw = await c.req.json().catch(() => undefined);
    const parsed = reconcileBodySchema.safeParse(raw);
    const body = parsed.success ? parsed.data : undefined;
    const { query } = createScoringServices(c.env.DB);
    const result = await query.reconcileSummaries(
      body?.period,
      body?.reason,
      c.get('user'),
      c.get('requestId'),
    );
    c.set('telemetryOutcome', 'committed');
    return c.json(result);
  });
