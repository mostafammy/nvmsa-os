import {
  ACTIVE_BONUS_POINTS_X100,
  type ScoreModifier,
  type ScoringPillar,
} from '../../constants/scoring';
import { PointsScaled } from './value-objects';

export interface ScoreModifierStrategy {
  readonly code: ScoreModifier;
  readonly allowedPillars?: readonly ScoringPillar[];
  apply(base: PointsScaled): PointsScaled;
}

export const MODIFIER_STRATEGIES: Record<ScoreModifier, ScoreModifierStrategy> = {
  NONE: {
    code: 'NONE',
    apply: (base) => base,
  },
  ONLINE_PAIR_MINUS_THIRD: {
    code: 'ONLINE_PAIR_MINUS_THIRD',
    allowedPillars: ['CORE_WORK', 'REPRESENTATION'],
    apply: (base) => PointsScaled.fromRaw(Math.round((base * 2) / 3)),
  },
  CI_VIOLATION_MINUS_50: {
    code: 'CI_VIOLATION_MINUS_50',
    allowedPillars: ['CORE_WORK'],
    apply: (base) => PointsScaled.fromRaw(Math.round(base / 2)),
  },
  ACTIVE_BONUS_PLUS_2: {
    code: 'ACTIVE_BONUS_PLUS_2',
    allowedPillars: ['CORE_WORK', 'REPRESENTATION'],
    apply: (base) => PointsScaled.add(base, PointsScaled.fromRaw(ACTIVE_BONUS_POINTS_X100)),
  },
  FAIR_WIN_DOUBLE_BONUS: {
    code: 'FAIR_WIN_DOUBLE_BONUS',
    allowedPillars: ['REPRESENTATION', 'CORE_WORK'],
    apply: (base) => PointsScaled.fromRaw(base * 2),
  },
};

export function isModifierAllowedForPillar(
  modifier: ScoreModifier,
  pillar: ScoringPillar,
): boolean {
  const strategy = MODIFIER_STRATEGIES[modifier];
  if (!strategy.allowedPillars) {
    return true;
  }
  return strategy.allowedPillars.includes(pillar);
}
