import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Award, ShieldAlert, Sparkles } from 'lucide-react';
import { LazyMotion, MotionConfig, m } from 'motion/react';
import { isScoreAuthoritySeat } from '@shared/constants';
import { useSession } from '../../../core/auth/useSession';
import { MOTION_EASE } from '../../../core/motion/tokens';
import { useSlidingPill } from '../../../core/motion/useSlidingPill';
import { Button } from '../../../ui/Button';

const loadDomAnimation = () =>
  import('../../../core/motion/domAnimation').then((mod) => mod.default);
import { fetchScoringRules, scoringKeys } from '../api/scoring.queries';
import { useScoringShortcuts } from '../hooks/useScoringShortcuts';

const LazyMemberScorecardView = lazy(() =>
  import('./MemberScorecardView').then((m) => ({ default: m.MemberScorecardView })),
);
const LazyOfficerBatchSubmitView = lazy(() =>
  import('./OfficerBatchSubmitView').then((m) => ({ default: m.OfficerBatchSubmitView })),
);
const LazySecGenQueueView = lazy(() =>
  import('./SecGenQueueView').then((m) => ({ default: m.SecGenQueueView })),
);
const LazyScoringRegistryView = lazy(() =>
  import('./ScoringRegistryView').then((m) => ({ default: m.ScoringRegistryView })),
);
const LazyScoreHistoryView = lazy(() =>
  import('./ScoreHistoryView').then((m) => ({ default: m.ScoreHistoryView })),
);
const LazyQuickDisciplineDrawer = lazy(() =>
  import('../components/QuickDisciplineDrawer').then((m) => ({ default: m.QuickDisciplineDrawer })),
);
const LazyNourFab = lazy(() =>
  import('../../assistant').then((m) => ({ default: m.NourFab })),
);

type ScoringTabId = 'scorecard' | 'history' | 'submit' | 'queue' | 'registry';

function ViewFallback() {
  return <div className="skeleton h-20 w-full" aria-busy="true" />;
}

export function ScoringShellPage() {
  const { user, isLoading, signInWithGoogle } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const [quickOpen, setQuickOpen] = useState(false);
  const [hasQuickOpened, setHasQuickOpened] = useState(false);

  useEffect(() => {
    if (quickOpen) setHasQuickOpened(true);
  }, [quickOpen]);

  const hasScoreAuthority = isScoreAuthoritySeat(user);
  const canSubmit = Boolean(user?.capabilities.canSubmitScoringBatch);
  const canApprove = hasScoreAuthority && Boolean(user?.capabilities.canApproveScores);
  const canLogPrivate = hasScoreAuthority && Boolean(user?.capabilities.canLogPrivateScores);
  const canManageRegistry = Boolean(user?.capabilities.canManageScoringRegistry);

  const openQuick = useCallback(() => setQuickOpen(true), []);
  useScoringShortcuts(canLogPrivate, openQuick);

  const tabs = useMemo(() => {
    const list: Array<{ id: ScoringTabId; label: string }> = [
      { id: 'scorecard', label: 'Scorecard & Ranks' },
      { id: 'history', label: 'History' },
    ];
    if (canSubmit) list.push({ id: 'submit', label: 'Submit Event' });
    if (canApprove) list.push({ id: 'queue', label: 'Approval Queue' });
    if (canManageRegistry) list.push({ id: 'registry', label: 'Registry' });
    return list;
  }, [canApprove, canManageRegistry, canSubmit]);

  const tabParam = searchParams.get('tab');
  const memberIdParam = searchParams.get('memberId') ?? undefined;
  const ledgerIdParam = searchParams.get('ledgerId') ?? undefined;

  const derivedTab: ScoringTabId =
    tabParam === 'history' || Boolean(ledgerIdParam)
      ? 'history'
      : tabParam === 'submit' || tabParam === 'queue' || tabParam === 'registry'
        ? tabParam
        : 'scorecard';

  const activeTab = tabs.some((t) => t.id === derivedTab) ? derivedTab : 'scorecard';
  const { containerRef: tabsRef, registerItem, pillStyle } = useSlidingPill(activeTab);

  const selectTab = (next: ScoringTabId) => {
    const updated = new URLSearchParams(searchParams);
    updated.set('tab', next);
    if (next !== 'history') {
      updated.delete('ledgerId');
    }
    setSearchParams(updated, { replace: true });
  };

  const rulesQuery = useQuery({
    queryKey: scoringKeys.rules(user?.id ?? 'anon'),
    queryFn: fetchScoringRules,
    enabled: Boolean(user),
    staleTime: 5 * 60 * 1000,
  });

  if (tabParam === 'leaderboard') {
    const forwarded = new URLSearchParams();
    const unitParam = searchParams.get('unit')?.trim();
    const periodParam = searchParams.get('period')?.trim();
    if (unitParam) forwarded.set('unit', unitParam.toUpperCase());
    if (periodParam) forwarded.set('period', periodParam);
    const qs = forwarded.toString();
    return <Navigate to={qs ? `/leaderboard?${qs}` : '/leaderboard'} replace />;
  }

  if (isLoading) {
    return <ViewFallback />;
  }

  if (!user) {
    return (
      <section className="panel-glow mx-auto max-w-lg space-y-4 p-6 text-center">
        <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-soft text-brand-text">
          <Award className="h-6 w-6" />
        </div>
        <h2 className="font-display text-[22px] font-medium text-ink">
          NVMSA Scoring Engine (26–27)
        </h2>
        <p className="text-[14px] leading-relaxed text-muted">
          Sign in with your registered NVMSA Google account to view your personal scorecard,
          track committee rankings, submit events, or approve ledger batches.
        </p>
        <Button onClick={() => void signInWithGoogle()} className="mx-auto">
          <Sparkles className="h-4 w-4" />
          Sign in with Google
        </Button>
      </section>
    );
  }

  const rules = rulesQuery.data?.rules ?? [];

  return (
    <LazyMotion features={loadDomAnimation} strict>
      <MotionConfig reducedMotion="user">
        <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav
          ref={tabsRef}
          aria-label="Scoring sections"
          className="no-scrollbar relative flex w-full items-center gap-1.5 overflow-x-auto rounded-full border border-line bg-surface/85 p-1"
        >
          <span
            aria-hidden="true"
            style={{
              ...pillStyle,
              boxShadow: '0 0 16px -6px rgb(229 162 36 / 0.65)',
            }}
          />
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={registerItem(tab.id)}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => selectTab(tab.id)}
                className={`press relative z-10 min-h-9 cursor-pointer whitespace-nowrap rounded-full px-4 text-[13px] transition-colors ${
                  active
                    ? 'font-semibold text-brand-ink'
                    : 'font-medium text-ink-soft hover:bg-white/[0.08] hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {canLogPrivate && (
          <Button variant="secondary" size="sm" onClick={() => setQuickOpen(true)}>
            <ShieldAlert className="h-4 w-4 text-brand-text" />
            <span>Quick Log (⌘K)</span>
          </Button>
        )}
      </div>

      <Suspense fallback={<ViewFallback />}>
        <m.div
          key={activeTab}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: MOTION_EASE.enter }}
          style={{ willChange: 'transform, opacity' }}
        >
          {activeTab === 'scorecard' && <LazyMemberScorecardView rules={rules} />}
          {activeTab === 'history' && (
            <LazyScoreHistoryView
              initialMemberId={memberIdParam}
              highlightLedgerId={ledgerIdParam}
            />
          )}
          {activeTab === 'submit' && canSubmit && <LazyOfficerBatchSubmitView rules={rules} />}
          {activeTab === 'queue' && canApprove && <LazySecGenQueueView />}
          {activeTab === 'registry' && canManageRegistry && <LazyScoringRegistryView />}
        </m.div>
      </Suspense>

      {(quickOpen || hasQuickOpened) && canLogPrivate && (
        <Suspense fallback={null}>
          <LazyQuickDisciplineDrawer
            open={quickOpen}
            onClose={() => setQuickOpen(false)}
            rules={rules}
          />
        </Suspense>
      )}
      <Suspense fallback={null}>
        <LazyNourFab />
      </Suspense>
        </div>
      </MotionConfig>
    </LazyMotion>
  );
}
