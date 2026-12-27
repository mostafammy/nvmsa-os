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
import { MAX_ATTACHED_CONTEXTS } from '@shared/constants';
import type { AssistantContextItem, AssistantContextKind } from '@shared/types';
import { useSession } from '../../../core/auth/useSession';
import type { MorphRect } from '../utils/nour-morph';
import type { PinnedNourMember } from '../utils/nour-prompts';

export type { PinnedNourMember };

export interface NourControllerState {
  isOpen: boolean;
  hasOpened: boolean;
  isWide: boolean;
  attachedContexts: readonly AssistantContextItem[];
  initialDraft: string | null;
  originRect: MorphRect | null;
  closeReason: 'drag' | 'default';
}

export type NourControllerAction =
  | { type: 'OPEN'; originRect?: MorphRect | null }
  | { type: 'TOGGLE'; originRect?: MorphRect | null }
  | { type: 'CLOSE'; reason?: 'drag' | 'default' }
  | { type: 'ATTACH_CONTEXT'; item: AssistantContextItem }
  | { type: 'REMOVE_CONTEXT'; kind: AssistantContextKind; id: string }
  | { type: 'CLEAR_CONTEXTS' }
  | {
      type: 'ATTACH_MEMBER';
      member: PinnedNourMember;
      prompt?: string;
      originRect?: MorphRect | null;
      replaceOldest?: boolean;
    }
  | { type: 'TOGGLE_WIDE' }
  | { type: 'CLEAR_PINNED_MEMBER' }
  | { type: 'CONSUME_INITIAL_DRAFT' }
  | { type: 'RESET_FOR_USER_CHANGE' };

export const INITIAL_NOUR_CONTROLLER_STATE: NourControllerState = {
  isOpen: false,
  hasOpened: false,
  isWide: false,
  attachedContexts: [],
  initialDraft: null,
  originRect: null,
  closeReason: 'default',
};

function contextKey(kind: AssistantContextKind, id: string): string {
  return `${kind}:${id}`;
}

function upsertAttachedContext(
  current: readonly AssistantContextItem[],
  incoming: AssistantContextItem,
): readonly AssistantContextItem[] {
  const incomingKey = contextKey(incoming.kind, incoming.id);
  const existingIndex = current.findIndex(
    (item) => contextKey(item.kind, item.id) === incomingKey,
  );
  if (existingIndex !== -1) {
    const next = current.slice();
    next[existingIndex] = incoming;
    return next;
  }
  if (current.length >= MAX_ATTACHED_CONTEXTS) {
    return current;
  }
  return [...current, incoming];
}

function memberToContextItem(member: PinnedNourMember): AssistantContextItem {
  const item: AssistantContextItem = {
    kind: 'member',
    id: member.memberId,
    label: member.fullName,
  };
  if (member.orgUnitId !== undefined) {
    item.badge = member.orgUnitId;
    item.meta = { orgUnitId: member.orgUnitId };
  }
  return item;
}

export function derivePinnedMember(
  attachedContexts: readonly AssistantContextItem[],
): PinnedNourMember | null {
  const firstMember = attachedContexts.find((item) => item.kind === 'member');
  if (!firstMember) {
    return null;
  }
  const orgUnitId = firstMember.meta?.orgUnitId ?? firstMember.badge;
  return {
    memberId: firstMember.id,
    fullName: firstMember.label,
    ...(orgUnitId !== undefined ? { orgUnitId } : {}),
  };
}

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
    case 'ATTACH_CONTEXT':
      return {
        ...state,
        attachedContexts: upsertAttachedContext(
          state.attachedContexts,
          action.item,
        ),
      };
    case 'REMOVE_CONTEXT': {
      const targetKey = contextKey(action.kind, action.id);
      const nextContexts = state.attachedContexts.filter(
        (item) => contextKey(item.kind, item.id) !== targetKey,
      );
      if (nextContexts.length === state.attachedContexts.length) {
        return state;
      }
      return {
        ...state,
        attachedContexts: nextContexts,
      };
    }
    case 'CLEAR_CONTEXTS':
      return state.attachedContexts.length === 0
        ? state
        : {
            ...state,
            attachedContexts: [],
          };
    case 'ATTACH_MEMBER': {
      const nextItem = memberToContextItem(action.member);
      const exists = state.attachedContexts.some(
        (existing) => existing.kind === 'member' && existing.id === nextItem.id,
      );
      const baseContexts =
        action.replaceOldest &&
        !exists &&
        state.attachedContexts.length >= MAX_ATTACHED_CONTEXTS
          ? state.attachedContexts.slice(1)
          : state.attachedContexts;
      return {
        ...state,
        isOpen: true,
        hasOpened: true,
        attachedContexts: upsertAttachedContext(baseContexts, nextItem),
        initialDraft: action.prompt ?? null,
        originRect: action.originRect ?? null,
        closeReason: 'default',
      };
    }
    case 'TOGGLE_WIDE':
      return {
        ...state,
        isWide: !state.isWide,
      };
    case 'CLEAR_PINNED_MEMBER': {
      const firstMemberIndex = state.attachedContexts.findIndex(
        (item) => item.kind === 'member',
      );
      if (firstMemberIndex === -1) {
        return state;
      }
      return {
        ...state,
        attachedContexts: state.attachedContexts.filter(
          (_, index) => index !== firstMemberIndex,
        ),
      };
    }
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
  pinnedMember: PinnedNourMember | null;
  openNour: (originRect?: MorphRect | null) => void;
  toggleNour: (originRect?: MorphRect | null) => void;
  closeNour: (reason?: 'drag' | 'default') => void;
  attachContext: (item: AssistantContextItem) => void;
  removeContext: (kind: AssistantContextKind, id: string) => void;
  clearContexts: () => void;
  attachMemberToNour: (
    member: PinnedNourMember,
    options?: {
      prompt?: string;
      originRect?: MorphRect | null;
      replaceOldest?: boolean;
    },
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

  const attachContext = useCallback((item: AssistantContextItem) => {
    dispatch({ type: 'ATTACH_CONTEXT', item });
  }, []);

  const removeContext = useCallback(
    (kind: AssistantContextKind, id: string) => {
      dispatch({ type: 'REMOVE_CONTEXT', kind, id });
    },
    [],
  );

  const clearContexts = useCallback(() => {
    dispatch({ type: 'CLEAR_CONTEXTS' });
  }, []);

  const attachMemberToNour = useCallback(
    (
      member: PinnedNourMember,
      options?: {
        prompt?: string;
        originRect?: MorphRect | null;
        replaceOldest?: boolean;
      },
    ) => {
      dispatch({
        type: 'ATTACH_MEMBER',
        member,
        prompt: options?.prompt,
        originRect: options?.originRect,
        replaceOldest: options?.replaceOldest,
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

  const pinnedMember = useMemo(
    () => derivePinnedMember(exposedState.attachedContexts),
    [exposedState.attachedContexts],
  );

  const value = useMemo<NourControllerContextValue>(
    () => ({
      ...exposedState,
      pinnedMember,
      openNour,
      toggleNour,
      closeNour,
      attachContext,
      removeContext,
      clearContexts,
      attachMemberToNour,
      toggleWide,
      clearPinnedMember,
      consumeInitialDraft,
    }),
    [
      exposedState,
      pinnedMember,
      openNour,
      toggleNour,
      closeNour,
      attachContext,
      removeContext,
      clearContexts,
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
