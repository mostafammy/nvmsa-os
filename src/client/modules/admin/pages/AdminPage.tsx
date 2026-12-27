import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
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
import { PermissionsMatrixPanel } from '../components/PermissionsMatrixPanel';
import { SeatRowCard } from '../components/SeatRowCard';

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

export function AdminPage() {
  const { user, refreshSession } = useSession();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const canManagePermissions = Boolean(user?.capabilities.canManagePermissions);
  const canManageConfig = Boolean(user?.capabilities.canManageConfig);
  const canManageSeats = Boolean(user?.capabilities.canManageSeats);
  const canManageOrgUnits = Boolean(user?.capabilities.canManageOrgUnits);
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
  const activeTab =
    selectedTab && tabs.some((t) => t.id === selectedTab)
      ? selectedTab
      : (tabs[0]?.id ?? 'permissions');
  const { containerRef: tabsRef, registerItem, pillStyle } = useSlidingPill(activeTab);

  const [auditFilter, setAuditFilter] = useState<'' | GovernanceAuditTargetType>('');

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

  const authorityBadge = useMemo(() => {
    if (!user) return 'Unknown';
    if (user.tier === 'super_admin') return 'System · Platform';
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

  const availableUnits = unitsQuery.data ?? FALLBACK_UNITS;
  const permissionsBusy =
    tierPolicyMutation.isPending ||
    seatOverrideMutation.isPending ||
    resetSeatOverrideMutation.isPending;

  return (
    <LazyMotion features={loadDomAnimation} strict>
      <MotionConfig reducedMotion="user">
        <div className="animate-enter mx-auto max-w-5xl space-y-4 sm:space-y-5">
          <div className="panel space-y-3 px-4 py-3.5 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 text-[14px] text-ink-soft">
                <ShieldCheck className="h-5 w-5 text-brand-text" />
                <span className="font-medium">Governance Control Center</span>
                <Badge className="border-brand-glow/35 bg-brand-soft text-brand-text">
                  {authorityBadge}
                </Badge>
              </div>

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

            {canManagePermissions && adminHolders.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
                <span className="text-[12px] font-medium text-muted">
                  Who Has Admin Access
                </span>
                {adminHolders.map((holder) => (
                  <span
                    key={`${holder.kind}-${holder.id}`}
                    title={`${TIER_LABELS[holder.tier]}${holder.hasCustomOverride ? ' · Custom override' : ''}`}
                    className="inline-flex min-h-6 items-center gap-1.5 rounded-full border border-brand-glow/35 bg-brand-soft px-2.5 font-mono text-[12px] font-medium text-brand-text"
                  >
                    <span>{holder.label}</span>
                    {holder.hasCustomOverride && (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-brand-glow"
                        aria-label="Custom override"
                      />
                    )}
                  </span>
                ))}
              </div>
            )}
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
                {permissionsQuery.isLoading || !permissionsQuery.data ? (
                  <div className="panel space-y-3 p-5" aria-busy="true">
                    <div className="skeleton h-6 w-44" />
                    <div className="skeleton h-20 w-full" />
                  </div>
                ) : (
                  <PermissionsMatrixPanel
                    overview={permissionsQuery.data}
                    actorTier={user.tier}
                    actorCapabilities={user.capabilities}
                    requiresReason={requiresReason}
                    isBusy={permissionsBusy}
                    onUpdateTier={async (tier, payload) => {
                      await tierPolicyMutation.mutateAsync({ tier, payload });
                    }}
                    onUpdateSeatOverride={async (seatCode, payload) => {
                      await seatOverrideMutation.mutateAsync({ seatCode, payload });
                    }}
                    onResetSeatOverride={async (seatCode, reason) => {
                      await resetSeatOverrideMutation.mutateAsync({ seatCode, reason });
                    }}
                  />
                )}
              </section>
            )}

            {activeTab === 'controls' && (
              <section>
                {lcConfigLoading || !activeLcConfig ? (
                  <div className="panel space-y-3 p-5" aria-busy="true">
                    <div className="skeleton h-6 w-44" />
                    <div className="skeleton h-20 w-full" />
                  </div>
                ) : (
                  <LcControlsPanel
                    config={activeLcConfig}
                    requiresReason={requiresReason}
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
              <OrgUnitsPanel
                units={unitsQuery.data ?? []}
                requiresReason={requiresReason}
                isCreateBusy={createUnitMutation.isPending}
                isUpdateBusy={updateUnitMutation.isPending}
                onCreate={async (input) => {
                  await createUnitMutation.mutateAsync(input);
                }}
                onUpdate={async (id, payload) => {
                  await updateUnitMutation.mutateAsync({ id, payload });
                }}
              />
            )}

            {activeTab === 'audit' && (
              <GovernanceAuditPanel
                logs={auditQuery.data ?? []}
                isLoading={auditQuery.isLoading}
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
