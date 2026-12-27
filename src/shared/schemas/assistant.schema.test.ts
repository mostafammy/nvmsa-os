import { describe, expect, it } from 'vitest';
import {
  AssistantContextItemSchema,
  AssistantContextSearchQuerySchema,
  AssistantContextSearchResponseSchema,
  AssistantUiContextSchema,
  MAX_ATTACHED_CONTEXTS,
} from './assistant.schema';

describe('AssistantContextItemSchema', () => {
  it('accepts valid member, rule, and unit items', () => {
    const member = AssistantContextItemSchema.parse({
      kind: 'member',
      id: 'NVMSA-2627-019',
      label: 'Ahmed Ali',
      subtitle: 'NVMSA-2627-019 · ahmed.ali@gmail.com',
      badge: 'SCOME',
      meta: { orgUnitId: 'SCOME', membershipStatus: 'ACTIVE' },
    });
    expect(member.kind).toBe('member');

    const rule = AssistantContextItemSchema.parse({
      kind: 'rule',
      id: 'rule-1',
      label: 'Local OC Member',
      subtitle: 'CORE_WORK · Local · CORE_OC_LOCAL',
      badge: '+15.00',
      meta: { ruleCode: 'CORE_OC_LOCAL', pillar: 'CORE_WORK', pointsX100: 1500 },
    });
    expect(rule.kind).toBe('rule');

    const unit = AssistantContextItemSchema.parse({
      kind: 'unit',
      id: 'SCOME',
      label: 'SCOME',
      subtitle: 'Standing Committee on Medical Education',
      badge: 'SCOME',
      meta: { orgUnitId: 'SCOME' },
    });
    expect(unit.kind).toBe('unit');
  });

  it('rejects unknown context kind', () => {
    const result = AssistantContextItemSchema.safeParse({
      kind: 'event',
      id: 'evt-1',
      label: 'Annual GA',
    });
    expect(result.success).toBe(false);
  });
});

describe('AssistantContextSearchQuerySchema', () => {
  it('defaults q to empty string and limit to 12 when omitted', () => {
    const parsed = AssistantContextSearchQuerySchema.parse({});
    expect(parsed).toEqual({
      q: '',
      kinds: undefined,
      limit: 12,
      offset: 0,
    });
  });

  it('parses comma-separated kinds into deduplicated list', () => {
    const parsed = AssistantContextSearchQuerySchema.parse({
      q: '  ahmed  ',
      kinds: 'member,unit,member',
      limit: '15',
    });
    expect(parsed).toEqual({
      q: 'ahmed',
      kinds: ['member', 'unit'],
      limit: 15,
      offset: 0,
    });
  });

  it('accepts array of kinds from repeated query params and deduplicates', () => {
    const parsed = AssistantContextSearchQuerySchema.parse({
      kinds: ['rule', 'member,rule'],
    });
    expect(parsed.kinds).toEqual(['rule', 'member']);
  });

  it('normalizes empty kinds string to undefined', () => {
    const parsed = AssistantContextSearchQuerySchema.parse({ kinds: '  ' });
    expect(parsed.kinds).toBeUndefined();
  });

  it('rejects invalid kind tokens', () => {
    const result = AssistantContextSearchQuerySchema.safeParse({
      kinds: 'member,invalid_kind',
    });
    expect(result.success).toBe(false);
  });

  it('rejects limit above 20 or below 1', () => {
    expect(AssistantContextSearchQuerySchema.safeParse({ limit: 21 }).success).toBe(false);
    expect(AssistantContextSearchQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(AssistantContextSearchQuerySchema.safeParse({ limit: -3 }).success).toBe(false);
  });
});

describe('AssistantContextSearchResponseSchema', () => {
  it('validates search response shape', () => {
    const parsed = AssistantContextSearchResponseSchema.parse({
      query: 'scome',
      items: [
        {
          item: { kind: 'unit', id: 'SCOME', label: 'SCOME' },
          score: 1,
          matchedField: 'code',
        },
      ],
      countsByKind: { member: 0, rule: 0, unit: 1 },
    });
    expect(parsed.items).toHaveLength(1);
    expect(parsed.countsByKind.unit).toBe(1);
  });
});

describe('AssistantUiContextSchema', () => {
  it('remains backwards-compatible with activeRoute and viewingMemberId only', () => {
    const parsed = AssistantUiContextSchema.parse({
      activeRoute: '/scoring',
      viewingMemberId: 'NVMSA-2627-019',
    });
    expect(parsed.activeRoute).toBe('/scoring');
    expect(parsed.viewingMemberId).toBe('NVMSA-2627-019');
    expect(parsed.attachedContexts).toBeUndefined();
  });

  it('accepts up to MAX_ATTACHED_CONTEXTS (5) items and rejects 6 items', () => {
    expect(MAX_ATTACHED_CONTEXTS).toBe(5);

    const fiveItems = Array.from({ length: 5 }, (_, i) => ({
      kind: 'member' as const,
      id: `NVMSA-2627-00${i + 1}`,
      label: `Member ${i + 1}`,
    }));
    const valid = AssistantUiContextSchema.safeParse({ attachedContexts: fiveItems });
    expect(valid.success).toBe(true);

    const sixItems = [
      ...fiveItems,
      { kind: 'unit' as const, id: 'SCOME', label: 'SCOME' },
    ];
    const invalid = AssistantUiContextSchema.safeParse({ attachedContexts: sixItems });
    expect(invalid.success).toBe(false);
  });
});
