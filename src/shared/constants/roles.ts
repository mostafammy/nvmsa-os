import {
  DEFAULT_SCORING_PERIOD,
  type ScoringAggregationMode,
} from './scoring';

export const SEAT_TIERS = [
  'super_admin',
  'eb_president',
  'eb',
  'officer_sd_ops',
  'officer_sc',
  'officer_sd',
  'member',
] as const;

export type SeatTier = (typeof SEAT_TIERS)[number];

export const VISIBLE_SEAT_TIERS = [
  'eb_president',
  'eb',
  'officer_sd_ops',
  'officer_sc',
  'officer_sd',
] as const;

export type VisibleSeatTier = (typeof VISIBLE_SEAT_TIERS)[number];

export const SEAT_BRANCHES = [
  'EXECUTIVE_BOARD',
  'STANDING_COMMITTEE',
  'SUPPORT_DIVISION',
] as const;

export type SeatBranch = (typeof SEAT_BRANCHES)[number];

export interface SeatCapabilities {
  canBookSlots: boolean;
  canBookAnyUnit: boolean;
  canMutateAnySlot: boolean;
  canBackfillPastDates: boolean;
  canManageSeats: boolean;
  canManageOrgUnits: boolean;
  canManageConfig: boolean;
  canSubmitScoringBatch: boolean;
  canApproveScores: boolean;
  canLogPrivateScores: boolean;
  canManageScoringRegistry: boolean;
  canSeeSuperAdmin: boolean;
}

export type ConfigurableCapabilityKey = Exclude<keyof SeatCapabilities, 'canSeeSuperAdmin'>;
export type ConfigurableCapabilities = Pick<SeatCapabilities, ConfigurableCapabilityKey>;
export type NullableConfigurableCapabilities = {
  [K in ConfigurableCapabilityKey]?: boolean | null;
};

export interface CapabilityDescriptor {
  key: ConfigurableCapabilityKey;
  label: string;
  description: string;
  category: 'Calendar' | 'Governance' | 'Scoring';
}

export const CONFIGURABLE_CAPABILITIES: readonly CapabilityDescriptor[] = [
  {
    key: 'canBookSlots',
    label: 'Book Spots',
    description: 'Create new calendar post bookings for permitted committees or divisions.',
    category: 'Calendar',
  },
  {
    key: 'canBookAnyUnit',
    label: 'Book Any Unit',
    description: 'Schedule posts on behalf of any active committee, division, or board.',
    category: 'Calendar',
  },
  {
    key: 'canMutateAnySlot',
    label: 'Manage Any Slot',
    description: 'Edit, relocate, override, or cancel slots owned by any seat.',
    category: 'Calendar',
  },
  {
    key: 'canBackfillPastDates',
    label: 'Backfill Past Dates',
    description: 'Book or place slots onto past Cairo calendar dates.',
    category: 'Calendar',
  },
  {
    key: 'canManageSeats',
    label: 'Manage Seats',
    description: 'Reassign seat emails, toggle seat status, and update seat unit scopes.',
    category: 'Governance',
  },
  {
    key: 'canManageOrgUnits',
    label: 'Manage Org Units',
    description: 'Create or edit committees, support divisions, and board units.',
    category: 'Governance',
  },
  {
    key: 'canManageConfig',
    label: 'Manage LC Config',
    description: 'Control LC booking freezes, role permissions, and governance audit logs.',
    category: 'Governance',
  },
  {
    key: 'canSubmitScoringBatch',
    label: 'Submit Scoring Events',
    description: 'Submit batch event attendance lists for the Scoring Engine.',
    category: 'Scoring',
  },
  {
    key: 'canApproveScores',
    label: 'Approve Scores',
    description: 'Approve, reject, reverse ledger entries, and award streak milestones (SecGen).',
    category: 'Scoring',
  },
  {
    key: 'canLogPrivateScores',
    label: 'Log Private Pillars',
    description: 'Log and view private Pillar 4 (Discipline) and Pillar 5 (Behaviors) entries.',
    category: 'Scoring',
  },
  {
    key: 'canManageScoringRegistry',
    label: 'Manage Score Registry',
    description: 'Import 26–27 members, toggle scoring eligibility, and export LGA CSVs.',
    category: 'Scoring',
  },
] as const;

export const PRESIDENT_LOCKED_CAPABILITIES: readonly ConfigurableCapabilityKey[] = [
  'canManageSeats',
  'canManageOrgUnits',
  'canManageConfig',
];

export interface LcPolicyFlags {
  officerBookingEnabled: boolean;
  pnsddFollowsOfficerFreeze: boolean;
  bookingFreezeNotice: string | null;
  maxAdvanceBookingDays: number | null;
  relocationsEnabled: boolean;
  scoringAggregationMode: ScoringAggregationMode;
  activeScoringPeriod: string;
  scoringSubmissionsEnabled: boolean;
}

export const DEFAULT_LC_CONFIG: LcPolicyFlags = {
  officerBookingEnabled: true,
  pnsddFollowsOfficerFreeze: false,
  bookingFreezeNotice: null,
  maxAdvanceBookingDays: null,
  relocationsEnabled: true,
  scoringAggregationMode: 'RAW_ACCUMULATIVE',
  activeScoringPeriod: DEFAULT_SCORING_PERIOD,
  scoringSubmissionsEnabled: true,
};

const CAPABILITY_BY_TIER: Record<SeatTier, SeatCapabilities> = {
  super_admin: {
    canBookSlots: true,
    canBookAnyUnit: true,
    canMutateAnySlot: true,
    canBackfillPastDates: true,
    canManageSeats: true,
    canManageOrgUnits: true,
    canManageConfig: true,
    canSubmitScoringBatch: true,
    canApproveScores: true,
    canLogPrivateScores: true,
    canManageScoringRegistry: true,
    canSeeSuperAdmin: true,
  },
  eb_president: {
    canBookSlots: true,
    canBookAnyUnit: true,
    canMutateAnySlot: true,
    canBackfillPastDates: true,
    canManageSeats: true,
    canManageOrgUnits: true,
    canManageConfig: true,
    canSubmitScoringBatch: true,
    canApproveScores: false,
    canLogPrivateScores: false,
    canManageScoringRegistry: true,
    canSeeSuperAdmin: false,
  },
  eb: {
    canBookSlots: true,
    canBookAnyUnit: true,
    canMutateAnySlot: true,
    canBackfillPastDates: true,
    canManageSeats: false,
    canManageOrgUnits: false,
    canManageConfig: false,
    canSubmitScoringBatch: true,
    canApproveScores: false,
    canLogPrivateScores: false,
    canManageScoringRegistry: false,
    canSeeSuperAdmin: false,
  },
  officer_sd_ops: {
    canBookSlots: true,
    canBookAnyUnit: true,
    canMutateAnySlot: true,
    canBackfillPastDates: true,
    canManageSeats: false,
    canManageOrgUnits: false,
    canManageConfig: false,
    canSubmitScoringBatch: true,
    canApproveScores: false,
    canLogPrivateScores: false,
    canManageScoringRegistry: false,
    canSeeSuperAdmin: false,
  },
  officer_sc: {
    canBookSlots: true,
    canBookAnyUnit: false,
    canMutateAnySlot: false,
    canBackfillPastDates: false,
    canManageSeats: false,
    canManageOrgUnits: false,
    canManageConfig: false,
    canSubmitScoringBatch: true,
    canApproveScores: false,
    canLogPrivateScores: false,
    canManageScoringRegistry: false,
    canSeeSuperAdmin: false,
  },
  officer_sd: {
    canBookSlots: true,
    canBookAnyUnit: false,
    canMutateAnySlot: false,
    canBackfillPastDates: false,
    canManageSeats: false,
    canManageOrgUnits: false,
    canManageConfig: false,
    canSubmitScoringBatch: true,
    canApproveScores: false,
    canLogPrivateScores: false,
    canManageScoringRegistry: false,
    canSeeSuperAdmin: false,
  },
  member: {
    canBookSlots: false,
    canBookAnyUnit: false,
    canMutateAnySlot: false,
    canBackfillPastDates: false,
    canManageSeats: false,
    canManageOrgUnits: false,
    canManageConfig: false,
    canSubmitScoringBatch: false,
    canApproveScores: false,
    canLogPrivateScores: false,
    canManageScoringRegistry: false,
    canSeeSuperAdmin: false,
  },
};

export function getCapabilitiesForTier(tier: SeatTier): SeatCapabilities {
  return { ...CAPABILITY_BY_TIER[tier] };
}

export function isTierAffectedByOfficerFreeze(
  tier: SeatTier,
  lcConfig: Pick<LcPolicyFlags, 'pnsddFollowsOfficerFreeze'>,
): boolean {
  if (tier === 'officer_sc' || tier === 'officer_sd') {
    return true;
  }
  if (tier === 'officer_sd_ops') {
    return lcConfig.pnsddFollowsOfficerFreeze;
  }
  return false;
}

export interface ResolveCapabilitiesInput {
  tier: SeatTier;
  tierPolicy?: Partial<ConfigurableCapabilities> | null;
  seatOverride?: NullableConfigurableCapabilities | null;
  lcConfig?: LcPolicyFlags | null;
}

/**
 * Deterministic Chain-of-Responsibility policy resolver:
 * 1. super_admin short-circuit (immutable in code)
 * 2. Tier baseline (CAPABILITY_BY_TIER + DB tier_capabilities)
 * 3. Global LC officer freeze guard (lc_config)
 * 4. Explicit per-seat overrides (seat_capability_overrides)
 * 5. Presidential safety & system visibility invariants
 */
export function resolveEffectiveCapabilities({
  tier,
  tierPolicy,
  seatOverride,
  lcConfig,
}: ResolveCapabilitiesInput): SeatCapabilities {
  if (tier === 'super_admin') {
    return getCapabilitiesForTier('super_admin');
  }
  if (tier === 'member') {
    return getCapabilitiesForTier('member');
  }

  const resolved: SeatCapabilities = {
    ...CAPABILITY_BY_TIER[tier],
    canSeeSuperAdmin: false,
  };

  if (tierPolicy) {
    for (const { key } of CONFIGURABLE_CAPABILITIES) {
      const value = tierPolicy[key];
      if (typeof value === 'boolean') {
        resolved[key] = value;
      }
    }
  }

  const effectiveConfig = lcConfig ?? DEFAULT_LC_CONFIG;
  if (!effectiveConfig.officerBookingEnabled && isTierAffectedByOfficerFreeze(tier, effectiveConfig)) {
    resolved.canBookSlots = false;
  }

  if (seatOverride) {
    for (const { key } of CONFIGURABLE_CAPABILITIES) {
      const override = seatOverride[key];
      if (typeof override === 'boolean') {
        resolved[key] = override;
      }
    }
  }

  if (tier === 'eb_president') {
    for (const lockedKey of PRESIDENT_LOCKED_CAPABILITIES) {
      resolved[lockedKey] = true;
    }
  }

  resolved.canSeeSuperAdmin = false;
  return resolved;
}

export const SUPER_ADMIN_SEAT_CODE = 'SUPER_ADMIN';
export const SCORE_AUTHORITY_SEAT_CODE = 'SecGen';
export const MASKED_SUPER_ADMIN_LABEL = 'Platform Maintenance';
export const MASKED_SUPER_ADMIN_ROLE = 'system';

export function isScoreAuthoritySeat(
  user: { tier: SeatTier; seatCode: string } | null | undefined,
): boolean {
  if (!user) return false;
  return user.tier === 'super_admin' || user.seatCode === SCORE_AUTHORITY_SEAT_CODE;
}

export const TIER_LABELS: Record<SeatTier, string> = {
  super_admin: MASKED_SUPER_ADMIN_LABEL,
  eb_president: 'President',
  eb: 'Executive Board',
  officer_sd_ops: 'Calendar Ops Lead (PNSDD)',
  officer_sc: 'Standing Committee Officer',
  officer_sd: 'Support Division Director',
  member: 'NVMSA Member',
};
