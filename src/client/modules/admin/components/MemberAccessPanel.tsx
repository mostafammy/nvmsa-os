import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Lock,
  RotateCcw,
  Search,
  Shield,
  SlidersHorizontal,
} from 'lucide-react';
import {
  canActorChangeMemberRole,
  canActorManageTargetTier,
  CONFIGURABLE_CAPABILITIES,
  getTierRank,
  MEMBER_ROLE_TIERS,
  resolveEffectiveCapabilities,
  TIER_LABELS,
  type CapabilityCategory,
  type ConfigurableCapabilityKey,
  type MemberRoleTier,
  type SeatCapabilities,
  type SeatTier,
  type VisibleSeatTier,
} from '@shared/constants';
import type {
  AdminMemberAccessView,
  AdminMembersQuery,
  LcConfig,
  NullableConfigurableCapabilitiesDto,
  TierPolicyView,
  UpdateMemberOverrideInput,
  UpdateMemberRoleInput,
} from '@shared/types';
import { useToast } from '../../../app/providers';
import { useSession } from '../../../core/auth/useSession';
import { useSlidingPill } from '../../../core/motion/useSlidingPill';
import { Badge } from '../../../ui/Badge';
import { BottomSheet } from '../../../ui/BottomSheet';
import { Button } from '../../../ui/Button';
import {
  adminKeys,
  fetchAdminMembers,
  resetAdminMemberOverride,
  updateAdminMemberOverride,
  updateAdminMemberRole,
} from '../api/admin.queries';

type MemberFilterId = 'all' | MemberRoleTier | 'custom';

const FILTER_OPTIONS: ReadonlyArray<{ id: MemberFilterId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'general_assistant', label: 'General Assistants' },
  { id: 'coordinator', label: 'Coordinators' },
  { id: 'member', label: 'Members' },
  { id: 'custom', label: 'Custom Access' },
];

const CATEGORY_ORDER: ReadonlyArray<{ key: CapabilityCategory; label: string }> = [
  { key: 'Governance', label: 'Admin & Governance' },
  { key: 'Calendar', label: 'Content Calendar' },
  { key: 'Scoring', label: 'Scoring Engine' },
];

const GOVERNANCE_KEYS: ReadonlySet<ConfigurableCapabilityKey> = new Set(
  CONFIGURABLE_CAPABILITIES.filter((c) => c.category === 'Governance').map((c) => c.key),
);

function hasCustomOverride(member: AdminMemberAccessView): boolean {
  return CONFIGURABLE_CAPABILITIES.some(
    ({ key }) => member.overrides[key] !== null && member.overrides[key] !== undefined,
  );
}

function getLockBadgeText(actorTier: SeatTier, targetTier: SeatTier): string {
  if (actorTier !== 'super_admin' && getTierRank(actorTier) === getTierRank(targetTier)) {
    return 'Your Rank · Locked';
  }
  return 'Higher Authority · Locked';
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

interface MemberAccessPanelProps {
  actorTier: SeatTier;
  actorCapabilities: SeatCapabilities;
  tiers: TierPolicyView[];
  lcConfig: LcConfig;
  requiresReason: boolean;
  reason: string;
  onReasonChange: (next: string) => void;
}

export function MemberAccessPanel({
  actorTier,
  actorCapabilities,
  tiers,
  lcConfig,
  requiresReason,
  reason,
  onReasonChange,
}: MemberAccessPanelProps) {
  const { pushToast } = useToast();
  const { refreshSession } = useSession();
  const queryClient = useQueryClient();

  const [filter, setFilter] = useState<MemberFilterId>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [drawerMemberId, setDrawerMemberId] = useState<string | null>(null);
  const [drawerOrigin, setDrawerOrigin] = useState<HTMLElement | null>(null);
  const [pendingGovGrant, setPendingGovGrant] = useState<{
    key: ConfigurableCapabilityKey;
    label: string;
  } | null>(null);

  const { containerRef: filterRef, registerItem, pillStyle } = useSlidingPill(filter);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const queryParams = useMemo<AdminMembersQuery>(() => {
    const params: AdminMembersQuery = { limit: 150 };
    if (debouncedSearch) params.q = debouncedSearch;
    if (filter === 'general_assistant' || filter === 'coordinator' || filter === 'member') {
      params.roleTier = filter;
    } else if (filter === 'custom') {
      params.customOnly = true;
    }
    return params;
  }, [debouncedSearch, filter]);

  const membersQuery = useQuery({
    queryKey: adminKeys.members(queryParams),
    queryFn: () => fetchAdminMembers(queryParams),
  });

  const invalidateAfterMemberWrite = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'members'] });
    void queryClient.invalidateQueries({ queryKey: adminKeys.permissions });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    void refreshSession();
  };

  const roleMutation = useMutation({
    mutationFn: ({ memberId, payload }: { memberId: string; payload: UpdateMemberRoleInput }) =>
      updateAdminMemberRole(memberId, payload),
    onSuccess: (updated) => {
      pushToast(`Updated ${updated.fullName} to ${TIER_LABELS[updated.roleTier]}`, 'success');
      invalidateAfterMemberWrite();
    },
    onError: (err) => {
      pushToast(err instanceof Error ? err.message : 'Could not update member role', 'error');
    },
  });

  const overrideMutation = useMutation({
    mutationFn: ({
      memberId,
      payload,
    }: {
      memberId: string;
      payload: UpdateMemberOverrideInput;
    }) => updateAdminMemberOverride(memberId, payload),
    onSuccess: (updated) => {
      pushToast(`Updated permissions for ${updated.fullName}`, 'success');
      setPendingGovGrant(null);
      invalidateAfterMemberWrite();
    },
    onError: (err) => {
      pushToast(
        err instanceof Error ? err.message : 'Could not update member permissions',
        'error',
      );
    },
  });

  const resetMutation = useMutation({
    mutationFn: ({ memberId, auditReason }: { memberId: string; auditReason?: string }) =>
      resetAdminMemberOverride(memberId, auditReason),
    onSuccess: () => {
      pushToast('Reset member permissions to role defaults', 'success');
      setPendingGovGrant(null);
      invalidateAfterMemberWrite();
    },
    onError: (err) => {
      pushToast(err instanceof Error ? err.message : 'Could not reset member overrides', 'error');
    },
  });

  const groupedCapabilities = useMemo(
    () =>
      CATEGORY_ORDER.map((cat) => ({
        ...cat,
        items: CONFIGURABLE_CAPABILITIES.filter((cap) => cap.category === cat.key),
      })),
    [],
  );

  const tierPolicyByTier = useMemo(() => {
    const map = new Map<VisibleSeatTier, TierPolicyView>();
    for (const policy of tiers) {
      map.set(policy.tier, policy);
    }
    return map;
  }, [tiers]);

  const members = useMemo(() => membersQuery.data ?? [], [membersQuery.data]);
  const activeMember = useMemo(
    () => members.find((m) => m.memberId === drawerMemberId) ?? null,
    [drawerMemberId, members],
  );
  const missingReason = requiresReason && reason.trim().length < 3;
  const isBusy = roleMutation.isPending || overrideMutation.isPending || resetMutation.isPending;

  const handleToggleCapability = (
    member: AdminMemberAccessView,
    key: ConfigurableCapabilityKey,
    label: string,
    nextValue: boolean,
  ) => {
    if (nextValue && GOVERNANCE_KEYS.has(key)) {
      setPendingGovGrant({ key, label });
      return;
    }
    overrideMutation.mutate({
      memberId: member.memberId,
      payload: {
        [key]: nextValue,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      },
    });
  };

  const confirmGovGrant = () => {
    if (!activeMember || !pendingGovGrant || missingReason) return;
    overrideMutation.mutate({
      memberId: activeMember.memberId,
      payload: {
        [pendingGovGrant.key]: true,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      },
    });
  };

  const closeDrawer = () => {
    setPendingGovGrant(null);
    setDrawerMemberId(null);
  };

  return (
    <div className="space-y-4">
      <div className="panel space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-medium text-ink">Local Team & Members</h3>
            <p className="text-[13px] text-muted">
              Promote members to Coordinator or General Assistant and manage individual overrides.
            </p>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-44">
            <Search className="h-4 w-4 shrink-0 text-muted" />
            <input
              type="search"
              aria-label="Search members by name, email, or org unit"
              placeholder="Search name, email, unit..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="field"
            />
          </div>
        </div>

        <div
          ref={filterRef}
          role="tablist"
          aria-label="Filter members by role tier"
          className="relative flex flex-wrap items-center gap-1 rounded-full border border-line bg-sunken p-1"
        >
          <span
            aria-hidden="true"
            style={{
              ...pillStyle,
              boxShadow: '0 0 16px -6px rgb(229 162 36 / 0.6)',
            }}
          />
          {FILTER_OPTIONS.map((opt) => {
            const active = filter === opt.id;
            return (
              <button
                key={opt.id}
                ref={registerItem(opt.id)}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(opt.id)}
                className={`press relative z-10 min-h-9 cursor-pointer rounded-full px-3 text-[12px] transition-colors ${
                  active
                    ? 'font-semibold text-brand-ink'
                    : 'font-medium text-muted hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {membersQuery.isLoading ? (
        <div className="space-y-2.5" aria-busy="true">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="panel space-y-2 p-4">
              <div className="skeleton h-4 w-44" />
              <div className="skeleton h-10 w-full" />
            </div>
          ))}
        </div>
      ) : membersQuery.isError ? (
        <div
          role="alert"
          className="panel space-y-3 border-red-400/35 bg-red-500/15 p-6 text-center text-[14px] text-red-200"
        >
          <p>
            {membersQuery.error instanceof Error
              ? membersQuery.error.message
              : 'Failed to load member access directory.'}
          </p>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => void membersQuery.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : members.length === 0 ? (
        <div className="panel p-6 text-center text-[14px] text-muted">
          No members match the selected filter or search.
        </div>
      ) : (
        <ul className="space-y-2.5">
          {members.map((member) => {
            const canManage = canActorManageTargetTier(actorTier, member.roleTier);
            const hasOverride = hasCustomOverride(member);
            return (
              <li
                key={member.memberId}
                className="panel flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-[15px] font-medium text-ink">
                      {member.fullName}
                    </span>
                    <Badge>{member.orgUnitId}</Badge>
                    {!member.isActive && (
                      <Badge className="border-red-400/35 bg-red-500/15 text-red-200">
                        Inactive
                      </Badge>
                    )}
                    {member.linkedSeatCode && (
                      <Badge className="border-brand-glow/35 bg-brand-soft text-brand-text">
                        Holds Seat: {member.linkedSeatCode}
                      </Badge>
                    )}
                    {member.hasAdminAccess && (
                      <Badge className="border-brand-glow/35 bg-brand-soft text-brand-text">
                        <Shield className="mr-1 h-3 w-3" />
                        Admin Access
                      </Badge>
                    )}
                    {hasOverride && (
                      <span
                        className="inline-flex items-center gap-1.5 text-[12px] font-medium text-brand-text"
                        title="Has explicit per-member capability override"
                      >
                        <span className="h-2 w-2 rounded-full bg-brand-glow" />
                        Custom
                      </span>
                    )}
                    {!canManage && (
                      <Badge className="border-amber-400/35 bg-amber-500/15 text-amber-200">
                        <Lock className="mr-1 h-3 w-3" />
                        {getLockBadgeText(actorTier, member.roleTier)}
                      </Badge>
                    )}
                  </div>
                  <p className="truncate font-mono text-[12px] text-muted">{member.email}</p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <select
                    aria-label={`Role tier for ${member.fullName}`}
                    value={member.roleTier}
                    disabled={!canManage || isBusy || missingReason}
                    title={
                      !canManage
                        ? getLockBadgeText(actorTier, member.roleTier)
                        : missingReason
                          ? 'Enter a System Audit Reason (3+ chars) first'
                          : 'Change member role tier'
                    }
                    onChange={(e) => {
                      const nextTier = e.target.value as MemberRoleTier;
                      if (nextTier === member.roleTier) return;
                      roleMutation.mutate({
                        memberId: member.memberId,
                        payload: {
                          roleTier: nextTier,
                          ...(reason.trim() ? { reason: reason.trim() } : {}),
                        },
                      });
                    }}
                    className="field w-auto text-[13px] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {MEMBER_ROLE_TIERS.map((tierOption) => {
                      const allowed = canActorChangeMemberRole(
                        actorTier,
                        member.roleTier,
                        tierOption,
                      );
                      return (
                        <option key={tierOption} value={tierOption} disabled={!allowed}>
                          {TIER_LABELS[tierOption]} (Rank {getTierRank(tierOption)})
                        </option>
                      );
                    })}
                  </select>

                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={(e) => {
                      setPendingGovGrant(null);
                      setDrawerOrigin(e.currentTarget);
                      setDrawerMemberId(member.memberId);
                    }}
                  >
                    <SlidersHorizontal className="h-4 w-4" />
                    Permissions
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <BottomSheet
        open={Boolean(activeMember)}
        title={activeMember?.fullName ?? 'Member Permissions'}
        subtitle={
          activeMember
            ? `${activeMember.email} · ${activeMember.orgUnitId} · ${TIER_LABELS[activeMember.roleTier]} (Rank ${getTierRank(activeMember.roleTier)})`
            : undefined
        }
        originElement={drawerOrigin}
        onClose={closeDrawer}
      >
        {activeMember && (() => {
          const canManage = canActorManageTargetTier(actorTier, activeMember.roleTier);
          const hasOverride = hasCustomOverride(activeMember);
          const resetWouldEscalate =
            hasOverride &&
            wouldResetEscalate(
              activeMember.roleTier,
              tierPolicyByTier.get(activeMember.roleTier),
              activeMember.overrides,
              lcConfig,
              actorCapabilities,
            );
          return (
            <div className="space-y-4">
              {activeMember.linkedSeatCode && (
                <div className="flex items-start gap-2.5 rounded-xl border border-brand-glow/30 bg-brand-soft p-3 text-[13px] text-ink-soft">
                  <Shield className="mt-0.5 h-4 w-4 shrink-0 text-brand-text" />
                  <p>
                    This account also holds official seat{' '}
                    <span className="font-mono font-medium text-brand-text">
                      {activeMember.linkedSeatCode}
                    </span>
                    . The official seat takes precedence over member overrides.
                  </p>
                </div>
              )}

              {!canManage && (
                <div className="flex items-center gap-2 rounded-xl border border-amber-400/35 bg-amber-500/15 p-3 text-[13px] text-amber-200">
                  <Lock className="h-4 w-4 shrink-0" />
                  <span>{getLockBadgeText(actorTier, activeMember.roleTier)}</span>
                </div>
              )}

              {requiresReason && canManage && (
                <div>
                  <label htmlFor="member-drawer-reason" className="field-label">
                    System Audit Reason (required)
                  </label>
                  <input
                    id="member-drawer-reason"
                    type="text"
                    minLength={3}
                    maxLength={280}
                    placeholder="Why are this member's permissions changing?"
                    value={reason}
                    onChange={(e) => onReasonChange(e.target.value)}
                    className="field"
                  />
                </div>
              )}

              {pendingGovGrant && (
                <div
                  role="alert"
                  className="space-y-2 rounded-xl border border-amber-400/35 bg-amber-500/15 p-3.5 text-[13px] text-amber-100"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                    <p>
                      <strong className="font-semibold text-amber-200">
                        Governance Privilege Warning:
                      </strong>{' '}
                      Granting <span className="font-medium">{pendingGovGrant.label}</span> unlocks
                      the <span className="font-mono">/admin</span> Governance Control Center for{' '}
                      {activeMember.fullName}. Confirm to apply.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={isBusy || missingReason}
                      onClick={confirmGovGrant}
                    >
                      Confirm &amp; Grant
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isBusy}
                      onClick={() => setPendingGovGrant(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}

              <div className="space-y-4">
                {groupedCapabilities.map((group) => (
                  <div key={group.key} className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-[12px] font-medium text-ink-soft">
                        {group.label}
                      </h4>
                      {group.key === 'Governance' && (
                        <span className="text-[12px] text-amber-200">Unlocks /admin access</span>
                      )}
                    </div>
                    <div className="space-y-2">
                      {group.items.map(({ key, label, description }) => {
                        const effective = activeMember.effectiveCapabilities[key];
                        const overrideVal = activeMember.overrides[key];
                        const isOverridden = overrideVal !== null && overrideVal !== undefined;
                        const escalationLocked =
                          !actorCapabilities.canSeeSuperAdmin &&
                          !effective &&
                          !actorCapabilities[key];
                        const disabled =
                          !canManage || escalationLocked || isBusy || missingReason;
                        const tooltip = !canManage
                          ? getLockBadgeText(actorTier, activeMember.roleTier)
                          : escalationLocked
                            ? 'You can only grant permissions you personally hold.'
                            : missingReason
                              ? 'Enter a System Audit Reason (3+ chars) first.'
                              : description;

                        return (
                          <div
                            key={key}
                            className="flex items-center justify-between gap-3 rounded-xl border border-line bg-sunken/70 px-3.5 py-2.5"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[13px] font-medium text-ink">{label}</span>
                                {isOverridden && (
                                  <span
                                    className="h-1.5 w-1.5 rounded-full bg-brand-glow"
                                    title="Explicit per-member override"
                                  />
                                )}
                              </div>
                              <p className="text-[12px] leading-snug text-muted">{description}</p>
                            </div>

                            <button
                              type="button"
                              disabled={disabled}
                              aria-pressed={effective}
                              title={tooltip}
                              onClick={() =>
                                handleToggleCapability(activeMember, key, label, !effective)
                              }
                              className={`press inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-[12px] font-medium transition-colors ${
                                !canManage || escalationLocked
                                  ? 'cursor-not-allowed border-line bg-sunken text-muted opacity-60'
                                  : effective
                                    ? 'cursor-pointer border-emerald-400/35 bg-emerald-500/20 text-emerald-200 hover:brightness-125'
                                    : 'cursor-pointer border-line bg-elevated text-muted hover:border-line-strong hover:text-ink'
                              }`}
                            >
                              {(!canManage || escalationLocked) && <Lock className="h-3 w-3" />}
                              <span>{effective ? 'Allowed' : 'Blocked'}</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {hasOverride && canManage && (
                <div className="border-t border-line pt-4">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={isBusy || missingReason || resetWouldEscalate}
                    title={
                      resetWouldEscalate
                        ? 'Resetting would restore a permission you do not personally hold.'
                        : 'Reset all custom overrides to role defaults'
                    }
                    onClick={() =>
                      resetMutation.mutate({
                        memberId: activeMember.memberId,
                        auditReason: reason.trim() || undefined,
                      })
                    }
                  >
                    <RotateCcw className="h-4 w-4" />
                    Reset to Role Defaults
                  </Button>
                </div>
              )}
            </div>
          );
        })()}
      </BottomSheet>
    </div>
  );
}
