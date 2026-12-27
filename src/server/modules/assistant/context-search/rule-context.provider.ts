import { calculateLedgerPoints, formatPoints } from '@shared/domain/scoring';
import type {
  AssistantContextMatchField,
  AssistantContextSearchHit,
  SeatSessionUser,
} from '@shared/types';
import type { IScoringRuleRepository } from '../../scoring/repositories/scoring.repository.types';
import type { ScoringRuleRow } from '../../scoring/scoring.table';
import type { ContextSearchProvider } from './context-search.port';

interface ScoredRuleMatch {
  score: number;
  matchedField: AssistantContextMatchField;
}

function matchTextField(
  raw: string,
  lowerQuery: string,
  exactScore: number,
  prefixScore: number,
  substringScore: number,
  matchedField: AssistantContextMatchField,
): ScoredRuleMatch | null {
  const value = raw.toLowerCase();
  if (value === lowerQuery) return { score: exactScore, matchedField };
  if (value.startsWith(lowerQuery)) return { score: prefixScore, matchedField };
  if (value.includes(lowerQuery)) return { score: substringScore, matchedField };
  return null;
}

function scoreRule(rule: ScoringRuleRow, lowerQuery: string): ScoredRuleMatch | null {
  const checks = [
    matchTextField(rule.ruleCode, lowerQuery, 1.0, 0.95, 0.88, 'code'),
    matchTextField(rule.roleName, lowerQuery, 0.96, 0.92, 0.84, 'name'),
    matchTextField(rule.category, lowerQuery, 0.9, 0.86, 0.78, 'category'),
    matchTextField(rule.pillar, lowerQuery, 0.85, 0.8, 0.74, 'pillar'),
    matchTextField(rule.level, lowerQuery, 0.8, 0.75, 0.7, 'category'),
  ];

  let best: ScoredRuleMatch | null = null;
  for (const check of checks) {
    if (check && (!best || check.score > best.score)) {
      best = check;
    }
  }
  return best;
}

function toRuleContextHit(
  rule: ScoringRuleRow,
  score: number,
  matchedField: AssistantContextMatchField,
): AssistantContextSearchHit {
  const pointsX100 = Number(calculateLedgerPoints(rule, 'NONE'));
  return {
    item: {
      kind: 'rule',
      id: rule.id,
      label: rule.roleName,
      subtitle: `${rule.pillar} · ${rule.level} · ${rule.ruleCode}`,
      badge: formatPoints(pointsX100),
      meta: {
        ruleCode: rule.ruleCode,
        pillar: rule.pillar,
        pointsX100,
      },
    },
    score: Math.min(1, Math.max(0, score)),
    matchedField,
  };
}

export class ScoringRuleContextSearchProvider implements ContextSearchProvider {
  readonly kind = 'rule' as const;

  constructor(private readonly ruleRepo: IScoringRuleRepository) {}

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

    const activeRules = (await this.ruleRepo.listActiveRules())
      .filter((rule) => rule.isActive)
      .sort((a, b) => a.ruleCode.localeCompare(b.ruleCode));

    const trimmed = query.trim();
    if (!trimmed) {
      return {
        total: activeRules.length,
        hits: activeRules
          .slice(0, limit)
          .map((rule) => toRuleContextHit(rule, 1.0, 'code')),
      };
    }

    const lowerQuery = trimmed.toLowerCase();
    const hits: { rule: ScoringRuleRow; match: ScoredRuleMatch }[] = [];

    for (const rule of activeRules) {
      const match = scoreRule(rule, lowerQuery);
      if (match) {
        hits.push({ rule, match });
      }
    }

    const sorted = hits.sort((a, b) => {
      if (Math.abs(b.match.score - a.match.score) > 1e-6) {
        return b.match.score - a.match.score;
      }
      return a.rule.ruleCode.localeCompare(b.rule.ruleCode);
    });

    return {
      total: sorted.length,
      hits: sorted
        .slice(0, limit)
        .map(({ rule, match }) => toRuleContextHit(rule, match.score, match.matchedField)),
    };
  }
}
