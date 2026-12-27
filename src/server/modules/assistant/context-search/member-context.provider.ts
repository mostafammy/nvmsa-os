import { isScoreAuthoritySeat } from '@shared/constants';
import { normalizeArabic, tokenizeBilingualName } from '@shared/domain/scoring';
import type {
  AssistantContextMatchField,
  AssistantContextSearchHit,
  ScoringMemberView,
  SeatSessionUser,
} from '@shared/types';
import type {
  IMemberRegistryRepository,
  IScoringReadRepository,
} from '../../scoring/repositories/scoring.repository.types';
import { projectMember } from '../../scoring/scoring.projectors';
import {
  buildMemberDirectoryIndex,
  defaultDeterministicMatcher,
  scoreMemberAgainstQuery,
} from '../tools/member-resolution';
import type { ContextSearchProvider } from './context-search.port';

const MAX_DIRECTORY_FETCH = 500;

export function canViewMemberEmails(actor: SeatSessionUser): boolean {
  return Boolean(
    actor.capabilities.canSubmitScoringBatch ||
      actor.capabilities.canManageScoringRegistry ||
      (isScoreAuthoritySeat(actor) && actor.capabilities.canApproveScores),
  );
}

interface ScoredMemberMatch {
  score: number;
  matchedField: AssistantContextMatchField;
}

function updateBest(
  current: ScoredMemberMatch | null,
  score: number,
  matchedField: AssistantContextMatchField,
): ScoredMemberMatch {
  if (!current || score > current.score) {
    return { score, matchedField };
  }
  return current;
}

function scoreDirectMemberFields(
  member: ScoringMemberView,
  lowerQuery: string,
  normalizedQuery: string,
  includeEmail: boolean,
): ScoredMemberMatch | null {
  let best: ScoredMemberMatch | null = null;

  const idLower = member.id.toLowerCase();
  if (idLower === lowerQuery) {
    best = updateBest(best, 1.0, 'id');
  } else if (idLower.startsWith(lowerQuery)) {
    best = updateBest(best, 0.97, 'id');
  } else if (idLower.includes(lowerQuery)) {
    best = updateBest(best, 0.88, 'id');
  }

  if (includeEmail) {
    const emailLower = member.email.toLowerCase();
    if (emailLower === lowerQuery) {
      best = updateBest(best, 0.99, 'email');
    } else if (emailLower.startsWith(lowerQuery)) {
      best = updateBest(best, 0.94, 'email');
    } else if (emailLower.includes(lowerQuery)) {
      best = updateBest(best, 0.86, 'email');
    }
  }

  // Future phone field scorer plugs in here (capability-gated like email).

  if (normalizedQuery) {
    const normName = normalizeArabic(member.fullName);
    if (normName === normalizedQuery) {
      best = updateBest(best, 0.98, 'name');
    } else if (normName.startsWith(normalizedQuery)) {
      best = updateBest(best, 0.95, 'name');
    } else if (normName.includes(normalizedQuery)) {
      best = updateBest(best, 0.85, 'name');
    }

    for (const alias of member.searchAliases ?? []) {
      const normAlias = normalizeArabic(alias);
      if (normAlias === normalizedQuery) {
        best = updateBest(best, 0.94, 'alias');
      } else if (normAlias.startsWith(normalizedQuery)) {
        best = updateBest(best, 0.92, 'alias');
      } else if (normAlias.includes(normalizedQuery)) {
        best = updateBest(best, 0.82, 'alias');
      }
    }
  }

  return best;
}

interface MemberStandingPreview {
  readonly rank: number;
  readonly pointsX100: number;
}

function toMemberContextHit(
  member: ScoringMemberView,
  score: number,
  matchedField: AssistantContextMatchField,
  includeEmail: boolean,
  standing?: MemberStandingPreview,
): AssistantContextSearchHit {
  return {
    item: {
      kind: 'member',
      id: member.id,
      label: member.fullName,
      subtitle: includeEmail
        ? `${member.id} · ${member.email}`
        : `${member.id} · ${member.membershipStatus}`,
      badge: member.orgUnitId,
      meta: {
        orgUnitId: member.orgUnitId,
        membershipStatus: member.membershipStatus,
        ...(standing ? { rank: standing.rank, pointsX100: standing.pointsX100 } : {}),
      },
    },
    score: Math.min(1, Math.max(0, score)),
    matchedField,
  };
}

export class MemberContextSearchProvider implements ContextSearchProvider {
  readonly kind = 'member' as const;

  constructor(
    private readonly registryRepo: IMemberRegistryRepository,
    private readonly readRepo?: Pick<IScoringReadRepository, 'getLcPolicy' | 'listLeaderboard'>,
  ) {}

  private async loadStandings(
    actor: SeatSessionUser,
  ): Promise<ReadonlyMap<string, MemberStandingPreview>> {
    const standings = new Map<string, MemberStandingPreview>();
    if (!this.readRepo) return standings;

    try {
      const lcPolicy = await this.readRepo.getLcPolicy();
      const leaderboard = await this.readRepo.listLeaderboard({
        period: lcPolicy.activeScoringPeriod,
        aggregationMode: lcPolicy.scoringAggregationMode,
        limit: MAX_DIRECTORY_FETCH,
        offset: 0,
      });
      const canSeePrivateTotals = Boolean(
        isScoreAuthoritySeat(actor) && actor.capabilities.canApproveScores,
      );

      leaderboard.rows.forEach((row, index) => {
        const activePointsX100 =
          lcPolicy.scoringAggregationMode === 'WEIGHTED_PILLAR'
            ? row.summary.weightedTotalX100
            : row.summary.rawTotalX100;
        standings.set(row.member.id, {
          rank: index + 1,
          pointsX100: canSeePrivateTotals ? activePointsX100 : row.summary.publicTotalX100,
        });
      });
    } catch {
      // Standing preview is best-effort enrichment; search still works if summary fetch fails.
    }
    return standings;
  }

  canSearch(actor: SeatSessionUser): boolean {
    return Boolean(actor);
  }

  async search(
    query: string,
    actor: SeatSessionUser,
    limit: number,
  ): Promise<AssistantContextSearchHit[]> {
    const result = await this.searchWithTotal(query, actor, limit);
    return result.hits;
  }

  async searchWithTotal(
    query: string,
    actor: SeatSessionUser,
    limit: number,
  ): Promise<{ hits: AssistantContextSearchHit[]; total: number }> {
    if (limit <= 0) return { hits: [], total: 0 };

    const includeEmail = canViewMemberEmails(actor);
    const trimmed = query.trim();

    if (!includeEmail && trimmed.includes('@')) {
      return { hits: [], total: 0 };
    }

    const [rows, standings] = await Promise.all([
      this.registryRepo.listMembers({
        includeInactive: false,
        limit: MAX_DIRECTORY_FETCH,
      }),
      this.loadStandings(actor),
    ]);
    const activeMembers = rows
      .filter((row) => row.isActive)
      .map(projectMember)
      .sort((a, b) => a.fullName.localeCompare(b.fullName));

    if (!trimmed) {
      return {
        total: activeMembers.length,
        hits: activeMembers
          .slice(0, limit)
          .map((member) =>
            toMemberContextHit(member, 1.0, 'name', includeEmail, standings.get(member.id)),
          ),
      };
    }

    const lowerQuery = trimmed.toLowerCase();
    const normalizedQuery = normalizeArabic(trimmed).trim();

    // Redact email before indexing/matching for unauthorized callers (defense in depth
    // against Stage 0 exact-email matching inside defaultDeterministicMatcher).
    const matchableMembers: ScoringMemberView[] = includeEmail
      ? activeMembers
      : activeMembers.map((member) => ({ ...member, email: '' }));

    const bestByMemberId = new Map<
      string,
      { member: ScoringMemberView; match: ScoredMemberMatch }
    >();

    for (const member of matchableMembers) {
      const direct = scoreDirectMemberFields(
        member,
        lowerQuery,
        normalizedQuery,
        includeEmail,
      );
      if (direct) {
        bestByMemberId.set(member.id, { member, match: direct });
      }
    }

    const queryTokens = tokenizeBilingualName(trimmed);
    if (queryTokens.length > 0) {
      const index = buildMemberDirectoryIndex(matchableMembers);
      const fallback = defaultDeterministicMatcher.resolveWithIndex(
        index,
        { query: trimmed },
        MAX_DIRECTORY_FETCH,
      );
      for (const candidate of fallback.matches) {
        const scored = scoreMemberAgainstQuery(candidate, queryTokens);
        const matchField: AssistantContextMatchField = scored.matchedViaAlias
          ? 'alias'
          : 'name';
        const fallbackScore = scored.score > 0 ? Math.min(0.95, scored.score) : 0.7;
        const existing = bestByMemberId.get(candidate.id);
        if (!existing || fallbackScore > existing.match.score) {
          bestByMemberId.set(candidate.id, {
            member: candidate,
            match: { score: fallbackScore, matchedField: matchField },
          });
        }
      }
    }

    const sorted = [...bestByMemberId.values()].sort((a, b) => {
      if (Math.abs(b.match.score - a.match.score) > 1e-6) {
        return b.match.score - a.match.score;
      }
      return a.member.fullName.localeCompare(b.member.fullName);
    });

    return {
      total: sorted.length,
      hits: sorted
        .slice(0, limit)
        .map(({ member, match }) =>
          toMemberContextHit(
            member,
            match.score,
            match.matchedField,
            includeEmail,
            standings.get(member.id),
          ),
        ),
    };
  }
}
