import {
  consonantSkeleton,
  phoneticSkeleton,
  tokenizeBilingualName,
  weightedTokenSimilarity,
} from '@shared/domain/scoring';
import type { ScoringMemberView } from '@shared/types';
import type { AiCandidateProfile } from './ai-fallback.port';
import { normalizeOrgUnitAlias } from './deterministic-matcher';

export const MAX_AI_CANDIDATES = 12;

function charBigrams(text: string): Set<string> {
  const clean = text.toLowerCase().replace(/\s+/g, '');
  const set = new Set<string>();
  for (let i = 0; i < clean.length - 1; i += 1) {
    set.add(clean.slice(i, i + 2));
  }
  return set;
}

function bigramOverlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const bg of a) {
    if (b.has(bg)) shared += 1;
  }
  return shared / Math.max(a.size, b.size);
}

function looseMemberScore(
  member: ScoringMemberView,
  queryTokens: readonly string[],
  querySkeletons: readonly string[],
  queryConsonants: readonly string[],
  queryBigrams: Set<string>,
  normalizedUnit?: string,
): number {
  const textParts = [member.fullName, ...(member.searchAliases ?? [])];
  const memberTokens = textParts.flatMap((part) => tokenizeBilingualName(part));
  if (memberTokens.length === 0) return 0;

  let tokenSum = 0;
  for (let i = 0; i < queryTokens.length; i += 1) {
    const qt = queryTokens[i]!;
    const qSkel = querySkeletons[i]!;
    const qCons = queryConsonants[i]!;
    let best = 0;

    for (const mt of memberTokens) {
      if (qt === mt) {
        best = 1;
        break;
      }
      const mSkel = phoneticSkeleton(mt);
      if (qSkel === mSkel) {
        best = Math.max(best, 0.95);
        continue;
      }
      const mCons = consonantSkeleton(mt);
      if (qCons.length >= 2 && mCons.length >= 2 && qCons === mCons) {
        best = Math.max(best, 0.85);
        continue;
      }
      best = Math.max(best, weightedTokenSimilarity(qSkel, mSkel));
    }
    tokenSum += best;
  }

  const avgToken = tokenSum / Math.max(1, queryTokens.length);
  const memberBigrams = charBigrams(memberTokens.join(''));
  const bg = bigramOverlap(queryBigrams, memberBigrams);
  const unitBoost =
    normalizedUnit && member.orgUnitId.toUpperCase() === normalizedUnit ? 0.12 : 0;

  return avgToken * 0.72 + bg * 0.28 + unitBoost;
}

/**
 * Selects at most MAX_AI_CANDIDATES redacted candidate profiles for Layer 3 AI fallback,
 * ensuring emails and full 500-member directories never leave the server.
 */
export class CandidatePrefilter {
  constructor(private readonly maxCandidates = MAX_AI_CANDIDATES) {}

  selectCandidates(
    directory: readonly ScoringMemberView[],
    query: string,
    orgUnitId?: string,
    deterministicHints: readonly ScoringMemberView[] = [],
  ): AiCandidateProfile[] {
    const active = directory.filter((m) => m.isActive);
    if (active.length === 0) return [];

    const normalizedUnit = normalizeOrgUnitAlias(orgUnitId);
    const queryTokens = tokenizeBilingualName(query);
    const querySkeletons = queryTokens.map((t) => phoneticSkeleton(t));
    const queryConsonants = queryTokens.map((t) => consonantSkeleton(t));
    const queryBigrams = charBigrams(queryTokens.join(''));

    const picked = new Map<string, AiCandidateProfile>();
    const addCandidate = (m: ScoringMemberView) => {
      if (picked.size >= this.maxCandidates || picked.has(m.id)) return;
      picked.set(m.id, {
        id: m.id,
        fullName: m.fullName,
        orgUnitId: m.orgUnitId,
      });
    };

    // Always seed with Layer 2 deterministic partial/ambiguous hints first
    for (const hint of deterministicHints) {
      if (hint.isActive) addCandidate(hint);
    }

    if (queryTokens.length > 0 && picked.size < this.maxCandidates) {
      const scored = active
        .filter((m) => !picked.has(m.id))
        .map((member) => ({
          member,
          score: looseMemberScore(
            member,
            queryTokens,
            querySkeletons,
            queryConsonants,
            queryBigrams,
            normalizedUnit,
          ),
        }))
        .filter((entry) => entry.score >= 0.22)
        .sort((a, b) => b.score - a.score);

      for (const entry of scored) {
        if (picked.size >= this.maxCandidates) break;
        addCandidate(entry.member);
      }
    }

    return [...picked.values()];
  }
}
