import {
  tokenizeBilingualName,
  weightedTokenSimilarity,
  phoneticSkeleton,
} from '@shared/domain/scoring';
import type { ScoringMemberView } from '@shared/types';
import type {
  AiCandidateProfile,
  AiMemberResolutionDecision,
} from './ai-fallback.port';
import { scoreTokenPair } from './deterministic-matcher';
import type { MemberResolutionItem } from './types';

export const MIN_AI_AUTO_MATCH_SCORE = 0.88;
export const MIN_AI_SUGGESTION_SCORE = 0.60;
const FIRST_TOKEN_CONFLICT_THRESHOLD = 0.84;
const SURNAME_MIN_PLAUSIBLE_SIM = 0.62;

export interface ConfidenceGateContext {
  readonly query: string;
  readonly orgUnitId: string | null;
  readonly candidates: readonly AiCandidateProfile[];
  readonly directoryById: ReadonlyMap<string, ScoringMemberView>;
  readonly baselineResult: MemberResolutionItem;
}

function getAllMemberTokens(member: ScoringMemberView): string[] {
  const parts = [member.fullName, ...(member.searchAliases ?? [])];
  const tokens: string[] = [];
  for (const part of parts) {
    const cleaned = part.replace(/[()]/g, ' ');
    tokens.push(...tokenizeBilingualName(cleaned));
  }
  return tokens;
}

function maxLooseSimilarityAgainstMember(queryTok: string, memberTokens: readonly string[]): number {
  const qSkel = phoneticSkeleton(queryTok);
  let best = 0;
  for (const mt of memberTokens) {
    const tokenScore = scoreTokenPair(queryTok, mt);
    if (tokenScore > 0) {
      best = Math.max(best, tokenScore);
      continue;
    }
    if (Math.abs(qSkel.length - phoneticSkeleton(mt).length) <= 2) {
      best = Math.max(best, weightedTokenSimilarity(qSkel, phoneticSkeleton(mt)));
    }
  }
  return best;
}

function hasConflictingSurname(query: string, candidate: ScoringMemberView): boolean {
  const qTokens = tokenizeBilingualName(query);
  if (qTokens.length < 2) return false;

  const memberTokens = getAllMemberTokens(candidate);
  if (memberTokens.length === 0) return false;

  const firstMatched =
    memberTokens.some((mt) => scoreTokenPair(qTokens[0]!, mt) >= FIRST_TOKEN_CONFLICT_THRESHOLD);
  if (!firstMatched) return false;

  const remaining = qTokens.slice(1);
  return remaining.every(
    (rt) => maxLooseSimilarityAgainstMember(rt, memberTokens) < SURNAME_MIN_PLAUSIBLE_SIM,
  );
}

function hasSingleTokenAmbiguity(
  query: string,
  orgUnitId: string | null,
  candidates: readonly AiCandidateProfile[],
  directoryById: ReadonlyMap<string, ScoringMemberView>,
): boolean {
  const qTokens = tokenizeBilingualName(query);
  if (qTokens.length !== 1) return false;

  const qt = qTokens[0]!;
  const matching = candidates
    .map((c) => directoryById.get(c.id))
    .filter((m): m is ScoringMemberView => Boolean(m))
    .filter((m) =>
      getAllMemberTokens(m).some((mt) => scoreTokenPair(qt, mt) >= FIRST_TOKEN_CONFLICT_THRESHOLD),
    );

  if (matching.length <= 1) return false;
  if (orgUnitId) {
    const unitHits = matching.filter((m) => m.orgUnitId.toUpperCase() === orgUnitId.toUpperCase());
    if (unitHits.length === 1) return false;
  }
  return true;
}

/**
 * Explicit safety gate verifying every Layer 3 AI decision before trusting it:
 * 1. Anti-hallucination ID allowlist
 * 2. High-confidence & score threshold
 * 3. Single-token ambiguity guard
 * 4. Conflicting-surname guard (never auto-matches "Basmala Husein" -> "Basmala Tarek Adel")
 */
export class MemberResolutionConfidenceGate {
  constructor(
    private readonly minAutoScore = MIN_AI_AUTO_MATCH_SCORE,
    private readonly minSuggestScore = MIN_AI_SUGGESTION_SCORE,
  ) {}

  evaluate(
    decision: AiMemberResolutionDecision | undefined,
    ctx: ConfidenceGateContext,
  ): MemberResolutionItem {
    if (!decision || !decision.memberId) {
      return ctx.baselineResult;
    }

    const allowedIds = new Set(ctx.candidates.map((c) => c.id));
    if (!allowedIds.has(decision.memberId)) {
      return ctx.baselineResult;
    }

    const primaryMember = ctx.directoryById.get(decision.memberId);
    if (!primaryMember || !primaryMember.isActive) {
      return ctx.baselineResult;
    }

    const validAlternateMembers = (decision.alternateIds ?? [])
      .filter((id) => id !== decision.memberId && allowedIds.has(id))
      .map((id) => ctx.directoryById.get(id))
      .filter((m): m is ScoringMemberView => Boolean(m && m.isActive));

    const canAutoPromote =
      decision.confidence === 'high' &&
      decision.score >= this.minAutoScore &&
      !hasSingleTokenAmbiguity(ctx.query, ctx.orgUnitId, ctx.candidates, ctx.directoryById) &&
      !hasConflictingSurname(ctx.query, primaryMember);

    if (canAutoPromote) {
      return {
        query: ctx.query,
        orgUnitId: ctx.orgUnitId,
        status: 'matched',
        confidence: 'high',
        matchSource: 'ai_fallback',
        matches: [primaryMember],
        rationale: decision.rationale,
      };
    }

    if (decision.confidence === 'high' || decision.confidence === 'medium' || decision.score >= this.minSuggestScore) {
      const merged: ScoringMemberView[] = [primaryMember, ...validAlternateMembers];
      for (const existing of ctx.baselineResult.matches) {
        if (!merged.some((m) => m.id === existing.id)) merged.push(existing);
      }
      return {
        query: ctx.query,
        orgUnitId: ctx.orgUnitId,
        status: 'ambiguous',
        confidence: 'medium',
        matchSource: 'ai_suggested',
        matches: merged.slice(0, 5),
        rationale: decision.rationale,
      };
    }

    return ctx.baselineResult;
  }
}
