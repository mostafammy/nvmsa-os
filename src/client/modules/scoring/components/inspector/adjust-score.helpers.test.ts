import { describe, expect, it } from 'vitest';
import type { ScoringRuleView } from '@shared/types';
import { ApiRequestError } from '../../../../core/api/client';
import { filterAdjustRules, isDuplicateLedgerConflict } from './adjust-score.helpers';

function makeRule(overrides: Partial<ScoringRuleView>): ScoringRuleView {
  return {
    id: 'rule-1',
    ruleCode: 'RULE_1',
    pillar: 'CORE_WORK',
    category: 'General',
    level: 'LOCAL',
    roleName: 'Participant',
    levelMultiplierX100: 100,
    roleMultiplierX100: 100,
    baseUnitPointsX100: 600,
    isFlatPoints: false,
    flatPointsX100: null,
    isPrivateDefault: false,
    isActive: true,
    ...overrides,
  };
}

describe('isDuplicateLedgerConflict', () => {
  it('returns true for 409 ApiRequestError with DUPLICATE_LEDGER_ENTRY message', () => {
    const err = new ApiRequestError(
      'DUPLICATE_LEDGER_ENTRY: Member already received 6.00 pts for "Meeting"',
      409,
      'CONFLICT',
    );
    expect(isDuplicateLedgerConflict(err)).toBe(true);
  });

  it('returns false for 409 ApiRequestError with a different conflict message', () => {
    const err = new ApiRequestError('Other conflict', 409, 'CONFLICT');
    expect(isDuplicateLedgerConflict(err)).toBe(false);
  });

  it('returns false for non-409 ApiRequestError even with DUPLICATE_LEDGER_ENTRY message', () => {
    const err = new ApiRequestError('DUPLICATE_LEDGER_ENTRY: ...', 400, 'VALIDATION');
    expect(isDuplicateLedgerConflict(err)).toBe(false);
  });

  it('returns false for generic Error and non-error values', () => {
    expect(isDuplicateLedgerConflict(new Error('network'))).toBe(false);
    expect(isDuplicateLedgerConflict(null)).toBe(false);
    expect(isDuplicateLedgerConflict('DUPLICATE_LEDGER_ENTRY')).toBe(false);
  });
});

describe('filterAdjustRules', () => {
  const rules: readonly ScoringRuleView[] = [
    makeRule({ id: 'disc', pillar: 'DISCIPLINE', isPrivateDefault: false, isActive: true }),
    makeRule({ id: 'behav', pillar: 'BEHAVIORS', isPrivateDefault: false, isActive: true }),
    makeRule({ id: 'priv-flag', pillar: 'CORE_WORK', isPrivateDefault: true, isActive: true }),
    makeRule({ id: 'public-core', pillar: 'CORE_WORK', isPrivateDefault: false, isActive: true }),
    makeRule({ id: 'public-rep', pillar: 'REPRESENTATION', isPrivateDefault: false, isActive: true }),
    makeRule({ id: 'inactive-disc', pillar: 'DISCIPLINE', isPrivateDefault: true, isActive: false }),
    makeRule({ id: 'inactive-pub', pillar: 'CORE_WORK', isPrivateDefault: false, isActive: false }),
  ];

  it('returns only active private rules (isPrivateDefault or private pillar) when showAllRules is false', () => {
    const result = filterAdjustRules(rules, false);
    expect(result.map((r) => r.id)).toEqual(['disc', 'behav', 'priv-flag']);
  });

  it('returns all active rules when showAllRules is true', () => {
    const result = filterAdjustRules(rules, true);
    expect(result.map((r) => r.id)).toEqual([
      'disc',
      'behav',
      'priv-flag',
      'public-core',
      'public-rep',
    ]);
  });
});
