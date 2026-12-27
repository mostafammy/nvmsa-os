import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, ShieldCheck } from 'lucide-react';
import { LazyMotion, MotionConfig, m } from 'motion/react';
import {
  canActorManageTargetTier,
  CANONICAL_ORG_UNITS,
  getTierRank,
  TIER_LABELS,
  type AccentToken,
  type VisibleSeatTier,
} from '@shared/constants';
import type {
  GovernanceAuditTargetType,
  OrgUnit,
  PatchOrgUnitInput,
  UpdateLcConfigInput,
  UpdateSeatInput,
  UpdateSeatOverrideInput,
  UpdateSeatScopeInput,
  UpdateTierPolicyInput,
  UpsertOrgUnitInput,
} from '@shared/types';
import { useToast } from '../../../app/providers';
import { useSession } from '../../../core/auth/useSession';
import { MOTION_EASE } from '../../../core/motion/tokens';
import { useSlidingPill } from '../../../core/motion/useSlidingPill';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';
import {
  adminKeys,
  createAdminOrgUnit,
  fetchAdminAuditLogs,
  fetchAdminConfig,
  fetchAdminOrgUnits,
  fetchAdminPermissions,
  fetchAdminSeats,
  resetAdminSeatOverride,
  updateAdminConfig,
  updateAdminOrgUnit,
  updateAdminSeat,
  updateAdminSeatOverride,
  updateAdminSeatScope,
  updateAdminTierPolicy,
} from '../api/admin.queries';
import { GovernanceAuditPanel } from '../components/GovernanceAuditPanel';
import { LcControlsPanel } from '../components/LcControlsPanel';
import { OrgUnitsPanel } from '../components/OrgUnitsPanel';
import {
  PermissionsMatrixPanel,
  type PermissionsFocusTarget,
} from '../components/PermissionsMatrixPanel';
import { SeatRowCard } from '../components/SeatRowCard';
import { SUPER_ADMIN_REASON_PRESETS } from '../utils/admin-ui.helpers';

const loadDomAnimation = () =>
  import('../../../core/motion/domAnimation').then((mod) => mod.default);

type AdminTabId = 'permissions' | 'controls' | 'seats' | 'units' | 'audit';

const FALLBACK_UNITS: OrgUnit[] = [
  ...CANONICAL_ORG_UNITS.map((unit) => ({
    id: unit.code,
    code: unit.code,
    name: unit.name,
    kind: unit.kind,
    accentToken: unit.accentToken,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  })),
  {
    id: 'EB',
    code: 'EB',
    name: 'Executive Board',
    kind: 'BOARD',
    accentToken: 'indigo',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

function QueryErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="panel space-y-3 border-red-400/35 bg-red-500/15 p-6 text-center text-[14px] text-red-200"
    >
      <p>{message}</p>
      <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

export function AdminPage() {
  const { user, refreshSession } = useSession();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const canManagePermissions = Boolean(user?.capabilities.canManagePermissions);
  const canManageConfig = Boolean(user?.capabilities.canManageConfig);
  const canManageSeats = Boolean(user?.capabilities.canManageSeats);
  const canManageOrgUnits = Boolean(user?.capabilities.canManageOrgUnits);
  const canApproveScores = Boolean(user?.capabilities.canApproveScores);
  const canManageScoringRegistry = Boolean(user?.capabilities.canManageScoringRegistry);
  const requiresReason = user?.tier === 'super_admin';

  const tabs = useMemo(() => {
    const items: Array<{ id: AdminTabId; label: string }> = [];
    if (canManagePermissions) {
      items.push({ id: 'permissions', label: 'Access & Permissions' });
    }
    if (canManageConfig) {
      items.push({ id: 'controls', label: 'LC Controls' });
    }
    if (canManageSeats) {
      items.push({ id: 'seats', label: 'Official Seats' });
    }
    if (canManageOrgUnits) {
      items.push({ id: 'units', label: 'Org Units' });
    }
    if (canManageConfig) {
      items.push({ id: 'audit', label: 'Audit Log' });
    }
    return items;
  }, [canManageConfig, canManageOrgUnits, canManagePermissions, canManageSeats]);

  const [selectedTab, setSelectedTab] = useState<AdminTabId | null>(null);
  const [auditReason, setAuditReason] = useState('');
  const [focusTarget, setFocusTarget] = useState<PermissionsFocusTarget | null>(null);
  const [auditFilter, setAuditFilter] = useState<'' | GovernanceAuditTargetType>('');

  const activeTab =
    selectedTab && tabs.some((t) => t.id === selectedTab)
      ? selectedTab
      : (tabs[0]?.id ?? 'permissions');
  const { containerRef: tabsRef, registerItem, pillStyle } = useSlidingPill(activeTab);

  const permissionsQuery = useQuery({
    queryKey: adminKeys.permissions,
    queryFn: fetchAdminPermissions,
    enabled: canManagePermissions,
  });

  const configOnlyQuery = useQuery({
    queryKey: adminKeys.config,
    queryFn: fetchAdminConfig,
    enabled: canManageConfig && !canManagePermissions,
  });

  const seatsQuery = useQuery({
    queryKey: adminKeys.seats,
    queryFn: fetchAdminSeats,
    enabled: canManageSeats,
  });

  const unitsQuery = useQuery({
    queryKey: adminKeys.orgUnits,
    queryFn: fetchAdminOrgUnits,
    enabled: canManageOrgUnits,
  });

  const auditQuery = useQuery({
    queryKey: adminKeys.auditLogs({ targetType: auditFilter || undefined, limit: 60 }),
    queryFn: () => fetchAdminAuditLogs({ targetType: auditFilter || undefined, limit: 60 }),
    enabled: canManageConfig && activeTab === 'audit',
  });

  const syncAfterGovernanceWrite = (invalidateCalendar = false) => {
    void queryClient.invalidateQueries({ queryKey: adminKeys.permissions });
    void queryClient.invalidateQueries({ queryKey: adminKeys.config });
    void queryClient.invalidateQueries({ queryKey: adminKeys.seats });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'members'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    if (invalidateCalendar) {
      void queryClient.invalidateQueries({ queryKey: ['calendar', 'month'] });
    }
    void refreshSession();
  };

  const configMutation = useMutation({
    mutationFn: (payload: UpdateLcConfigInput) => updateAdminConfig(payload),
    onSuccess: (updated) => {
      pushToast(
        updated.officerBookingEnabled
          ? 'LC policies saved (Officer booking active)'
          : 'LC policies saved (EB-only freeze active)',
        'success',
      );
      syncAfterGovernanceWrite(true);
    },
    onError: (err) => {
      pushToast(err instanceof Error ? err.message : 'Could not update LC policies', 'error');
    },
  });

  const tierPolicyMutation = useMutation({
    mutationFn: ({ tier, payload }: { tier: VisibleSeatTier; payload: UpdateTierPolicyInput }) =>
      updateAdminTierPolicy(tier, payload),
    onSuccess: (updated) => {
      pushToast(`Updated ${TIER_LABELS[updated.tier]} permissions`, 'success');
      syncAfterGovernanceWrite(true);
    },
    onError: (err) => {
      pushToast(err instanceof Error ? err.message : 'Tier policy update failed', 'error');
    },
  });

  const seatOverrideMutation = useMutation({
    mutationFn: ({ seatCode, payload }: { seatCode: string; payload: UpdateSeatOverrideInput }) =>
      updateAdminSeatOverride(seatCode, payload),
    onSuccess: (updated) => {
      pushToast(`Updated ${updated.seatCode} permission override`, 'success');
      syncAfterGovernanceWrite(true);
    },
    onError: (err) => {
      pushToast(err instanceof Error ? err.message : 'Seat override update failed', 'error');
    },
  });

  const resetSeatOverrideMutation = useMutation({
    mutationFn: ({ seatCode, reason }: { seatCode: string; reason?: string }) =>
      resetAdminSeatOverride(seatCode, reason),
    onSuccess: (_res, vars) => {
      pushToast(`Reset ${vars.seatCode} to tier defaults`, 'success');
      syncAfterGovernanceWrite(true);
    },
    onError: (err) => {
      pushToast(err instanceof Error ? err.message : 'Could not reset seat override', 'error');
    },
  });

  const seatMutation = useMutation({
    mutationFn: ({ seatCode, payload }: { seatCode: string; payload: UpdateSeatInput }) =>
      updateAdminSeat(seatCode, payload),
    onSuccess: (updated) => {
      pushToast(`Updated ${updated.seatCode} (${updated.assignedEmail})`, 'success');
      syncAfterGovernanceWrite(false);
    },
    onError: (err) => {
      pushToast(err instanceof Error ? err.message : 'Seat update failed', 'error');
    },
  });

  const seatScopeMutation = useMutation({
    mutationFn: ({ seatCode, payload }: { seatCode: string; payload: UpdateSeatScopeInput }) =>
      updateAdminSeatScope(seatCode, payload),
    onSuccess: (updated) => {
      pushToast(`Updated ${updated.seatCode} unit scope`, 'success');
      syncAfterGovernanceWrite(false);
    },
    onError: (err) => {
      pushToast(err instanceof Error ? err.message : 'Seat scope update failed', 'error');
    },
  });

  const updateUnitMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: PatchOrgUnitInput & { accentToken?: AccentToken };
    }) => updateAdminOrgUnit(id, payload),
    onSuccess: (updated) => {
      pushToast(`Updated ${updated.code}`, 'success');
      void queryClient.invalidateQueries({ queryKey: adminKeys.orgUnits });
      void queryClient.invalidateQueries({ queryKey: ['calendar', 'month'] });
    },
    onError: (err) => {
      pushToast(err instanceof Error ? err.message : 'Org unit update failed', 'error');
    },
  });

  const createUnitMutation = useMutation({
    mutationFn: (input: UpsertOrgUnitInput) => createAdminOrgUnit(input),
    onSuccess: (created) => {
      pushToast(`Added organization unit ${created.code}`, 'success');
      void queryClient.invalidateQueries({ queryKey: adminKeys.orgUnits });
      void queryClient.invalidateQueries({ queryKey: ['calendar', 'month'] });
    },
    onError: (err) => {
      pushToast(err instanceof Error ? err.message : 'Could not add org unit', 'error');
    },
  });

  const overrideExceptionCount = useMemo(() => {
    const seats = permissionsQuery.data?.seats ?? [];
    return seats.filter(
      (s) => s.overrides.canBookSlots !== null && s.overrides.canBookSlots !== undefined,
    ).length;
  }, [permissionsQuery.data?.seats]);

  const adminHolders = useMemo(() => {
    const holders = permissionsQuery.data?.adminHolders ?? [];
    return holders.filter((h) => (h.tier as string) !== 'super_admin');
  }, [permissionsQuery.data?.adminHolders]);

  const activeSeatCount = useMemo(() => {
    if (seatsQuery.data) {
      return seatsQuery.data.filter((s) => s.isActive).length;
    }
    return permissionsQuery.data?.seats.length ?? 0;
  }, [permissionsQuery.data?.seats.length, seatsQuery.data]);

  const authorityBadge = useMemo(() => {
    if (!user) return 'Unknown';
    if (user.tier === 'super_admin') return 'System · Platform · Rank 100';
    const displayLabel =
      user.seatCode && user.seatCode !== 'MEMBER'
        ? user.seatCode
        : TIER_LABELS[user.tier];
    return `${displayLabel} · Rank ${getTierRank(user.tier)}`;
  }, [user]);

  const activeLcConfig = permissionsQuery.data?.lcConfig ?? configOnlyQuery.data;
  const lcConfigLoading = canManagePermissions
    ? permissionsQuery.isLoading
    : configOnlyQuery.isLoading;
  const lcConfigError = canManagePermissions
    ? permissionsQuery.isError
    : configOnlyQuery.isError;
  const lcConfigErrorMsg =
    (canManagePermissions ? permissionsQuery.error : configOnlyQuery.error) instanceof Error
      ? ((canManagePermissions ? permissionsQuery.error : configOnlyQuery.error) as Error).message
      : 'Failed to load LC governance policies.';

  const availableUnits = unitsQuery.data ?? FALLBACK_UNITS;
  const permissionsBusy =
    tierPolicyMutation.isPending ||
    seatOverrideMutation.isPending ||
    resetSeatOverrideMutation.isPending;
  const auditReasonValid = auditReason.trim().length >= 3;

  const jumpToHolder = (kind: 'SEAT' | 'MEMBER', label: string) => {
    setSelectedTab('permissions');
    setFocusTarget({
      subView: kind === 'SEAT' ? 'seats' : 'members',
      query: label,
      nonce: Date.now(),
    });
  };

  return (
    <LazyMotion features={loadDomAnimation} strict>
      <MotionConfig reducedMotion="user">
        <div className="animate-enter mx-auto max-w-5xl space-y-4 sm:space-y-5">
          {/* Executive Hero Command Card */}
          <section className="panel-glow space-y-4 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <ShieldCheck className="h-5 w-5 text-brand-text" aria-hidden="true" />
                  <h2 className="font-display text-[17px] font-medium text-ink">
                    Governance Control Center
                  </h2>
                  <Badge className="border-brand-glow/35 bg-brand-soft text-brand-text tabular-nums">
                    {authorityBadge}
                  </Badge>
                </div>
                <p className="text-[13px] text-muted">
                  {requiresReason
                    ? 'Full platform authority across all ranks, permissions, policies, seats, and org units.'
                    : 'Manage strictly lower authority ranks, operational policies, and assigned governance modules.'}
                </p>
              </div>

              {(canApproveScores || canManageScoringRegistry) && (
                <div className="flex flex-wrap items-center gap-2">
                  {canApproveScores && (
                    <Link
                      to="/scoring?tab=queue"
                      className="press inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-surface/80 px-3.5 text-[12px] font-medium text-ink-soft hover:text-ink"
                    >
                      <Award className="h-3.5 w-3.5 text-brand-text" aria-hidden="true" />
                      <span>Approval Queue</span>
                    </Link>
                  )}
                  {canManageScoringRegistry && (
                    <Link
                      to="/scoring?tab=registry"
                      className="press inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-surface/80 px-3.5 text-[12px] font-medium text-ink-soft hover:text-ink"
                    >
                      <Award className="h-3.5 w-3.5 text-brand-text" aria-hidden="true" />
                      <span>Score Registry</span>
                    </Link>
                  )}
                </div>
              )}
            </div>

            {/* 4-Tile Live KPI Grid */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-line bg-sunken/70 p-3">
                <p className="text-[12px] text-muted">Admin Holders</p>
                <p className="mt-1 font-mono text-[15px] font-semibold text-ink tabular-nums">
                  {canManagePermissions
                    ? permissionsQuery.isLoading
                      ? '—'
                      : `${adminHolders.length}`
                    : 'Restricted'}
                </p>
                <p className="text-[12px] text-muted">
                  {requiresReason ? '+ Hidden Root' : 'Visible seats & members'}
                </p>
              </div>

              <div className="rounded-xl border border-line bg-sunken/70 p-3">
                <p className="text-[12px] text-muted">Officer Booking</p>
                <p
                  className={`mt-1 font-mono text-[15px] font-semibold ${
                    !activeLcConfig
                      ? 'text-muted'
                      : activeLcConfig.officerBookingEnabled
                        ? 'text-emerald-200'
                        : 'text-amber-200'
                  }`}
                >
                  {!activeLcConfig
                    ? '—'
                    : activeLcConfig.officerBookingEnabled
                      ? 'Open'
                      : 'EB Freeze'}
                </p>
                <p className="text-[12px] text-muted">
                  {!activeLcConfig
                    ? 'Loading policy'
                    : activeLcConfig.relocationsEnabled
                      ? 'Relocations on'
                      : 'Relocations paused'}
                </p>
              </div>

              <div className="rounded-xl border border-line bg-sunken/70 p-3">
                <p className="text-[12px] text-muted">Scoring Engine</p>
                <p className="mt-1 truncate font-mono text-[15px] font-semibold text-ink">
                  {activeLcConfig?.activeScoringPeriod ?? '—'}
                </p>
                <p className="text-[12px] text-muted">
                  {!activeLcConfig
                    ? 'Loading policy'
                    : `${activeLcConfig.scoringAggregationMode === 'WEIGHTED_PILLAR' ? 'Weighted' : 'Raw'}${activeLcConfig.scoringSubmissionsEnabled ? '' : ' · Paused'}`}
                </p>
              </div>

              <div className="rounded-xl border border-line bg-sunken/70 p-3">
                <p className="text-[12px] text-muted">Official Seats</p>
                <p className="mt-1 font-mono text-[15px] font-semibold text-ink tabular-nums">
                  {activeSeatCount > 0 ? activeSeatCount : '—'}
                </p>
                <p className="text-[12px] text-muted tabular-nums">
                  {overrideExceptionCount > 0
                    ? `${overrideExceptionCount} booking override${overrideExceptionCount === 1 ? '' : 's'}`
                    : 'No booking exceptions'}
                </p>
              </div>
            </div>

            {/* Interactive "Who Has Admin Access" Strip */}
            {canManagePermissions && adminHolders.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
                <span className="text-[12px] font-medium text-muted">
                  Who Has Admin Access
                </span>
                {adminHolders.map((holder) => (
                  <button
                    key={`${holder.kind}-${holder.id}`}
                    type="button"
                    onClick={() => jumpToHolder(holder.kind, holder.label)}
                    title={`Inspect ${holder.label} (${TIER_LABELS[holder.tier]})${holder.hasCustomOverride ? ' · Custom override' : ''}`}
                    className="press inline-flex min-h-6 cursor-pointer items-center gap-1.5 rounded-full border border-brand-glow/35 bg-brand-soft px-2.5 font-mono text-[12px] font-medium text-brand-text hover:brightness-125"
                  >
                    <span>{holder.label}</span>
                    {holder.hasCustomOverride && (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-brand-glow"
                        aria-label="Custom override"
                      />
                    )}
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Persistent SuperAdmin Session Audit Reason Bar */}
          {requiresReason && (
            <section className="panel space-y-2.5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="superadmin-audit-reason" className="text-[13px] font-medium text-ink">
                  Platform Audit Reason (applies to every change you make)
                </label>
                <Badge
                  className={
                    auditReasonValid
                      ? 'border-emerald-400/35 bg-emerald-500/20 text-emerald-200'
                      : 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                  }
                >
                  {auditReasonValid ? 'Ready' : 'Required (3+ chars)'}
                </Badge>
              </div>
              <input
                id="superadmin-audit-reason"
                type="text"
                minLength={3}
                maxLength={280}
                placeholder="Describe why you are updating roles, permissions, seats, or policies..."
                value={auditReason}
                onChange={(e) => setAuditReason(e.target.value)}
                className="field"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {SUPER_ADMIN_REASON_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAuditReason(preset)}
                    className={`press min-h-9 cursor-pointer rounded-full border px-3 text-[12px] transition-colors ${
                      auditReason === preset
                        ? 'border-brand-glow/35 bg-brand-soft font-semibold text-brand-text'
                        : 'border-line bg-sunken font-medium text-muted hover:text-ink'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Primary Governance Section Tabs */}
          <div className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-5">
            <div
              ref={tabsRef}
              role="tablist"
              aria-label="Governance sections"
              className="relative flex flex-wrap items-center gap-1 rounded-full border border-line bg-sunken p-1"
            >
              <span
                aria-hidden="true"
                style={{
                  ...pillStyle,
                  boxShadow: '0 0 16px -6px rgb(229 162 36 / 0.65)',
                }}
              />
              {tabs.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    ref={registerItem(item.id)}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedTab(item.id)}
                    className={`press relative z-10 min-h-10 cursor-pointer rounded-full px-3.5 text-[13px] transition-colors ${
                      active
                        ? 'font-semibold text-brand-ink'
                        : 'font-medium text-muted hover:text-ink'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <m.div
            key={activeTab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: MOTION_EASE.enter }}
            style={{ willChange: 'transform, opacity' }}
          >
            {activeTab === 'permissions' && user && (
              <section>
                {permissionsQuery.isLoading ? (
                  <div className="panel space-y-3 p-5" aria-busy="true">
                    <div className="skeleton h-6 w-44" />
                    <div className="skeleton h-20 w-full" />
                  </div>
                ) : permissionsQuery.isError || !permissionsQuery.data ? (
                  <QueryErrorCard
                    message={
                      permissionsQuery.error instanceof Error
                        ? permissionsQuery.error.message
                        : 'Failed to load permissions overview.'
                    }
                    onRetry={() => void permissionsQuery.refetch()}
                  />
                ) : (
                  <PermissionsMatrixPanel
                    overview={permissionsQuery.data}
                    actorTier={user.tier}
                    actorCapabilities={user.capabilities}
                    requiresReason={requiresReason}
                    reason={auditReason}
                    onReasonChange={setAuditReason}
                    focusTarget={focusTarget}
                    isBusy={permissionsBusy}
                    onUpdateTier={(tier, payload) => {
                      tierPolicyMutation.mutate({ tier, payload });
                    }}
                    onUpdateSeatOverride={(seatCode, payload) => {
                      seatOverrideMutation.mutate({ seatCode, payload });
                    }}
                    onResetSeatOverride={(seatCode, reason) => {
                      resetSeatOverrideMutation.mutate({ seatCode, reason });
                    }}
                  />
                )}
              </section>
            )}

            {activeTab === 'controls' && (
              <section>
                {lcConfigLoading ? (
                  <div className="panel space-y-3 p-5" aria-busy="true">
                    <div className="skeleton h-6 w-44" />
                    <div className="skeleton h-20 w-full" />
                  </div>
                ) : lcConfigError || !activeLcConfig ? (
                  <QueryErrorCard
                    message={lcConfigErrorMsg}
                    onRetry={() =>
                      void (canManagePermissions
                        ? permissionsQuery.refetch()
                        : configOnlyQuery.refetch())
                    }
                  />
                ) : (
                  <LcControlsPanel
                    config={activeLcConfig}
                    requiresReason={requiresReason}
                    sharedReason={auditReason}
                    isBusy={configMutation.isPending}
                    overrideExceptionCount={overrideExceptionCount}
                    onSave={async (payload) => {
                      await configMutation.mutateAsync(payload);
                    }}
                  />
                )}
              </section>
            )}

            {activeTab === 'seats' && (
              <section className="space-y-3">
                {seatsQuery.isLoading ? (
                  <div className="space-y-3" aria-busy="true">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="panel space-y-3 p-5">
                        <div className="skeleton h-5 w-44" />
                        <div className="skeleton h-11 w-full" />
                      </div>
                    ))}
                  </div>
                ) : seatsQuery.isError ? (
                  <QueryErrorCard
                    message={
                      seatsQuery.error instanceof Error
                        ? seatsQuery.error.message
                        : 'Failed to load official seats.'
                    }
                    onRetry={() => void seatsQuery.refetch()}
                  />
                ) : (
                  seatsQuery.data?.map((seat) => {
                    const canManageThisSeat = user
                      ? canActorManageTargetTier(user.tier, seat.tier)
                      : false;
                    const isEqualRank =
                      Boolean(user) &&
                      user?.tier !== 'super_admin' &&
                      getTierRank(user!.tier) === getTierRank(seat.tier);
                    return (
                      <SeatRowCard
                        key={seat.seatCode}
                        seat={seat}
                        availableUnits={availableUnits}
                        requiresReason={requiresReason}
                        sharedReason={auditReason}
                        isBusy={seatMutation.isPending || seatScopeMutation.isPending}
                        canManageThisSeat={canManageThisSeat}
                        lockLabel={
                          isEqualRank ? 'Your Rank · Locked' : 'Higher Authority · Locked'
                        }
                        onSaveSeat={async (seatCode, payload) => {
                          await seatMutation.mutateAsync({ seatCode, payload });
                        }}
                        onSaveScope={async (seatCode, payload) => {
                          await seatScopeMutation.mutateAsync({ seatCode, payload });
                        }}
                      />
                    );
                  })
                )}
              </section>
            )}

            {activeTab === 'units' && (
              unitsQuery.isError ? (
                <QueryErrorCard
                  message={
                    unitsQuery.error instanceof Error
                      ? unitsQuery.error.message
                      : 'Failed to load organization units.'
                  }
                  onRetry={() => void unitsQuery.refetch()}
                />
              ) : (
                <OrgUnitsPanel
                  units={unitsQuery.data ?? []}
                  requiresReason={requiresReason}
                  sharedReason={auditReason}
                  isCreateBusy={createUnitMutation.isPending}
                  isUpdateBusy={updateUnitMutation.isPending}
                  onCreate={async (input) => {
                    await createUnitMutation.mutateAsync(input);
                  }}
                  onUpdate={async (id, payload) => {
                    await updateUnitMutation.mutateAsync({ id, payload });
                  }}
                />
              )
            )}

            {activeTab === 'audit' && (
              <GovernanceAuditPanel
                logs={auditQuery.data ?? []}
                isLoading={auditQuery.isLoading}
                isError={auditQuery.isError}
                errorMessage={
                  auditQuery.error instanceof Error
                    ? auditQuery.error.message
                    : undefined
                }
                onRetry={() => void auditQuery.refetch()}
                targetFilter={auditFilter}
                onTargetFilterChange={setAuditFilter}
              />
            )}
          </m.div>
        </div>
      </MotionConfig>
    </LazyMotion>
  );
}
