import {
  MULTIPLIER_SCALE,
  type ScoreModifier,
  type ScoringAggregationMode,
} from '../../constants/scoring';
import {
  AGGREGATION_STRATEGIES,
  computePublicTotal,
  type PillarPointTotals,
} from './aggregation.strategies';
import { MODIFIER_STRATEGIES } from './modifier.strategies';
import { PointsScaled } from './value-objects';

export interface ScoringRuleFormulaInput {
  readonly levelMultiplierX100: number;
  readonly roleMultiplierX100: number;
  readonly baseUnitPointsX100: number;
  readonly isFlatPoints: boolean;
  readonly flatPointsX100: number | null;
}

export function calculateBasePoints(rule: ScoringRuleFormulaInput): PointsScaled {
  if (rule.isFlatPoints) {
    if (rule.flatPointsX100 === null) {
      throw new Error('Flat-points rule is missing flatPointsX100');
    }
    return PointsScaled.fromRaw(rule.flatPointsX100);
  }

  const product =
    rule.levelMultiplierX100 * rule.roleMultiplierX100 * rule.baseUnitPointsX100;
  return PointsScaled.fromRaw(Math.round(product / MULTIPLIER_SCALE));
}

export function calculateLedgerPoints(
  rule: ScoringRuleFormulaInput,
  modifier: ScoreModifier = 'NONE',
): PointsScaled {
  const base = calculateBasePoints(rule);
  return MODIFIER_STRATEGIES[modifier].apply(base);
}

export function aggregateMemberScore(
  pillars: PillarPointTotals,
  mode: ScoringAggregationMode,
): PointsScaled {
  return AGGREGATION_STRATEGIES[mode].aggregate(pillars);
}

export function computeSummaryTotals(pillars: PillarPointTotals) {
  return {
    rawTotalX100: AGGREGATION_STRATEGIES.RAW_ACCUMULATIVE.aggregate(pillars),
    weightedTotalX100: AGGREGATION_STRATEGIES.WEIGHTED_PILLAR.aggregate(pillars),
    publicTotalX100: computePublicTotal(pillars),
  };
}

export function formatPoints(pointsX100: number): string {
  const display = PointsScaled.toDisplay(PointsScaled.fromRaw(pointsX100));
  const formatted = Number.isInteger(display)
    ? display.toFixed(0)
    : display.toFixed(2).replace(/0$/, '');
  return display > 0 ? `+${formatted}` : formatted;
}
