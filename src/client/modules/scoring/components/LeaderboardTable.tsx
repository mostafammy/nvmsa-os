import { m } from 'motion/react';
import { getOrgUnitBadgeClass } from '@shared/constants';
import { formatPoints } from '@shared/domain/scoring';
import type { LeaderboardEntryView } from '@shared/types';
import { MOTION_EASE } from '../../../core/motion/tokens';
import { Badge } from '../../../ui/Badge';

interface LeaderboardTableProps {
  entries: readonly LeaderboardEntryView[];
  currentMemberId?: string | null;
  onSelectMember?: (entry: LeaderboardEntryView, originElement: HTMLElement) => void;
}

export function LeaderboardTable({
  entries,
  currentMemberId,
  onSelectMember,
}: LeaderboardTableProps) {
  if (entries.length === 0) {
    return (
      <div className="rounded-2xl border border-line p-6 text-center text-[14px] text-muted">
        No eligible ranked members yet for this scoring period.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {entries.map((entry, idx) => {
        const isMe = currentMemberId === entry.memberId;
        const content = (
          <>
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="font-mono text-[13px] font-semibold tabular-nums text-brand-text">
                #{entry.rank}
              </span>
              <span className="truncate font-medium text-ink" dir="auto">
                {entry.fullName}
              </span>
              {isMe && <span className="text-[12px] text-brand-text">(You)</span>}
              <Badge className={getOrgUnitBadgeClass(entry.orgUnitId)}>
                {entry.orgUnitId}
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
              <span className="text-[12px] text-muted">
                Rep <span className="text-ink-soft">{formatPoints(entry.repPointsX100)}</span>
              </span>
              <span className="text-[12px] text-muted">
                Mgr <span className="text-ink-soft">{formatPoints(entry.mgrPointsX100)}</span>
              </span>
              <span className="text-[12px] text-muted">
                Core <span className="text-ink-soft">{formatPoints(entry.corePointsX100)}</span>
              </span>
              <span className="text-[14px] font-semibold text-ink">
                {formatPoints(entry.activeTotalX100)}
              </span>
            </div>
          </>
        );

        const sharedProps = {
          initial: { opacity: 0, y: 6 },
          animate: { opacity: 1, y: 0 },
          transition: {
            duration: 0.2,
            delay: Math.min(idx, 10) * 0.025,
            ease: MOTION_EASE.enter,
          },
          style: { willChange: 'transform, opacity' },
        };

        if (onSelectMember) {
          return (
            <m.button
              key={entry.memberId}
              type="button"
              onClick={(event) => onSelectMember(entry, event.currentTarget)}
              {...sharedProps}
              className={`lift flex w-full cursor-pointer flex-wrap items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-start text-[13px] transition-colors ${
                isMe
                  ? 'bg-brand-soft'
                  : 'bg-elevated hover:bg-white/[0.08]'
              }`}
            >
              {content}
            </m.button>
          );
        }

        return (
          <m.div
            key={entry.memberId}
            {...sharedProps}
            className={`lift flex flex-wrap items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-[13px] ${
              isMe ? 'bg-brand-soft' : 'bg-elevated'
            }`}
          >
            {content}
          </m.div>
        );
      })}
    </div>
  );
}
