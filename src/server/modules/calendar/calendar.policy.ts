import { hasAdminAccess, isOfficialSeatTier } from '@shared/domain/authority';
import type { LcConfigPublic, SeatSessionUser } from '@shared/types';
import { addDaysIsoDate } from '@shared/utils';
import type { PostSlotRow } from './calendar.table';

export interface CalendarPolicy {
  canViewManagedFields(user: SeatSessionUser | null): boolean;
  canBookSlots(user: SeatSessionUser | null): boolean;
  canBookForOrgUnit(user: SeatSessionUser | null, orgUnitId: string): boolean;
  canMutateSlot(
    user: SeatSessionUser | null,
    slot: Pick<PostSlotRow, 'ownerSeatCode'>,
  ): boolean;
  canBackfillPastDates(user: SeatSessionUser | null): boolean;
  canOverrideSlot(user: SeatSessionUser | null): boolean;
  canBookWithinAdvanceWindow(
    user: SeatSessionUser | null,
    isoDate: string,
    todayCairo: string,
    lcPolicy: LcConfigPublic,
  ): boolean;
  canRelocateSlots(user: SeatSessionUser | null, lcPolicy: LcConfigPublic): boolean;
  requiresSuperAdminReason(user: SeatSessionUser | null): boolean;
}

export const defaultCalendarPolicy: CalendarPolicy = {
  canViewManagedFields(user) {
    return Boolean(
      user &&
        (isOfficialSeatTier(user.tier) ||
          user.tier === 'super_admin' ||
          user.capabilities.canBookSlots ||
          user.capabilities.canMutateAnySlot ||
          hasAdminAccess(user.capabilities)),
    );
  },

  canBookSlots(user) {
    return user !== null && user.capabilities.canBookSlots;
  },

  canBookForOrgUnit(user, orgUnitId) {
    if (!user) return false;
    if (user.capabilities.canBookAnyUnit) return true;
    return user.allowedOrgUnits.includes(orgUnitId);
  },

  canMutateSlot(user, slot) {
    if (!user) return false;
    if (user.capabilities.canMutateAnySlot) return true;
    return slot.ownerSeatCode === user.seatCode;
  },

  canBackfillPastDates(user) {
    return user !== null && user.capabilities.canBackfillPastDates;
  },

  canOverrideSlot(user) {
    return user !== null && user.capabilities.canMutateAnySlot && user.capabilities.canBookSlots;
  },

  canBookWithinAdvanceWindow(user, isoDate, todayCairo, lcPolicy) {
    if (!user) return false;
    if (user.capabilities.canMutateAnySlot) return true;
    if (lcPolicy.maxAdvanceBookingDays === null) return true;
    const maxAllowedDate = addDaysIsoDate(todayCairo, lcPolicy.maxAdvanceBookingDays);
    return isoDate <= maxAllowedDate;
  },

  canRelocateSlots(user, lcPolicy) {
    if (!user) return false;
    if (user.capabilities.canMutateAnySlot) return true;
    return lcPolicy.relocationsEnabled;
  },

  requiresSuperAdminReason(user) {
    return user !== null && user.tier === 'super_admin';
  },
};
