import { lazy, Suspense, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Award, Check, Copy, Download, LogIn, Trophy } from 'lucide-react';
import { LazyMotion, MotionConfig } from 'motion/react';
import { useToast } from '../../../app/providers';
import { useSession } from '../../../core/auth/useSession';
import { Button } from '../../../ui/Button';
import { fetchLeaderboard, scoringKeys } from '../api/scoring.queries';
import { LeaderboardTable } from '../components/LeaderboardTable';
import { useMemberInspector } from '../context/MemberInspectorContext';

const LazyScoringExportModal = lazy(() =>
  import('../components/ScoringExportModal').then((m) => ({ default: m.ScoringExportModal })),
);

const loadDomAnimation = () =>
  import('../../../core/motion/domAnimation').then((mod) => mod.default);

export function LeaderboardPage() {
  const { user, signInWithGoogle } = useSession();
  const { pushToast } = useToast();
  const { openMemberInspector } = useMemberInspector();
  const [searchParams, setSearchParams] = useSearchParams();
  const [copied, setCopied] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [hasExportOpened, setHasExportOpened] = useState(false);
  const [exportOrigin, setExportOrigin] = useState<HTMLElement | null>(null);

  const canExport = Boolean(user?.capabilities.canManageScoringRegistry);

  const userId = user?.id ?? 'anon';
  const unitFilter = (searchParams.get('unit') ?? '').trim().toUpperCase();
  const periodParam = searchParams.get('period')?.trim() || undefined;

  const updateUnitFilter = (raw: string) => {
    const normalized = raw.trim().toUpperCase();
    const next = new URLSearchParams(searchParams);
    if (normalized) {
      next.set('unit', normalized);
    } else {
      next.delete('unit');
    }
    setSearchParams(next, { replace: true });
  };

  const leaderboardQuery = useQuery({
    queryKey: scoringKeys.leaderboard(userId, unitFilter || undefined, periodParam),
    queryFn: () => fetchLeaderboard({ orgUnitId: unitFilter || undefined, period: periodParam }),
  });

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      pushToast('Leaderboard link copied', 'success');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      pushToast('Could not copy link', 'error');
    }
  };

  return (
    <LazyMotion features={loadDomAnimation} strict>
      <MotionConfig reducedMotion="user">
        <section className="panel space-y-5 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand-text">
                <Trophy className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-[20px] font-medium leading-tight text-ink">
                  Eligible Leaderboard ({leaderboardQuery.data?.totalEligible ?? 0})
                </h2>
                <p className="mt-1 text-[13px] text-muted">
                  {leaderboardQuery.data?.period ? `${leaderboardQuery.data.period} · ` : ''}Private
                  Pillar 4 &amp; 5 breakdowns are strictly excluded from public rankings.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canExport && (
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
                  <span>Export</span>
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={() => void handleCopyLink()}>
                {copied ? <Check className="h-4 w-4 text-brand-text" /> : <Copy className="h-4 w-4" />}
                <span>{copied ? 'Copied' : 'Copy Link'}</span>
              </Button>
              {user ? (
                <Link
                  to="/scoring?tab=scorecard"
                  className="press inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line-strong bg-elevated px-3.5 text-[13px] font-medium text-ink transition-colors hover:bg-white/[0.08]"
                >
                  <Award className="h-4 w-4 text-brand-text" />
                  <span>My Scorecard</span>
                </Link>
              ) : (
                <Button size="sm" onClick={() => void signInWithGoogle()}>
                  <LogIn className="h-4 w-4" />
                  <span>Sign In</span>
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              aria-label="Filter leaderboard by unit"
              className="field max-w-xs"
              placeholder="Filter unit (e.g. SCOME)"
              value={unitFilter}
              onChange={(e) => updateUnitFilter(e.target.value)}
            />
            {unitFilter && (
              <Button variant="secondary" size="sm" onClick={() => updateUnitFilter('')}>
                Clear filter
              </Button>
            )}
          </div>

          {leaderboardQuery.isLoading ? (
            <div className="space-y-2" aria-busy="true" aria-label="Loading leaderboard">
              <div className="skeleton h-12 w-full" />
              <div className="skeleton h-12 w-full" />
              <div className="skeleton h-12 w-full" />
            </div>
          ) : leaderboardQuery.isError ? (
            <div className="rounded-2xl border border-red-400/35 bg-elevated p-6 text-center">
              <p className="text-[14px] text-red-300">
                {leaderboardQuery.error instanceof Error
                  ? leaderboardQuery.error.message
                  : 'Failed to load leaderboard.'}
              </p>
              <Button
                size="sm"
                className="mt-5"
                onClick={() => void leaderboardQuery.refetch()}
              >
                Retry
              </Button>
            </div>
          ) : (
            <LeaderboardTable
              entries={leaderboardQuery.data?.entries ?? []}
              currentMemberId={user?.memberId ?? null}
              onSelectMember={(entry, originElement) => {
                openMemberInspector({
                  memberId: entry.memberId,
                  period: periodParam,
                  originElement,
                  seed: {
                    fullName: entry.fullName,
                    orgUnitId: entry.orgUnitId,
                    rank: entry.rank,
                    activeTotalX100: entry.activeTotalX100,
                    approvedEntryCount: entry.approvedEntryCount,
                    repPointsX100: entry.repPointsX100,
                    mgrPointsX100: entry.mgrPointsX100,
                    corePointsX100: entry.corePointsX100,
                  },
                });
              }}
            />
          )}
        </section>

        {canExport && (exportOpen || hasExportOpened) && (
          <Suspense fallback={null}>
            <LazyScoringExportModal
              open={exportOpen}
              onClose={() => setExportOpen(false)}
              originElement={exportOrigin}
              defaultPeriod={periodParam ?? leaderboardQuery.data?.period}
              defaultOrgUnitId={unitFilter || undefined}
            />
          </Suspense>
        )}
      </MotionConfig>
    </LazyMotion>
  );
}
