export interface NourModelOption {
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly provider: string;
  readonly icon: string;
  readonly invertOnDark?: boolean;
  readonly status: 'active' | 'upcoming';
  readonly description: string;
}

export const NOUR_GEMINI_ENGINE = {
  id: 'gemini-2.5-flash',
  label: 'Gemini 2.5 Flash',
  shortLabel: 'Gemini 2.5',
  icon: '/icons/models/gemini.svg',
  description: 'Fast bilingual EN / العربية · Live scoring tools',
} as const;

export const NOUR_MODELS: readonly NourModelOption[] = [
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    shortLabel: 'Gemini 2.5',
    provider: 'Google',
    icon: '/icons/models/gemini.svg',
    status: 'active',
    description: 'Fast bilingual EN / العربية · Live scoring tools',
  },
  {
    id: 'claude-sonnet',
    label: 'Claude Sonnet',
    shortLabel: 'Claude',
    provider: 'Anthropic',
    icon: '/icons/models/claude.svg',
    status: 'upcoming',
    description: 'Deep policy & audit reasoning',
  },
  {
    id: 'gpt-5',
    label: 'GPT-5',
    shortLabel: 'GPT-5',
    provider: 'OpenAI',
    icon: '/icons/models/openai.svg',
    invertOnDark: true,
    status: 'upcoming',
    description: 'Multi-step executive analysis',
  },
  {
    id: 'deepseek-r1',
    label: 'DeepSeek R1',
    shortLabel: 'DeepSeek',
    provider: 'DeepSeek',
    icon: '/icons/models/deepseek.svg',
    status: 'upcoming',
    description: 'Structured ledger verification',
  },
];

export interface NourQuickPrompt {
  readonly id: string;
  readonly label: string;
  readonly prompt: string;
  readonly description: string;
  readonly dir?: 'auto' | 'rtl' | 'ltr';
}

const BASE_QUICK_PROMPTS: readonly NourQuickPrompt[] = [
  {
    id: 'explain-score',
    label: 'Explain my score',
    prompt: 'Explain my current score breakdown',
    description: 'Pillar totals, rank & eligibility',
  },
  {
    id: 'explain-score-ar',
    label: 'اشرح نقاطي الحالية',
    prompt: 'اشرح نقاطي الحالية وترتيبي',
    description: 'ملخص النقاط والأعمدة بالعربية',
    dir: 'rtl',
  },
  {
    id: 'recent-changes',
    label: 'Recent score changes',
    prompt: 'Find my recent score changes',
    description: 'Latest audited ledger updates',
  },
  {
    id: 'scoring-rules',
    label: 'Scoring rules',
    prompt: 'List the active scoring rules and modifiers',
    description: 'Active 26–27 rule codes & weights',
  },
];

const AUTHORITY_QUICK_PROMPTS: readonly NourQuickPrompt[] = [
  {
    id: 'verify-integrity',
    label: 'Verify member integrity',
    prompt: 'Verify score integrity for ',
    description: 'Cross-check ledger, summary & audit',
  },
  {
    id: 'prepare-change',
    label: 'Prepare score change',
    prompt: 'Prepare a score change for ',
    description: 'Draft a confirmation-gated review card',
  },
];

export interface PinnedNourMember {
  memberId: string;
  fullName: string;
  orgUnitId?: string;
}

export function getNourQuickPrompts(canPrepareChanges: boolean): readonly NourQuickPrompt[] {
  return canPrepareChanges
    ? [...BASE_QUICK_PROMPTS, ...AUTHORITY_QUICK_PROMPTS]
    : BASE_QUICK_PROMPTS;
}

export function getMemberScopedQuickPrompts(
  member: PinnedNourMember,
  canPrepareChanges: boolean,
): readonly NourQuickPrompt[] {
  const scopeLabel = member.orgUnitId
    ? `${member.fullName} · ${member.orgUnitId}`
    : member.fullName;

  const basePrompts: readonly NourQuickPrompt[] = [
    {
      id: 'member-summary',
      label: 'Explain score breakdown',
      prompt: `Explain the current score breakdown for ${member.memberId} (${member.fullName})`,
      description: `Pillar totals & rank for ${scopeLabel}`,
    },
    {
      id: 'member-ledger',
      label: 'Recent ledger entries',
      prompt: `Show recent score ledger entries for ${member.memberId} (${member.fullName})`,
      description: 'Latest audited score updates',
    },
    {
      id: 'member-summary-ar',
      label: 'اشرح نقاط العضو',
      prompt: `اشرح نقاط العضو ${member.memberId} (${member.fullName}) وتفاصيل الأعمدة`,
      description: 'ملخص النقاط والأعمدة بالعربية',
      dir: 'rtl',
    },
  ];

  if (!canPrepareChanges) {
    return basePrompts;
  }

  const authorityPrompts: readonly NourQuickPrompt[] = [
    {
      id: 'member-verify-integrity',
      label: 'Verify score integrity',
      prompt: `Verify score integrity for ${member.memberId}`,
      description: 'Cross-check ledger, summary & audit',
    },
    {
      id: 'member-prepare-change',
      label: 'Prepare score change',
      prompt: `Prepare a score change for ${member.memberId}`,
      description: 'Draft a confirmation-gated review card',
    },
  ];

  return [...basePrompts, ...authorityPrompts];
}

export function detectSpeechLang(text: string): string {
  return /[\u0600-\u06FF]/.test(text) ? 'ar-EG' : 'en-US';
}
