import { isScoreAuthoritySeat } from '@shared/constants';
import type { PublicLedgerEntryView, SeatSessionUser } from '@shared/types';

export type MemberInspectorTabId = 'overview' | 'adjust' | 'edit';

export interface MemberInspectorPolicy {
  canViewFull: boolean;
  canLogDirectScore: boolean;
  canReverseLedger: boolean;
  canEditProfile: boolean;
  canViewAudit: boolean;
  canUseNour: boolean;
  requiresSuperAdminReason: boolean;
  availableTabs: readonly MemberInspectorTabId[];
}

/**
 * Resolves UI capabilities and visible tabs for the unified MemberInspectorSheet.
 */
export function resolveMemberInspectorPolicy(
  user: SeatSessionUser | null | undefined,
  targetMemberId: string,
): MemberInspectorPolicy {
  const isAuthority = isScoreAuthoritySeat(user);
  const isSelf = Boolean(user?.memberId && targetMemberId === user.memberId);

  const canViewFull = Boolean(
    user && (isSelf || (isAuthority && user.capabilities.canApproveScores)),
  );
  const canLogDirectScore = Boolean(isAuthority && user?.capabilities.canLogPrivateScores);
  const canReverseLedger = Boolean(isAuthority && user?.capabilities.canApproveScores);
  const canEditProfile = Boolean(user?.capabilities.canManageScoringRegistry);
  const canViewAudit = Boolean(
    isAuthority && (user?.capabilities.canApproveScores || user?.capabilities.canLogPrivateScores),
  );
  const canUseNour = Boolean(user);
  const requiresSuperAdminReason = user?.tier === 'super_admin';

  const availableTabs: MemberInspectorTabId[] = ['overview'];
  if (canLogDirectScore) {
    availableTabs.push('adjust');
  }
  if (canEditProfile) {
    availableTabs.push('edit');
  }

  return {
    canViewFull,
    canLogDirectScore,
    canReverseLedger,
    canEditProfile,
    canViewAudit,
    canUseNour,
    requiresSuperAdminReason,
    availableTabs,
  };
}

/**
 * Clamps a requested inspector tab to the tabs authorized by the resolved policy.
 */
export function resolveEffectiveInspectorTab(
  policy: MemberInspectorPolicy,
  requestedTab?: MemberInspectorTabId,
): MemberInspectorTabId {
  if (requestedTab && policy.availableTabs.includes(requestedTab)) {
    return requestedTab;
  }
  return 'overview';
}

/**
 * Collects all ledger entry IDs that have already been targeted by a reversal entry.
 */
export function getReversedEntryIds(
  history: ReadonlyArray<Pick<PublicLedgerEntryView, 'reversedEntryId'>>,
): Set<string> {
  const reversed = new Set<string>();
  for (const entry of history) {
    if (entry.reversedEntryId) {
      reversed.add(entry.reversedEntryId);
    }
  }
  return reversed;
}

/**
 * Determines whether a ledger entry can be reversed by the current user.
 */
export function isLedgerEntryReversible(
  entry: Pick<PublicLedgerEntryView, 'id' | 'status' | 'entryType'>,
  reversedIds: ReadonlySet<string>,
  canReverseLedger: boolean,
): boolean {
  return (
    canReverseLedger &&
    entry.status === 'APPROVED' &&
    entry.entryType !== 'REVERSAL' &&
    !reversedIds.has(entry.id)
  );
}

/**
 * Validates that super-admin mutations include a non-trivial audit reason (>= 3 trimmed chars).
 */
export function canSubmitWithAuditReason(
  requiresSuperAdminReason: boolean,
  reason: string,
): boolean {
  if (!requiresSuperAdminReason) {
    return true;
  }
  return reason.trim().length >= 3;
}
