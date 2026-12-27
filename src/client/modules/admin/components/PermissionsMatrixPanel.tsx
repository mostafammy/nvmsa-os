import { lazy, Suspense, useMemo, useState } from 'react';
import { Lock, RotateCcw, Search, Shield } from 'lucide-react';
import {
  ADMIN_DASHBOARD_CAPABILITIES,
  canActorManageTargetTier,
  CONFIGURABLE_CAPABILITIES,
  getTierRank,
  resolveEffectiveCapabilities,
  TIER_LABELS,
  type CapabilityCategory,
  type ConfigurableCapabilityKey,
  type SeatCapabilities,
  type SeatTier,
  type VisibleSeatTier,
} from '@shared/constants';
import type {
  LcConfig,
  NullableConfigurableCapabilitiesDto,
  PermissionsOverviewResponse,
  SeatOverrideView,
  TierPolicyView,
  UpdateSeatOverrideInput,
  UpdateTierPolicyInput,
} from '@shared/types';
import { useSlidingPill } from '../../../core/motion/useSlidingPill';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';

type PermissionsSubView = 'ladder' | 'seats' | 'members';

const LazyMemberAccessPanel = lazy(() =>
  import('./MemberAccessPanel').then((mod) => ({ default: mod.MemberAccessPanel })),
);

const SUB_VIEWS: ReadonlyArray<{ id: PermissionsSubView; label: string }> = [
  { id: 'ladder', label: 'Authority Ladder' },
  { id: 'seats', label: 'Official Seats' },
  { id: 'members', label: 'Local Team & Members' },
];

const CATEGORY_ORDER: ReadonlyArray<{ key: CapabilityCategory; label: string }> = [
  { key: 'Governance', label: 'Admin & Governance' },
  { key: 'Calendar', label: 'Content Calendar' },
  { key: 'Scoring', label: 'Scoring Engine' },
];

const GROUPED_CAPABILITIES = CATEGORY_ORDER.map((cat) => ({
  ...cat,
  items: CONFIGURABLE_CAPABILITIES.filter((cap) => cap.category === cat.key),
}));

interface PermissionsMatrixPanelProps {
  overview: PermissionsOverviewResponse;
  actorTier: SeatTier;
  actorCapabilities: SeatCapabilities;
  requiresReason: boolean;
  isBusy: boolean;
  onUpdateTier: (tier: VisibleSeatTier, payload: UpdateTierPolicyInput) => void;
  onUpdateSeatOverride: (seatCode: string, payload: UpdateSeatOverrideInput) => void;
  onResetSeatOverride: (seatCode: string, reason?: string) => void;
}

function wouldResetEscalate(
  tier: VisibleSeatTier,
  tierPolicy: TierPolicyView | undefined,
  overrides: NullableConfigurableCapabilitiesDto,
  lcConfig: LcConfig,
  actorCapabilities: SeatCapabilities,
): boolean {
  if (actorCapabilities.canSeeSuperAdmin) return false;
  const current = resolveEffectiveCapabilities({
    tier,
    tierPolicy,
    seatOverride: overrides,
    lcConfig,
  });
  const baseline = resolveEffectiveCapabilities({
    tier,
    tierPolicy,
    seatOverride: null,
    lcConfig,
  });
  return CONFIGURABLE_CAPABILITIES.some(
    ({ key }) => !current[key] && baseline[key] && !actorCapabilities[key],
  );
}

function getLockBadgeText(actorTier: SeatTier, targetTier: SeatTier): string {
  if (actorTier !== 'super_admin' && getTierRank(actorTier) === getTierRank(targetTier)) {
    return 'Your Rank · Locked';
  }
  return 'Higher Authority · Locked';
}

function hasAdminCapability(
  caps: Record<ConfigurableCapabilityKey, boolean>,
): boolean {
  return ADMIN_DASHBOARD_CAPABILITIES.some((key) => caps[key]);
}

function CapabilityTogglePill({
  enabled,
  locked,
  overridden,
  tooltip,
  disabled,
  onClick,
}: {
  enabled: boolean;
  locked: boolean;
  overridden?: boolean;
  tooltip: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled || locked}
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
      {locked && <Lock className="h-3 w-3" />}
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

function TierLadderCard({
  policy,
  actorTier,
  actorCapabilities,
  requiresReason,
  reason,
  isBusy,
  onToggle,
}: {
  policy: TierPolicyView;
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-[15px] font-medium text-ink">{TIER_LABELS[policy.tier]}</h4>
          <Badge className="border-line bg-sunken text-muted">
            Rank {getTierRank(policy.tier)}
          </Badge>
          {adminActive && (
            <Badge className="border-brand-glow/35 bg-brand-soft text-brand-text">
              <Shield className="mr-1 h-3 w-3" />
              Admin Access
            </Badge>
          )}
          {!canManage && (
            <Badge className="border-amber-400/35 bg-amber-500/15 text-amber-200">
              <Lock className="mr-1 h-3 w-3" />
              {lockLabel}
            </Badge>
          )}
        </div>
        <span className="font-mono text-[12px] text-muted">{policy.tier}</span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {GROUPED_CAPABILITIES.map((group) => (
          <div
            key={group.key}
            className={`space-y-2 rounded-xl border border-line bg-sunken/70 p-3 ${
              group.key === 'Scoring' ? 'sm:col-span-2' : ''
            }`}
          >
            <p className="text-[12px] font-medium text-ink-soft">
              {group.label}
            </p>
            <div className={group.key === 'Scoring' ? 'grid grid-cols-1 gap-1.5 sm:grid-cols-2' : 'space-y-1.5'}>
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
                    : `${TIER_LABELS[policy.tier]} · ${label} — ${description}`;

                return (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="min-w-0 truncate text-[13px] text-ink-soft" title={description}>
                      {label}
                    </span>
                    <CapabilityTogglePill
                      enabled={enabled}
                      locked={locked}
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
    </article>
  );
}

function SeatOverrideCard({
  seat,
  tierPolicy,
  lcConfig,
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
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[15px] font-medium text-ink">{seat.seatCode}</span>
          <Badge>{TIER_LABELS[seat.tier]}</Badge>
          <Badge className="border-line bg-sunken text-muted">
            Rank {getTierRank(seat.tier)}
          </Badge>
          {adminActive && (
            <Badge className="border-brand-glow/35 bg-brand-soft text-brand-text">
              <Shield className="mr-1 h-3 w-3" />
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
              <Lock className="mr-1 h-3 w-3" />
              {lockLabel}
            </Badge>
          )}
        </div>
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
            <RotateCcw className="h-4 w-4" />
            Reset to Tier
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {GROUPED_CAPABILITIES.map((group) => (
          <div
            key={group.key}
            className={`space-y-2 rounded-xl border border-line bg-sunken/70 p-3 ${
              group.key === 'Scoring' ? 'sm:col-span-2' : ''
            }`}
          >
            <p className="text-[12px] font-medium text-ink-soft">
              {group.label}
            </p>
            <div className={group.key === 'Scoring' ? 'grid grid-cols-1 gap-1.5 sm:grid-cols-2' : 'space-y-1.5'}>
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
                    : `${seat.seatCode} · ${label} — ${description}`;

                return (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="min-w-0 truncate text-[13px] text-ink-soft" title={description}>
                      {label}
                    </span>
                    <CapabilityTogglePill
                      enabled={effective}
                      locked={locked}
                      overridden={isOverridden}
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
    </article>
  );
}

export function PermissionsMatrixPanel({
  overview,
  actorTier,
  actorCapabilities,
  requiresReason,
  isBusy,
  onUpdateTier,
  onUpdateSeatOverride,
  onResetSeatOverride,
}: PermissionsMatrixPanelProps) {
  const [subView, setSubView] = useState<PermissionsSubView>('ladder');
  const [reason, setReason] = useState('');
  const [seatSearch, setSeatSearch] = useState('');

  const { containerRef: switcherRef, registerItem, pillStyle } = useSlidingPill(subView);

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

  const filteredSeats = useMemo(() => {
    const q = seatSearch.trim().toLowerCase();
    return [...overview.seats]
      .filter((seat) => {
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
  }, [overview.seats, seatSearch]);

  return (
    <div className="space-y-4">
      {requiresReason && (
        <div className="panel p-4">
          <label htmlFor="perm-audit-reason" className="field-label">
            System Audit Reason (required before changing roles or permissions)
          </label>
          <input
            id="perm-audit-reason"
            type="text"
            minLength={3}
            maxLength={280}
            placeholder="Describe why tier, seat, or member permissions are changing..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="field"
          />
        </div>
      )}

      <div className="panel flex flex-wrap items-center justify-between gap-3 p-3.5 sm:px-5">
        <div className="flex items-center gap-2 text-[14px] font-medium text-ink">
          <Shield className="h-4 w-4 text-brand-text" />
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
          <p className="px-1 text-[13px] text-muted">
            Ordered highest to lowest authority. You can edit strictly lower ranks and only grant
            permissions you personally hold.
          </p>
          {sortedTiers.map((policy) => (
            <TierLadderCard
              key={policy.tier}
              policy={policy}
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
          <div className="panel flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <h3 className="text-[15px] font-medium text-ink">Official Seat Overrides</h3>
              <p className="text-[13px] text-muted">
                Override individual seats (gold dot) without changing their entire tier.
              </p>
            </div>
            <div className="flex w-full items-center gap-2 sm:w-44">
              <Search className="h-4 w-4 shrink-0 text-muted" />
              <input
                type="search"
                aria-label="Search official seats"
                placeholder="Search seat code or tier..."
                value={seatSearch}
                onChange={(e) => setSeatSearch(e.target.value)}
                className="field"
              />
            </div>
          </div>

          {filteredSeats.length === 0 ? (
            <div className="panel p-6 text-center text-[14px] text-muted">
              No official seats match your search.
            </div>
          ) : (
            filteredSeats.map((seat) => (
              <SeatOverrideCard
                key={seat.seatCode}
                seat={seat}
                tierPolicy={tierPolicyByTier.get(seat.tier)}
                lcConfig={overview.lcConfig}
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
            onReasonChange={setReason}
          />
        </Suspense>
      )}
    </div>
  );
}
