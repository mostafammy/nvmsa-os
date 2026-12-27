import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from 'react';
import { useSession } from '../../../core/auth/useSession';
import type { MorphRect } from '../utils/nour-morph';
import type { PinnedNourMember } from '../utils/nour-prompts';

export type { PinnedNourMember };

export interface NourControllerState {
  isOpen: boolean;
  hasOpened: boolean;
  isWide: boolean;
  pinnedMember: PinnedNourMember | null;
  initialDraft: string | null;
  originRect: MorphRect | null;
  closeReason: 'drag' | 'default';
}

export type NourControllerAction =
  | { type: 'OPEN'; originRect?: MorphRect | null }
  | { type: 'TOGGLE'; originRect?: MorphRect | null }
  | { type: 'CLOSE'; reason?: 'drag' | 'default' }
  | {
      type: 'ATTACH_MEMBER';
      member: PinnedNourMember;
      prompt?: string;
      originRect?: MorphRect | null;
    }
  | { type: 'TOGGLE_WIDE' }
  | { type: 'CLEAR_PINNED_MEMBER' }
  | { type: 'CONSUME_INITIAL_DRAFT' }
  | { type: 'RESET_FOR_USER_CHANGE' };

export const INITIAL_NOUR_CONTROLLER_STATE: NourControllerState = {
  isOpen: false,
  hasOpened: false,
  isWide: false,
  pinnedMember: null,
  initialDraft: null,
  originRect: null,
  closeReason: 'default',
};

export function nourControllerReducer(
  state: NourControllerState,
  action: NourControllerAction,
): NourControllerState {
  switch (action.type) {
    case 'OPEN':
      return {
        ...state,
        isOpen: true,
        hasOpened: true,
        originRect: action.originRect ?? null,
        closeReason: 'default',
      };
    case 'TOGGLE': {
      const nextOpen = !state.isOpen;
      return {
        ...state,
        isOpen: nextOpen,
        hasOpened: nextOpen ? true : state.hasOpened,
        originRect:
          nextOpen && action.originRect !== undefined
            ? action.originRect
            : state.originRect,
        closeReason: nextOpen ? 'default' : state.closeReason,
      };
    }
    case 'CLOSE':
      return {
        ...state,
        isOpen: false,
        closeReason: action.reason ?? 'default',
      };
    case 'ATTACH_MEMBER':
      return {
        ...state,
        isOpen: true,
        hasOpened: true,
        pinnedMember: action.member,
        initialDraft: action.prompt ?? null,
        originRect: action.originRect ?? null,
        closeReason: 'default',
      };
    case 'TOGGLE_WIDE':
      return {
        ...state,
        isWide: !state.isWide,
      };
    case 'CLEAR_PINNED_MEMBER':
      return {
        ...state,
        pinnedMember: null,
      };
    case 'CONSUME_INITIAL_DRAFT':
      return {
        ...state,
        initialDraft: null,
      };
    case 'RESET_FOR_USER_CHANGE':
      return INITIAL_NOUR_CONTROLLER_STATE;
  }
}

export function getExposedNourState(
  state: NourControllerState,
  previousUserId: string | null,
  currentUserId: string | null,
): NourControllerState {
  return previousUserId === currentUserId ? state : INITIAL_NOUR_CONTROLLER_STATE;
}

export interface NourControllerContextValue extends NourControllerState {
  openNour: (originRect?: MorphRect | null) => void;
  toggleNour: (originRect?: MorphRect | null) => void;
  closeNour: (reason?: 'drag' | 'default') => void;
  attachMemberToNour: (
    member: PinnedNourMember,
    options?: { prompt?: string; originRect?: MorphRect | null },
  ) => void;
  toggleWide: () => void;
  clearPinnedMember: () => void;
  consumeInitialDraft: () => void;
}

const NourControllerContext = createContext<NourControllerContextValue | null>(null);

export function NourControllerProvider({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const [state, dispatch] = useReducer(
    nourControllerReducer,
    INITIAL_NOUR_CONTROLLER_STATE,
  );
  const currentUserId = user?.id ?? null;
  const previousUserIdRef = useRef<string | null>(currentUserId);
  const exposedState = getExposedNourState(
    state,
    previousUserIdRef.current,
    currentUserId,
  );

  useEffect(() => {
    if (previousUserIdRef.current !== currentUserId) {
      previousUserIdRef.current = currentUserId;
      dispatch({ type: 'RESET_FOR_USER_CHANGE' });
    }
  }, [currentUserId]);

  const openNour = useCallback((originRect?: MorphRect | null) => {
    dispatch({ type: 'OPEN', originRect });
  }, []);

  const toggleNour = useCallback((originRect?: MorphRect | null) => {
    dispatch({ type: 'TOGGLE', originRect });
  }, []);

  const closeNour = useCallback((reason?: 'drag' | 'default') => {
    dispatch({ type: 'CLOSE', reason });
  }, []);

  const attachMemberToNour = useCallback(
    (
      member: PinnedNourMember,
      options?: { prompt?: string; originRect?: MorphRect | null },
    ) => {
      dispatch({
        type: 'ATTACH_MEMBER',
        member,
        prompt: options?.prompt,
        originRect: options?.originRect,
      });
    },
    [],
  );

  const toggleWide = useCallback(() => {
    dispatch({ type: 'TOGGLE_WIDE' });
  }, []);

  const clearPinnedMember = useCallback(() => {
    dispatch({ type: 'CLEAR_PINNED_MEMBER' });
  }, []);

  const consumeInitialDraft = useCallback(() => {
    dispatch({ type: 'CONSUME_INITIAL_DRAFT' });
  }, []);

  const value = useMemo<NourControllerContextValue>(
    () => ({
      ...exposedState,
      openNour,
      toggleNour,
      closeNour,
      attachMemberToNour,
      toggleWide,
      clearPinnedMember,
      consumeInitialDraft,
    }),
    [
      exposedState,
      openNour,
      toggleNour,
      closeNour,
      attachMemberToNour,
      toggleWide,
      clearPinnedMember,
      consumeInitialDraft,
    ],
  );

  return (
    <NourControllerContext.Provider value={value}>
      {children}
    </NourControllerContext.Provider>
  );
}

export function useNourController(): NourControllerContextValue {
  const ctx = useContext(NourControllerContext);
  if (!ctx) {
    throw new Error('useNourController must be used inside NourControllerProvider');
  }
  return ctx;
}
