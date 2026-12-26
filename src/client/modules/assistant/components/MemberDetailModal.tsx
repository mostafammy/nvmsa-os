import { useQuery } from '@tanstack/react-query';
import { Award, ExternalLink } from 'lucide-react';
import { formatPoints } from '@shared/domain/scoring';
import { useSession } from '../../../core/auth/useSession';
import { Badge } from '../../../ui/Badge';
import { BottomSheet } from '../../../ui/BottomSheet';
import { Button } from '../../../ui/Button';
import { fetchMemberScorecard, scoringKeys } from '../../scoring/api/scoring.queries';
import { PillarBreakdown } from '../../scoring/components/PillarBreakdown';

interface MemberDetailModalProps {
  memberId: string | null;
  onClose: () => void;
  onNavigateToHistory?: (memberId: string) => void;
}

export function MemberDetailModal({
  memberId,
  onClose,
  onNavigateToHistory,
}: MemberDetailModalProps) {
  const { user } = useSession();
  const userId = user?.id ?? 'anon';
  const open = Boolean(memberId);

  const scorecardQuery = useQuery({
    queryKey: scoringKeys.memberScorecard(userId, memberId ?? 'none'),
    queryFn: () => fetchMemberScorecard(memberId!),
    enabled: Boolean(user && memberId),
  });

  const card = scorecardQuery.data;
  const member = card?.member;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={member?.fullName ?? 'Member Scorecard'}
      subtitle={member ? `${member.id} · ${member.orgUnitId}` : memberId ?? undefined}
    >
      <div className="space-y-4">
        {scorecardQuery.isLoading ? (
          <div className="space-y-3" aria-busy="true">
            <div className="skeleton h-12 w-full" />
            <div className="skeleton h-20 w-full" />
          </div>
        ) : scorecardQuery.isError ? (
          <div
            className="rounded-xl border border-line p-4 text-[13px] text-red-300"
            role="alert"
          >
            {scorecardQuery.error instanceof Error
              ? scorecardQuery.error.message
              : 'Could not load this member scorecard.'}
          </div>
        ) : !card?.linked || !member ? (
          <div className="rounded-xl border border-line p-4 text-[13px] text-muted">
            Member details are unavailable for this record.
          </div>
        ) : (
          <>
            <div className="panel-glow space-y-4 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Award className="h-4 w-4 text-brand-text" aria-hidden="true" />
                  <span className="font-mono text-[12px] text-muted">{card.period}</span>
                  <Badge>{member.orgUnitId}</Badge>
                </div>
                <Badge
                  className={
                    member.scoringEligible
                      ? 'border-brand-glow/30 bg-brand-soft text-brand-text'
                      : 'border-line-strong bg-elevated text-ink-soft'
                  }
                >
                  {member.scoringEligible ? 'Eligible' : member.membershipStatus}
                </Badge>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <div
                  className="font-mono font-medium tabular-nums text-brand-text"
                  style={{ fontSize: '2.25rem', lineHeight: 1 }}
                >
                  {formatPoints(card.activeTotalX100)}
                </div>
                <div className="text-[13px] text-muted">
                  <div>
                    {card.aggregationMode === 'WEIGHTED_PILLAR' ? 'Weighted pts' : 'Raw pts'}
                  </div>
                  {card.rank !== null && (
                    <div className="font-mono text-ink-soft tabular-nums">
                      Rank #{card.rank} of {card.eligibleCount}
                    </div>
                  )}
                </div>
              </div>

              <div style={{ borderTop: '1px solid var(--color-line)', paddingTop: '0.875rem' }}>
                <PillarBreakdown totals={card.totals} />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-display text-[15px] font-medium text-ink">
                  Recent Ledger ({card.history.length})
                </h4>
                <span className="font-mono text-[12px] text-muted">
                  {card.totals.approvedEntryCount} approved
                </span>
              </div>

              {card.history.length === 0 ? (
                <p className="rounded-xl border border-line p-4 text-center text-[13px] text-muted">
                  No score entries recorded yet for {card.period}.
                </p>
              ) : (
                <div
                  className="space-y-2 overflow-y-auto"
                  style={{ maxHeight: '14rem', overscrollBehavior: 'contain' }}
                >
                  {card.history.slice(0, 25).map((entry) => (
                    <div
                      key={entry.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-elevated px-3.5 py-2 text-[13px]"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-ink" dir="auto">
                            {entry.eventTitle ?? entry.category}
                          </span>
                          <Badge>{entry.roleName}</Badge>
                          {entry.isPrivate && (
                            <Badge className="border-brand-glow/30 bg-brand-soft text-brand-text">
                              Private
                            </Badge>
                          )}
                          {entry.status !== 'APPROVED' && (
                            <Badge className="border-line-strong bg-surface/85 text-ink-soft">
                              {entry.status}
                            </Badge>
                          )}
                        </div>
                        {entry.notes && (
                          <p className="text-[12px] text-muted" style={{ marginTop: '0.15rem' }} dir="auto">
                            {entry.notes}
                          </p>
                        )}
                      </div>
                      <span
                        className={`font-mono text-[13px] font-semibold tabular-nums ${
                          entry.computedPointsX100 < 0 ? 'text-red-300' : 'text-brand-text'
                        }`}
                      >
                        {formatPoints(entry.computedPointsX100)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {onNavigateToHistory && (
              <div className="flex items-center justify-between gap-2 pt-2">
                <Button variant="ghost" size="sm" onClick={onClose}>
                  Close
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onNavigateToHistory(member.id)}
                >
                  <span>View full history</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </BottomSheet>
  );
}
