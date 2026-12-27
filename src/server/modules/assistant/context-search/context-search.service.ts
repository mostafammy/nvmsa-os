import type {
  AssistantContextKind,
  AssistantContextSearchHit,
  AssistantContextSearchQuery,
  AssistantContextSearchResponse,
  SeatSessionUser,
} from '@shared/types';
import type {
  IMemberRegistryRepository,
  IScoringReadRepository,
  IScoringRuleRepository,
} from '../../scoring/repositories/scoring.repository.types';
import type { ContextSearchProvider } from './context-search.port';
import { MemberContextSearchProvider } from './member-context.provider';
import { ScoringRuleContextSearchProvider } from './rule-context.provider';
import { OrgUnitContextSearchProvider } from './unit-context.provider';

function compareHits(a: AssistantContextSearchHit, b: AssistantContextSearchHit): number {
  if (Math.abs(b.score - a.score) > 1e-6) {
    return b.score - a.score;
  }
  return a.item.label.localeCompare(b.item.label);
}

/**
 * Balances search results across matching context kinds by reserving a fair floor
 * per active kind before backfilling remaining slots by highest descending score.
 */
export function mergeBalancedHits(
  hitsByKind: Partial<Record<AssistantContextKind, readonly AssistantContextSearchHit[]>>,
  limit: number,
): AssistantContextSearchHit[] {
  if (limit <= 0) return [];
  const queues = (Object.values(hitsByKind) as (readonly AssistantContextSearchHit[] | undefined)[])
    .filter((hits): hits is readonly AssistantContextSearchHit[] => Boolean(hits && hits.length > 0))
    .map((hits) => ({ hits: [...hits].sort(compareHits), cursor: 0 }));
  if (queues.length === 0) return [];

  const reservePerKind = Math.max(2, Math.floor(limit / queues.length));
  const selected: AssistantContextSearchHit[] = [];

  for (let round = 0; round < reservePerKind && selected.length < limit; round++) {
    for (const queue of queues) {
      if (selected.length >= limit) break;
      const hit = queue.hits[queue.cursor];
      if (hit) {
        selected.push(hit);
        queue.cursor += 1;
      }
    }
  }

  if (selected.length < limit) {
    const remaining = queues.flatMap((q) => q.hits.slice(q.cursor)).sort(compareHits);
    selected.push(...remaining.slice(0, limit - selected.length));
  }

  return selected.sort(compareHits);
}

/**
 * Open/Closed facade orchestrating authorized context search providers in parallel
 * with fault-tolerant fan-out and balanced multi-kind ranking.
 */
export class ContextSearchService {
  constructor(private readonly providers: readonly ContextSearchProvider[]) {}

  async search(
    query: Omit<AssistantContextSearchQuery, 'offset'> & { offset?: number },
    actor: SeatSessionUser,
  ): Promise<AssistantContextSearchResponse> {
    const normalizedQuery = query.q.trim();
    const limit = Math.max(0, query.limit);
    const offset = Math.max(0, query.offset ?? 0);
    const countsByKind: Record<AssistantContextKind, number> = {
      member: 0,
      rule: 0,
      unit: 0,
    };

    if (limit === 0) {
      return { query: normalizedQuery, items: [], countsByKind, hasMore: false };
    }

    const requestedKinds = query.kinds ? new Set(query.kinds) : null;
    const activeProviders = this.providers.filter(
      (provider) =>
        (!requestedKinds || requestedKinds.has(provider.kind)) &&
        provider.canSearch(actor),
    );

    if (activeProviders.length === 0) {
      return { query: normalizedQuery, items: [], countsByKind, hasMore: false };
    }

    const windowLimit = offset + limit;
    const settled = await Promise.allSettled(
      activeProviders.map(async (provider) => {
        const result = provider.searchWithTotal
          ? await provider.searchWithTotal(normalizedQuery, actor, windowLimit)
          : await provider
              .search(normalizedQuery, actor, windowLimit)
              .then((hits) => ({ hits, total: hits.length }));
        return { kind: provider.kind, ...result };
      }),
    );

    const hitsByKind: Partial<Record<AssistantContextKind, AssistantContextSearchHit[]>> = {};
    for (const result of settled) {
      if (result.status !== 'fulfilled') continue;
      const { kind, hits, total } = result.value;
      const bucket = hitsByKind[kind] ?? [];
      bucket.push(...hits);
      hitsByKind[kind] = bucket;
      countsByKind[kind] += total;
    }

    const merged = mergeBalancedHits(hitsByKind, windowLimit);
    const items = merged.slice(offset, windowLimit);
    const totalAvailable =
      countsByKind.member + countsByKind.rule + countsByKind.unit;
    const hasMore = offset + items.length < totalAvailable;

    return {
      query: normalizedQuery,
      items,
      countsByKind,
      hasMore,
    };
  }
}

export function createDefaultContextSearchService(deps: {
  registryRepo: IMemberRegistryRepository;
  ruleRepo: IScoringRuleRepository;
  readRepo?: Pick<IScoringReadRepository, 'getLcPolicy' | 'listLeaderboard'>;
}): ContextSearchService {
  return new ContextSearchService([
    new MemberContextSearchProvider(deps.registryRepo, deps.readRepo),
    new ScoringRuleContextSearchProvider(deps.ruleRepo),
    new OrgUnitContextSearchProvider(),
  ]);
}
