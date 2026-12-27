import { CANONICAL_ORG_UNITS, type CanonicalUnitMetadata } from '@shared/constants';
import type {
  AssistantContextMatchField,
  AssistantContextSearchHit,
  SeatSessionUser,
} from '@shared/types';
import { ORG_UNIT_ALIASES } from '../tools/member-resolution';
import type { ContextSearchProvider } from './context-search.port';

const UNIT_BRANCH_LABELS: Readonly<Record<CanonicalUnitMetadata['kind'], string>> = {
  COMMITTEE: 'STANDING_COMMITTEE',
  DIVISION: 'SUPPORT_DIVISION',
  BOARD: 'EXECUTIVE_BOARD',
};

const ALIASES_BY_UNIT_CODE: ReadonlyMap<string, readonly string[]> = (() => {
  const map = new Map<string, string[]>();
  for (const [alias, targetCode] of Object.entries(ORG_UNIT_ALIASES)) {
    const existing = map.get(targetCode) ?? [];
    existing.push(alias);
    map.set(targetCode, existing);
  }
  return map;
})();

interface ScoredUnitMatch {
  score: number;
  matchedField: AssistantContextMatchField;
}

function updateBest(
  current: ScoredUnitMatch | null,
  score: number,
  matchedField: AssistantContextMatchField,
): ScoredUnitMatch {
  if (!current || score > current.score) {
    return { score, matchedField };
  }
  return current;
}

function scoreUnit(unit: CanonicalUnitMetadata, lowerQuery: string): ScoredUnitMatch | null {
  let best: ScoredUnitMatch | null = null;

  const codeLower = unit.code.toLowerCase();
  if (codeLower === lowerQuery) {
    best = updateBest(best, 1.0, 'unit');
  } else if (codeLower.startsWith(lowerQuery)) {
    best = updateBest(best, 0.95, 'unit');
  } else if (codeLower.includes(lowerQuery)) {
    best = updateBest(best, 0.85, 'unit');
  }

  for (const alias of ALIASES_BY_UNIT_CODE.get(unit.code) ?? []) {
    const aliasLower = alias.toLowerCase();
    if (aliasLower === lowerQuery) {
      best = updateBest(best, 0.98, 'alias');
    } else if (aliasLower.startsWith(lowerQuery)) {
      best = updateBest(best, 0.92, 'alias');
    } else if (aliasLower.includes(lowerQuery)) {
      best = updateBest(best, 0.82, 'alias');
    }
  }

  const nameLower = unit.name.toLowerCase();
  if (nameLower === lowerQuery) {
    best = updateBest(best, 0.94, 'name');
  } else if (nameLower.startsWith(lowerQuery)) {
    best = updateBest(best, 0.9, 'name');
  } else if (nameLower.includes(lowerQuery)) {
    best = updateBest(best, 0.84, 'name');
  }

  const branchLower = UNIT_BRANCH_LABELS[unit.kind].toLowerCase();
  const kindLower = unit.kind.toLowerCase();
  if (branchLower === lowerQuery || kindLower === lowerQuery) {
    best = updateBest(best, 0.8, 'unit');
  } else if (branchLower.includes(lowerQuery) || kindLower.includes(lowerQuery)) {
    best = updateBest(best, 0.72, 'unit');
  }

  return best;
}

function toUnitContextHit(
  unit: CanonicalUnitMetadata,
  score: number,
  matchedField: AssistantContextMatchField,
): AssistantContextSearchHit {
  return {
    item: {
      kind: 'unit',
      id: unit.code,
      label: unit.code,
      subtitle: unit.name,
      badge: unit.code,
      meta: {
        orgUnitId: unit.code,
      },
    },
    score: Math.min(1, Math.max(0, score)),
    matchedField,
  };
}

export class OrgUnitContextSearchProvider implements ContextSearchProvider {
  readonly kind = 'unit' as const;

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
    _actor: SeatSessionUser,
    limit: number,
  ): Promise<{ hits: AssistantContextSearchHit[]; total: number }> {
    if (limit <= 0) return { hits: [], total: 0 };

    const trimmed = query.trim();
    if (!trimmed) {
      return {
        total: CANONICAL_ORG_UNITS.length,
        hits: CANONICAL_ORG_UNITS.slice(0, limit).map((unit) =>
          toUnitContextHit(unit, 1.0, 'unit'),
        ),
      };
    }

    const lowerQuery = trimmed.toLowerCase();
    const hits: { unit: CanonicalUnitMetadata; match: ScoredUnitMatch }[] = [];

    for (const unit of CANONICAL_ORG_UNITS) {
      const match = scoreUnit(unit, lowerQuery);
      if (match) {
        hits.push({ unit, match });
      }
    }

    const sorted = hits.sort((a, b) => {
      if (Math.abs(b.match.score - a.match.score) > 1e-6) {
        return b.match.score - a.match.score;
      }
      return a.unit.code.localeCompare(b.unit.code);
    });

    return {
      total: sorted.length,
      hits: sorted
        .slice(0, limit)
        .map(({ unit, match }) => toUnitContextHit(unit, match.score, match.matchedField)),
    };
  }
}
