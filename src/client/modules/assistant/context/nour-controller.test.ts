import { describe, expect, it } from 'vitest';
import { MAX_ATTACHED_CONTEXTS } from '@shared/constants';
import type { AssistantContextItem } from '@shared/types';
import type { MorphRect } from '../utils/nour-morph';
import {
  derivePinnedMember,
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

const SECOND_MEMBER: AssistantContextItem = {
  kind: 'member',
  id: 'NVMSA-2627-025',
  label: 'Sara Hassan',
  badge: 'SCORA',
  meta: { orgUnitId: 'SCORA' },
};

const SAMPLE_RULE: AssistantContextItem = {
  kind: 'rule',
  id: 'RULE-ATT-01',
  label: 'Workshop Attendance',
  badge: '+20',
  meta: { ruleCode: 'ATT-01', pointsX100: 2000 },
};

const SAMPLE_UNIT: AssistantContextItem = {
  kind: 'unit',
  id: 'SCOME',
  label: 'Standing Committee on Medical Education',
  badge: 'Committee',
  meta: { orgUnitId: 'SCOME' },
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

  it('ATTACH_CONTEXT appends distinct items across member, rule, and unit', () => {
    const afterMember = nourControllerReducer(INITIAL_NOUR_CONTROLLER_STATE, {
      type: 'ATTACH_CONTEXT',
      item: SECOND_MEMBER,
    });
    const afterRule = nourControllerReducer(afterMember, {
      type: 'ATTACH_CONTEXT',
      item: SAMPLE_RULE,
    });
    const afterUnit = nourControllerReducer(afterRule, {
      type: 'ATTACH_CONTEXT',
      item: SAMPLE_UNIT,
    });

    expect(afterUnit.attachedContexts).toEqual([
      SECOND_MEMBER,
      SAMPLE_RULE,
      SAMPLE_UNIT,
    ]);
    expect(derivePinnedMember(afterUnit.attachedContexts)).toEqual({
      memberId: 'NVMSA-2627-025',
      fullName: 'Sara Hassan',
      orgUnitId: 'SCORA',
    });
  });

  it('ATTACH_CONTEXT deduplicates and updates matching kind:id without creating a second chip', () => {
    const initial: NourControllerState = {
      ...INITIAL_NOUR_CONTROLLER_STATE,
      attachedContexts: [SAMPLE_RULE, SAMPLE_UNIT],
    };
    const updatedRule: AssistantContextItem = {
      ...SAMPLE_RULE,
      label: 'Workshop Attendance (Updated)',
      badge: '+25',
    };

    const next = nourControllerReducer(initial, {
      type: 'ATTACH_CONTEXT',
      item: updatedRule,
    });

    expect(next.attachedContexts).toHaveLength(2);
    expect(next.attachedContexts[0]).toEqual(updatedRule);
    expect(next.attachedContexts[1]).toEqual(SAMPLE_UNIT);
  });

  it('ATTACH_CONTEXT enforces MAX_ATTACHED_CONTEXTS = 5 while still allowing updates to existing items', () => {
    expect(MAX_ATTACHED_CONTEXTS).toBe(5);

    let state = INITIAL_NOUR_CONTROLLER_STATE;
    for (let i = 1; i <= 5; i += 1) {
      state = nourControllerReducer(state, {
        type: 'ATTACH_CONTEXT',
        item: {
          kind: 'rule',
          id: `RULE-${i}`,
          label: `Rule ${i}`,
        },
      });
    }
    expect(state.attachedContexts).toHaveLength(5);

    const afterSixth = nourControllerReducer(state, {
      type: 'ATTACH_CONTEXT',
      item: {
        kind: 'unit',
        id: 'SCORA',
        label: 'SCORA',
      },
    });
    expect(afterSixth.attachedContexts).toHaveLength(5);
    expect(afterSixth.attachedContexts.some((item) => item.id === 'SCORA')).toBe(false);

    const updatedThird: AssistantContextItem = {
      kind: 'rule',
      id: 'RULE-3',
      label: 'Rule 3 Updated',
    };
    const afterUpdate = nourControllerReducer(afterSixth, {
      type: 'ATTACH_CONTEXT',
      item: updatedThird,
    });
    expect(afterUpdate.attachedContexts).toHaveLength(5);
    expect(afterUpdate.attachedContexts[2]).toEqual(updatedThird);
  });

  it('REMOVE_CONTEXT removes only the matching kind:id', () => {
    const sameIdOtherKind: AssistantContextItem = {
      kind: 'rule',
      id: 'SCOME',
      label: 'SCOME Rule',
    };
    const prev: NourControllerState = {
      ...INITIAL_NOUR_CONTROLLER_STATE,
      attachedContexts: [SAMPLE_UNIT, sameIdOtherKind, SAMPLE_RULE],
    };

    const next = nourControllerReducer(prev, {
      type: 'REMOVE_CONTEXT',
      kind: 'unit',
      id: 'SCOME',
    });

    expect(next.attachedContexts).toEqual([sameIdOtherKind, SAMPLE_RULE]);
  });

  it('CLEAR_CONTEXTS empties attachedContexts', () => {
    const prev: NourControllerState = {
      ...INITIAL_NOUR_CONTROLLER_STATE,
      isOpen: true,
      hasOpened: true,
      attachedContexts: [SECOND_MEMBER, SAMPLE_RULE, SAMPLE_UNIT],
    };

    const next = nourControllerReducer(prev, { type: 'CLEAR_CONTEXTS' });

    expect(next.isOpen).toBe(true);
    expect(next.attachedContexts).toEqual([]);
    expect(derivePinnedMember(next.attachedContexts)).toBeNull();
  });

  it('ATTACH_MEMBER adds a normalized member context item, opens panel, and stores optional prompt draft and originRect', () => {
    const next = nourControllerReducer(INITIAL_NOUR_CONTROLLER_STATE, {
      type: 'ATTACH_MEMBER',
      member: SAMPLE_MEMBER,
      prompt: 'Explain score breakdown for NVMSA-2627-019',
      originRect: SAMPLE_RECT,
    });

    expect(next.isOpen).toBe(true);
    expect(next.hasOpened).toBe(true);
    expect(next.attachedContexts).toEqual([
      {
        kind: 'member',
        id: 'NVMSA-2627-019',
        label: 'Ahmed Ali',
        badge: 'SCOME',
        meta: { orgUnitId: 'SCOME' },
      },
    ]);
    expect(derivePinnedMember(next.attachedContexts)).toEqual(SAMPLE_MEMBER);
    expect(next.initialDraft).toBe('Explain score breakdown for NVMSA-2627-019');
    expect(next.originRect).toEqual(SAMPLE_RECT);
    expect(next.closeReason).toBe('default');
  });

  it('ATTACH_MEMBER deduplicates same member and preserves other attached contexts', () => {
    const prev: NourControllerState = {
      ...INITIAL_NOUR_CONTROLLER_STATE,
      initialDraft: 'Old draft',
      originRect: OTHER_RECT,
      attachedContexts: [
        SAMPLE_RULE,
        {
          kind: 'member',
          id: 'NVMSA-2627-019',
          label: 'Old Name',
        },
      ],
    };

    const next = nourControllerReducer(prev, {
      type: 'ATTACH_MEMBER',
      member: SAMPLE_MEMBER,
    });

    expect(next.isOpen).toBe(true);
    expect(next.hasOpened).toBe(true);
    expect(next.attachedContexts).toEqual([
      SAMPLE_RULE,
      {
        kind: 'member',
        id: 'NVMSA-2627-019',
        label: 'Ahmed Ali',
        badge: 'SCOME',
        meta: { orgUnitId: 'SCOME' },
      },
    ]);
    expect(derivePinnedMember(next.attachedContexts)).toEqual(SAMPLE_MEMBER);
    expect(next.initialDraft).toBeNull();
    expect(next.originRect).toBeNull();
    expect(next.closeReason).toBe('default');
  });

  it('ATTACH_MEMBER with replaceOldest evicts the oldest item when at MAX_ATTACHED_CONTEXTS', () => {
    let state = INITIAL_NOUR_CONTROLLER_STATE;
    for (let i = 1; i <= MAX_ATTACHED_CONTEXTS; i += 1) {
      state = nourControllerReducer(state, {
        type: 'ATTACH_CONTEXT',
        item: {
          kind: 'rule',
          id: `RULE-${i}`,
          label: `Rule ${i}`,
        },
      });
    }

    const next = nourControllerReducer(state, {
      type: 'ATTACH_MEMBER',
      member: SAMPLE_MEMBER,
      replaceOldest: true,
    });

    expect(next.isOpen).toBe(true);
    expect(next.attachedContexts).toHaveLength(MAX_ATTACHED_CONTEXTS);
    expect(next.attachedContexts.some((item) => item.id === 'RULE-1')).toBe(false);
    expect(next.attachedContexts[0]?.id).toBe('RULE-2');
    expect(next.attachedContexts[MAX_ATTACHED_CONTEXTS - 1]).toEqual({
      kind: 'member',
      id: 'NVMSA-2627-019',
      label: 'Ahmed Ali',
      badge: 'SCOME',
      meta: { orgUnitId: 'SCOME' },
    });
  });

  it('ATTACH_MEMBER with replaceOldest does not evict when member is already attached', () => {
    const existingMember: AssistantContextItem = {
      kind: 'member',
      id: SAMPLE_MEMBER.memberId,
      label: 'Old Ahmed Name',
      badge: 'SCOME',
      meta: { orgUnitId: 'SCOME' },
    };
    const state: NourControllerState = {
      ...INITIAL_NOUR_CONTROLLER_STATE,
      attachedContexts: [
        SAMPLE_RULE,
        existingMember,
        SAMPLE_UNIT,
        { kind: 'rule', id: 'RULE-3', label: 'Rule 3' },
        { kind: 'rule', id: 'RULE-4', label: 'Rule 4' },
      ],
    };

    const next = nourControllerReducer(state, {
      type: 'ATTACH_MEMBER',
      member: SAMPLE_MEMBER,
      replaceOldest: true,
    });

    expect(next.attachedContexts).toHaveLength(MAX_ATTACHED_CONTEXTS);
    expect(next.attachedContexts[0]).toEqual(SAMPLE_RULE);
    expect(next.attachedContexts[1]?.label).toBe('Ahmed Ali');
  });

  it('CLEAR_PINNED_MEMBER removes only the first attached member item without closing isOpen', () => {
    const prev: NourControllerState = {
      ...INITIAL_NOUR_CONTROLLER_STATE,
      isOpen: true,
      hasOpened: true,
      attachedContexts: [
        SAMPLE_RULE,
        {
          kind: 'member',
          id: 'NVMSA-2627-019',
          label: 'Ahmed Ali',
          badge: 'SCOME',
          meta: { orgUnitId: 'SCOME' },
        },
        SECOND_MEMBER,
      ],
    };

    const next = nourControllerReducer(prev, { type: 'CLEAR_PINNED_MEMBER' });

    expect(next.isOpen).toBe(true);
    expect(next.attachedContexts).toEqual([SAMPLE_RULE, SECOND_MEMBER]);
    expect(derivePinnedMember(next.attachedContexts)).toEqual({
      memberId: 'NVMSA-2627-025',
      fullName: 'Sara Hassan',
      orgUnitId: 'SCORA',
    });
  });

  it('CONSUME_INITIAL_DRAFT sets initialDraft to null without changing other fields', () => {
    const prev: NourControllerState = {
      ...INITIAL_NOUR_CONTROLLER_STATE,
      isOpen: true,
      hasOpened: true,
      attachedContexts: [SECOND_MEMBER],
      initialDraft: 'Draft message',
    };

    const next = nourControllerReducer(prev, { type: 'CONSUME_INITIAL_DRAFT' });

    expect(next.initialDraft).toBeNull();
    expect(next.attachedContexts).toEqual([SECOND_MEMBER]);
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

  it('RESET_FOR_USER_CHANGE resets state back to INITIAL_NOUR_CONTROLLER_STATE and clears attachedContexts', () => {
    const dirtyState: NourControllerState = {
      isOpen: true,
      hasOpened: true,
      isWide: true,
      attachedContexts: [SECOND_MEMBER, SAMPLE_RULE],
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
    expect(next.attachedContexts).toEqual([]);
    expect(derivePinnedMember(next.attachedContexts)).toBeNull();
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
    attachedContexts: [SECOND_MEMBER, SAMPLE_RULE],
    initialDraft: 'Draft for user-a',
    originRect: SAMPLE_RECT,
    closeReason: 'drag',
  };

  it('returns current state when previousUserId matches currentUserId', () => {
    expect(getExposedNourState(dirtyState, 'user-a', 'user-a')).toBe(dirtyState);
    expect(getExposedNourState(dirtyState, null, null)).toBe(dirtyState);
  });

  it('masks state and attachedContexts to INITIAL_NOUR_CONTROLLER_STATE on account switch', () => {
    const exposed = getExposedNourState(dirtyState, 'user-a', 'user-b');
    expect(exposed).toBe(INITIAL_NOUR_CONTROLLER_STATE);
    expect(exposed.attachedContexts).toEqual([]);
  });

  it('masks state and attachedContexts to INITIAL_NOUR_CONTROLLER_STATE on sign-out', () => {
    const exposed = getExposedNourState(dirtyState, 'user-a', null);
    expect(exposed).toBe(INITIAL_NOUR_CONTROLLER_STATE);
    expect(exposed.attachedContexts).toEqual([]);
  });

  it('masks state to INITIAL_NOUR_CONTROLLER_STATE on sign-in transition', () => {
    expect(getExposedNourState(dirtyState, null, 'user-a')).toBe(
      INITIAL_NOUR_CONTROLLER_STATE,
    );
  });
});
