import { describe, expect, it } from 'vitest';
import {
  detectSpeechLang,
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
});
