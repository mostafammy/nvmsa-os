import { describe, expect, it } from 'vitest';
import {
  getExposedInspectorState,
  INITIAL_MEMBER_INSPECTOR_STATE,
  memberInspectorReducer,
  type MemberInspectorState,
  type OpenMemberInspectorOptions,
} from './member-inspector.state';

const SAMPLE_OPTIONS: OpenMemberInspectorOptions = {
  memberId: 'NVMSA-2627-019',
  seed: {
    fullName: 'Ahmed Ali',
    orgUnitId: 'SCOME',
    rank: 2,
    activeTotalX100: 12500,
    approvedEntryCount: 5,
    repPointsX100: 3000,
    mgrPointsX100: 4500,
    corePointsX100: 5000,
  },
  period: '2026-27',
  initialTab: 'adjust',
};

describe('memberInspectorReducer', () => {
  it('OPEN sets open: true, hasOpened: true, and stores request options', () => {
    const next = memberInspectorReducer(INITIAL_MEMBER_INSPECTOR_STATE, {
      type: 'OPEN',
      options: SAMPLE_OPTIONS,
    });

    expect(next).toEqual({
      open: true,
      hasOpened: true,
      request: SAMPLE_OPTIONS,
    });
  });

  it('OPEN replaces an existing request cleanly', () => {
    const prev: MemberInspectorState = {
      open: true,
      hasOpened: true,
      request: SAMPLE_OPTIONS,
    };
    const nextOptions: OpenMemberInspectorOptions = {
      memberId: 'NVMSA-2627-042',
      seed: { fullName: 'Sara Hassan', orgUnitId: 'SCOPH' },
      initialTab: 'overview',
    };

    const next = memberInspectorReducer(prev, {
      type: 'OPEN',
      options: nextOptions,
    });

    expect(next.open).toBe(true);
    expect(next.hasOpened).toBe(true);
    expect(next.request).toEqual(nextOptions);
  });

  it('CLOSE sets open: false while retaining hasOpened and request for close morph animation', () => {
    const openState: MemberInspectorState = {
      open: true,
      hasOpened: true,
      request: SAMPLE_OPTIONS,
    };

    const next = memberInspectorReducer(openState, { type: 'CLOSE' });

    expect(next.open).toBe(false);
    expect(next.hasOpened).toBe(true);
    expect(next.request).toEqual(SAMPLE_OPTIONS);
  });

  it('RESET_FOR_USER_CHANGE resets back to closed initial state', () => {
    const dirtyState: MemberInspectorState = {
      open: true,
      hasOpened: true,
      request: SAMPLE_OPTIONS,
    };

    const next = memberInspectorReducer(dirtyState, {
      type: 'RESET_FOR_USER_CHANGE',
    });

    expect(next).toEqual(INITIAL_MEMBER_INSPECTOR_STATE);
    expect(next.open).toBe(false);
    expect(next.hasOpened).toBe(false);
    expect(next.request).toBeNull();
  });
});

describe('getExposedInspectorState', () => {
  const dirtyState: MemberInspectorState = {
    open: true,
    hasOpened: true,
    request: SAMPLE_OPTIONS,
  };

  it('returns current state when previousUserId matches currentUserId', () => {
    expect(getExposedInspectorState(dirtyState, 'user-a', 'user-a')).toBe(dirtyState);
    expect(getExposedInspectorState(dirtyState, null, null)).toBe(dirtyState);
  });

  it('masks state to INITIAL_MEMBER_INSPECTOR_STATE on account switch', () => {
    expect(getExposedInspectorState(dirtyState, 'user-a', 'user-b')).toBe(
      INITIAL_MEMBER_INSPECTOR_STATE,
    );
  });

  it('masks state to INITIAL_MEMBER_INSPECTOR_STATE on sign-out', () => {
    expect(getExposedInspectorState(dirtyState, 'user-a', null)).toBe(
      INITIAL_MEMBER_INSPECTOR_STATE,
    );
  });

  it('masks state to INITIAL_MEMBER_INSPECTOR_STATE on sign-in transition', () => {
    expect(getExposedInspectorState(dirtyState, null, 'user-a')).toBe(
      INITIAL_MEMBER_INSPECTOR_STATE,
    );
  });
});
