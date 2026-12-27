import type { ScoringPillar } from '@shared/constants';
import type { LcConfigPublic, SeatSessionUser } from '@shared/types';

export interface ScoringPolicy {
  canSubmitEventBatch(
    user: SeatSessionUser | null,
    orgUnitId: string,
    lcConfig: Pick<LcConfigPublic, 'scoringSubmissionsEnabled'>,
  ): boolean;
  canApproveScores(user: SeatSessionUser | null): boolean;
  canLogPrivateScores(user: SeatSessionUser | null): boolean;
  canManageRegistry(user: SeatSessionUser | null): boolean;
  canViewLedgerEntry(
    viewer: SeatSessionUser | null,
    entry: { memberId: string; isPrivate: boolean },
  ): boolean;
  canViewMemberPrivatePillars(
    viewer: SeatSessionUser | null,
    targetMemberId: string,
  ): boolean;
  isPrivatePillar(pillar: ScoringPillar): boolean;
  requiresSuperAdminReason(user: SeatSessionUser | null): boolean;
}

export const defaultScoringPolicy: ScoringPolicy = {
  canSubmitEventBatch(user, orgUnitId, lcConfig) {
    if (!user || !user.capabilities.canSubmitScoringBatch) {
      return false;
    }
    if (!lcConfig.scoringSubmissionsEnabled && !user.capabilities.canApproveScores) {
      return false;
    }
    if (user.capabilities.canBookAnyUnit || user.capabilities.canApproveScores) {
      return true;
    }
    return user.allowedOrgUnits.includes(orgUnitId);
  },

  canApproveScores(user) {
    return (
      user !== null &&
      (user.tier === 'super_admin' || Boolean(user.capabilities.canApproveScores))
    );
  },

  canLogPrivateScores(user) {
    return (
      user !== null &&
      (user.tier === 'super_admin' || Boolean(user.capabilities.canLogPrivateScores))
    );
  },

  canManageRegistry(user) {
    return user !== null && user.capabilities.canManageScoringRegistry;
  },

  canViewLedgerEntry(viewer, entry) {
    if (!viewer) return false;
    if (!entry.isPrivate) return true;
    if (this.canLogPrivateScores(viewer)) return true;
    return viewer.memberId === entry.memberId;
  },

  canViewMemberPrivatePillars(viewer, targetMemberId) {
    if (!viewer) return false;
    if (this.canLogPrivateScores(viewer)) return true;
    return viewer.memberId === targetMemberId;
  },

  isPrivatePillar(pillar) {
    return pillar === 'DISCIPLINE' || pillar === 'BEHAVIORS';
  },

  requiresSuperAdminReason(user) {
    return user !== null && user.tier === 'super_admin';
  },
};
