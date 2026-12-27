import type { ScoringMemberView } from '@shared/types';
import type { MemberInspectorTabId } from '../policies/member-inspector.policy';

export interface MemberInspectorSeed {
  fullName: string;
  orgUnitId: string;
  rank?: number | null;
  activeTotalX100?: number;
  approvedEntryCount?: number;
  repPointsX100?: number;
  mgrPointsX100?: number;
  corePointsX100?: number;
}

export interface OpenMemberInspectorOptions {
  memberId: string;
  seed?: MemberInspectorSeed;
  memberSeed?: ScoringMemberView;
  period?: string;
  initialTab?: MemberInspectorTabId;
  originElement?: HTMLElement | null;
}

export interface MemberInspectorState {
  open: boolean;
  hasOpened: boolean;
  request: OpenMemberInspectorOptions | null;
}

export type MemberInspectorAction =
  | { type: 'OPEN'; options: OpenMemberInspectorOptions }
  | { type: 'CLOSE' }
  | { type: 'RESET_FOR_USER_CHANGE' };

export const INITIAL_MEMBER_INSPECTOR_STATE: MemberInspectorState = {
  open: false,
  hasOpened: false,
  request: null,
};

/**
 * Pure state reducer for the global MemberInspectorSheet lifecycle.
 */
export function memberInspectorReducer(
  state: MemberInspectorState,
  action: MemberInspectorAction,
): MemberInspectorState {
  switch (action.type) {
    case 'OPEN':
      return {
        open: true,
        hasOpened: true,
        request: action.options,
      };
    case 'CLOSE':
      return {
        ...state,
        open: false,
      };
    case 'RESET_FOR_USER_CHANGE':
      return INITIAL_MEMBER_INSPECTOR_STATE;
  }
}

/**
 * Masks inspector state to closed initial state on the render where auth user changes,
 * preventing any child effect from observing a previous user's open inspector for one frame.
 */
export function getExposedInspectorState(
  state: MemberInspectorState,
  previousUserId: string | null,
  currentUserId: string | null,
): MemberInspectorState {
  return previousUserId === currentUserId ? state : INITIAL_MEMBER_INSPECTOR_STATE;
}
