export const SCORING_PILLARS = [
  'REPRESENTATION',
  'MANAGERIAL',
  'CORE_WORK',
  'DISCIPLINE',
  'BEHAVIORS',
] as const;

export type ScoringPillar = (typeof SCORING_PILLARS)[number];

export const PILLAR_LABELS: Record<ScoringPillar, string> = {
  REPRESENTATION: 'Representation',
  MANAGERIAL: 'Managerial & Org Work',
  CORE_WORK: 'Core Work',
  DISCIPLINE: 'Discipline & Accountability',
  BEHAVIORS: 'Behaviors & Team Values',
};

export const PRIVATE_PILLARS: readonly ScoringPillar[] = ['DISCIPLINE', 'BEHAVIORS'];

export const PILLAR_WEIGHTS_BPS: Record<ScoringPillar, number> = {
  REPRESENTATION: 3000, // 30%
  MANAGERIAL: 2000,     // 20%
  CORE_WORK: 4000,      // 40%
  DISCIPLINE: 500,      // 5%
  BEHAVIORS: 500,       // 5%
};

export const BPS_DENOMINATOR = 10_000;

export const PARTICIPATION_LEVELS = [
  'LOCAL',
  'NATIONAL',
  'INTERNATIONAL',
  'GLOBAL',
] as const;

export type ParticipationLevel = (typeof PARTICIPATION_LEVELS)[number];

export const REVIEW_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const LEDGER_ENTRY_TYPES = [
  'STANDARD',
  'CLAIM',
  'DIRECT',
  'STREAK',
  'REVERSAL',
] as const;

export type LedgerEntryType = (typeof LEDGER_ENTRY_TYPES)[number];

export const SCORE_MODIFIERS = [
  'NONE',
  'ONLINE_PAIR_MINUS_THIRD',
  'CI_VIOLATION_MINUS_50',
  'ACTIVE_BONUS_PLUS_2',
  'FAIR_WIN_DOUBLE_BONUS',
] as const;

export type ScoreModifier = (typeof SCORE_MODIFIERS)[number];

export const MODIFIER_LABELS: Record<ScoreModifier, string> = {
  NONE: 'Standard',
  ONLINE_PAIR_MINUS_THIRD: 'Online w/ Physical Pair (-1/3)',
  CI_VIOLATION_MINUS_50: 'CI Violation (-50%)',
  ACTIVE_BONUS_PLUS_2: 'Active Bonus (+2)',
  FAIR_WIN_DOUBLE_BONUS: 'GA Fair Win (2×)',
};

export const MEMBERSHIP_STATUSES = ['ACTIVE', 'EB', 'TO', 'ALUMNI', 'SUPCO'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const INELIGIBLE_MEMBERSHIP_STATUSES: readonly MembershipStatus[] = [
  'TO',
  'ALUMNI',
  'SUPCO',
];

export const SCORING_AGGREGATION_MODES = ['RAW_ACCUMULATIVE', 'WEIGHTED_PILLAR'] as const;
export type ScoringAggregationMode = (typeof SCORING_AGGREGATION_MODES)[number];

export const BASE_UNIT_POINTS_X100 = 600;
export const ACTIVE_BONUS_POINTS_X100 = 200;
export const MULTIPLIER_SCALE = 10_000;
export const DEFAULT_SCORING_PERIOD = 'TERM-26-27';
export const MAX_BATCH_ATTENDEES = 200;
export const MAX_PROOF_URL_LENGTH = 1024;

export const STREAK_THRESHOLDS = {
  PARTICIPATION_T1: 5,
  PARTICIPATION_T2: 10,
  DEADLINE_T1: 2,
  DEADLINE_T2: 5,
} as const;

export const SYSTEM_RULE_CODES = {
  LATE_MINUTES_PENALTY: 'P4_MISSING_DEADLINE',
  UNEXCUSED_ABSENCE: 'P4_UNEXCUSED_ABSENCE',
  COC_VIOLATION: 'P4_COC_VIOLATION',
  STREAK_PARTICIPATION_5: 'P4_PARTICIPATION_STREAK_5',
  STREAK_PARTICIPATION_10: 'P4_PARTICIPATION_STREAK_10',
  STREAK_DEADLINE_2: 'P4_DEADLINE_STREAK_2',
  STREAK_DEADLINE_5: 'P4_DEADLINE_STREAK_5',
} as const;

export const ORG_UNIT_ALIASES: Record<string, string> = {
  CBSDD: 'CBSD',
  CBDD: 'CBSD',
  CB: 'CBSD',
  PNSDD: 'PNSD',
  PUBS: 'PNSD',
  PSDD: 'PSD',
  RSDD: 'RSD',
  'SCOPE/SCORE': 'SCOPE',
  'SCORE/SCOPE': 'SCOPE',
};

export function resolveCanonicalOrgUnitId(raw: string): string {
  const normalized = raw.trim().toUpperCase();
  return ORG_UNIT_ALIASES[normalized] ?? normalized;
}

export const MAX_ATTACHED_CONTEXTS = 5;

