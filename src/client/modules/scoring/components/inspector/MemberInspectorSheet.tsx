import { type JSX, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Check, History, Sparkles } from 'lucide-react';
import { LazyMotion, MotionConfig } from 'motion/react';
import { MAX_ATTACHED_CONTEXTS, type ScoringAggregationMode } from '@shared/constants';
import type {
  MemberScorecardResponse,
  PillarTotalsView,
  PublicMemberProfileResponse,
  ScoringMemberView,
  ScoringRuleView,
} from '@shared/types';
import { useToast } from '../../../../app/providers';
import { useSession } from '../../../../core/auth/useSession';
import { useSlidingPill } from '../../../../core/motion/useSlidingPill';
import { BottomSheet } from '../../../../ui/BottomSheet';
import { useNourController } from '../../../assistant/context/NourControllerContext';
import {
  fetchMemberScorecard,
  fetchPublicMemberProfile,
  fetchRegistryMembers,
  fetchScoringRules,
  scoringKeys,
} from '../../api/scoring.queries';
import type { OpenMemberInspectorOptions } from '../../context/member-inspector.state';
import {
  type MemberInspectorPolicy,
  type MemberInspectorTabId,
  resolveEffectiveInspectorTab,
  resolveMemberInspectorPolicy,
} from '../../policies/member-inspector.policy';
import { MemberProfileForm } from '../registry/MemberProfileForm';
import { MemberAdjustScoreTab } from './MemberAdjustScoreTab';
import { MemberOverviewTab } from './MemberOverviewTab';

const loadDomAnimation = () =>
  import('../../../../core/motion/domAnimation').then((mod) => mod.default);

const TAB_LABELS: Record<MemberInspectorTabId, string> = {
  overview: 'Overview',
  adjust: 'Adjust Score',
  edit: 'Edit Profile',
};

let nextRequestSeq = 0;
const requestKeys = new WeakMap<OpenMemberInspectorOptions, number>();

function getRequestKey(request: OpenMemberInspectorOptions): number {
  let key = requestKeys.get(request);
  if (key === undefined) {
    key = ++nextRequestSeq;
    requestKeys.set(request, key);
  }
  return key;
}

export interface MemberInspectorSheetProps {
  open: boolean;
  request: OpenMemberInspectorOptions;
  onClose: () => void;
}

interface MemberInspectorBodyProps {
  open: boolean;
  request: OpenMemberInspectorOptions;
  userId: string;
  memberId: string;
  fullName: string;
  orgUnitId: string;
  policy: MemberInspectorPolicy;
  fullCard?: MemberScorecardResponse;
  publicCard?: PublicMemberProfileResponse;
  activeTotalX100: number;
  approvedEntryCount: number;
  aggregationMode?: ScoringAggregationMode;
  fallbackTotals: Pick<PillarTotalsView, 'repPointsX100' | 'mgrPointsX100' | 'corePointsX100'>;
  hasPillarSeed: boolean;
  isLoadingOverview: boolean;
  isErrorOverview: boolean;
  errorOverview?: unknown;
  rules: readonly ScoringRuleView[];
  isLoadingRules: boolean;
  isLoadingFullMember: boolean;
  isSideBySide: boolean;
  onMemberSaved?: (updated: ScoringMemberView) => void;
  onClose: () => void;
}

/**
 * Inner sheet body mounted inside BottomSheet portal and keyed per request
 * so tab state, overrides, and useSlidingPill measurements always start fresh.
 */
function MemberInspectorBody({
  open,
  request,
  userId,
  memberId,
  fullName,
  orgUnitId,
  policy,
  fullCard,
  publicCard,
  activeTotalX100,
  approvedEntryCount,
  aggregationMode,
  fallbackTotals,
  hasPillarSeed,
  isLoadingOverview,
  isErrorOverview,
  errorOverview,
  rules,
  isLoadingRules,
  isLoadingFullMember,
  isSideBySide,
  onMemberSaved,
  onClose,
}: MemberInspectorBodyProps): JSX.Element {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const { attachedContexts, attachMemberToNour } = useNourController();

  const [requestedTab, setRequestedTab] = useState<MemberInspectorTabId>(
    request.initialTab ?? 'overview',
  );
  const [savedMemberOverride, setSavedMemberOverride] =
    useState<ScoringMemberView | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    if (!justSaved) return;
    const timer = window.setTimeout(() => setJustSaved(false), 1800);
    return () => window.clearTimeout(timer);
  }, [justSaved]);

  const activeTab = resolveEffectiveInspectorTab(policy, requestedTab);
  const { containerRef: tabsRef, registerItem, pillStyle } = useSlidingPill(activeTab);

  const needsRegistryLookup =
    open &&
    activeTab === 'edit' &&
    policy.canEditProfile &&
    !request.memberSeed &&
    !fullCard?.member;

  const registryQuery = useQuery({
    queryKey: scoringKeys.registry(userId),
    queryFn: fetchRegistryMembers,
    enabled: needsRegistryLookup,
  });

  const editableMember: ScoringMemberView | null = useMemo(() => {
    if (savedMemberOverride && savedMemberOverride.id === memberId) {
      return savedMemberOverride;
    }
    if (fullCard?.member) return fullCard.member;
    const fromRegistry = registryQuery.data?.members.find((m) => m.id === memberId);
    if (fromRegistry) return fromRegistry;
    return request.memberSeed ?? null;
  }, [
    fullCard?.member,
    savedMemberOverride,
    registryQuery.data?.members,
    memberId,
    request.memberSeed,
  ]);

  const isMemberAttached = attachedContexts.some(
    (item) => item.kind === 'member' && item.id === memberId,
  );
  const isContextFullForMember =
    !isMemberAttached && attachedContexts.length >= MAX_ATTACHED_CONTEXTS;

  const handleAskNour = (replaceOldest = false) => {
    if (!isSideBySide) {
      onClose();
    }
    attachMemberToNour({ memberId, fullName, orgUnitId }, { replaceOldest });
    if (isContextFullForMember && !replaceOldest) {
      pushToast(
        '5/5 contexts attached — click Replace Oldest to pin this member',
        'error',
      );
    } else if (replaceOldest) {
      pushToast(`Pinned ${fullName} (replaced oldest context)`, 'success');
    }
  };

  const handleOpenAuditLog = () => {
    onClose();
    navigate(`/scoring?tab=history&memberId=${encodeURIComponent(memberId)}`);
  };

  return (
    <LazyMotion features={loadDomAnimation} strict>
      <MotionConfig reducedMotion="user">
        <div className="space-y-4">
          {(policy.canUseNour || policy.canViewAudit) && (
            <div className="flex flex-wrap items-center gap-2">
              {policy.canUseNour && (
                <button
                  type="button"
                  onClick={() => handleAskNour(false)}
                  className="press inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-brand-glow/30 bg-brand-soft px-3 text-[12px] font-medium text-brand-text transition-colors hover:bg-white/[0.08]"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isMemberAttached ? 'Show in Nour' : 'Ask Nour'}</span>
                </button>
              )}
              {policy.canUseNour && isContextFullForMember && (
                <button
                  type="button"
                  onClick={() => handleAskNour(true)}
                  className="press inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-line-strong bg-elevated px-3 text-[12px] font-medium text-brand-text transition-colors hover:bg-white/[0.08]"
                >
                  <span>Replace Oldest</span>
                </button>
              )}
              {policy.canViewAudit && (
                <button
                  type="button"
                  onClick={handleOpenAuditLog}
                  className="press inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-line-strong bg-elevated px-3 text-[12px] font-medium text-ink-soft transition-colors hover:bg-white/[0.08] hover:text-ink"
                >
                  <History className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Audit Log</span>
                </button>
              )}
              {justSaved && (
                <span
                  role="status"
                  className="inline-flex min-h-8 items-center gap-1 rounded-full border border-brand-glow/30 bg-brand-soft px-2.5 text-[12px] font-medium text-brand-text"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Saved</span>
                </span>
              )}
            </div>
          )}

          {policy.availableTabs.length > 1 && (
            <div
              ref={tabsRef}
              role="tablist"
              aria-label="Member inspector sections"
              className="no-scrollbar relative flex w-full items-center gap-1.5 overflow-x-auto rounded-full border border-line bg-surface/85 p-1"
            >
              <span
                aria-hidden="true"
                style={{
                  ...pillStyle,
                  boxShadow: '0 0 16px -6px rgb(229 162 36 / 0.65)',
                }}
              />
              {policy.availableTabs.map((tabId) => {
                const active = activeTab === tabId;
                return (
                  <button
                    key={tabId}
                    ref={registerItem(tabId)}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setRequestedTab(tabId)}
                    className={`press relative z-10 min-h-9 cursor-pointer whitespace-nowrap rounded-full px-4 text-[13px] transition-colors ${
                      active
                        ? 'font-semibold text-brand-ink'
                        : 'font-medium text-ink-soft hover:bg-white/[0.08] hover:text-ink'
                    }`}
                  >
                    {TAB_LABELS[tabId]}
                  </button>
                );
              })}
            </div>
          )}

          {activeTab === 'overview' && (
            <MemberOverviewTab
              memberId={memberId}
              orgUnitId={orgUnitId}
              policy={policy}
              fullCard={fullCard}
              publicCard={publicCard}
              activeTotalX100={activeTotalX100}
              approvedEntryCount={approvedEntryCount}
              aggregationMode={aggregationMode}
              fallbackTotals={fallbackTotals}
              hasPillarSeed={hasPillarSeed}
              isLoading={isLoadingOverview}
              isError={isErrorOverview}
              error={errorOverview}
            />
          )}

          {activeTab === 'adjust' && policy.canLogDirectScore && (
            <MemberAdjustScoreTab
              key={memberId}
              memberId={memberId}
              fullName={fullName}
              orgUnitId={orgUnitId}
              policy={policy}
              rules={rules}
              isLoadingRules={isLoadingRules}
            />
          )}

          {activeTab === 'edit' && policy.canEditProfile && (
            editableMember ? (
              <MemberProfileForm
                key={editableMember.id}
                member={editableMember}
                idPrefix="inspector-edit"
                onSaved={(updated) => {
                  setSavedMemberOverride(updated);
                  onMemberSaved?.(updated);
                  setJustSaved(true);
                  setRequestedTab('overview');
                }}
                onCancel={() => setRequestedTab('overview')}
              />
            ) : registryQuery.isLoading || isLoadingFullMember ? (
              <div className="space-y-2">
                <div className="skeleton h-12 w-full" />
                <div className="skeleton h-12 w-full" />
              </div>
            ) : registryQuery.isError ? (
              <p className="rounded-xl border border-line bg-elevated p-3.5 text-[13px] text-red-300">
                {registryQuery.error instanceof Error
                  ? registryQuery.error.message
                  : 'Could not load member registry record.'}
              </p>
            ) : (
              <p className="rounded-xl border border-line p-4 text-center text-[13px] text-muted">
                Member profile is unavailable in the scoring registry.
              </p>
            )
          )}
        </div>
      </MotionConfig>
    </LazyMotion>
  );
}

/**
 * Unified, policy-aware bottom sheet for inspecting, adjusting, and editing any NVMSA member.
 */
export function MemberInspectorSheet({
  open,
  request,
  onClose,
}: MemberInspectorSheetProps): JSX.Element {
  const { user } = useSession();
  const { isOpen: isNourOpen, isWide: isNourWide } = useNourController();
  const [headerOverride, setHeaderOverride] = useState<ScoringMemberView | null>(null);
  const [isWideDesktop, setIsWideDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : false,
  );

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const handleChange = () => setIsWideDesktop(mq.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const isSplitActive = isWideDesktop && open && isNourOpen;
  const nourOffsetEndPx = isSplitActive ? (isNourWide ? 560 : 448) + 12 : 0;

  const userId = user?.id ?? 'anon';
  const memberId = request.memberId;
  const requestedPeriod = request.period;
  const requestKey = getRequestKey(request);

  const policy = useMemo(
    () => resolveMemberInspectorPolicy(user, memberId),
    [user, memberId],
  );

  const fullQuery = useQuery({
    queryKey: scoringKeys.memberScorecard(userId, memberId, requestedPeriod),
    queryFn: () => fetchMemberScorecard(memberId, requestedPeriod),
    enabled: open && Boolean(memberId) && policy.canViewFull,
  });

  const publicQuery = useQuery({
    queryKey: scoringKeys.publicProfile(userId, memberId, requestedPeriod),
    queryFn: () => fetchPublicMemberProfile(memberId, requestedPeriod),
    enabled: open && Boolean(memberId) && !policy.canViewFull,
  });

  const rulesQuery = useQuery({
    queryKey: scoringKeys.rules(userId),
    queryFn: fetchScoringRules,
    enabled: open && policy.canLogDirectScore,
    staleTime: 5 * 60 * 1000,
  });

  const fullCard = policy.canViewFull ? fullQuery.data : undefined;
  const publicCard = !policy.canViewFull ? publicQuery.data : undefined;
  const activeQuery = policy.canViewFull ? fullQuery : publicQuery;

  const period = fullCard?.period ?? publicCard?.period ?? requestedPeriod;
  const aggregationMode = fullCard?.aggregationMode ?? publicCard?.aggregationMode;
  const eligibleCount = fullCard?.eligibleCount ?? publicCard?.eligibleCount;
  const rank = fullCard?.rank ?? publicCard?.rank ?? request.seed?.rank ?? null;
  const activeTotalX100 =
    fullCard?.activeTotalX100 ??
    publicCard?.activeTotalX100 ??
    request.seed?.activeTotalX100 ??
    0;
  const approvedEntryCount =
    fullCard?.totals.approvedEntryCount ??
    publicCard?.totals.approvedEntryCount ??
    request.seed?.approvedEntryCount ??
    0;

  const matchedHeaderOverride =
    headerOverride && headerOverride.id === memberId ? headerOverride : null;

  const fullName =
    matchedHeaderOverride?.fullName ??
    fullCard?.member?.fullName ??
    publicCard?.member?.fullName ??
    request.memberSeed?.fullName ??
    request.seed?.fullName ??
    'Member Profile';
  const orgUnitId =
    matchedHeaderOverride?.orgUnitId ??
    fullCard?.member?.orgUnitId ??
    publicCard?.member?.orgUnitId ??
    request.memberSeed?.orgUnitId ??
    request.seed?.orgUnitId ??
    '';

  const hasPillarSeed =
    request.seed?.repPointsX100 !== undefined ||
    request.seed?.mgrPointsX100 !== undefined ||
    request.seed?.corePointsX100 !== undefined;

  const fallbackTotals = {
    repPointsX100: request.seed?.repPointsX100 ?? 0,
    mgrPointsX100: request.seed?.mgrPointsX100 ?? 0,
    corePointsX100: request.seed?.corePointsX100 ?? 0,
  };

  const subtitleParts = [
    period,
    orgUnitId || null,
    rank !== null
      ? eligibleCount
        ? `Rank #${rank} of ${eligibleCount}`
        : `Rank #${rank}`
      : null,
  ].filter(Boolean);

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      originElement={request.originElement}
      title={fullName}
      subtitle={subtitleParts.join(' · ') || undefined}
      glass
      offsetEndPx={nourOffsetEndPx}
      disableEscape={isSplitActive}
      disableFocusTrap={isSplitActive}
    >
      <MemberInspectorBody
        key={requestKey}
        open={open}
        request={request}
        userId={userId}
        memberId={memberId}
        fullName={fullName}
        orgUnitId={orgUnitId}
        policy={policy}
        fullCard={fullCard}
        publicCard={publicCard}
        activeTotalX100={activeTotalX100}
        approvedEntryCount={approvedEntryCount}
        aggregationMode={aggregationMode}
        fallbackTotals={fallbackTotals}
        hasPillarSeed={hasPillarSeed}
        isLoadingOverview={activeQuery.isLoading}
        isErrorOverview={activeQuery.isError}
        errorOverview={activeQuery.error}
        rules={rulesQuery.data?.rules ?? []}
        isLoadingRules={rulesQuery.isLoading}
        isLoadingFullMember={policy.canViewFull && fullQuery.isLoading}
        isSideBySide={isWideDesktop}
        onMemberSaved={setHeaderOverride}
        onClose={onClose}
      />
    </BottomSheet>
  );
}
