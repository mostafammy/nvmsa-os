import { m } from 'motion/react';
import { PILLAR_LABELS, PILLAR_WEIGHTS_BPS, type ScoringPillar } from '@shared/constants';
import { formatPoints } from '@shared/domain/scoring';
import type { PillarTotalsView } from '@shared/types';
import { MOTION_EASE } from '../../../core/motion/tokens';

type PillarBreakdownTotals = Pick<
  PillarTotalsView,
  'repPointsX100' | 'mgrPointsX100' | 'corePointsX100'
> &
  Partial<Pick<PillarTotalsView, 'discPointsX100' | 'behavPointsX100'>>;

const PILLAR_META: readonly {
  key: keyof PillarBreakdownTotals;
  pillar: ScoringPillar;
  barClass: string;
}[] = [
  { key: 'repPointsX100', pillar: 'REPRESENTATION', barClass: 'bg-brand-glow' },
  { key: 'mgrPointsX100', pillar: 'MANAGERIAL', barClass: 'bg-brand' },
  { key: 'corePointsX100', pillar: 'CORE_WORK', barClass: 'bg-brand-glow' },
  { key: 'discPointsX100', pillar: 'DISCIPLINE', barClass: 'bg-brand-strong' },
  { key: 'behavPointsX100', pillar: 'BEHAVIORS', barClass: 'bg-ink-soft' },
];

export function PillarBreakdown({
  totals,
  visiblePillars,
}: {
  totals: PillarBreakdownTotals;
  visiblePillars?: readonly ScoringPillar[];
}) {
  const items = visiblePillars
    ? PILLAR_META.filter((item) => visiblePillars.includes(item.pillar))
    : PILLAR_META;
  const maxAbs = Math.max(
    600,
    ...items.map((item) => Math.abs(totals[item.key] ?? 0)),
  );

  return (
    <div className="space-y-3">
      {items.map(({ key, pillar, barClass }, idx) => {
        const value = totals[key] ?? 0;
        const widthPct = Math.min(100, Math.round((Math.abs(value) / maxAbs) * 100));
        const weightPct = PILLAR_WEIGHTS_BPS[pillar] / 100;
        return (
          <div key={pillar} className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-[13px]">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate font-medium text-ink">{PILLAR_LABELS[pillar]}</span>
                <span className="font-mono text-[12px] text-muted">{weightPct}%</span>
              </div>
              <span
                className={`font-mono text-[13px] font-medium tabular-nums ${
                  value < 0 ? 'text-red-300' : value > 0 ? 'text-brand-text' : 'text-muted'
                }`}
              >
                {formatPoints(value)}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-white/[0.08]">
              <m.div
                initial={{ scaleX: 0 }}
                animate={{ scaleX: widthPct / 100 }}
                transition={{
                  duration: 0.52,
                  delay: idx * 0.05,
                  ease: MOTION_EASE.enter,
                }}
                className={`h-full w-full rounded-full transition-colors duration-200 ${
                  value < 0 ? 'bg-red-700' : barClass
                }`}
                style={{ transformOrigin: 'left', willChange: 'transform' }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
