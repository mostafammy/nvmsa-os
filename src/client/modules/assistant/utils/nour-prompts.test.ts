import { describe, expect, it } from 'vitest';
import type { AssistantContextItem } from '@shared/types';
import {
  detectSpeechLang,
  getContextScopedQuickPrompts,
  getMemberScopedQuickPrompts,
  getNourQuickPrompts,
  NOUR_GEMINI_ENGINE,
  NOUR_MODELS,
} from './nour-prompts';

describe('nour-prompts', () => {
  it('sets Gemini 2.5 Flash as the only active model and marks others as upcoming with local icons', () => {
    expect(NOUR_GEMINI_ENGINE.id).toBe('gemini-2.5-flash');
    expect(NOUR_GEMINI_ENGINE.icon).toBe('/icons/models/gemini.svg');

    const active = NOUR_MODELS.filter((m) => m.status === 'active');
    const upcoming = NOUR_MODELS.filter((m) => m.status === 'upcoming');

    expect(active).toHaveLength(1);
    expect(active[0]?.id).toBe('gemini-2.5-flash');
    expect(upcoming.length).toBeGreaterThanOrEqual(3);

    for (const model of NOUR_MODELS) {
      expect(model.icon).toMatch(/^\/icons\/models\/[a-z0-9-]+\.svg$/);
      expect(model.icon).not.toContain('cdn.21st.dev');
    }
  });

  it('returns 4 read-only prompts for members without score authority', () => {
    const prompts = getNourQuickPrompts(false);
    expect(prompts).toHaveLength(4);
    const ids = prompts.map((p) => p.id);
    expect(ids).toEqual([
      'explain-score',
      'explain-score-ar',
      'recent-changes',
      'scoring-rules',
    ]);
    expect(ids).not.toContain('verify-integrity');
    expect(ids).not.toContain('prepare-change');
  });

  it('includes score-authority prompts when canPrepareChanges is true', () => {
    const prompts = getNourQuickPrompts(true);
    expect(prompts).toHaveLength(6);
    const ids = prompts.map((p) => p.id);
    expect(ids).toContain('verify-integrity');
    expect(ids).toContain('prepare-change');
  });

  it('detects speech recognition language from existing text', () => {
    expect(detectSpeechLang('اشرح نقاطي الحالية')).toBe('ar-EG');
    expect(detectSpeechLang('Check نتيجتي')).toBe('ar-EG');
    expect(detectSpeechLang('Explain my score')).toBe('en-US');
    expect(detectSpeechLang('')).toBe('en-US');
  });

  it('returns read-only member-scoped prompts without authority actions when canPrepareChanges is false', () => {
    const member = {
      memberId: 'NVMSA-2627-019',
      fullName: 'Ahmed Ali',
      orgUnitId: 'SCOME',
    };
    const prompts = getMemberScopedQuickPrompts(member, false);
    const ids = prompts.map((p) => p.id);

    expect(ids).toEqual(['member-summary', 'member-ledger', 'member-summary-ar']);
    expect(ids).not.toContain('member-prepare-change');
    expect(ids).not.toContain('member-verify-integrity');

    for (const prompt of prompts) {
      expect(prompt.prompt).toContain('NVMSA-2627-019');
    }

    const arabicPrompt = prompts.find((p) => p.id === 'member-summary-ar');
    expect(arabicPrompt?.dir).toBe('rtl');
  });

  it('includes member-verify-integrity and member-prepare-change when canPrepareChanges is true', () => {
    const member = {
      memberId: 'NVMSA-2627-019',
      fullName: 'Ahmed Ali',
      orgUnitId: 'SCOME',
    };
    const prompts = getMemberScopedQuickPrompts(member, true);
    const ids = prompts.map((p) => p.id);

    expect(ids).toContain('member-summary');
    expect(ids).toContain('member-ledger');
    expect(ids).toContain('member-summary-ar');
    expect(ids).toContain('member-verify-integrity');
    expect(ids).toContain('member-prepare-change');

    for (const prompt of prompts) {
      expect(prompt.prompt).toContain('NVMSA-2627-019');
    }
  });
});

describe('getContextScopedQuickPrompts', () => {
  const memberItem: AssistantContextItem = {
    kind: 'member',
    id: 'NVMSA-2627-019',
    label: 'Ahmed Ali',
    badge: 'SCOME',
    meta: { orgUnitId: 'SCOME' },
  };
  const ruleItem: AssistantContextItem = {
    kind: 'rule',
    id: 'rule-oc',
    label: 'Local OC Member',
    badge: '+15',
    meta: { ruleCode: 'CORE_OC_LOCAL', pointsX100: 1500 },
  };
  const unitItem: AssistantContextItem = {
    kind: 'unit',
    id: 'SCOME',
    label: 'SCOME',
    subtitle: 'Standing Committee on Medical Education',
    meta: { orgUnitId: 'SCOME' },
  };

  it('returns combo Member + Rule prompts with draft action only when canPrepareChanges is true', () => {
    const readOnly = getContextScopedQuickPrompts([memberItem, ruleItem], false);
    expect(readOnly[0]?.id).toBe('combo-explain-rule');
    expect(readOnly[0]?.prompt).toContain('CORE_OC_LOCAL');
    expect(readOnly[0]?.prompt).toContain('NVMSA-2627-019');
    expect(readOnly.some((p) => p.id === 'combo-draft-score')).toBe(false);

    const authority = getContextScopedQuickPrompts([memberItem, ruleItem], true);
    expect(authority[0]?.id).toBe('combo-draft-score');
    expect(authority[0]?.label).toContain('+15');
    expect(authority[0]?.prompt).toContain('NVMSA-2627-019');
    expect(authority[0]?.prompt).toContain('CORE_OC_LOCAL');
    expect(authority[1]?.id).toBe('combo-explain-rule');
  });

  it('delegates to member-scoped prompts when only a member is attached', () => {
    const prompts = getContextScopedQuickPrompts([memberItem], false);
    expect(prompts.map((p) => p.id)).toEqual([
      'member-summary',
      'member-ledger',
      'member-summary-ar',
    ]);
  });

  it('returns unit-scoped prompts including Arabic RTL prompt when only a unit is attached', () => {
    const prompts = getContextScopedQuickPrompts([unitItem], false);
    expect(prompts[0]?.id).toBe('unit-standings');
    expect(prompts[0]?.prompt).toContain('SCOME');
    expect(prompts[1]?.id).toBe('unit-top-ar');
    expect(prompts[1]?.dir).toBe('rtl');
    expect(prompts[1]?.prompt).toContain('SCOME');
  });

  it('returns rule-scoped prompt followed by base prompts when only a rule is attached', () => {
    const prompts = getContextScopedQuickPrompts([ruleItem], false);
    expect(prompts[0]?.id).toBe('rule-explain');
    expect(prompts[0]?.prompt).toContain('CORE_OC_LOCAL');
    expect(prompts).toHaveLength(5);
  });

  it('falls back to default quick prompts when no context items are attached', () => {
    expect(getContextScopedQuickPrompts([], false)).toEqual(getNourQuickPrompts(false));
    expect(getContextScopedQuickPrompts([], true)).toEqual(getNourQuickPrompts(true));
  });
});
