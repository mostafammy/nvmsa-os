import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { CalendarDays, ShieldCheck, type LucideIcon } from 'lucide-react';
import type { SeatCapabilities } from '@shared/constants';
import type { SeatSessionUser } from '@shared/types';

export interface OsModuleDefinition {
  id: string;
  name: string;
  shortLabel: string;
  route: string;
  icon: LucideIcon;
  description: string;
  requiredAnyCapabilities?: readonly (keyof SeatCapabilities)[];
  component: LazyExoticComponent<ComponentType>;
}

const LazyCalendarPage = lazy(() =>
  import('../modules/calendar').then((mod) => ({ default: mod.CalendarPage })),
);

const LazyAdminPage = lazy(() =>
  import('../modules/admin').then((mod) => ({ default: mod.AdminPage })),
);

/**
 * Central OS module registry (Open/Closed Principle).
 * v1.0 mounts Module 1 (Content Calendar) plus capability-gated /admin LC governance.
 */
export const OS_MODULES: readonly OsModuleDefinition[] = [
  {
    id: 'calendar',
    name: 'Content Calendar',
    shortLabel: 'Calendar',
    route: '/calendar',
    icon: CalendarDays,
    description: 'One post a day · Cairo time',
    component: LazyCalendarPage,
  },
  {
    id: 'admin',
    name: 'LC Governance & Config',
    shortLabel: 'Admin',
    route: '/admin',
    icon: ShieldCheck,
    description: 'Manage LC permissions, seats, and organization units.',
    requiredAnyCapabilities: ['canManageConfig', 'canManageSeats', 'canManageOrgUnits'],
    component: LazyAdminPage,
  },
];

export function canAccessModule(
  user: SeatSessionUser | null,
  mod: Pick<OsModuleDefinition, 'requiredAnyCapabilities'>,
): boolean {
  const required = mod.requiredAnyCapabilities;
  if (!required || required.length === 0) {
    return true;
  }
  if (!user) {
    return false;
  }
  return required.some((cap) => Boolean(user.capabilities[cap]));
}

export function getVisibleModules(user: SeatSessionUser | null): readonly OsModuleDefinition[] {
  return OS_MODULES.filter((mod) => canAccessModule(user, mod));
}
