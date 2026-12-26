import type { EnrichedLedgerRow } from '../repositories/scoring.repository.types';
import type {
  AiDuplicateCheckItem,
  AiDuplicateDecision,
  IAiDuplicateAdjudicator,
} from './ai-duplicate-adjudicator.port';
import {
  defaultDuplicateAwardDetector,
  type DuplicateExistingRef,
  type SemanticDuplicateAwardDetector,
} from './duplicate-award.policy';

export const DEFAULT_DUPLICATE_AI_TIMEOUT_MS = 1800;
export const MIN_AI_DUPLICATE_BLOCK_SCORE = 0.85;

export interface HybridDuplicateCheckEntry {
  readonly memberId: string;
  readonly memberName: string;
  readonly ruleId: string;
  readonly ruleLabel: string;
  readonly eventTitle?: string | null;
  readonly notes?: string | null;
  readonly existingLedger: readonly EnrichedLedgerRow[];
  readonly nowIso: string;
}

export type HybridDuplicateVerdict =
  | { readonly status: 'DISTINCT' }
  | {
      readonly status: 'DUPLICATE';
      readonly existingEntry: DuplicateExistingRef;
      readonly source: 'deterministic' | 'ai';
      readonly rationale?: string;
    }
  | {
      readonly status: 'POSSIBLE_OVERLAP';
      readonly existingEntry: DuplicateExistingRef;
      readonly warning: string;
    };

interface PendingGrayZone {
  readonly entryIndex: number;
  readonly candidates: readonly DuplicateExistingRef[];
  readonly candidateById: ReadonlyMap<string, DuplicateExistingRef>;
  readonly likelyExisting?: DuplicateExistingRef;
  readonly request: AiDuplicateCheckItem;
}

/**
 * 2-Layer Hybrid Semantic Duplicate-Award Guard:
 *   Layer 1: Fast deterministic checks (0ms; zero AI calls on fresh members,
 *            exact canonical matches, or ordinal/month conflicts like 1st vs 2nd LGA).
 *   Layer 2: Single batched AI adjudication ONLY for gray-zone same-rule entries,
 *            guarded by a strict ledgerId allowlist and high-confidence threshold.
 */
export class HybridDuplicateAwardGuard {
  constructor(
    private readonly deterministicDetector: SemanticDuplicateAwardDetector = defaultDuplicateAwardDetector,
    private readonly aiAdjudicator: IAiDuplicateAdjudicator | null = null,
    private readonly timeoutMs = DEFAULT_DUPLICATE_AI_TIMEOUT_MS,
  ) {}

  async checkBatch(
    entries: readonly HybridDuplicateCheckEntry[],
    externalSignal?: AbortSignal,
  ): Promise<HybridDuplicateVerdict[]> {
    const verdicts: HybridDuplicateVerdict[] = entries.map(() => ({ status: 'DISTINCT' }));
    const grayZoneQueue: PendingGrayZone[] = [];

    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i]!;
      const evalResult = this.deterministicDetector.evaluateWithGrayZone(entry.existingLedger, {
        ruleId: entry.ruleId,
        eventTitle: entry.eventTitle,
        notes: entry.notes,
        nowIso: entry.nowIso,
      });

      if (evalResult.outcome === 'DUPLICATE' && evalResult.match.existingEntry) {
        verdicts[i] = {
          status: 'DUPLICATE',
          existingEntry: evalResult.match.existingEntry,
          source: 'deterministic',
          rationale: evalResult.match.explanation,
        };
        continue;
      }

      if (evalResult.outcome !== 'GRAY_ZONE') {
        verdicts[i] = { status: 'DISTINCT' };
        continue;
      }

      // GRAY_ZONE
      if (!this.aiAdjudicator) {
        verdicts[i] = evalResult.likelyMatch?.existingEntry
          ? {
              status: 'DUPLICATE',
              existingEntry: evalResult.likelyMatch.existingEntry,
              source: 'deterministic',
              rationale: evalResult.likelyMatch.explanation,
            }
          : { status: 'DISTINCT' };
        continue;
      }

      const incomingParts = [entry.eventTitle?.trim(), entry.notes?.trim()].filter(Boolean);
      const candidateById = new Map(evalResult.grayZoneCandidates.map((c) => [c.ledgerId, c]));
      grayZoneQueue.push({
        entryIndex: i,
        candidates: evalResult.grayZoneCandidates,
        candidateById,
        likelyExisting: evalResult.likelyMatch?.existingEntry,
        request: {
          itemIndex: grayZoneQueue.length,
          ruleLabel: entry.ruleLabel,
          incomingOccasion: incomingParts.join(' — ') || entry.ruleLabel,
          existingEntries: evalResult.grayZoneCandidates.map((c) => ({
            ledgerId: c.ledgerId,
            occasionText: c.occasionText,
            createdAt: c.createdAt,
          })),
        },
      });
    }

    if (grayZoneQueue.length === 0 || !this.aiAdjudicator) {
      return verdicts;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const signal = externalSignal
      ? AbortSignal.any([externalSignal, controller.signal])
      : controller.signal;

    let decisions: readonly AiDuplicateDecision[] = [];
    try {
      decisions = await this.aiAdjudicator.adjudicateBatch(
        grayZoneQueue.map((g) => g.request),
        signal,
      );
    } catch (error) {
      console.warn(
        JSON.stringify({
          event: 'duplicate_guard_ai_fallback_skipped',
          provider: this.aiAdjudicator.providerName,
          count: grayZoneQueue.length,
          aborted: controller.signal.aborted,
          reason: error instanceof Error ? error.message : 'Unknown error',
        }),
      );
      for (const item of grayZoneQueue) {
        const ref = item.likelyExisting ?? item.candidates[0]!;
        verdicts[item.entryIndex] = item.likelyExisting
          ? {
              status: 'DUPLICATE',
              existingEntry: ref,
              source: 'deterministic',
              rationale: 'Same rule credited within 24h (AI check unavailable)',
            }
          : {
              status: 'POSSIBLE_OVERLAP',
              existingEntry: ref,
              warning: `${entries[item.entryIndex]!.memberName}: verify this is distinct from "${ref.occasionText}".`,
            };
      }
      return verdicts;
    } finally {
      clearTimeout(timer);
    }

    const byIndex = new Map(decisions.map((d) => [d.itemIndex, d]));
    for (const item of grayZoneQueue) {
      const decision = byIndex.get(item.request.itemIndex);
      const memberName = entries[item.entryIndex]!.memberName;

      if (!decision) {
        const fallbackRef = item.candidates[0]!;
        verdicts[item.entryIndex] = {
          status: 'POSSIBLE_OVERLAP',
          existingEntry: fallbackRef,
          warning: `${memberName}: verify this is distinct from "${fallbackRef.occasionText}".`,
        };
        continue;
      }

      if (decision.verdict === 'DIFFERENT_EVENT' && decision.confidence === 'high') {
        verdicts[item.entryIndex] = { status: 'DISTINCT' };
        continue;
      }

      // Anti-hallucination gate: matchedLedgerId must belong to the sent candidate list
      const verifiedRef = decision.matchedLedgerId
        ? item.candidateById.get(decision.matchedLedgerId)
        : undefined;

      if (
        decision.verdict === 'SAME_EVENT' &&
        decision.confidence === 'high' &&
        decision.score >= MIN_AI_DUPLICATE_BLOCK_SCORE &&
        verifiedRef
      ) {
        verdicts[item.entryIndex] = {
          status: 'DUPLICATE',
          existingEntry: verifiedRef,
          source: 'ai',
          rationale: decision.rationale,
        };
        continue;
      }

      const ref = verifiedRef ?? item.candidates[0]!;
      verdicts[item.entryIndex] = {
        status: 'POSSIBLE_OVERLAP',
        existingEntry: ref,
        warning: `${memberName}: possible overlap with "${ref.occasionText}" — double-check before confirming.`,
      };
    }

    return verdicts;
  }
}
