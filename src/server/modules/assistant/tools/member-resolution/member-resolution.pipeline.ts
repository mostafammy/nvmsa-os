import type { ScoringMemberView } from '@shared/types';
import type {
  AiMemberResolutionDecision,
  AiUnresolvedQueryRequest,
  IAiMemberResolver,
} from './ai-fallback.port';
import { CandidatePrefilter } from './candidate-prefilter';
import { MemberResolutionConfidenceGate } from './confidence-gate';
import {
  defaultDeterministicMatcher,
  DeterministicMemberMatcher,
} from './deterministic-matcher';
import type { MemberResolutionItem, MemberResolutionQuery } from './types';

export const DEFAULT_AI_FALLBACK_TIMEOUT_MS = 1800;

export interface MemberResolutionPipelineOptions {
  readonly timeoutMs?: number;
  readonly prefilter?: CandidatePrefilter;
  readonly confidenceGate?: MemberResolutionConfidenceGate;
}

/**
 * 3-Layer Hybrid Member Resolution Pipeline:
 *   Layer 1 + 2: Deterministic bilingual alias + fuzzy matcher (zero AI calls on happy path)
 *   Layer 3: Selective AI fallback (only unresolved queries, max 12 redacted candidates)
 *            behind an explicit anti-hallucination & conflicting-surname confidence gate.
 */
export class MemberResolutionPipeline {
  private readonly prefilter: CandidatePrefilter;
  private readonly confidenceGate: MemberResolutionConfidenceGate;
  private readonly timeoutMs: number;

  constructor(
    private readonly deterministicMatcher: DeterministicMemberMatcher = defaultDeterministicMatcher,
    private readonly aiResolver: IAiMemberResolver | null = null,
    options: MemberResolutionPipelineOptions = {},
  ) {
    this.prefilter = options.prefilter ?? new CandidatePrefilter();
    this.confidenceGate = options.confidenceGate ?? new MemberResolutionConfidenceGate();
    this.timeoutMs = options.timeoutMs ?? DEFAULT_AI_FALLBACK_TIMEOUT_MS;
  }

  async resolveOne(
    directory: readonly ScoringMemberView[],
    query: MemberResolutionQuery,
    limit = 8,
    externalSignal?: AbortSignal,
  ): Promise<MemberResolutionItem> {
    const [result] = await this.resolveBatch(directory, [query], limit, externalSignal);
    return result!;
  }

  async resolveBatch(
    directory: readonly ScoringMemberView[],
    queries: readonly MemberResolutionQuery[],
    limit = 8,
    externalSignal?: AbortSignal,
  ): Promise<MemberResolutionItem[]> {
    const results = this.deterministicMatcher.resolveBatch(directory, queries, limit);
    if (!this.aiResolver || results.length === 0) {
      return results;
    }

    const requests: AiUnresolvedQueryRequest[] = [];
    for (let i = 0; i < results.length; i += 1) {
      const item = results[i]!;
      if (item.status === 'matched') continue;

      const candidates = this.prefilter.selectCandidates(
        directory,
        item.query,
        item.orgUnitId ?? undefined,
        item.matches,
      );
      if (candidates.length === 0) continue;

      requests.push({
        queryIndex: i,
        query: item.query,
        orgUnitHint: item.orgUnitId,
        candidates,
      });
    }

    // Zero-overhead happy path: never call AI when Layer 1+2 resolved every query
    if (requests.length === 0) {
      return results;
    }

    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(), this.timeoutMs);
    const signal = externalSignal
      ? AbortSignal.any([externalSignal, timeoutController.signal])
      : timeoutController.signal;

    let decisions: readonly AiMemberResolutionDecision[] = [];
    try {
      decisions = await this.aiResolver.resolveUnresolved(requests, signal);
    } catch (error) {
      // Graceful degradation: never fail a lookup turn if Layer 3 times out or errors
      console.warn(
        JSON.stringify({
          event: 'member_resolution_ai_fallback_skipped',
          provider: this.aiResolver.providerName,
          unresolvedCount: requests.length,
          aborted: timeoutController.signal.aborted,
          reason: error instanceof Error ? error.message : 'Unknown error',
        }),
      );
      return results;
    } finally {
      clearTimeout(timer);
    }

    const directoryById = new Map(directory.map((m) => [m.id, m]));
    const decisionByIndex = new Map(decisions.map((d) => [d.queryIndex, d]));
    const finalResults = [...results];

    for (const req of requests) {
      const gated = this.confidenceGate.evaluate(decisionByIndex.get(req.queryIndex), {
        query: req.query,
        orgUnitId: req.orgUnitHint,
        candidates: req.candidates,
        directoryById,
        baselineResult: results[req.queryIndex]!,
      });
      finalResults[req.queryIndex] = gated;
    }

    return finalResults;
  }
}
