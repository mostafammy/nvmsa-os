import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, ExternalLink, XCircle } from 'lucide-react';
import { m } from 'motion/react';
import { getOrgUnitBadgeClass } from '@shared/constants';
import { formatPoints } from '@shared/domain/scoring';
import type {
  ApproveEventBatchInput,
  EventOverrideAction,
  PendingEventGroupView,
} from '@shared/types';
import { MOTION_EASE } from '../../../core/motion/tokens';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';

interface EventApprovalCardProps {
  event: PendingEventGroupView;
  isBusy: boolean;
  onApprove: (eventId: string, input: ApproveEventBatchInput) => void;
  onReject: (eventId: string, expectedVersion: number, reason: string) => void;
}

export function EventApprovalCard({
  event,
  isBusy,
  onApprove,
  onReject,
}: EventApprovalCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [overrides, setOverrides] = useState<Map<string, EventOverrideAction>>(new Map());
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectBox, setShowRejectBox] = useState(false);

  const setEntryAction = (ledgerId: string, action: EventOverrideAction) => {
    setOverrides((prev) => {
      const next = new Map(prev);
      if (action === 'APPROVE') next.delete(ledgerId);
      else next.set(ledgerId, action);
      return next;
    });
  };

  const handleApproveClick = () => {
    onApprove(event.id, {
      expectedVersion: event.version,
      overrides: [...overrides.entries()].map(([ledgerId, action]) => ({ ledgerId, action })),
    });
  };

  const handleRejectClick = () => {
    if (rejectReason.trim().length < 3) return;
    onReject(event.id, event.version, rejectReason.trim());
  };

  return (
    <m.article
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{
        opacity: 0,
        y: -8,
        scale: 0.98,
        transition: { duration: 0.18, ease: MOTION_EASE.exit },
      }}
      transition={{ duration: 0.22, ease: MOTION_EASE.enter }}
      className="panel lift space-y-3 p-4 sm:p-5"
      style={{ willChange: 'transform, opacity' }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className={getOrgUnitBadgeClass(event.orgUnitId)}>
              {event.orgUnitId}
            </Badge>
            <Badge>{event.level}</Badge>
            {event.hasPhysicalPair && <Badge className="border-brand-glow/30 bg-brand-soft text-brand-text">-1/3 Online Pair</Badge>}
            <span className="font-mono text-[12px] text-muted">{event.eventDate}</span>
          </div>
          <h3 className="font-display text-[17px] font-medium text-ink" dir="auto">
            {event.title}
          </h3>
          <div className="flex flex-wrap items-center gap-3 text-[12px] text-muted">
            <span>{event.entryCount} members</span>
            <span className="font-mono text-brand-text">
              {formatPoints(event.totalPendingPointsX100)} pending pts
            </span>
            <span>by {event.submittedBySeat}</span>
            <a
              href={event.proofUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-brand-text hover:text-ink"
            >
              Proof <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => setExpanded((v) => !v)}>
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            <span>{expanded ? 'Hide' : 'Inspect'}</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={isBusy}
            onClick={() => setShowRejectBox((v) => !v)}
          >
            <XCircle className="h-4 w-4 text-red-300" />
            <span>Reject</span>
          </Button>
          <Button size="sm" disabled={isBusy} onClick={handleApproveClick}>
            <Check className="h-4 w-4" />
            <span>Approve Batch</span>
          </Button>
        </div>
      </div>

      <div
        aria-hidden={!showRejectBox}
        style={{
          display: 'grid',
          gridTemplateRows: showRejectBox ? '1fr' : '0fr',
          opacity: showRejectBox ? 1 : 0,
          transition:
            'grid-template-rows 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease',
          pointerEvents: showRejectBox ? 'auto' : 'none',
        }}
      >
        <div style={{ overflow: 'hidden' }}>
          <div className="flex flex-wrap items-end gap-2 rounded-xl border border-red-400/35 bg-surface/85 p-3.5">
            <div className="min-w-0 flex-1">
              <label className="field-label" htmlFor={`rej-${event.id}`}>
                Rejection Reason
              </label>
              <input
                id={`rej-${event.id}`}
                tabIndex={showRejectBox ? 0 : -1}
                className="field"
                placeholder="Explain why this batch is rejected…"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
              />
            </div>
            <Button
              variant="danger"
              size="sm"
              tabIndex={showRejectBox ? 0 : -1}
              disabled={isBusy || rejectReason.trim().length < 3}
              onClick={handleRejectClick}
            >
              Confirm Reject
            </Button>
          </div>
        </div>
      </div>

      <div
        aria-hidden={!expanded}
        style={{
          display: 'grid',
          gridTemplateRows: expanded ? '1fr' : '0fr',
          opacity: expanded ? 1 : 0,
          transition:
            'grid-template-rows 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease',
          pointerEvents: expanded ? 'auto' : 'none',
        }}
      >
        <div style={{ overflow: 'hidden' }}>
          <div className="space-y-2 border-t border-line pt-3">
            {event.entries.map((entry) => {
              const action = overrides.get(entry.id) ?? 'APPROVE';
              const isMinutes = entry.roleName.toLowerCase().includes('minutes taker');
              return (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-elevated px-3.5 py-2 text-[13px]"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="font-medium text-ink" dir="auto">
                      {entry.memberName}
                    </span>
                    <span className="text-[12px] text-muted">{entry.roleName}</span>
                    <span className="font-mono text-[12px] text-brand-text">
                      {formatPoints(entry.computedPointsX100)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant={action === 'APPROVE' ? 'primary' : 'ghost'}
                      size="sm"
                      tabIndex={expanded ? 0 : -1}
                      onClick={() => setEntryAction(entry.id, 'APPROVE')}
                    >
                      Approve
                    </Button>
                    <Button
                      variant={action === 'REJECT' ? 'danger' : 'ghost'}
                      size="sm"
                      tabIndex={expanded ? 0 : -1}
                      onClick={() => setEntryAction(entry.id, 'REJECT')}
                    >
                      Reject
                    </Button>
                    {isMinutes && (
                      <Button
                        variant={action === 'LATE_MINUTES_PENALTY' ? 'danger' : 'secondary'}
                        size="sm"
                        tabIndex={expanded ? 0 : -1}
                        onClick={() => setEntryAction(entry.id, 'LATE_MINUTES_PENALTY')}
                      >
                        Late Minutes (-x1)
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </m.article>
  );
}
