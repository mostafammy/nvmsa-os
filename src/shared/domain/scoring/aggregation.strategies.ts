import {
  BPS_DENOMINATOR,
  PILLAR_WEIGHTS_BPS,
  type ScoringAggregationMode,
} from '../../constants/scoring';
import { PointsScaled } from './value-objects';

export interface PillarPointTotals {
  readonly repPointsX100: number;
  readonly mgrPointsX100: number;
  readonly corePointsX100: number;
  readonly discPointsX100: number;
  readonly behavPointsX100: number;
}

export interface ScoreAggregationStrategy {
  readonly mode: ScoringAggregationMode;
  aggregate(pillars: PillarPointTotals): PointsScaled;
}

export const AGGREGATION_STRATEGIES: Record<ScoringAggregationMode, ScoreAggregationStrategy> = {
  RAW_ACCUMULATIVE: {
    mode: 'RAW_ACCUMULATIVE',
    aggregate: (p) =>
      PointsScaled.fromRaw(
        p.repPointsX100 +
          p.mgrPointsX100 +
          p.corePointsX100 +
          p.discPointsX100 +
          p.behavPointsX100,
      ),
  },
  WEIGHTED_PILLAR: {
    mode: 'WEIGHTED_PILLAR',
    aggregate: (p) => {
      const numerator =
        p.repPointsX100 * PILLAR_WEIGHTS_BPS.REPRESENTATION +
        p.mgrPointsX100 * PILLAR_WEIGHTS_BPS.MANAGERIAL +
        p.corePointsX100 * PILLAR_WEIGHTS_BPS.CORE_WORK +
        p.discPointsX100 * PILLAR_WEIGHTS_BPS.DISCIPLINE +
        p.behavPointsX100 * PILLAR_WEIGHTS_BPS.BEHAVIORS;
      return PointsScaled.fromRaw(Math.round(numerator / BPS_DENOMINATOR));
    },
  },
};

export function computePublicTotal(pillars: PillarPointTotals): PointsScaled {
  return PointsScaled.fromRaw(pillars.repPointsX100 + pillars.mgrPointsX100 + pillars.corePointsX100);
}
