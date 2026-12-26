import { normalizeEventOccasion } from '@shared/domain/scoring';
import type { EnrichedLedgerRow } from '../repositories/scoring.repository.types';

export interface DuplicateCheckCandidate {
  readonly ruleId: string;
  readonly eventTitle?: string | null;
  readonly notes?: string | null;
  readonly nowIso: string;
}

export interface DuplicateExistingRef {
  readonly ledgerId: string;
  readonly ruleCode: string;
  readonly category: string;
  readonly roleName: string;
  readonly pointsX100: number;
  readonly occasionText: string;
  readonly createdAt: string;
}

export type DuplicateSeverity = 'EXACT' | 'LIKELY' | 'NONE';

export interface DuplicateMatchResult {
  readonly isDuplicate: boolean;
  readonly severity: DuplicateSeverity;
  readonly existingEntry?: DuplicateExistingRef;
  readonly explanation?: string;
}

/**
 * Policy port (DIP/Strategy) for preventing accidental duplicate awards
 * across manual UI direct entries, event batches, and Nour proposals.
 */
export interface IDuplicateAwardDetector {
  detect(
    existingLedger: readonly EnrichedLedgerRow[],
    candidate: DuplicateCheckCandidate,
  ): DuplicateMatchResult;
}

const JACCARD_DUPLICATE_THRESHOLD = 0.85;
const CROSS_RULE_GRAY_ZONE_JACCARD = 0.45;
const GENERIC_FALLBACK_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_GRAY_ZONE_CANDIDATES = 8;

export type GrayZoneEvaluation =
  | { readonly outcome: 'DUPLICATE'; readonly match: DuplicateMatchResult }
  | { readonly outcome: 'DISTINCT' }
  | {
      readonly outcome: 'GRAY_ZONE';
      readonly grayZoneCandidates: readonly DuplicateExistingRef[];
      readonly likelyMatch?: DuplicateMatchResult;
    };

function hasSetIntersection(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  for (const item of a) {
    if (b.has(item)) return true;
  }
  return false;
}

function tokenOverlapMetrics(
  a: ReadonlySet<string>,
  b: ReadonlySet<string>,
): { shared: number; jaccard: number; containment: number } {
  let shared = 0;
  for (const tok of a) {
    if (b.has(tok)) shared += 1;
  }
  const union = a.size + b.size - shared;
  const minSize = Math.min(a.size, b.size);
  return {
    shared,
    jaccard: union > 0 ? shared / union : 0,
    containment: minSize > 0 ? shared / minSize : 0,
  };
}

function buildOccasionText(eventTitle?: string | null, notes?: string | null): string {
  const parts: string[] = [];
  if (eventTitle?.trim()) parts.push(eventTitle.trim());
  if (notes?.trim() && notes.trim().toLowerCase() !== eventTitle?.trim().toLowerCase()) {
    parts.push(notes.trim());
  }
  return parts.join(' — ');
}

function buildExistingRef(entry: EnrichedLedgerRow, occasionText: string): DuplicateExistingRef {
  return {
    ledgerId: entry.id,
    ruleCode: entry.ruleCode,
    category: entry.category,
    roleName: entry.roleName,
    pointsX100: entry.computedPointsX100,
    occasionText: occasionText || `${entry.category} — ${entry.roleName}`,
    createdAt: entry.createdAt,
  };
}

/**
 * Semantic duplicate-award detector:
 * - Excludes REVERSAL rows and any original entries that have been reversed.
 * - Guards against false positives across distinct recurring events (ordinals/months).
 * - Strategy A: Exact canonical occasion match (handles acronyms & Arabic<->English).
 * - Strategy B: High semantic token overlap (Jaccard >= 0.70 or containment >= 0.85).
 * - Strategy C: Generic/empty notes same-rule fallback within 24 hours.
 */
export class SemanticDuplicateAwardDetector implements IDuplicateAwardDetector {
  evaluateWithGrayZone(
    existingLedger: readonly EnrichedLedgerRow[],
    candidate: DuplicateCheckCandidate,
  ): GrayZoneEvaluation {
    const reversedIds = new Set<string>();
    for (const row of existingLedger) {
      if (row.entryType === 'REVERSAL' && row.reversedEntryId) {
        reversedIds.add(row.reversedEntryId);
      }
    }

    const activeEntries = existingLedger.filter(
      (entry) =>
        entry.status === 'APPROVED' &&
        entry.entryType !== 'REVERSAL' &&
        !reversedIds.has(entry.id),
    );

    if (activeEntries.length === 0) {
      return { outcome: 'DISTINCT' };
    }

    const candidateText = buildOccasionText(candidate.eventTitle, candidate.notes);
    const candOccasion = normalizeEventOccasion(candidateText);
    const candidateTimeMs = Date.parse(candidate.nowIso);

    const grayZoneCandidates: DuplicateExistingRef[] = [];
    let likelyMatch: DuplicateMatchResult | undefined;

    for (const entry of activeEntries) {
      const isSameRule = entry.ruleId === candidate.ruleId;
      const existingText = buildOccasionText(entry.eventTitle, entry.notes);
      const existOccasion = normalizeEventOccasion(existingText);

      // Ordinal conflict guard: 1st LGA vs 2nd LGA are distinct occasions
      if (
        candOccasion.ordinals.size > 0 &&
        existOccasion.ordinals.size > 0 &&
        !hasSetIntersection(candOccasion.ordinals, existOccasion.ordinals)
      ) {
        continue;
      }

      // Month conflict guard: October Meeting vs November Meeting are distinct occasions
      if (
        candOccasion.months.size > 0 &&
        existOccasion.months.size > 0 &&
        !hasSetIntersection(candOccasion.months, existOccasion.months)
      ) {
        continue;
      }

      // Strategy A: Exact canonical key match (applies same-rule AND cross-rule when >= 2 event tokens)
      if (
        candOccasion.canonicalKey.length > 0 &&
        candOccasion.canonicalKey === existOccasion.canonicalKey &&
        (isSameRule || candOccasion.tokens.size >= 2)
      ) {
        return {
          outcome: 'DUPLICATE',
          match: {
            isDuplicate: true,
            severity: 'EXACT',
            existingEntry: buildExistingRef(entry, existingText),
            explanation: `Matches existing credit "${existingText || entry.roleName}" (${entry.ruleCode})`,
          },
        };
      }

      // Strategy B (tightened): Very high Jaccard overlap (same-rule or cross-rule)
      let jaccard = 0;
      if (candOccasion.tokens.size >= 2 && existOccasion.tokens.size >= 2) {
        jaccard = tokenOverlapMetrics(candOccasion.tokens, existOccasion.tokens).jaccard;
        if (jaccard >= JACCARD_DUPLICATE_THRESHOLD) {
          return {
            outcome: 'DUPLICATE',
            match: {
              isDuplicate: true,
              severity: 'EXACT',
              existingEntry: buildExistingRef(entry, existingText),
              explanation: `Matches existing credit "${existingText || entry.roleName}" (${entry.ruleCode})`,
            },
          };
        }
      }

      // Strategy C: Generic/empty notes fallback within 24h (same-rule only)
      if (
        isSameRule &&
        !likelyMatch &&
        (candOccasion.tokens.size === 0 || existOccasion.tokens.size === 0) &&
        Number.isFinite(candidateTimeMs)
      ) {
        const entryTimeMs = Date.parse(entry.createdAt);
        if (
          Number.isFinite(entryTimeMs) &&
          Math.abs(candidateTimeMs - entryTimeMs) <= GENERIC_FALLBACK_WINDOW_MS
        ) {
          likelyMatch = {
            isDuplicate: true,
            severity: 'LIKELY',
            existingEntry: buildExistingRef(entry, existingText),
            explanation: `Same rule (${entry.ruleCode}) already credited within the last 24 hours`,
          };
        }
      }

      // Route to Layer 2 AI gray zone if same-rule OR strong cross-rule lexical similarity
      if (
        (isSameRule || jaccard >= CROSS_RULE_GRAY_ZONE_JACCARD) &&
        grayZoneCandidates.length < MAX_GRAY_ZONE_CANDIDATES
      ) {
        grayZoneCandidates.push(buildExistingRef(entry, existingText));
      }
    }

    if (grayZoneCandidates.length === 0) {
      return { outcome: 'DISTINCT' };
    }

    return { outcome: 'GRAY_ZONE', grayZoneCandidates, likelyMatch };
  }

  detect(
    existingLedger: readonly EnrichedLedgerRow[],
    candidate: DuplicateCheckCandidate,
  ): DuplicateMatchResult {
    const evalResult = this.evaluateWithGrayZone(existingLedger, candidate);
    if (evalResult.outcome === 'DUPLICATE') return evalResult.match;
    if (evalResult.outcome === 'GRAY_ZONE' && evalResult.likelyMatch) {
      return evalResult.likelyMatch;
    }
    return { isDuplicate: false, severity: 'NONE' };
  }
}

export const defaultDuplicateAwardDetector = new SemanticDuplicateAwardDetector();
