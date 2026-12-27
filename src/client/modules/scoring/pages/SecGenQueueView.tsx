import { lazy, Suspense, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Download, ExternalLink, XCircle } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { formatPoints } from '@shared/domain/scoring';
import type { ApproveEventBatchInput, StreakAlertView } from '@shared/types';
import { useToast } from '../../../app/providers';
import { useSession } from '../../../core/auth/useSession';
import { MOTION_EASE } from '../../../core/motion/tokens';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';
import {
  approveEventBatch,
  awardStreakBonus,
  fetchSecGenQueue,
  rejectEventBatch,
  reviewClaim,
  scoringKeys,
} from '../api/scoring.queries';
import { EventApprovalCard } from '../components/EventApprovalCard';
import { StreakAlertsBanner } from '../components/StreakAlertsBanner';

const LazyScoringExportModal = lazy(() =>
  import('../components/ScoringExportModal').then((m) => ({ default: m.ScoringExportModal })),
);

export function SecGenQueueView() {
  const { user } = useSession();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const userId = user?.id ?? 'anon';
  const [exportOpen, setExportOpen] = useState(false);
  const [hasExportOpened, setHasExportOpened] = useState(false);
  const [exportOrigin, setExportOrigin] = useState<HTMLElement | null>(null);

  const queueQuery = useQuery({
    queryKey: scoringKeys.queue(userId),
    queryFn: () => fetchSecGenQueue(),
    enabled: Boolean(user?.capabilities.canApproveScores),
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: scoringKeys.all(userId) });
  };

  const approveMutation = useMutation({
    mutationFn: ({ eventId, input }: { eventId: string; input: ApproveEventBatchInput }) =>
      approveEventBatch(eventId, input),
    onSuccess: () => {
      pushToast('Event batch approved and ledger updated', 'success');
      invalidateAll();
    },
    onError: (err) => pushToast(err.message, 'error'),
  });

  const rejectMutation = useMutation({
    mutationFn: ({
      eventId,
      expectedVersion,
      rejectionReason,
    }: {
      eventId: string;
      expectedVersion: number;
      rejectionReason: string;
    }) => rejectEventBatch(eventId, { expectedVersion, rejectionReason }),
    onSuccess: () => {
      pushToast('Event batch rejected', 'success');
      invalidateAll();
    },
    onError: (err) => pushToast(err.message, 'error'),
  });

  const claimMutation = useMutation({
    mutationFn: ({ claimId, decision }: { claimId: string; decision: 'APPROVE' | 'REJECT' }) =>
      reviewClaim(claimId, { decision }),
    onSuccess: () => {
      pushToast('Claim reviewed', 'success');
      invalidateAll();
    },
    onError: (err) => pushToast(err.message, 'error'),
  });

  const streakMutation = useMutation({
    mutationFn: (alert: StreakAlertView) =>
      awardStreakBonus({
        memberId: alert.memberId,
        milestoneKey: alert.milestoneKey,
        ruleCode: alert.suggestedRuleCode,
      }),
    onSuccess: () => {
      pushToast('Streak milestone awarded', 'success');
      invalidateAll();
    },
    onError: (err) => pushToast(err.message, 'error'),
  });

  const queue = queueQuery.data;
  const isBusy =
    approveMutation.isPending ||
    rejectMutation.isPending ||
    claimMutation.isPending ||
    streakMutation.isPending;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-[18px] font-medium text-ink">
            SecGen Approval Queue ({queue?.period ?? '…'})
          </h3>
          <p className="text-[13px] text-muted">
            Exclusive 1-click batch approval with inline overrides and late-minutes penalties.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={(e) => {
              setExportOrigin(e.currentTarget);
              setHasExportOpened(true);
              setExportOpen(true);
            }}
          >
            <Download className="h-4 w-4" />
            Export Data
          </Button>
        </div>
      </div>

      {queue && (
        <StreakAlertsBanner
          alerts={queue.streakAlerts}
          isBusy={isBusy}
          onAward={(alert) => streakMutation.mutate(alert)}
        />
      )}

      <section className="space-y-3">
        <h4 className="font-display text-[15px] font-medium text-ink-soft">
          Pending Events ({queue?.pendingEvents.length ?? 0})
        </h4>
        {queueQuery.isLoading ? (
          <div className="skeleton h-20 w-full" />
        ) : (queue?.pendingEvents ?? []).length === 0 ? (
          <div className="panel p-6 text-center text-[14px] text-muted">
            Inbox zero — no pending event batches awaiting review.
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {(queue?.pendingEvents ?? []).map((ev) => (
              <EventApprovalCard
                key={ev.id}
                event={ev}
                isBusy={isBusy}
                onApprove={(eventId, input) => approveMutation.mutate({ eventId, input })}
                onReject={(eventId, expectedVersion, rejectionReason) =>
                  rejectMutation.mutate({ eventId, expectedVersion, rejectionReason })
                }
              />
            ))}
          </AnimatePresence>
        )}
      </section>

      <section className="space-y-3">
        <h4 className="font-display text-[15px] font-medium text-ink-soft">
          Pending External Claims ({queue?.pendingClaims.length ?? 0})
        </h4>
        {(queue?.pendingClaims ?? []).length === 0 ? (
          <div className="panel p-5 text-center text-[13px] text-muted">
            No pending external claims.
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {(queue?.pendingClaims ?? []).map((claim) => (
              <m.article
                key={claim.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{
                  opacity: 0,
                  y: -8,
                  scale: 0.98,
                  transition: { duration: 0.18, ease: MOTION_EASE.exit },
                }}
                transition={{ duration: 0.22, ease: MOTION_EASE.enter }}
                className="panel lift flex flex-wrap items-center justify-between gap-3 p-4"
                style={{ willChange: 'transform, opacity' }}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-ink" dir="auto">
                      {claim.memberName}
                    </span>
                    <Badge>{claim.memberOrgUnitId}</Badge>
                    <Badge>{claim.level}</Badge>
                    <span className="font-mono text-[13px] text-brand-text">
                      {formatPoints(claim.computedPointsX100)} pts
                    </span>
                  </div>
                  <p className="text-[12px] text-muted">
                    {claim.category} — {claim.roleName}
                    {claim.notes ? ` · ${claim.notes}` : ''}
                  </p>
                  {claim.proofUrl && (
                    <a
                      href={claim.proofUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[12px] text-brand-text hover:text-ink"
                    >
                      View Proof <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>

                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => claimMutation.mutate({ claimId: claim.id, decision: 'REJECT' })}
                  >
                    <XCircle className="h-4 w-4 text-red-300" />
                    Reject
                  </Button>
                  <Button
                    size="sm"
                    disabled={isBusy}
                    onClick={() => claimMutation.mutate({ claimId: claim.id, decision: 'APPROVE' })}
                  >
                    <Check className="h-4 w-4" />
                    Approve
                  </Button>
                </div>
              </m.article>
            ))}
          </AnimatePresence>
        )}
      </section>

      {(exportOpen || hasExportOpened) && (
        <Suspense fallback={null}>
          <LazyScoringExportModal
            open={exportOpen}
            onClose={() => setExportOpen(false)}
            originElement={exportOrigin}
            defaultPeriod={queue?.period}
          />
        </Suspense>
      )}
    </div>
  );
}
