import { lazy, Suspense, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, Plus, Trophy } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { formatPoints } from '@shared/domain/scoring';
import type { LeaderboardEntryView, ScoringRuleView, SubmitClaimInput } from '@shared/types';
import { useToast } from '../../../app/providers';
import { useSession } from '../../../core/auth/useSession';
import { MOTION_EASE } from '../../../core/motion/tokens';
import { useCountUp } from '../../../core/motion/useCountUp';
import { useSlidingPill } from '../../../core/motion/useSlidingPill';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';
import {
  fetchLeaderboard,
  fetchMyScorecard,
  scoringKeys,
  submitExternalClaim,
} from '../api/scoring.queries';
import { LeaderboardTable } from '../components/LeaderboardTable';
import { MemberProfileModal } from '../components/MemberProfileModal';
import { PillarBreakdown } from '../components/PillarBreakdown';

const LazyExternalClaimModal = lazy(() =>
  import('../components/ExternalClaimModal').then((m) => ({ default: m.ExternalClaimModal })),
);

export function MemberScorecardView({ rules }: { rules: readonly ScoringRuleView[] }) {
  const { user } = useSession();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const userId = user?.id ?? 'anon';

  const [subTab, setSubTab] = useState<'me' | 'leaderboard'>('me');
  const [unitFilter, setUnitFilter] = useState('');
  const [claimOpen, setClaimOpen] = useState(false);
  const [hasClaimOpened, setHasClaimOpened] = useState(false);
  const [selectedMember, setSelectedMember] = useState<LeaderboardEntryView | null>(null);
  const [selectedOrigin, setSelectedOrigin] = useState<HTMLElement | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const { containerRef: subTabsRef, registerItem, pillStyle } = useSlidingPill(subTab);

  useEffect(() => {
    if (claimOpen) setHasClaimOpened(true);
  }, [claimOpen]);

  const scorecardQuery = useQuery({
    queryKey: scoringKeys.scorecard(userId),
    queryFn: () => fetchMyScorecard(),
    enabled: Boolean(user),
  });

  const leaderboardQuery = useQuery({
    queryKey: scoringKeys.leaderboard(userId, unitFilter || undefined),
    queryFn: () => fetchLeaderboard({ orgUnitId: unitFilter || undefined }),
    enabled: Boolean(user) && subTab === 'leaderboard',
  });

  const claimMutation = useMutation({
    mutationFn: submitExternalClaim,
    onSuccess: (res) => {
      pushToast(`Claim submitted (${formatPoints(res.computedPointsX100)} pending pts)`, 'success');
      void queryClient.invalidateQueries({ queryKey: scoringKeys.scorecard(userId) });
    },
    onError: (err) => pushToast(err.message, 'error'),
  });

  const card = scorecardQuery.data;
  const currentMemberId = card?.member?.id ?? user?.memberId ?? null;
  const animatedTotal = useCountUp(card?.linked ? card.activeTotalX100 : 0);
  const animatedRank = useCountUp(card?.linked && card.rank !== null ? card.rank : 0, 420);

  const handleSubmitClaim = async (input: SubmitClaimInput) => {
    await claimMutation.mutateAsync(input);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          ref={subTabsRef}
          className="relative inline-flex rounded-full border border-line bg-surface/80 p-1"
        >
          <span aria-hidden="true" style={pillStyle} />
          <button
            ref={registerItem('me')}
            type="button"
            aria-pressed={subTab === 'me'}
            onClick={() => setSubTab('me')}
            className={`press relative z-10 inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-[13px] transition-colors ${
              subTab === 'me'
                ? 'font-semibold text-brand-ink'
                : 'font-medium text-ink-soft hover:text-ink'
            }`}
          >
            <Award className="h-4 w-4" />
            My Scorecard
          </button>
          <button
            ref={registerItem('leaderboard')}
            type="button"
            aria-pressed={subTab === 'leaderboard'}
            onClick={() => setSubTab('leaderboard')}
            className={`press relative z-10 inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-[13px] transition-colors ${
              subTab === 'leaderboard'
                ? 'font-semibold text-brand-ink'
                : 'font-medium text-ink-soft hover:text-ink'
            }`}
          >
            <Trophy className="h-4 w-4" />
            Leaderboard
          </button>
        </div>

        {card?.linked && (
          <Button size="sm" onClick={() => setClaimOpen(true)}>
            <Plus className="h-4 w-4" />
            Claim External Activity
          </Button>
        )}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {subTab === 'me' ? (
          <m.div
            key="subtab-me"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6, transition: { duration: 0.14, ease: MOTION_EASE.exit } }}
            transition={{ duration: 0.2, ease: MOTION_EASE.enter }}
            style={{ willChange: 'transform, opacity' }}
          >
            {scorecardQuery.isLoading ? (
              <div className="skeleton h-20 w-full" />
            ) : !card?.linked ? (
              <section className="panel p-6 text-center">
                <h3 className="font-display text-[18px] font-medium text-ink">
                  Not linked to a 26–27 Registry record
                </h3>
                <p className="mt-1.5 text-[14px] text-muted">
                  Your seat email is not yet listed in the Scoring Membership Registry. Ask the
                  Secretary General to import your email under the Registry tab to track personal points.
                </p>
              </section>
            ) : (
              <div className="grid gap-5 lg:grid-cols-2">
                <section className="panel-glow space-y-4 p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-[12px] text-muted">
                        {card.period} · {card.member?.orgUnitId}
                      </p>
                      <h3 className="mt-1 font-display text-[22px] font-medium text-ink" dir="auto">
                        {card.member?.fullName}
                      </h3>
                    </div>
                    <Badge
                      className={
                        card.member?.scoringEligible
                          ? 'border-brand-glow/30 bg-brand-soft text-brand-text'
                          : 'border-line-strong bg-elevated text-ink-soft'
                      }
                    >
                      {card.member?.scoringEligible ? 'Eligible' : card.member?.membershipStatus}
                    </Badge>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="font-mono text-[40px] font-medium leading-none tabular-nums text-brand-text">
                      {formatPoints(animatedTotal)}
                    </div>
                    <div className="text-[13px] text-muted">
                      <div>{card.aggregationMode === 'WEIGHTED_PILLAR' ? 'Weighted pts' : 'Raw pts'}</div>
                      {card.rank !== null && (
                        <div className="font-mono text-ink-soft tabular-nums">
                          Rank #{animatedRank} of {card.eligibleCount}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="border-t border-line pt-4">
                    <PillarBreakdown totals={card.totals} />
                  </div>
                </section>

                <section className="panel space-y-3 p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-[17px] font-medium text-ink">
                      Ledger History ({card.history.length})
                    </h3>
                    <span className="font-mono text-[12px] text-muted">
                      {card.totals.approvedEntryCount} approved
                    </span>
                  </div>

                  {card.history.length === 0 ? (
                    <p className="rounded-xl border border-line p-5 text-center text-[13px] text-muted">
                      No score entries recorded yet for {card.period}.
                    </p>
                  ) : (
                    <div className="space-y-2 overflow-y-auto" style={{ maxHeight: '26rem' }}>
                      {card.history.map((entry) => (
                        <div
                          key={entry.id}
                          className="lift flex flex-wrap items-center justify-between gap-2 rounded-xl bg-elevated px-3.5 py-2.5 text-[13px]"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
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
                              <p className="mt-0.5 text-[12px] text-muted" dir="auto">
                                {entry.notes}
                              </p>
                            )}
                          </div>
                          <span
                            className={`font-mono text-[14px] font-semibold tabular-nums ${
                              entry.computedPointsX100 < 0 ? 'text-red-300' : 'text-brand-text'
                            }`}
                          >
                            {formatPoints(entry.computedPointsX100)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}
          </m.div>
        ) : (
          <m.section
            key="subtab-leaderboard"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6, transition: { duration: 0.14, ease: MOTION_EASE.exit } }}
            transition={{ duration: 0.2, ease: MOTION_EASE.enter }}
            className="panel space-y-4 p-5"
            style={{ willChange: 'transform, opacity' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-[17px] font-medium text-ink">
                  Eligible Leaderboard ({leaderboardQuery.data?.totalEligible ?? 0})
                </h3>
                <p className="text-[12px] text-muted">
                  Private Pillar 4 & 5 breakdowns are strictly excluded from public rankings.
                </p>
              </div>
              <input
                className="field max-w-xs"
                placeholder="Filter unit (e.g. SCOME)"
                value={unitFilter}
                onChange={(e) => setUnitFilter(e.target.value.toUpperCase())}
              />
            </div>

            {leaderboardQuery.isLoading ? (
              <div className="skeleton h-20 w-full" />
            ) : (
              <LeaderboardTable
                entries={leaderboardQuery.data?.entries ?? []}
                currentMemberId={currentMemberId}
                onSelectMember={(entry, originElement) => {
                  setSelectedOrigin(originElement);
                  setSelectedMember(entry);
                  setProfileOpen(true);
                }}
              />
            )}
          </m.section>
        )}
      </AnimatePresence>

      {(claimOpen || hasClaimOpened) && (
        <Suspense fallback={null}>
          <LazyExternalClaimModal
            open={claimOpen}
            onClose={() => setClaimOpen(false)}
            rules={rules}
            isSubmitting={claimMutation.isPending}
            onSubmit={handleSubmitClaim}
          />
        </Suspense>
      )}

      <MemberProfileModal
        entry={selectedMember}
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        originElement={selectedOrigin}
        currentMemberId={currentMemberId}
      />
    </div>
  );
}
