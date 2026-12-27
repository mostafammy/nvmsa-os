import { describe, expect, it } from 'vitest';
import type { MorphRect } from '../utils/nour-morph';
import {
  getExposedNourState,
  INITIAL_NOUR_CONTROLLER_STATE,
  nourControllerReducer,
  type NourControllerState,
  type PinnedNourMember,
} from './NourControllerContext';

const SAMPLE_RECT: MorphRect = {
  top: 100,
  left: 200,
  right: 320,
  bottom: 144,
  width: 120,
  height: 44,
};

const OTHER_RECT: MorphRect = {
  top: 400,
  left: 500,
  right: 600,
  bottom: 444,
  width: 100,
  height: 44,
};

const SAMPLE_MEMBER: PinnedNourMember = {
  memberId: 'NVMSA-2627-019',
  fullName: 'Ahmed Ali',
  orgUnitId: 'SCOME',
};

describe('nourControllerReducer', () => {
  it('OPEN sets isOpen, hasOpened, stores originRect, and resets closeReason to default', () => {
    const prev: NourControllerState = {
      ...INITIAL_NOUR_CONTROLLER_STATE,
      closeReason: 'drag',
      originRect: OTHER_RECT,
    };

    const next = nourControllerReducer(prev, {
      type: 'OPEN',
      originRect: SAMPLE_RECT,
    });

    expect(next.isOpen).toBe(true);
    expect(next.hasOpened).toBe(true);
    expect(next.originRect).toEqual(SAMPLE_RECT);
    expect(next.closeReason).toBe('default');
  });

  it('OPEN clears originRect when called with null', () => {
    const prev: NourControllerState = {
      ...INITIAL_NOUR_CONTROLLER_STATE,
      originRect: OTHER_RECT,
    };

    const next = nourControllerReducer(prev, {
      type: 'OPEN',
      originRect: null,
    });

    expect(next.isOpen).toBe(true);
    expect(next.hasOpened).toBe(true);
    expect(next.originRect).toBeNull();
    expect(next.closeReason).toBe('default');
  });

  it('ATTACH_MEMBER opens panel, pins member, stores optional prompt draft and originRect', () => {
    const next = nourControllerReducer(INITIAL_NOUR_CONTROLLER_STATE, {
      type: 'ATTACH_MEMBER',
      member: SAMPLE_MEMBER,
      prompt: 'Explain score breakdown for NVMSA-2627-019',
      originRect: SAMPLE_RECT,
    });

    expect(next.isOpen).toBe(true);
    expect(next.hasOpened).toBe(true);
    expect(next.pinnedMember).toEqual(SAMPLE_MEMBER);
    expect(next.initialDraft).toBe('Explain score breakdown for NVMSA-2627-019');
    expect(next.originRect).toEqual(SAMPLE_RECT);
    expect(next.closeReason).toBe('default');
  });

  it('ATTACH_MEMBER without prompt clears any stale initialDraft', () => {
    const prev: NourControllerState = {
      ...INITIAL_NOUR_CONTROLLER_STATE,
      initialDraft: 'Old draft',
      originRect: OTHER_RECT,
    };

    const next = nourControllerReducer(prev, {
      type: 'ATTACH_MEMBER',
      member: SAMPLE_MEMBER,
    });

    expect(next.isOpen).toBe(true);
    expect(next.hasOpened).toBe(true);
    expect(next.pinnedMember).toEqual(SAMPLE_MEMBER);
    expect(next.initialDraft).toBeNull();
    expect(next.originRect).toBeNull();
    expect(next.closeReason).toBe('default');
  });

  it('CLEAR_PINNED_MEMBER clears pinnedMember without closing isOpen', () => {
    const prev: NourControllerState = {
      ...INITIAL_NOUR_CONTROLLER_STATE,
      isOpen: true,
      hasOpened: true,
      pinnedMember: SAMPLE_MEMBER,
    };

    const next = nourControllerReducer(prev, { type: 'CLEAR_PINNED_MEMBER' });

    expect(next.isOpen).toBe(true);
    expect(next.pinnedMember).toBeNull();
  });

  it('CONSUME_INITIAL_DRAFT sets initialDraft to null without changing other fields', () => {
    const prev: NourControllerState = {
      ...INITIAL_NOUR_CONTROLLER_STATE,
      isOpen: true,
      hasOpened: true,
      pinnedMember: SAMPLE_MEMBER,
      initialDraft: 'Draft message',
    };

    const next = nourControllerReducer(prev, { type: 'CONSUME_INITIAL_DRAFT' });

    expect(next.initialDraft).toBeNull();
    expect(next.pinnedMember).toEqual(SAMPLE_MEMBER);
    expect(next.isOpen).toBe(true);
  });

  it('CLOSE sets isOpen to false and stores closeReason', () => {
    const openState: NourControllerState = {
      ...INITIAL_NOUR_CONTROLLER_STATE,
      isOpen: true,
      hasOpened: true,
      originRect: SAMPLE_RECT,
    };

    const dragClosed = nourControllerReducer(openState, {
      type: 'CLOSE',
      reason: 'drag',
    });
    expect(dragClosed.isOpen).toBe(false);
    expect(dragClosed.closeReason).toBe('drag');
    expect(dragClosed.hasOpened).toBe(true);

    const defaultClosed = nourControllerReducer(openState, {
      type: 'CLOSE',
    });
    expect(defaultClosed.isOpen).toBe(false);
    expect(defaultClosed.closeReason).toBe('default');
  });

  it('RESET_FOR_USER_CHANGE resets state back to INITIAL_NOUR_CONTROLLER_STATE', () => {
    const dirtyState: NourControllerState = {
      isOpen: true,
      hasOpened: true,
      isWide: true,
      pinnedMember: SAMPLE_MEMBER,
      initialDraft: 'Some draft',
      originRect: SAMPLE_RECT,
      closeReason: 'drag',
    };

    const next = nourControllerReducer(dirtyState, {
      type: 'RESET_FOR_USER_CHANGE',
    });

    expect(next).toEqual(INITIAL_NOUR_CONTROLLER_STATE);
    expect(next.isOpen).toBe(false);
    expect(next.hasOpened).toBe(false);
    expect(next.pinnedMember).toBeNull();
    expect(next.initialDraft).toBeNull();
    expect(next.originRect).toBeNull();
    expect(next.closeReason).toBe('default');
  });

  it('TOGGLE flips isOpen and sets hasOpened to true when opening', () => {
    const opened = nourControllerReducer(INITIAL_NOUR_CONTROLLER_STATE, {
      type: 'TOGGLE',
      originRect: SAMPLE_RECT,
    });
    expect(opened.isOpen).toBe(true);
    expect(opened.hasOpened).toBe(true);
    expect(opened.originRect).toEqual(SAMPLE_RECT);
    expect(opened.closeReason).toBe('default');

    const closed = nourControllerReducer(opened, { type: 'TOGGLE' });
    expect(closed.isOpen).toBe(false);
    expect(closed.hasOpened).toBe(true);
    expect(closed.originRect).toEqual(SAMPLE_RECT);
  });
  it('TOGGLE_WIDE flips isWide and RESET_FOR_USER_CHANGE resets it to false', () => {
    const expanded = nourControllerReducer(INITIAL_NOUR_CONTROLLER_STATE, {
      type: 'TOGGLE_WIDE',
    });
    expect(expanded.isWide).toBe(true);

    const compact = nourControllerReducer(expanded, { type: 'TOGGLE_WIDE' });
    expect(compact.isWide).toBe(false);

    const reset = nourControllerReducer(expanded, { type: 'RESET_FOR_USER_CHANGE' });
    expect(reset.isWide).toBe(false);
  });
});

describe('getExposedNourState', () => {
  const dirtyState: NourControllerState = {
    isOpen: true,
    hasOpened: true,
    isWide: true,
    pinnedMember: SAMPLE_MEMBER,
    initialDraft: 'Draft for user-a',
    originRect: SAMPLE_RECT,
    closeReason: 'drag',
  };

  it('returns current state when previousUserId matches currentUserId', () => {
    expect(getExposedNourState(dirtyState, 'user-a', 'user-a')).toBe(dirtyState);
    expect(getExposedNourState(dirtyState, null, null)).toBe(dirtyState);
  });

  it('masks state to INITIAL_NOUR_CONTROLLER_STATE on account switch', () => {
    expect(getExposedNourState(dirtyState, 'user-a', 'user-b')).toBe(
      INITIAL_NOUR_CONTROLLER_STATE,
    );
  });

  it('masks state to INITIAL_NOUR_CONTROLLER_STATE on sign-out', () => {
    expect(getExposedNourState(dirtyState, 'user-a', null)).toBe(
      INITIAL_NOUR_CONTROLLER_STATE,
    );
  });

  it('masks state to INITIAL_NOUR_CONTROLLER_STATE on sign-in transition', () => {
    expect(getExposedNourState(dirtyState, null, 'user-a')).toBe(
      INITIAL_NOUR_CONTROLLER_STATE,
    );
  });
});
