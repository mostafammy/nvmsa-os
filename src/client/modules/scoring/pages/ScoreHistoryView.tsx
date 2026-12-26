import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { History, Sparkles } from 'lucide-react';
import { isScoreAuthoritySeat } from '@shared/constants';
import { formatPoints } from '@shared/domain/scoring';
import type { ScoreChangeEventView, ScoreChangeOperation } from '@shared/types';
import { useSession } from '../../../core/auth/useSession';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';
import { fetchScoreAudit, scoringKeys } from '../api/scoring.queries';

const OPERATIONS: readonly { value: '' | ScoreChangeOperation; label: string }[] = [
  { value: '', label: 'All actions' },
  { value: 'APPROVE_BATCH_ENTRY', label: 'Batch Approval' },
  { value: 'LATE_MINUTES_PENALTY', label: 'Late Minutes Penalty' },
  { value: 'APPROVE_CLAIM', label: 'Approved Claim' },
  { value: 'DIRECT_ENTRY', label: 'Direct Entry' },
  { value: 'STREAK_AWARD', label: 'Streak Award' },
  { value: 'REVERSE_ENTRY', label: 'Reversal' },
  { value: 'REPLACE_ENTRY', label: 'Replacement' },
];

const OPERATION_LABELS: Record<ScoreChangeOperation, string> = {
  APPROVE_BATCH_ENTRY: 'Batch Approval',
  LATE_MINUTES_PENALTY: 'Late Minutes',
  APPROVE_CLAIM: 'Claim Approved',
  DIRECT_ENTRY: 'Direct Entry',
  STREAK_AWARD: 'Streak Award',
  REVERSE_ENTRY: 'Reversal',
  REPLACE_ENTRY: 'Replacement',
};

const SOURCE_LABELS: Record<ScoreChangeEventView['source'], string> = {
  ui: 'UI',
  assistant: 'Nour AI',
  api: 'API',
};

export interface ScoreHistoryViewProps {
  initialMemberId?: string;
  highlightLedgerId?: string;
}

export function ScoreHistoryView({
  initialMemberId,
  highlightLedgerId,
}: ScoreHistoryViewProps) {
  const { user } = useSession();
  const userId = user?.id ?? 'anon';
  const canReviewAll =
    isScoreAuthoritySeat(user) &&
    Boolean(user?.capabilities.canApproveScores || user?.capabilities.canLogPrivateScores);

  const [memberIdFilter, setMemberIdFilter] = useState(initialMemberId ?? '');
  const [operationFilter, setOperationFilter] = useState<'' | ScoreChangeOperation>('');
  const [extraEvents, setExtraEvents] = useState<ScoreChangeEventView[]>([]);
  const [extraCursor, setExtraCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    setMemberIdFilter(initialMemberId ?? '');
    setExtraEvents([]);
    setExtraCursor(null);
  }, [initialMemberId]);

  const effectiveMemberId = canReviewAll ? memberIdFilter.trim() || undefined : undefined;

  const auditQuery = useQuery({
    queryKey: scoringKeys.audit(userId, {
      memberId: effectiveMemberId,
      operation: operationFilter || undefined,
    }),
    queryFn: () =>
      fetchScoreAudit({
        memberId: effectiveMemberId,
        operation: operationFilter || undefined,
        limit: 20,
      }),
    enabled: Boolean(user),
  });

  const handleFilterMember = (value: string) => {
    setMemberIdFilter(value);
    setExtraEvents([]);
    setExtraCursor(null);
  };

  const handleFilterOperation = (value: '' | ScoreChangeOperation) => {
    setOperationFilter(value);
    setExtraEvents([]);
    setExtraCursor(null);
  };

  const initialEvents = auditQuery.data?.events ?? [];
  const events = [...initialEvents, ...extraEvents];
  const nextCursor = extraEvents.length > 0 ? extraCursor : (auditQuery.data?.nextCursor ?? null);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await fetchScoreAudit({
        memberId: effectiveMemberId,
        operation: operationFilter || undefined,
        cursor: nextCursor,
        limit: 20,
      });
      setExtraEvents((prev) => [...prev, ...page.events]);
      setExtraCursor(page.nextCursor);
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <section className="panel space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 font-display text-[17px] font-medium text-ink">
            <History className="h-4 w-4 text-brand-text" />
            Score Change History
          </h3>
          <p className="text-[12px] text-muted">
            {canReviewAll
              ? 'Full immutable audit trail across all members (SecGen / Super Admin view).'
              : 'Immutable record of every approved change to your own score.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canReviewAll && (
            <input
              className="field max-w-xs"
              placeholder="Member ID (e.g. NVMSA-2627-001)"
              value={memberIdFilter}
              onChange={(e) => handleFilterMember(e.target.value)}
            />
          )}
          <select
            className="field max-w-xs"
            aria-label="Filter by operation"
            value={operationFilter}
            onChange={(e) => handleFilterOperation(e.target.value as '' | ScoreChangeOperation)}
          >
            {OPERATIONS.map((op) => (
              <option key={op.value || 'ALL'} value={op.value}>
                {op.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {auditQuery.isLoading ? (
        <div className="skeleton h-24 w-full" aria-busy="true" />
      ) : auditQuery.isError ? (
        <p className="rounded-xl border border-red-400/35 bg-surface/85 p-4 text-[13px] text-red-300">
          {auditQuery.error instanceof Error
            ? auditQuery.error.message
            : 'Could not load score history.'}
        </p>
      ) : events.length === 0 ? (
        <p className="rounded-xl border border-line p-5 text-center text-[13px] text-muted">
          No score change events match the current filter.
        </p>
      ) : (
        <div className="space-y-2.5">
          {events.map((ev) => {
            const isHighlighted = Boolean(
              highlightLedgerId && ev.ledgerIds.includes(highlightLedgerId),
            );
            return (
              <article
                key={ev.id}
                className={`rounded-xl border px-3.5 py-3 text-[13px] transition-colors ${
                  isHighlighted
                    ? 'border-brand-glow/45 bg-brand-soft'
                    : 'border-line bg-elevated'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-ink" dir="auto">
                        {ev.memberName}
                      </span>
                      <span className="font-mono text-[11px] text-muted">{ev.memberId}</span>
                      <Badge>{OPERATION_LABELS[ev.operation]}</Badge>
                      <Badge className="border-line-strong bg-surface/80 text-ink-soft">
                        {ev.pillar}
                      </Badge>
                      {ev.isPrivate && (
                        <Badge className="border-brand-glow/30 bg-brand-soft text-brand-text">
                          Private
                        </Badge>
                      )}
                      <Badge
                        className={
                          ev.source === 'assistant'
                            ? 'border-brand-glow/35 bg-brand-soft text-brand-text'
                            : 'border-line-strong bg-surface/80 text-ink-soft'
                        }
                      >
                        {ev.source === 'assistant' && <Sparkles className="mr-1 h-3 w-3" />}
                        {SOURCE_LABELS[ev.source]}
                      </Badge>
                    </div>

                    {ev.reason && (
                      <p className="text-[12px] text-ink-soft" dir="auto">
                        {ev.reason}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] text-muted">
                      <span>
                        {formatPoints(ev.beforeTotalX100)} → {formatPoints(ev.afterTotalX100)}
                      </span>
                      <span>by {ev.actorSeat}</span>
                      <span>{new Date(ev.createdAt).toLocaleString()}</span>
                    </div>
                  </div>

                  <span
                    className={`font-mono text-[15px] font-semibold tabular-nums ${
                      ev.deltaPointsX100 < 0 ? 'text-red-300' : 'text-brand-text'
                    }`}
                  >
                    {ev.deltaPointsX100 > 0 ? '+' : ''}
                    {formatPoints(ev.deltaPointsX100)}
                  </span>
                </div>
              </article>
            );
          })}

          {nextCursor && (
            <div className="pt-2 text-center">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void handleLoadMore()}
                disabled={loadingMore}
              >
                {loadingMore ? 'Loading…' : 'Load older entries'}
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
