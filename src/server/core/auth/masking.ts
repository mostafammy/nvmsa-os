import {
  MASKED_SUPER_ADMIN_LABEL,
  MASKED_SUPER_ADMIN_ROLE,
  SUPER_ADMIN_SEAT_CODE,
} from '@shared/constants';
import type { SeatSessionUser } from '@shared/types';

export function isSuperAdminMasked(
  viewer: SeatSessionUser | null,
  ownerSeatCode: string,
): boolean {
  return ownerSeatCode === SUPER_ADMIN_SEAT_CODE && viewer?.capabilities.canSeeSuperAdmin !== true;
}

export function isSuperAdminRoleMasked(
  viewer: SeatSessionUser | null,
  actorRole: string,
): boolean {
  return actorRole === 'super_admin' && viewer?.capabilities.canSeeSuperAdmin !== true;
}

export interface MaskedActorResult {
  actorId: string | null;
  actorName: string;
  actorRole: string;
  isMasked: boolean;
}

export function maskActorForViewer(
  actor: { id: string; name: string; role: string },
  viewer: SeatSessionUser | null,
): MaskedActorResult {
  const masked = isSuperAdminRoleMasked(viewer, actor.role);
  return {
    actorId: masked ? null : actor.id,
    actorName: masked ? MASKED_SUPER_ADMIN_LABEL : actor.name,
    actorRole: masked ? MASKED_SUPER_ADMIN_ROLE : actor.role,
    isMasked: masked,
  };
}
