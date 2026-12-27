import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type JSX,
  type ReactNode,
} from 'react';
import { useSession } from '../../../core/auth/useSession';
import {
  getExposedInspectorState,
  INITIAL_MEMBER_INSPECTOR_STATE,
  memberInspectorReducer,
  type MemberInspectorSeed,
  type OpenMemberInspectorOptions,
} from './member-inspector.state';

export type { MemberInspectorSeed, OpenMemberInspectorOptions };

export interface MemberInspectorContextValue {
  isOpen: boolean;
  activeMemberId: string | null;
  openMemberInspector: (options: OpenMemberInspectorOptions) => void;
  closeMemberInspector: () => void;
}

const LazyMemberInspectorSheet = lazy(() =>
  import('../components/inspector/MemberInspectorSheet').then((m) => ({
    default: m.MemberInspectorSheet,
  })),
);

const MemberInspectorContext = createContext<MemberInspectorContextValue | null>(null);

/**
 * Provides global member inspection state and mounts the lazily loaded MemberInspectorSheet.
 */
export function MemberInspectorProvider({
  children,
}: {
  children: ReactNode;
}): JSX.Element {
  const { user } = useSession();
  const [state, dispatch] = useReducer(
    memberInspectorReducer,
    INITIAL_MEMBER_INSPECTOR_STATE,
  );
  const currentUserId = user?.id ?? null;
  const previousUserIdRef = useRef<string | null>(currentUserId);
  const exposedState = getExposedInspectorState(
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

  const openMemberInspector = useCallback((options: OpenMemberInspectorOptions) => {
    dispatch({ type: 'OPEN', options });
  }, []);

  const closeMemberInspector = useCallback(() => {
    dispatch({ type: 'CLOSE' });
  }, []);

  const activeMemberId = exposedState.open ? exposedState.request?.memberId ?? null : null;

  const value = useMemo<MemberInspectorContextValue>(
    () => ({
      isOpen: exposedState.open,
      activeMemberId,
      openMemberInspector,
      closeMemberInspector,
    }),
    [exposedState.open, activeMemberId, openMemberInspector, closeMemberInspector],
  );

  return (
    <MemberInspectorContext.Provider value={value}>
      {children}
      {exposedState.hasOpened && exposedState.request && (
        <Suspense fallback={null}>
          <LazyMemberInspectorSheet
            open={exposedState.open}
            request={exposedState.request}
            onClose={closeMemberInspector}
          />
        </Suspense>
      )}
    </MemberInspectorContext.Provider>
  );
}

/**
 * Returns actions to open or close the unified MemberInspectorSheet from any route.
 */
export function useMemberInspector(): MemberInspectorContextValue {
  const ctx = useContext(MemberInspectorContext);
  if (!ctx) {
    throw new Error('useMemberInspector must be used inside MemberInspectorProvider');
  }
  return ctx;
}
