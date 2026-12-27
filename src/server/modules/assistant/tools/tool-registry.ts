import type { z } from 'zod';
import { MODIFIER_LABELS, SCORE_MODIFIERS } from '@shared/constants';
import {
  capModelPayload,
  redactLedgerForModel,
  redactMemberForModel,
  wrapUntrustedData,
} from '@shared/domain/assistant';
import { calculateLedgerPoints, formatPoints } from '@shared/domain/scoring';
import {
  GetLeaderboardToolInputSchema,
  GetPendingQueueToolInputSchema,
  GetScorecardToolInputSchema,
  GetScoreEntryToolInputSchema,
  ListScoringRulesToolInputSchema,
  SearchMembersToolInputSchema,
  SearchScoreAuditToolInputSchema,
  VerifyMemberIntegrityToolInputSchema,
} from '@shared/schemas';
import type {
  AssistantToolCategory,
  AssistantUiArtifact,
  SeatSessionUser,
} from '@shared/types';
import { canUseTool, canVerifyScoreIntegrity, type AssistantToolName } from '../assistant.policy';
import type { BoundToolDescriptor } from '../ports/llm-runner.port';
import type {
  ScoringApprovalService,
  ScoringAuditService,
  ScoringQueryService,
} from '../../scoring';
import { normalizeOrgUnitAlias } from './member-matcher';
import { MemberResolutionPipeline } from './member-resolution';

export interface ToolExecutionContext {
  readonly actor: SeatSessionUser;
  readonly requestId: string;
  readonly onStatus: (message: string) => void;
  readonly onArtifact: (artifact: AssistantUiArtifact) => void;
  readonly dedupeCache: Map<string, string>;
}

export interface DualChannelToolResult {
  readonly modelPayload: unknown;
  readonly uiArtifacts?: readonly AssistantUiArtifact[];
}

export interface AssistantToolDefinition<TIn = unknown> {
  readonly name: AssistantToolName;
  readonly category: AssistantToolCategory;
  readonly label: string;
  readonly description: string;
  readonly statusMessage: string;
  readonly inputSchema: z.ZodType<TIn, z.ZodTypeDef, unknown>;
  execute(input: TIn, ctx: ToolExecutionContext): Promise<DualChannelToolResult>;
  summarize?(input: TIn, result: DualChannelToolResult): string;
}

/**
 * Decorator guardrail pipeline wrapping every tool handler:
 * AuthzGuard -> ZodGuard -> PerTurnDedupe -> DualChannelSplit -> OutputSizeCap
 */
export function bindAuthorizedTools(
  definitions: readonly AssistantToolDefinition<never>[],
  ctx: ToolExecutionContext,
): BoundToolDescriptor[] {
  return definitions
    .filter((def) => canUseTool(ctx.actor, def.name))
    .map((def) => ({
      name: def.name,
      description: def.description,
      inputSchema: def.inputSchema,
      async execute(rawInput: unknown): Promise<string> {
        // Defense in depth: re-check authorization inside execute()
        if (!canUseTool(ctx.actor, def.name)) {
          return JSON.stringify({ error: 'FORBIDDEN', message: 'Not authorized for this tool.' });
        }

        const parsed = def.inputSchema.safeParse(rawInput);
        if (!parsed.success) {
          return JSON.stringify({
            error: 'VALIDATION_ERROR',
            message: 'Invalid tool arguments.',
            issues: parsed.error.issues.slice(0, 4).map((i) => i.message),
          });
        }

        const dedupeKey = `${def.name}:${JSON.stringify(parsed.data)}`;
        const cached = ctx.dedupeCache.get(dedupeKey);
        if (cached !== undefined) return cached;

        ctx.onStatus(def.statusMessage);
        const toolCallId = crypto.randomUUID();
        const startedAt = Date.now();
        ctx.onArtifact({
          type: 'tool_call',
          toolCall: {
            id: toolCallId,
            category: def.category,
            label: def.label,
            status: 'running',
          },
        });
        try {
          const result = await def.execute(parsed.data, ctx);
          const durationMs = Math.max(0, Date.now() - startedAt);
          for (const artifact of result.uiArtifacts ?? []) {
            ctx.onArtifact(artifact);
          }
          const summary = def.summarize ? def.summarize(parsed.data, result) : undefined;
          ctx.onArtifact({
            type: 'tool_call',
            toolCall: {
              id: toolCallId,
              category: def.category,
              label: def.label,
              ...(summary ? { summary } : {}),
              durationMs,
              status: 'done',
            },
          });
          const capped = capModelPayload(result.modelPayload);
          ctx.dedupeCache.set(dedupeKey, capped);
          return capped;
        } catch (error) {
          const durationMs = Math.max(0, Date.now() - startedAt);
          ctx.onArtifact({
            type: 'tool_call',
            toolCall: {
              id: toolCallId,
              category: def.category,
              label: def.label,
              summary: 'Could not complete lookup',
              durationMs,
              status: 'error',
            },
          });
          const message = error instanceof Error ? error.message : 'Tool execution failed';
          return capModelPayload({ error: 'TOOL_ERROR', message });
        }
      },
    }));
}

export function createReadToolDefinitions(deps: {
  queryService: ScoringQueryService;
  auditService: ScoringAuditService;
  approvalService?: ScoringApprovalService;
  memberResolver?: MemberResolutionPipeline;
}): AssistantToolDefinition<never>[] {
  const memberResolver = deps.memberResolver ?? new MemberResolutionPipeline();
  const searchMembers: AssistantToolDefinition<z.infer<typeof SearchMembersToolInputSchema>> = {
    name: 'search_members',
    category: 'members',
    label: 'Searched member directory',
    description:
      'Find active NVMSA members by English, Arabic, or Franco-Arabic name, ID, or org unit. For multiple members (e.g., an event attendance list), ALWAYS pass `queries: [{ query, orgUnitId? }, ...]` in ONE batch call. Handles legacy director-code aliases (RSDD→RSD, CBSDD→CBSD) and Arabic↔Latin transliteration automatically. Never auto-assign partial/ambiguous matches.',
    statusMessage: 'Searching members…',
    inputSchema: SearchMembersToolInputSchema,
    summarize(input, result) {
      if (input.queries?.length) {
        const data = result.modelPayload as {
          totalQueries?: number;
          matchedCount?: number;
          aiMatchedCount?: number;
          needsReviewCount?: number;
        };
        const matched = data.matchedCount ?? 0;
        const aiMatched = data.aiMatchedCount ?? 0;
        const total = data.totalQueries ?? input.queries.length;
        const review = data.needsReviewCount ?? Math.max(0, total - matched);
        const aiPart = aiMatched > 0 ? ` (${aiMatched} AI-assisted)` : '';
        return review > 0
          ? `Resolved ${matched} of ${total} members${aiPart} · ${review} need review`
          : `Resolved ${matched} of ${total} members${aiPart}`;
      }
      const data = result.modelPayload as {
        count?: number;
        ambiguous?: boolean;
        matchSource?: string;
        error?: string;
      };
      if (data.error) return 'Provide a search query';
      const count = data.count ?? 0;
      if (count === 0) return 'No matching active members found';
      if (data.ambiguous) return `Found ${count} matches — asked to disambiguate`;
      return data.matchSource === 'ai_fallback'
        ? `Matched ${count} member record (AI-assisted)`
        : `Matched ${count} member record`;
    },
    async execute(input, ctx) {
      if (input.queries && input.queries.length > 0) {
        const directory = await deps.queryService.searchMembers({ limit: 500 }, ctx.actor);
        const resolved = await memberResolver.resolveBatch(
          directory,
          input.queries.map((entry) => ({
            query: entry.query,
            orgUnitId: normalizeOrgUnitAlias(entry.orgUnitId ?? input.orgUnitId),
          })),
          input.limit,
        );
        const results = resolved.map((item) => ({
          query: item.query,
          orgUnitId: item.orgUnitId,
          status: item.status,
          confidence: item.confidence,
          matchSource: item.matchSource,
          matches: item.matches.map((m) => redactMemberForModel(m)),
          rawMatches: item.matches,
        }));

        const matchedCount = results.filter((r) => r.status === 'matched').length;
        const aiMatchedCount = results.filter(
          (r) => r.status === 'matched' && r.matchSource === 'ai_fallback',
        ).length;
        const needsReviewCount = results.length - matchedCount;
        const seenIds = new Set<string>();
        const uiArtifacts: AssistantUiArtifact[] = [];
        for (const r of results) {
          if (r.status === 'matched' && r.rawMatches.length === 1) {
            const m = r.rawMatches[0]!;
            if (!seenIds.has(m.id) && uiArtifacts.length < 15) {
              seenIds.add(m.id);
              uiArtifacts.push({
                type: 'citation',
                citation: {
                  kind: 'member',
                  id: m.id,
                  label: `${m.fullName} (${m.orgUnitId})`,
                  href: `/scoring?memberId=${encodeURIComponent(m.id)}`,
                },
              });
            }
          }
        }

        const disambiguationGroups = results
          .filter((r) => r.status === 'ambiguous' && r.rawMatches.length > 0)
          .slice(0, 12)
          .map((r) => ({
            query: r.query,
            orgUnitHint: r.orgUnitId,
            candidates: r.rawMatches.slice(0, 6).map((m) => ({
              memberId: m.id,
              fullName: m.fullName,
              orgUnitId: m.orgUnitId,
              membershipStatus: m.membershipStatus,
            })),
          }));

        if (disambiguationGroups.length > 0) {
          uiArtifacts.push({
            type: 'disambiguation',
            disambiguation: {
              id: crypto.randomUUID(),
              groups: disambiguationGroups,
            },
          });
        }

        return {
          modelPayload: {
            totalQueries: results.length,
            matchedCount,
            aiMatchedCount,
            needsReviewCount,
            results: wrapUntrustedData(
              'member_batch_results',
              results.map((r) => ({
                query: r.query,
                orgUnitId: r.orgUnitId,
                status: r.status,
                confidence: r.confidence,
                matchSource: r.matchSource,
                matches: r.matches,
              })),
            ),
          },
          uiArtifacts,
        };
      }

      if (!input.query) {
        return {
          modelPayload: {
            error: 'VALIDATION_ERROR',
            message: 'Provide either `query` or `queries`.',
          },
        };
      }

      const normalizedUnit = normalizeOrgUnitAlias(input.orgUnitId);
      let members = await deps.queryService.searchMembers(
        { q: input.query, orgUnitId: normalizedUnit, limit: input.limit },
        ctx.actor,
      );
      let matchStatus: 'matched' | 'ambiguous' | 'not_found' =
        members.length === 1 ? 'matched' : members.length > 1 ? 'ambiguous' : 'not_found';
      let matchConfidence: 'high' | 'medium' | 'low' =
        matchStatus === 'matched' ? 'high' : matchStatus === 'ambiguous' ? 'medium' : 'low';
      let matchSource: string = matchStatus === 'not_found' ? 'none' : 'deterministic';

      if (members.length === 0) {
        const directory = await deps.queryService.searchMembers({ limit: 500 }, ctx.actor);
        const resolved = await memberResolver.resolveOne(
          directory,
          { query: input.query, orgUnitId: normalizedUnit },
          input.limit,
        );
        members = resolved.matches;
        matchStatus = resolved.status;
        matchConfidence = resolved.confidence;
        matchSource = resolved.matchSource;
      }

      const singleArtifacts: AssistantUiArtifact[] = [];
      if (matchStatus === 'matched' && members.length === 1) {
        singleArtifacts.push({
          type: 'citation',
          citation: {
            kind: 'member',
            id: members[0]!.id,
            label: `${members[0]!.fullName} (${members[0]!.orgUnitId})`,
            href: `/scoring?memberId=${encodeURIComponent(members[0]!.id)}`,
          },
        });
      } else if (matchStatus === 'ambiguous' && members.length > 0) {
        singleArtifacts.push({
          type: 'disambiguation',
          disambiguation: {
            id: crypto.randomUUID(),
            groups: [
              {
                query: input.query,
                orgUnitHint: normalizedUnit ?? null,
                candidates: members.slice(0, 6).map((m) => ({
                  memberId: m.id,
                  fullName: m.fullName,
                  orgUnitId: m.orgUnitId,
                  membershipStatus: m.membershipStatus,
                })),
              },
            ],
          },
        });
      }

      return {
        modelPayload: {
          count: members.length,
          status: matchStatus,
          confidence: matchConfidence,
          matchSource,
          ambiguous: matchStatus === 'ambiguous',
          members: wrapUntrustedData(
            'members',
            members.map((m) => redactMemberForModel(m)),
          ),
        },
        uiArtifacts: singleArtifacts,
      };
    },
  };

  const getScorecard: AssistantToolDefinition<z.infer<typeof GetScorecardToolInputSchema>> = {
    name: 'get_scorecard',
    category: 'scorecard',
    label: 'Loaded member scorecard',
    description:
      'Read an authorized scorecard, rank, and 5-pillar totals. General members can inspect only their own scorecard; SecGen and Super Admin may pass memberId to inspect any member.',
    statusMessage: 'Loading scorecard…',
    inputSchema: GetScorecardToolInputSchema,
    summarize(_input, result) {
      const data = result.modelPayload as {
        error?: string;
        period?: string;
        activeTotal?: string;
        rank?: number | null;
        eligibleCount?: number;
      };
      if (data.error) return 'Access restricted';
      const rankPart =
        data.rank !== null && data.rank !== undefined && data.eligibleCount
          ? ` · Rank #${data.rank}/${data.eligibleCount}`
          : '';
      return `${data.period ?? 'Active term'} · Total ${data.activeTotal ?? '0'}${rankPart}`;
    },
    async execute(input, ctx) {
      if (
        input.memberId &&
        input.memberId !== ctx.actor.memberId &&
        !canVerifyScoreIntegrity(ctx.actor)
      ) {
        return {
          modelPayload: {
            error: 'FORBIDDEN',
            message: 'You may only inspect your own scorecard.',
          },
        };
      }
      const card = await deps.queryService.getMemberScorecard(
        input.period,
        ctx.actor,
        input.memberId,
      );
      const canViewPrivate =
        ctx.actor.tier === 'super_admin' ||
        Boolean(ctx.actor.capabilities.canLogPrivateScores) ||
        (card.member?.id !== undefined && card.member.id === ctx.actor.memberId);
      return {
        modelPayload: {
          period: card.period,
          aggregationMode: card.aggregationMode,
          linked: card.linked,
          memberId: card.member?.id ?? null,
          memberName: card.member
            ? wrapUntrustedData('member_name', card.member.fullName)
            : null,
          activeTotal: formatPoints(card.activeTotalX100),
          activeTotalX100: card.activeTotalX100,
          rank: card.rank,
          eligibleCount: card.eligibleCount,
          totals: {
            rep: formatPoints(card.totals.repPointsX100),
            mgr: formatPoints(card.totals.mgrPointsX100),
            core: formatPoints(card.totals.corePointsX100),
            disc: canViewPrivate ? formatPoints(card.totals.discPointsX100) : '[REDACTED]',
            behav: canViewPrivate ? formatPoints(card.totals.behavPointsX100) : '[REDACTED]',
            rawTotal: formatPoints(card.totals.rawTotalX100),
            weightedTotal: formatPoints(card.totals.weightedTotalX100),
            publicTotal: formatPoints(card.totals.publicTotalX100),
            approvedEntryCount: card.totals.approvedEntryCount,
          },
          recentHistory: wrapUntrustedData(
            'history',
            card.history.slice(0, 8).map((h) => ({
              ...redactLedgerForModel(h),
              points: formatPoints(h.computedPointsX100),
            })),
          ),
        },
      };
    },
  };

  const listRules: AssistantToolDefinition<z.infer<typeof ListScoringRulesToolInputSchema>> = {
    name: 'list_scoring_rules',
    category: 'rules',
    label: 'Loaded scoring rules & modifiers',
    description:
      'List active NVMSA 26-27 scoring rules (with pre-formatted points and per-pillar counts) and official modifiers. Pass mode="summary" to get pillar counts and representative rules across all 5 pillars.',
    statusMessage: 'Checking scoring rules…',
    inputSchema: ListScoringRulesToolInputSchema,
    summarize(_input, result) {
      const data = result.modelPayload as {
        totalActiveRules?: number;
        count?: number;
        modifiers?: unknown[];
      };
      return `Checked ${data.count ?? 0} of ${data.totalActiveRules ?? 0} active rules · ${data.modifiers?.length ?? 0} modifiers`;
    },
    async execute(input, ctx) {
      const all = await deps.queryService.listActiveRules(ctx.actor);
      const q = input.categoryQuery?.trim().toLowerCase() ?? '';
      const matched = all
        .filter((r) => (input.pillar ? r.pillar === input.pillar : true))
        .filter((r) =>
          q
            ? r.category.toLowerCase().includes(q) ||
              r.roleName.toLowerCase().includes(q) ||
              r.ruleCode.toLowerCase().includes(q)
            : true,
        );

      const pillarCounts: Record<string, number> = {};
      for (const r of matched) {
        pillarCounts[r.pillar] = (pillarCounts[r.pillar] ?? 0) + 1;
      }

      const selected =
        input.mode === 'summary'
          ? (() => {
              const picked: typeof matched = [];
              const seenPerPillar = new Map<string, number>();
              for (const r of matched) {
                const count = seenPerPillar.get(r.pillar) ?? 0;
                if (count < 3) {
                  picked.push(r);
                  seenPerPillar.set(r.pillar, count + 1);
                }
              }
              return picked;
            })()
          : matched.slice(0, 20);

      return {
        modelPayload: {
          mode: input.mode ?? 'list',
          totalActiveRules: matched.length,
          count: selected.length,
          truncated: matched.length > selected.length,
          pillarCounts,
          rules: selected.map((r) => {
            const pts = calculateLedgerPoints(r, 'NONE');
            return {
              ruleCode: r.ruleCode,
              pillar: r.pillar,
              category: r.category,
              level: r.level,
              roleName: r.roleName,
              points: formatPoints(pts),
              computedPointsX100: pts,
              isFlatPoints: r.isFlatPoints,
            };
          }),
          modifiers: SCORE_MODIFIERS.map((code) => ({
            code,
            label: MODIFIER_LABELS[code],
          })),
        },
      };
    },
  };

  const searchAudit: AssistantToolDefinition<z.infer<typeof SearchScoreAuditToolInputSchema>> = {
    name: 'search_score_audit',
    category: 'audit',
    label: 'Checked score change history',
    description:
      'Search authorized score change history by member, period, operation, or date range with cursor pagination.',
    statusMessage: 'Checking audit history…',
    inputSchema: SearchScoreAuditToolInputSchema,
    summarize(_input, result) {
      const data = result.modelPayload as { count?: number; hasMore?: boolean };
      const count = data.count ?? 0;
      if (count === 0) return 'No matching audit events found';
      return `Loaded ${count} change event${count === 1 ? '' : 's'}${data.hasMore ? ' (more available)' : ''}`;
    },
    async execute(input, ctx) {
      const res = await deps.auditService.searchAuditEvents(
        {
          memberId: input.memberId,
          period: input.period,
          operation: input.operation,
          from: input.from,
          to: input.to,
          cursor: input.cursor,
          limit: input.limit,
        },
        ctx.actor,
      );
      return {
        modelPayload: {
          count: res.events.length,
          hasMore: res.nextCursor !== null,
          nextCursor: res.nextCursor,
          events: wrapUntrustedData(
            'audit',
            res.events.map((ev) => ({
              id: ev.id,
              memberId: ev.memberId,
              operation: ev.operation,
              pillar: ev.pillar,
              before: formatPoints(ev.beforeTotalX100),
              delta: formatPoints(ev.deltaPointsX100),
              after: formatPoints(ev.afterTotalX100),
              beforeTotalX100: ev.beforeTotalX100,
              deltaPointsX100: ev.deltaPointsX100,
              afterTotalX100: ev.afterTotalX100,
              source: ev.source,
              proposalId: ev.proposalId,
              isPrivate: ev.isPrivate,
              reason: ev.isPrivate ? '[PRIVATE_RECORD_REDACTED]' : ev.reason,
              createdAt: ev.createdAt,
            })),
          ),
        },
        uiArtifacts: res.events.slice(0, 3).map((ev) => ({
          type: 'citation' as const,
          citation: {
            kind: 'audit' as const,
            id: ev.id,
            label: `${ev.operation} · ${ev.memberName}`,
            href: `/scoring?tab=history&memberId=${encodeURIComponent(ev.memberId)}`,
          },
        })),
      };
    },
  };

  const getEntry: AssistantToolDefinition<z.infer<typeof GetScoreEntryToolInputSchema>> = {
    name: 'get_score_entry',
    category: 'audit',
    label: 'Inspected ledger entry',
    description: 'Read one authorized ledger entry and any linked reversal entry.',
    statusMessage: 'Reading ledger entry…',
    inputSchema: GetScoreEntryToolInputSchema,
    summarize(_input, result) {
      const data = result.modelPayload as { reversal?: unknown };
      return data.reversal ? 'Entry loaded with linked reversal' : 'Entry loaded (no reversal)';
    },
    async execute(input, ctx) {
      const detail = await deps.auditService.getLedgerEntryWithReversal(input.ledgerId, ctx.actor);
      const formatEntry = (e: typeof detail.entry) => ({
        ...redactLedgerForModel(e),
        points: formatPoints(e.computedPointsX100),
      });
      return {
        modelPayload: {
          entry: wrapUntrustedData('entry', formatEntry(detail.entry)),
          reversal: detail.reversal
            ? wrapUntrustedData('reversal', formatEntry(detail.reversal))
            : null,
        },
        uiArtifacts: [
          {
            type: 'citation',
            citation: {
              kind: 'ledger',
              id: detail.entry.id,
              label: `${detail.entry.category} — ${detail.entry.roleName}`,
              href: `/scoring?ledgerId=${encodeURIComponent(detail.entry.id)}`,
            },
          },
        ],
      };
    },
  };

  const getLeaderboard: AssistantToolDefinition<z.infer<typeof GetLeaderboardToolInputSchema>> = {
    name: 'get_leaderboard',
    category: 'leaderboard',
    label: 'Loaded leaderboard rankings',
    description:
      'Read ranked eligible members on the public leaderboard (optionally filtered by orgUnitId). Never exposes private Pillar 4 or 5 breakdowns.',
    statusMessage: 'Checking leaderboard…',
    inputSchema: GetLeaderboardToolInputSchema,
    summarize(input, result) {
      const data = result.modelPayload as { count?: number; totalEligible?: number };
      const scope = input.orgUnitId ? ` in ${input.orgUnitId}` : '';
      return `Ranked ${data.count ?? 0} of ${data.totalEligible ?? 0} eligible${scope}`;
    },
    async execute(input, ctx) {
      const board = await deps.queryService.getLeaderboard(
        {
          period: input.period,
          orgUnitId: input.orgUnitId,
          limit: input.limit,
          offset: input.offset,
        },
        ctx.actor,
      );
      return {
        modelPayload: {
          period: board.period,
          aggregationMode: board.aggregationMode,
          totalEligible: board.totalEligible,
          count: board.entries.length,
          entries: wrapUntrustedData(
            'leaderboard',
            board.entries.map((e) => ({
              rank: e.rank,
              memberId: e.memberId,
              fullName: e.fullName,
              orgUnitId: e.orgUnitId,
              activeTotal: formatPoints(e.activeTotalX100),
              publicTotal: formatPoints(e.publicTotalX100),
              approvedEntryCount: e.approvedEntryCount,
            })),
          ),
        },
        uiArtifacts: [
          {
            type: 'citation',
            citation: {
              kind: 'event',
              id: `leaderboard-${board.period}-${input.orgUnitId ?? 'ALL'}`,
              label: `Leaderboard · ${input.orgUnitId ?? 'All Units'}`,
              href: '/leaderboard',
            },
          },
        ],
      };
    },
  };

  const getPendingQueue: AssistantToolDefinition<z.infer<typeof GetPendingQueueToolInputSchema>> = {
    name: 'get_pending_queue',
    category: 'queue',
    label: 'Checked approval queue',
    description:
      'Summarize pending event batches, external claims, and ready-to-award streak alerts waiting for approval. SecGen and Super Admin only.',
    statusMessage: 'Checking approval queue…',
    inputSchema: GetPendingQueueToolInputSchema,
    summarize(_input, result) {
      const data = result.modelPayload as {
        error?: string;
        pendingEventCount?: number;
        pendingClaimCount?: number;
        streakAlertCount?: number;
      };
      if (data.error) return 'Access restricted';
      return `${data.pendingEventCount ?? 0} events · ${data.pendingClaimCount ?? 0} claims · ${data.streakAlertCount ?? 0} streaks`;
    },
    async execute(input, ctx) {
      if (!canVerifyScoreIntegrity(ctx.actor)) {
        return {
          modelPayload: {
            error: 'FORBIDDEN',
            message: 'Only the Secretary General or Super Admin can inspect the approval queue.',
          },
        };
      }
      if (!deps.approvalService) {
        return {
          modelPayload: {
            error: 'UNAVAILABLE',
            message: 'Approval queue service is unavailable.',
          },
        };
      }
      const queue = await deps.approvalService.getSecGenQueue(input.period, ctx.actor);
      return {
        modelPayload: {
          period: queue.period,
          pendingEventCount: queue.pendingEvents.length,
          pendingClaimCount: queue.pendingClaims.length,
          streakAlertCount: queue.streakAlerts.length,
          pendingEvents: wrapUntrustedData(
            'pending_events',
            queue.pendingEvents.slice(0, 8).map((ev) => ({
              id: ev.id,
              title: ev.title,
              orgUnitId: ev.orgUnitId,
              eventDate: ev.eventDate,
              entryCount: ev.entryCount,
              totalPendingPoints: formatPoints(ev.totalPendingPointsX100),
              submittedBySeat: ev.submittedBySeat,
            })),
          ),
          pendingClaims: wrapUntrustedData(
            'pending_claims',
            queue.pendingClaims.slice(0, 8).map((c) => ({
              id: c.id,
              memberId: c.memberId,
              memberName: c.memberName,
              category: c.category,
              roleName: c.roleName,
              points: formatPoints(c.computedPointsX100),
            })),
          ),
          streakAlerts: wrapUntrustedData(
            'streak_alerts',
            queue.streakAlerts.slice(0, 8).map((a) => ({
              memberId: a.memberId,
              memberName: a.memberName,
              suggestedRuleCode: a.suggestedRuleCode,
              milestoneKey: a.milestoneKey,
              currentCount: a.currentCount,
              points: formatPoints(a.pointsX100),
            })),
          ),
        },
        uiArtifacts: [
          {
            type: 'citation',
            citation: {
              kind: 'event',
              id: `queue-${queue.period}`,
              label: `Approval Queue (${queue.pendingEvents.length} events · ${queue.pendingClaims.length} claims)`,
              href: '/scoring?tab=queue',
            },
          },
        ],
      };
    },
  };

  const verifyIntegrity: AssistantToolDefinition<
    z.infer<typeof VerifyMemberIntegrityToolInputSchema>
  > = {
    name: 'verify_member_score_integrity',
    category: 'integrity',
    label: 'Verified score log integrity',
    description:
      'Verify full score history integrity for a member in a scoring period: cross-checks score_ledger vs member_score_summaries vs score_change_events, flags any drift or unlogged entries. SecGen and Super Admin only.',
    statusMessage: 'Verifying score log integrity…',
    inputSchema: VerifyMemberIntegrityToolInputSchema,
    summarize(_input, result) {
      const data = result.modelPayload as {
        isHealthy?: boolean;
        ledgerApprovedCount?: number;
        issues?: string[];
      };
      if (data.isHealthy) {
        return `Healthy · ${data.ledgerApprovedCount ?? 0} approved entries reconciled`;
      }
      return `Flagged ${data.issues?.length ?? 1} integrity issue${(data.issues?.length ?? 1) === 1 ? '' : 's'}`;
    },
    async execute(input, ctx) {
      const report = await deps.auditService.verifyMemberScoreIntegrity(
        input.memberId,
        input.period,
        ctx.actor,
      );
      return {
        modelPayload: {
          ...report,
          ledgerRawTotal: formatPoints(report.ledgerRawTotalX100),
          summaryRawTotal: formatPoints(report.summaryRawTotalX100),
          changeEventsDeltaSum: formatPoints(report.changeEventsDeltaSumX100),
          summaryDrift: formatPoints(report.summaryDriftX100),
          auditDrift: formatPoints(report.auditDriftX100),
        },
        uiArtifacts: [
          {
            type: 'citation',
            citation: {
              kind: 'audit',
              id: `integrity-${report.memberId}-${report.period}`,
              label: `${report.isHealthy ? 'Healthy' : 'Issues'} · ${report.memberName}`,
              href: `/scoring?tab=history&memberId=${encodeURIComponent(report.memberId)}`,
            },
          },
        ],
      };
    },
  };

  return [
    searchMembers as AssistantToolDefinition<never>,
    getScorecard as AssistantToolDefinition<never>,
    listRules as AssistantToolDefinition<never>,
    searchAudit as AssistantToolDefinition<never>,
    getEntry as AssistantToolDefinition<never>,
    getLeaderboard as AssistantToolDefinition<never>,
    getPendingQueue as AssistantToolDefinition<never>,
    verifyIntegrity as AssistantToolDefinition<never>,
  ];
}
