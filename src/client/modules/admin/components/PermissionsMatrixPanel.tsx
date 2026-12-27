import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Lock, RotateCcw, Search, Shield } from 'lucide-react';
import {
  canActorManageTargetTier,
  CONFIGURABLE_CAPABILITIES,
  getTierRank,
  TIER_LABELS,
  type ConfigurableCapabilityKey,
  type SeatCapabilities,
  type SeatTier,
  type VisibleSeatTier,
} from '@shared/constants';
import type {
  LcConfig,
  PermissionsOverviewResponse,
  SeatOverrideView,
  TierPolicyView,
  UpdateSeatOverrideInput,
  UpdateTierPolicyInput,
} from '@shared/types';
import { useSlidingPill } from '../../../core/motion/useSlidingPill';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';
import {
  countCategoryEnabled,
  getLockBadgeText,
  GROUPED_CAPABILITIES,
  hasAdminCapability,
  wouldResetEscalate,
} from '../utils/admin-ui.helpers';

type PermissionsSubView = 'ladder' | 'seats' | 'members';
type SeatQuickFilter = 'all' | 'admin' | 'custom';

const LazyMemberAccessPanel = lazy(() =>
  import('./MemberAccessPanel').then((mod) => ({ default: mod.MemberAccessPanel })),
);

const SUB_VIEWS: ReadonlyArray<{ id: PermissionsSubView; label: string }> = [
  { id: 'ladder', label: 'Authority Ladder' },
  { id: 'seats', label: 'Official Seats' },
  { id: 'members', label: 'Local Team & Members' },
];

const SEAT_FILTERS: ReadonlyArray<{ id: SeatQuickFilter; label: string }> = [
  { id: 'all', label: 'All Seats' },
  { id: 'admin', label: 'Admin Access' },
  { id: 'custom', label: 'Custom Overrides' },
];

export interface PermissionsFocusTarget {
  subView: 'seats' | 'members';
  query: string;
  nonce: number;
}

interface PermissionsMatrixPanelProps {
  overview: PermissionsOverviewResponse;
  actorTier: SeatTier;
  actorCapabilities: SeatCapabilities;
  requiresReason: boolean;
  reason: string;
  onReasonChange: (next: string) => void;
  focusTarget?: PermissionsFocusTarget | null;
  isBusy: boolean;
  onUpdateTier: (tier: VisibleSeatTier, payload: UpdateTierPolicyInput) => void;
  onUpdateSeatOverride: (seatCode: string, payload: UpdateSeatOverrideInput) => void;
  onResetSeatOverride: (seatCode: string, reason?: string) => void;
}

function CapabilityTogglePill({
  enabled,
  locked,
  overridden,
  ariaLabel,
  tooltip,
  disabled,
  onClick,
}: {
  enabled: boolean;
  locked: boolean;
  overridden?: boolean;
  ariaLabel: string;
  tooltip: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled || locked}
      aria-label={ariaLabel}
      aria-pressed={enabled}
      title={tooltip}
      onClick={onClick}
      className={`press inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-[12px] font-medium transition-colors ${
        locked
          ? 'cursor-not-allowed border-line bg-sunken text-muted opacity-60'
          : enabled
            ? 'cursor-pointer border-emerald-400/35 bg-emerald-500/20 text-emerald-200 hover:brightness-125'
            : 'cursor-pointer border-line bg-elevated text-muted hover:border-line-strong hover:text-ink'
      }`}
    >
      {locked && <Lock className="h-3 w-3" aria-hidden="true" />}
      <span>{enabled ? 'Allowed' : 'Blocked'}</span>
      {overridden && (
        <span
          className="h-1.5 w-1.5 rounded-full bg-brand-glow"
          aria-label="Overridden"
        />
      )}
    </button>
  );
}

function CategoryCountPills({
  caps,
}: {
  caps: Record<ConfigurableCapabilityKey, boolean>;
}) {
  const gov = countCategoryEnabled(caps, 'Governance');
  const cal = countCategoryEnabled(caps, 'Calendar');
  const score = countCategoryEnabled(caps, 'Scoring');
  return (
    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[12px] tabular-nums">
      <Badge
        className={
          gov.enabled > 0
            ? 'border-brand-glow/35 bg-brand-soft text-brand-text'
            : 'border-line bg-sunken text-muted'
        }
      >
        Gov {gov.enabled}/{gov.total}
      </Badge>
      <Badge className="border-line bg-sunken text-ink-soft">
        Cal {cal.enabled}/{cal.total}
      </Badge>
      <Badge className="border-line bg-sunken text-ink-soft">
        Score {score.enabled}/{score.total}
      </Badge>
    </div>
  );
}

function TierLadderCard({
  policy,
  expanded,
  onToggleExpand,
  actorTier,
  actorCapabilities,
  requiresReason,
  reason,
  isBusy,
  onToggle,
}: {
  policy: TierPolicyView;
  expanded: boolean;
  onToggleExpand: () => void;
  actorTier: SeatTier;
  actorCapabilities: SeatCapabilities;
  requiresReason: boolean;
  reason: string;
  isBusy: boolean;
  onToggle: (
    tier: VisibleSeatTier,
    key: ConfigurableCapabilityKey,
    nextValue: boolean,
  ) => void;
}) {
  const canManage = canActorManageTargetTier(actorTier, policy.tier);
  const missingReason = requiresReason && reason.trim().length < 3;
  const adminActive = hasAdminCapability(policy);
  const lockLabel = getLockBadgeText(actorTier, policy.tier);

  return (
    <article className="panel space-y-3 p-4 sm:p-5">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggleExpand}
        className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 text-start"
      >
        <div className="flex flex-wrap items-center gap-2">
          {expanded ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-brand-text" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
          )}
          <h4 className="text-[15px] font-medium text-ink">{TIER_LABELS[policy.tier]}</h4>
          <Badge className="border-line bg-sunken text-muted tabular-nums">
            Rank {getTierRank(policy.tier)}
          </Badge>
          {adminActive && (
            <Badge className="border-brand-glow/35 bg-brand-soft text-brand-text">
              <Shield className="mr-1 h-3 w-3" aria-hidden="true" />
              Admin Access
            </Badge>
          )}
          {!canManage && (
            <Badge className="border-amber-400/35 bg-amber-500/15 text-amber-200">
              <Lock className="mr-1 h-3 w-3" aria-hidden="true" />
              {lockLabel}
            </Badge>
          )}
        </div>
        <CategoryCountPills caps={policy} />
      </button>

      {expanded && (
        <div className="grid grid-cols-1 gap-3 border-t border-line pt-3 sm:grid-cols-2">
          {GROUPED_CAPABILITIES.map((group) => (
            <div
              key={group.key}
              className={`space-y-2 rounded-xl border border-line bg-sunken/70 p-3 ${
                group.key === 'Scoring' ? 'sm:col-span-2' : ''
              }`}
            >
              <p className="text-[12px] font-medium text-ink-soft">{group.label}</p>
              <div
                className={
                  group.key === 'Scoring' ? 'grid grid-cols-1 gap-1.5 sm:grid-cols-2' : 'space-y-1.5'
                }
              >
                {group.items.map(({ key, label, description }) => {
                  const enabled = policy[key];
                  const escalationLocked =
                    !actorCapabilities.canSeeSuperAdmin &&
                    !enabled &&
                    !actorCapabilities[key];
                  const locked = !canManage || escalationLocked;
                  const tooltip = !canManage
                    ? lockLabel
                    : escalationLocked
                      ? 'You can only grant permissions you personally hold.'
                      : missingReason
                        ? 'Enter a System Audit Reason (3+ chars) above first.'
                        : `${TIER_LABELS[policy.tier]} · ${label} — ${description}`;

                  return (
                    <div key={key} className="flex items-center justify-between gap-2">
                      <span
                        className="min-w-0 truncate text-[13px] text-ink-soft"
                        title={description}
                      >
                        {label}
                      </span>
                      <CapabilityTogglePill
                        enabled={enabled}
                        locked={locked}
                        ariaLabel={`${label} for ${TIER_LABELS[policy.tier]}`}
                        tooltip={tooltip}
                        disabled={isBusy || missingReason}
                        onClick={() => onToggle(policy.tier, key, !enabled)}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}

function SeatOverrideCard({
  seat,
  tierPolicy,
  lcConfig,
  expanded,
  onToggleExpand,
  actorTier,
  actorCapabilities,
  requiresReason,
  reason,
  isBusy,
  onToggleOverride,
  onReset,
}: {
  seat: SeatOverrideView;
  tierPolicy: TierPolicyView | undefined;
  lcConfig: LcConfig;
  expanded: boolean;
  onToggleExpand: () => void;
  actorTier: SeatTier;
  actorCapabilities: SeatCapabilities;
  requiresReason: boolean;
  reason: string;
  isBusy: boolean;
  onToggleOverride: (
    seatCode: string,
    key: ConfigurableCapabilityKey,
    nextValue: boolean | null,
  ) => void;
  onReset: (seatCode: string) => void;
}) {
  const canManage = canActorManageTargetTier(actorTier, seat.tier);
  const lockLabel = getLockBadgeText(actorTier, seat.tier);
  const hasAnyOverride = CONFIGURABLE_CAPABILITIES.some(
    ({ key }) => seat.overrides[key] !== null && seat.overrides[key] !== undefined,
  );
  const resetWouldEscalate =
    hasAnyOverride &&
    wouldResetEscalate(seat.tier, tierPolicy, seat.overrides, lcConfig, actorCapabilities);
  const adminActive = hasAdminCapability(seat.effectiveCapabilities);
  const missingReason = requiresReason && reason.trim().length < 3;

  return (
    <article className="panel space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={onToggleExpand}
          className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-center justify-between gap-2 text-start"
        >
          <div className="flex flex-wrap items-center gap-2">
            {expanded ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-brand-text" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
            )}
            <span className="font-mono text-[15px] font-medium text-ink">{seat.seatCode}</span>
            <Badge>{TIER_LABELS[seat.tier]}</Badge>
            <Badge className="border-line bg-sunken text-muted tabular-nums">
              Rank {getTierRank(seat.tier)}
            </Badge>
            {adminActive && (
              <Badge className="border-brand-glow/35 bg-brand-soft text-brand-text">
                <Shield className="mr-1 h-3 w-3" aria-hidden="true" />
                Admin Access
              </Badge>
            )}
            {hasAnyOverride && (
              <Badge className="border-brand-glow/30 bg-brand-soft text-brand-text">
                Custom Override
              </Badge>
            )}
            {!canManage && (
              <Badge className="border-amber-400/35 bg-amber-500/15 text-amber-200">
                <Lock className="mr-1 h-3 w-3" aria-hidden="true" />
                {lockLabel}
              </Badge>
            )}
          </div>
          <CategoryCountPills caps={seat.effectiveCapabilities} />
        </button>

        {hasAnyOverride && canManage && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={isBusy || missingReason || resetWouldEscalate}
            title={
              resetWouldEscalate
                ? 'Resetting would restore a permission you do not personally hold.'
                : 'Reset all custom overrides to tier defaults'
            }
            onClick={() => onReset(seat.seatCode)}
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Reset to Tier
          </Button>
        )}
      </div>

      {expanded && (
        <div className="grid grid-cols-1 gap-3 border-t border-line pt-3 sm:grid-cols-2">
          {GROUPED_CAPABILITIES.map((group) => (
            <div
              key={group.key}
              className={`space-y-2 rounded-xl border border-line bg-sunken/70 p-3 ${
                group.key === 'Scoring' ? 'sm:col-span-2' : ''
              }`}
            >
              <p className="text-[12px] font-medium text-ink-soft">{group.label}</p>
              <div
                className={
                  group.key === 'Scoring' ? 'grid grid-cols-1 gap-1.5 sm:grid-cols-2' : 'space-y-1.5'
                }
              >
                {group.items.map(({ key, label, description }) => {
                  const overrideVal = seat.overrides[key];
                  const isOverridden = overrideVal !== null && overrideVal !== undefined;
                  const effective = seat.effectiveCapabilities[key];
                  const escalationLocked =
                    !actorCapabilities.canSeeSuperAdmin &&
                    !effective &&
                    !actorCapabilities[key];
                  const locked = !canManage || escalationLocked;
                  const tooltip = !canManage
                    ? lockLabel
                    : escalationLocked
                      ? 'You can only grant permissions you personally hold.'
                      : missingReason
                        ? 'Enter a System Audit Reason (3+ chars) above first.'
                        : `${seat.seatCode} · ${label} — ${description}`;

                  return (
                    <div key={key} className="flex items-center justify-between gap-2">
                      <span
                        className="min-w-0 truncate text-[13px] text-ink-soft"
                        title={description}
                      >
                        {label}
                      </span>
                      <CapabilityTogglePill
                        enabled={effective}
                        locked={locked}
                        overridden={isOverridden}
                        ariaLabel={`${label} for ${seat.seatCode}`}
                        tooltip={tooltip}
                        disabled={isBusy || missingReason}
                        onClick={() => onToggleOverride(seat.seatCode, key, !effective)}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}

export function PermissionsMatrixPanel({
  overview,
  actorTier,
  actorCapabilities,
  requiresReason,
  reason,
  onReasonChange,
  focusTarget,
  isBusy,
  onUpdateTier,
  onUpdateSeatOverride,
  onResetSeatOverride,
}: PermissionsMatrixPanelProps) {
  const [subView, setSubView] = useState<PermissionsSubView>('ladder');
  const [seatSearch, setSeatSearch] = useState('');
  const [seatFilter, setSeatFilter] = useState<SeatQuickFilter>('all');
  const [expandedTiers, setExpandedTiers] = useState<Record<string, boolean>>({});
  const [expandedSeats, setExpandedSeats] = useState<Record<string, boolean>>({});
  const [memberInitialSearch, setMemberInitialSearch] = useState('');

  const { containerRef: switcherRef, registerItem, pillStyle } = useSlidingPill(subView);

  useEffect(() => {
    if (!focusTarget) return;
    setSubView(focusTarget.subView);
    if (focusTarget.subView === 'seats') {
      setSeatFilter('all');
      setSeatSearch(focusTarget.query);
      setExpandedSeats((prev) => ({ ...prev, [focusTarget.query]: true }));
    } else {
      setMemberInitialSearch(focusTarget.query);
    }
  }, [focusTarget]);

  const tierPolicyByTier = useMemo(() => {
    const map = new Map<VisibleSeatTier, TierPolicyView>();
    for (const policy of overview.tiers) {
      map.set(policy.tier, policy);
    }
    return map;
  }, [overview.tiers]);

  const sortedTiers = useMemo(
    () => [...overview.tiers].sort((a, b) => getTierRank(b.tier) - getTierRank(a.tier)),
    [overview.tiers],
  );

  const allTiersExpanded =
    sortedTiers.length > 0 && sortedTiers.every((t) => Boolean(expandedTiers[t.tier]));

  const toggleAllTiers = () => {
    if (allTiersExpanded) {
      setExpandedTiers({});
    } else {
      const next: Record<string, boolean> = {};
      for (const policy of sortedTiers) next[policy.tier] = true;
      setExpandedTiers(next);
    }
  };

  const filteredSeats = useMemo(() => {
    const q = seatSearch.trim().toLowerCase();
    return [...overview.seats]
      .filter((seat) => {
        if (seatFilter === 'admin' && !hasAdminCapability(seat.effectiveCapabilities)) {
          return false;
        }
        if (
          seatFilter === 'custom' &&
          !CONFIGURABLE_CAPABILITIES.some(
            ({ key }) => seat.overrides[key] !== null && seat.overrides[key] !== undefined,
          )
        ) {
          return false;
        }
        if (!q) return true;
        return (
          seat.seatCode.toLowerCase().includes(q) ||
          seat.tier.toLowerCase().includes(q) ||
          TIER_LABELS[seat.tier].toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const rankDiff = getTierRank(b.tier) - getTierRank(a.tier);
        return rankDiff !== 0 ? rankDiff : a.seatCode.localeCompare(b.seatCode);
      });
  }, [overview.seats, seatFilter, seatSearch]);

  return (
    <div className="space-y-4">
      <div className="panel flex flex-wrap items-center justify-between gap-3 p-3.5 sm:px-5">
        <div className="flex items-center gap-2 text-[14px] font-medium text-ink">
          <Shield className="h-4 w-4 text-brand-text" aria-hidden="true" />
          <span>Access &amp; Permissions</span>
        </div>

        <div
          ref={switcherRef}
          role="tablist"
          aria-label="Permission management views"
          className="relative flex flex-wrap items-center gap-1 rounded-full border border-line bg-sunken p-1"
        >
          <span
            aria-hidden="true"
            style={{
              ...pillStyle,
              boxShadow: '0 0 16px -6px rgb(229 162 36 / 0.65)',
            }}
          />
          {SUB_VIEWS.map((view) => {
            const active = subView === view.id;
            return (
              <button
                key={view.id}
                ref={registerItem(view.id)}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubView(view.id)}
                className={`press relative z-10 min-h-9 cursor-pointer rounded-full px-3.5 text-[12px] transition-colors ${
                  active
                    ? 'font-semibold text-brand-ink'
                    : 'font-medium text-muted hover:text-ink'
                }`}
              >
                {view.label}
              </button>
            );
          })}
        </div>
      </div>

      {subView === 'ladder' && (
        <div className="space-y-3">
          {actorTier === 'super_admin' && (
            <article className="panel-glow flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
              <div className="flex flex-wrap items-center gap-2">
                <Shield className="h-4 w-4 text-brand-text" aria-hidden="true" />
                <h4 className="text-[15px] font-medium text-ink">SuperAdmin (Hidden Root)</h4>
                <Badge className="border-brand-glow/35 bg-brand-soft text-brand-text tabular-nums">
                  Rank 100
                </Badge>
                <Badge className="border-emerald-400/35 bg-emerald-500/20 text-emerald-200">
                  All 13/13 Active
                </Badge>
              </div>
              <p className="text-[12px] text-muted">
                Immutable &amp; hidden from all directories and non-root audit logs.
              </p>
            </article>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <p className="text-[13px] text-muted">
              Ordered highest to lowest authority. Click any tier to expand and edit permissions
              for strictly lower ranks.
            </p>
            <Button type="button" size="sm" variant="ghost" onClick={toggleAllTiers}>
              {allTiersExpanded ? 'Collapse All' : 'Expand All'}
            </Button>
          </div>

          {sortedTiers.map((policy) => (
            <TierLadderCard
              key={policy.tier}
              policy={policy}
              expanded={Boolean(expandedTiers[policy.tier])}
              onToggleExpand={() =>
                setExpandedTiers((prev) => ({ ...prev, [policy.tier]: !prev[policy.tier] }))
              }
              actorTier={actorTier}
              actorCapabilities={actorCapabilities}
              requiresReason={requiresReason}
              reason={reason}
              isBusy={isBusy}
              onToggle={(tier, key, nextValue) => {
                onUpdateTier(tier, {
                  [key]: nextValue,
                  ...(reason.trim() ? { reason: reason.trim() } : {}),
                });
              }}
            />
          ))}
        </div>
      )}

      {subView === 'seats' && (
        <div className="space-y-3">
          <div className="panel space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-[15px] font-medium text-ink">Official Seat Overrides</h3>
                <p className="text-[13px] text-muted">
                  Override individual seats (gold dot) without changing their entire tier.
                </p>
              </div>
              <div className="flex w-full items-center gap-2 sm:w-44">
                <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Search official seats"
                  placeholder="Search seats..."
                  value={seatSearch}
                  onChange={(e) => setSeatSearch(e.target.value)}
                  className="field"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {SEAT_FILTERS.map((opt) => {
                const active = seatFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSeatFilter(opt.id)}
                    className={`press min-h-9 cursor-pointer rounded-full border px-3 text-[12px] transition-colors ${
                      active
                        ? 'border-brand-glow/35 bg-brand-soft font-semibold text-brand-text'
                        : 'border-line bg-sunken font-medium text-muted hover:text-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {filteredSeats.length === 0 ? (
            <div className="panel p-6 text-center text-[14px] text-muted">
              No official seats match your filter or search.
            </div>
          ) : (
            filteredSeats.map((seat) => (
              <SeatOverrideCard
                key={seat.seatCode}
                seat={seat}
                tierPolicy={tierPolicyByTier.get(seat.tier)}
                lcConfig={overview.lcConfig}
                expanded={Boolean(expandedSeats[seat.seatCode])}
                onToggleExpand={() =>
                  setExpandedSeats((prev) => ({
                    ...prev,
                    [seat.seatCode]: !prev[seat.seatCode],
                  }))
                }
                actorTier={actorTier}
                actorCapabilities={actorCapabilities}
                requiresReason={requiresReason}
                reason={reason}
                isBusy={isBusy}
                onToggleOverride={(seatCode, key, nextValue) => {
                  onUpdateSeatOverride(seatCode, {
                    [key]: nextValue,
                    ...(reason.trim() ? { reason: reason.trim() } : {}),
                  });
                }}
                onReset={(seatCode) => {
                  onResetSeatOverride(seatCode, reason.trim() || undefined);
                }}
              />
            ))
          )}
        </div>
      )}

      {subView === 'members' && (
        <Suspense
          fallback={
            <div className="panel space-y-3 p-5" aria-busy="true">
              <div className="skeleton h-5 w-44" />
              <div className="skeleton h-16 w-full" />
              <div className="skeleton h-16 w-full" />
            </div>
          }
        >
          <LazyMemberAccessPanel
            actorTier={actorTier}
            actorCapabilities={actorCapabilities}
            tiers={overview.tiers}
            lcConfig={overview.lcConfig}
            requiresReason={requiresReason}
            reason={reason}
            onReasonChange={onReasonChange}
            initialSearch={memberInitialSearch}
          />
        </Suspense>
      )}
    </div>
  );
}
