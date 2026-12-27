import { Flame } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { getOrgUnitBadgeClass } from '@shared/constants';
import { formatPoints } from '@shared/domain/scoring';
import type { StreakAlertView } from '@shared/types';
import { MOTION_EASE } from '../../../core/motion/tokens';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';

interface StreakAlertsBannerProps {
  alerts: readonly StreakAlertView[];
  isBusy: boolean;
  onAward: (alert: StreakAlertView) => void;
}

export function StreakAlertsBanner({ alerts, isBusy, onAward }: StreakAlertsBannerProps) {
  return (
    <AnimatePresence initial={false}>
      {alerts.length > 0 && (
        <m.section
          key="streak-alerts-banner"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{
            opacity: 0,
            y: -6,
            scale: 0.98,
            transition: { duration: 0.18, ease: MOTION_EASE.exit },
          }}
          transition={{ duration: 0.22, ease: MOTION_EASE.enter }}
          className="panel-glow space-y-3 p-4 sm:p-5"
          style={{ willChange: 'transform, opacity' }}
        >
          <div className="flex items-center gap-2 text-brand-text">
            <Flame className="h-5 w-5" />
            <h3 className="font-display text-[16px] font-medium text-ink">
              Streak Milestones Ready ({alerts.length})
            </h3>
          </div>
          <div className="space-y-2">
            <AnimatePresence initial={false}>
              {alerts.map((alert) => (
                <m.div
                  key={`${alert.memberId}-${alert.milestoneKey}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{
                    opacity: 0,
                    y: -6,
                    scale: 0.98,
                    transition: { duration: 0.16, ease: MOTION_EASE.exit },
                  }}
                  transition={{ duration: 0.2, ease: MOTION_EASE.enter }}
                  className="lift flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-glow/30 bg-surface/85 px-3.5 py-2.5 text-[13px]"
                  style={{ willChange: 'transform, opacity' }}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-ink" dir="auto">
                      {alert.memberName}
                    </span>
                    <Badge className={getOrgUnitBadgeClass(alert.orgUnitId)}>
                      {alert.orgUnitId}
                    </Badge>
                    <span className="text-muted">
                      {alert.detectorType === 'PARTICIPATION_STREAK'
                        ? `${alert.currentCount} consecutive activities`
                        : `${alert.currentCount} on-time minutes`}
                    </span>
                    <span className="font-mono text-brand-text">{formatPoints(alert.pointsX100)} pts</span>
                  </div>
                  <Button size="sm" disabled={isBusy} onClick={() => onAward(alert)}>
                    Award Streak
                  </Button>
                </m.div>
              ))}
            </AnimatePresence>
          </div>
        </m.section>
      )}
    </AnimatePresence>
  );
}
