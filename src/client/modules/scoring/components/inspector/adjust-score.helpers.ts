import { isPrivatePillar } from '@shared/domain/scoring';
import type { ScoringRuleView } from '@shared/types';
import { ApiRequestError } from '../../../../core/api/client';

/**
 * Detects a 409 duplicate-ledger-entry conflict returned by direct score logging.
 */
export function isDuplicateLedgerConflict(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    error.status === 409 &&
    error.message.startsWith('DUPLICATE_LEDGER_ENTRY')
  );
}

/**
 * Returns active scoring rules scoped either to private Pillar 4/5 rules or all active rules.
 */
export function filterAdjustRules(
  rules: readonly ScoringRuleView[],
  showAllRules: boolean,
): readonly ScoringRuleView[] {
  return rules.filter(
    (rule) => rule.isActive && (showAllRules || rule.isPrivateDefault || isPrivatePillar(rule.pillar)),
  );
}
