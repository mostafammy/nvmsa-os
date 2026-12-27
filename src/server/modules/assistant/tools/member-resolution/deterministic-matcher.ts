import {
  CANONICAL_TO_ARABIC_MAP,
  consonantSkeleton,
  phoneticSkeleton,
  stripDefiniteArticle,
  tokenizeBilingualName,
  weightedTokenSimilarity,
} from '@shared/domain/scoring';
import type { ScoringMemberView } from '@shared/types';
import type {
  MatchSource,
  MemberResolutionItem,
  MemberResolutionQuery,
  ScoredCandidate,
} from './types';

export const ORG_UNIT_ALIASES: Readonly<Record<string, string>> = {
  RSDD: 'RSD',
  CBSDD: 'CBSD',
  CBDD: 'CBSD',
  CB: 'CBSD',
  PNSDD: 'PNSD',
  PUBS: 'PNSD',
  PSDD: 'PSD',
  HCDD: 'HCD',
  FMDD: 'FMD',
  PRDD: 'PR',
  LGA: 'EB',
};

const KNOWN_ORG_UNIT_TOKENS = new Set<string>([
  'SCOPH',
  'SCORP',
  'SCOME',
  'SCORA',
  'SCOPE',
  'SCORE',
  'CBSD',
  'PSD',
  'PNSD',
  'RSD',
  'EB',
  ...Object.keys(ORG_UNIT_ALIASES),
]);

function extractEmbeddedOrgUnit(
  rawQuery: string,
  explicitUnit?: string,
): { cleanQuery: string; orgUnitId?: string } {
  const parts = rawQuery.split(/\s+/).filter(Boolean);
  let extractedUnit: string | undefined;
  const kept: string[] = [];

  if (parts.length >= 2) {
    for (const part of parts) {
      const upper = part.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      if (upper && KNOWN_ORG_UNIT_TOKENS.has(upper)) {
        if (!extractedUnit) {
          extractedUnit = ORG_UNIT_ALIASES[upper] ?? upper;
        }
        continue;
      }
      kept.push(part);
    }
  }

  const cleanQuery = kept.length > 0 ? kept.join(' ') : rawQuery;
  const normalizedExplicit = normalizeOrgUnitAlias(explicitUnit);
  return {
    cleanQuery,
    orgUnitId: normalizedExplicit ?? extractedUnit,
  };
}

const EXACT_TOKEN_SCORE = 1.0;
const PHONETIC_TOKEN_SCORE = 0.96;
const CONSONANT_TOKEN_SCORE = 0.91;
const FUZZY_CAP_SCORE = 0.92;
const FUZZY_THRESHOLD_LEN_4_PLUS = 0.84;
const FUZZY_THRESHOLD_LEN_3 = 0.90;
const SINGLE_TOKEN_AUTO_MIN_SIM = 0.95;
const DISTINCT_EXACT_TOP_SCORE = 0.98;
const DISTINCT_FUZZY_SECOND_MAX = 0.90;
const ORDER_TIE_BREAK_BONUS = 0.03;
const ORG_UNIT_TIE_BREAK_BONUS = 0.04;
const DEFAULT_LIMIT = 8;
const MAX_AMBIGUOUS_CANDIDATES = 5;

export function normalizeOrgUnitAlias(unit?: string): string | undefined {
  if (!unit) return undefined;
  const upper = unit.trim().toUpperCase();
  return ORG_UNIT_ALIASES[upper] ?? upper;
}

const DISTINCT_CANONICAL_NAMES = new Set(Object.keys(CANONICAL_TO_ARABIC_MAP));
const MAX_FUZZY_LEN_DIFF = 2;

/**
 * Precomputed token representation to avoid repeating normalization,
 * transliteration, and skeleton computation across every query x member pair.
 */
interface IndexedToken {
  readonly canonical: string;
  readonly noEl: string;
  readonly skel: string;
  readonly noElSkel: string;
  readonly cons: string;
  readonly isDistinctCanonical: boolean;
}

function indexToken(raw: string, tokenCache?: Map<string, IndexedToken>): IndexedToken {
  const cached = tokenCache?.get(raw);
  if (cached) return cached;
  const noEl = stripDefiniteArticle(raw);
  const skel = phoneticSkeleton(raw);
  const noElSkel = noEl === raw ? skel : phoneticSkeleton(noEl);
  const isDistinctCanonical = DISTINCT_CANONICAL_NAMES.has(raw);
  const indexed: IndexedToken = {
    canonical: raw,
    noEl,
    skel,
    noElSkel,
    cons: isDistinctCanonical ? '' : consonantSkeleton(noEl),
    isDistinctCanonical,
  };
  tokenCache?.set(raw, indexed);
  return indexed;
}

/**
 * Computes similarity between two indexed tokens in [0, 1].
 * Never fuzzy-matches very short (1–2 char) tokens or distinct canonical lexicon names
 * (e.g. "mohamed" vs "mahmoud", "amr" vs "omar") to prevent false positives.
 */
export function scoreIndexedTokenPair(q: IndexedToken, m: IndexedToken): number {
  if (q.canonical === m.canonical) return EXACT_TOKEN_SCORE;

  // Hard guard: two distinct known Egyptian canonical names must never collide via
  // phonetic, consonant, or fuzzy similarity (e.g., محمد/mohamed vs محمود/mahmoud).
  if (q.isDistinctCanonical && m.isDistinctCanonical) {
    return 0;
  }

  if (q.skel.length >= 2 && q.skel === m.skel) return PHONETIC_TOKEN_SCORE;
  if (q.noEl.length >= 3 && q.noEl === m.noEl) return PHONETIC_TOKEN_SCORE;
  if (q.noElSkel.length >= 3 && q.noElSkel === m.noElSkel) return PHONETIC_TOKEN_SCORE;

  // Cross-script Arabic <-> Latin consonant skeleton match (e.g. unknown Arabic name -> Latin)
  if (q.cons.length >= 4 && q.cons === m.cons) {
    return CONSONANT_TOKEN_SCORE;
  }

  const lenA = q.noElSkel.length;
  const lenB = m.noElSkel.length;
  const minLen = Math.min(lenA, lenB);
  if (minLen < 3 || Math.abs(lenA - lenB) > MAX_FUZZY_LEN_DIFF) return 0;

  // Fast reject when neither the first nor second character matches (transposition-safe)
  const a0 = q.noElSkel[0];
  const b0 = m.noElSkel[0];
  const a1 = q.noElSkel[1];
  const b1 = m.noElSkel[1];
  if (a0 !== b0 && a0 !== b1 && a1 !== b0) return 0;

  const rawSim = weightedTokenSimilarity(q.noElSkel, m.noElSkel);
  const threshold = minLen >= 4 ? FUZZY_THRESHOLD_LEN_4_PLUS : FUZZY_THRESHOLD_LEN_3;
  if (rawSim >= threshold) {
    return Math.min(FUZZY_CAP_SCORE, rawSim);
  }
  return 0;
}

export function scoreTokenPair(queryTok: string, memberTok: string): number {
  return scoreIndexedTokenPair(indexToken(queryTok), indexToken(memberTok));
}

interface TokenSetMatch {
  readonly matchedAll: boolean;
  readonly firstTokenMatched: boolean;
  readonly minSim: number;
  readonly avgSim: number;
  readonly orderAligned: boolean;
  readonly similarities: number[];
}

function matchQueryAgainstTokenSet(
  queryTokens: readonly IndexedToken[],
  memberTokens: readonly IndexedToken[],
): TokenSetMatch {
  const usedIndices = new Set<number>();
  const matchedPositions: number[] = [];
  const similarities: number[] = [];
  let matchedCount = 0;

  for (const qt of queryTokens) {
    let bestScore = 0;
    let bestIdx = -1;
    for (let j = 0; j < memberTokens.length; j += 1) {
      if (usedIndices.has(j)) continue;
      const sim = scoreIndexedTokenPair(qt, memberTokens[j]!);
      if (sim > bestScore) {
        bestScore = sim;
        bestIdx = j;
      }
    }
    if (bestIdx >= 0 && bestScore > 0) {
      usedIndices.add(bestIdx);
      matchedPositions.push(bestIdx);
      similarities.push(bestScore);
      matchedCount += 1;
    } else {
      similarities.push(0);
    }
  }

  const firstTokenMatched =
    memberTokens.length > 0 &&
    scoreIndexedTokenPair(queryTokens[0]!, memberTokens[0]!) >= FUZZY_THRESHOLD_LEN_4_PLUS;
  const orderAligned =
    matchedPositions.length >= 2 &&
    matchedPositions.every((pos, idx) => idx === 0 || pos >= matchedPositions[idx - 1]!);
  const avgSim = similarities.reduce((acc, v) => acc + v, 0) / Math.max(1, queryTokens.length);
  const minSim = similarities.length > 0 ? Math.min(...similarities) : 0;

  return {
    matchedAll: matchedCount === queryTokens.length && queryTokens.length > 0,
    firstTokenMatched,
    minSim,
    avgSim,
    orderAligned,
    similarities,
  };
}

export interface IndexedMember {
  readonly member: ScoringMemberView;
  readonly orgUnitUpper: string;
  readonly idLower: string;
  readonly emailLower: string;
  readonly primary: IndexedToken[];
  readonly parenAliases: IndexedToken[][];
  readonly storedAliases: IndexedToken[][];
}

export function buildMemberDirectoryIndex(
  members: readonly ScoringMemberView[],
  tokenCache: Map<string, IndexedToken> = new Map(),
): IndexedMember[] {
  const rawTokenCache = new Map<string, string[]>();
  const tokenizeCached = (text: string): IndexedToken[] => {
    let raw = rawTokenCache.get(text);
    if (!raw) {
      raw = tokenizeBilingualName(text);
      rawTokenCache.set(text, raw);
    }
    return raw.map((t) => indexToken(t, tokenCache));
  };

  const indexed: IndexedMember[] = [];
  for (const member of members) {
    if (!member.isActive) continue;
    const parenAliases: IndexedToken[][] = [];
    if (member.fullName.includes('(')) {
      for (const match of member.fullName.matchAll(/\(([^)]+)\)/g)) {
        if (match[1]) {
          const toks = tokenizeCached(match[1]);
          if (toks.length > 0) parenAliases.push(toks);
        }
      }
    }
    const baseName = member.fullName.includes('(')
      ? member.fullName.replace(/\([^)]*\)/g, ' ')
      : member.fullName;
    const primary = tokenizeCached(baseName);
    const seenKeys = new Set<string>([primary.map((t) => t.canonical).join(' ')]);
    const uniqueParenAliases: IndexedToken[][] = [];
    for (const toks of parenAliases) {
      const key = toks.map((t) => t.canonical).join(' ');
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      uniqueParenAliases.push(toks);
    }
    const storedAliases: IndexedToken[][] = [];
    for (const alias of member.searchAliases ?? []) {
      const toks = tokenizeCached(alias);
      if (toks.length === 0) continue;
      const key = toks.map((t) => t.canonical).join(' ');
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      storedAliases.push(toks);
    }
    indexed.push({
      member,
      orgUnitUpper: member.orgUnitId.toUpperCase(),
      idLower: member.id.toLowerCase(),
      emailLower: member.email.toLowerCase(),
      primary,
      parenAliases: uniqueParenAliases,
      storedAliases,
    });
  }
  return indexed;
}

function pickBetterMatch(
  current: { match: TokenSetMatch; viaAlias: boolean } | null,
  candidate: TokenSetMatch,
  viaAlias: boolean,
): { match: TokenSetMatch; viaAlias: boolean } {
  if (!current) return { match: candidate, viaAlias };
  if (candidate.matchedAll && !current.match.matchedAll) return { match: candidate, viaAlias };
  if (!candidate.matchedAll && current.match.matchedAll) return current;
  if (candidate.avgSim > current.match.avgSim + 1e-6) return { match: candidate, viaAlias };
  if (
    Math.abs(candidate.avgSim - current.match.avgSim) <= 1e-6 &&
    candidate.minSim > current.match.minSim
  ) {
    return { match: candidate, viaAlias };
  }
  return current;
}

function scoreIndexedMember(
  entry: IndexedMember,
  queryTokens: readonly IndexedToken[],
  normalizedUnit?: string,
): ScoredCandidate {
  const orgUnitMatched = Boolean(normalizedUnit && entry.orgUnitUpper === normalizedUnit);

  let best: { match: TokenSetMatch; viaAlias: boolean } | null = null;
  if (entry.primary.length > 0) {
    best = pickBetterMatch(best, matchQueryAgainstTokenSet(queryTokens, entry.primary), false);
  }
  for (const paren of entry.parenAliases) {
    best = pickBetterMatch(best, matchQueryAgainstTokenSet(queryTokens, paren), false);
  }
  for (const alias of entry.storedAliases) {
    best = pickBetterMatch(best, matchQueryAgainstTokenSet(queryTokens, alias), true);
  }

  if (!best) {
    return {
      member: entry.member,
      score: 0,
      minTokenSimilarity: 0,
      matchedAllTokens: false,
      matchedFirstToken: false,
      orgUnitMatched,
      matchedViaAlias: false,
      tokenSimilarities: [],
    };
  }

  const orderBonus = best.match.orderAligned ? ORDER_TIE_BREAK_BONUS : 0;
  const unitBonus = orgUnitMatched ? ORG_UNIT_TIE_BREAK_BONUS : 0;
  const totalScore = Math.min(1, best.match.avgSim + orderBonus + unitBonus);

  return {
    member: entry.member,
    score: totalScore,
    minTokenSimilarity: best.match.minSim,
    matchedAllTokens: best.match.matchedAll,
    matchedFirstToken: best.match.firstTokenMatched,
    orgUnitMatched,
    matchedViaAlias: best.viaAlias,
    tokenSimilarities: best.match.similarities,
  };
}

export function scoreMemberAgainstQuery(
  member: ScoringMemberView,
  queryTokens: readonly string[],
  normalizedUnit?: string,
): ScoredCandidate {
  const [entry] = buildMemberDirectoryIndex([member]);
  if (!entry) {
    return {
      member,
      score: 0,
      minTokenSimilarity: 0,
      matchedAllTokens: false,
      matchedFirstToken: false,
      orgUnitMatched: false,
      matchedViaAlias: false,
      tokenSimilarities: [],
    };
  }
  return scoreIndexedMember(
    entry,
    queryTokens.map((t) => indexToken(t)),
    normalizedUnit,
  );
}

function classifySingleFullMatch(candidate: ScoredCandidate): MatchSource {
  if (candidate.matchedViaAlias) return 'alias';
  return candidate.minTokenSimilarity >= PHONETIC_TOKEN_SCORE ? 'deterministic' : 'fuzzy';
}

function sortByScoreDesc(a: ScoredCandidate, b: ScoredCandidate): number {
  if (Math.abs(b.score - a.score) > 1e-6) return b.score - a.score;
  if (b.minTokenSimilarity !== a.minTokenSimilarity) return b.minTokenSimilarity - a.minTokenSimilarity;
  return Number(b.orgUnitMatched) - Number(a.orgUnitMatched);
}

/**
 * Layer 1 + 2 precision-first deterministic bilingual member matcher.
 * Never auto-resolves partial single-token overlaps or ambiguous candidates.
 */
export class DeterministicMemberMatcher {
  resolve(
    members: readonly ScoringMemberView[],
    input: MemberResolutionQuery,
    limit = DEFAULT_LIMIT,
  ): MemberResolutionItem {
    const tokenCache = new Map<string, IndexedToken>();
    return this.resolveWithIndex(buildMemberDirectoryIndex(members, tokenCache), input, limit, tokenCache);
  }

  resolveBatch(
    members: readonly ScoringMemberView[],
    queries: readonly MemberResolutionQuery[],
    limit = DEFAULT_LIMIT,
  ): MemberResolutionItem[] {
    const tokenCache = new Map<string, IndexedToken>();
    const index = buildMemberDirectoryIndex(members, tokenCache);
    return queries.map((q) => this.resolveWithIndex(index, q, limit, tokenCache));
  }

  resolveWithIndex(
    index: readonly IndexedMember[],
    input: MemberResolutionQuery,
    limit = DEFAULT_LIMIT,
    tokenCache?: Map<string, IndexedToken>,
  ): MemberResolutionItem {
    const trimmed = input.query.trim();
    const { cleanQuery, orgUnitId: normalizedUnit } = extractEmbeddedOrgUnit(
      trimmed,
      input.orgUnitId,
    );
    const effectiveUnit = normalizedUnit ?? null;

    if (!trimmed) {
      return {
        query: trimmed,
        orgUnitId: effectiveUnit,
        status: 'not_found',
        confidence: 'low',
        matchSource: 'none',
        matches: [],
      };
    }

    const lowerQuery = cleanQuery.toLowerCase();

    // Stage 0: Exact ID or email match
    const directHits = index.filter(
      (entry) => entry.idLower === lowerQuery || entry.emailLower === lowerQuery,
    );
    if (directHits.length === 1) {
      return {
        query: trimmed,
        orgUnitId: effectiveUnit,
        status: 'matched',
        confidence: 'high',
        matchSource: 'exact_id',
        matches: [directHits[0]!.member],
      };
    }
    if (directHits.length > 1) {
      return {
        query: trimmed,
        orgUnitId: effectiveUnit,
        status: 'ambiguous',
        confidence: 'medium',
        matchSource: 'exact_id',
        matches: directHits.slice(0, limit).map((e) => e.member),
      };
    }

    // Stage 1: Tokenize and score pre-indexed active members
    const queryTokens = tokenizeBilingualName(cleanQuery).map((t) => indexToken(t, tokenCache));
    if (queryTokens.length === 0) {
      return {
        query: trimmed,
        orgUnitId: effectiveUnit,
        status: 'not_found',
        confidence: 'low',
        matchSource: 'none',
        matches: [],
      };
    }

    const scored = index.map((entry) =>
      scoreIndexedMember(entry, queryTokens, normalizedUnit),
    );
    const fullMatches = scored.filter((c) => c.matchedAllTokens).sort(sortByScoreDesc);

    if (fullMatches.length > 0) {
      return this.resolveFullMatches(
        trimmed,
        effectiveUnit,
        queryTokens.length,
        fullMatches,
        normalizedUnit,
        limit,
      );
    }

    // Partial match guard: never auto-resolve when surnames/remaining tokens disagree
    if (queryTokens.length >= 2) {
      const partialMatches = scored.filter((c) => c.matchedFirstToken).sort(sortByScoreDesc);
      if (partialMatches.length > 0) {
        const narrowed = normalizedUnit
          ? partialMatches.filter((c) => c.orgUnitMatched)
          : partialMatches;
        const candidates = narrowed.length > 0 ? narrowed : partialMatches;
        return {
          query: trimmed,
          orgUnitId: effectiveUnit,
          status: 'ambiguous',
          confidence: 'low',
          matchSource: 'deterministic',
          matches: candidates.slice(0, Math.min(limit, MAX_AMBIGUOUS_CANDIDATES)).map((c) => c.member),
        };
      }
    }

    return {
      query: trimmed,
      orgUnitId: effectiveUnit,
      status: 'not_found',
      confidence: 'low',
      matchSource: 'none',
      matches: [],
    };
  }

  private resolveFullMatches(
    query: string,
    effectiveUnit: string | null,
    queryTokenCount: number,
    fullMatches: readonly ScoredCandidate[],
    normalizedUnit: string | undefined,
    limit: number,
  ): MemberResolutionItem {
    const unitHits = normalizedUnit ? fullMatches.filter((c) => c.orgUnitMatched) : [];
    const pool = unitHits.length > 0 ? unitHits : fullMatches;

    if (pool.length === 1) {
      const winner = pool[0]!;
      // Single-token queries must never auto-match purely on fuzzy similarity
      if (queryTokenCount === 1 && winner.minTokenSimilarity < SINGLE_TOKEN_AUTO_MIN_SIM) {
        return {
          query,
          orgUnitId: effectiveUnit,
          status: 'ambiguous',
          confidence: 'low',
          matchSource: 'fuzzy',
          matches: [winner.member],
        };
      }
      return {
        query,
        orgUnitId: effectiveUnit,
        status: 'matched',
        confidence: 'high',
        matchSource: classifySingleFullMatch(winner),
        matches: [winner.member],
      };
    }

    // Multiple full matches: auto-resolve ONLY if #1 is exact and #2 is strictly fuzzy
    const top1 = pool[0]!;
    const top2 = pool[1]!;
    if (
      queryTokenCount >= 2 &&
      top1.minTokenSimilarity >= DISTINCT_EXACT_TOP_SCORE &&
      top2.minTokenSimilarity < DISTINCT_FUZZY_SECOND_MAX
    ) {
      return {
        query,
        orgUnitId: effectiveUnit,
        status: 'matched',
        confidence: 'high',
        matchSource: classifySingleFullMatch(top1),
        matches: [top1.member],
      };
    }

    return {
      query,
      orgUnitId: effectiveUnit,
      status: 'ambiguous',
      confidence: 'medium',
      matchSource: 'deterministic',
      matches: pool.slice(0, limit).map((c) => c.member),
    };
  }
}

export const defaultDeterministicMatcher = new DeterministicMemberMatcher();
