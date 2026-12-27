import {
  DEFAULT_SCORING_PERIOD,
  type ScoringAggregationMode,
} from '../../constants/scoring';
import type { SeatTier } from './ranks';

export interface SeatCapabilities {
  canBookSlots: boolean;
  canBookAnyUnit: boolean;
  canMutateAnySlot: boolean;
  canBackfillPastDates: boolean;
  canManagePermissions: boolean;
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

export type CapabilityCategory = 'Calendar' | 'Governance' | 'Scoring';

export interface CapabilityDescriptor {
  key: ConfigurableCapabilityKey;
  label: string;
  description: string;
  category: CapabilityCategory;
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
    key: 'canManagePermissions',
    label: 'Manage Permissions',
    description: 'Edit roles, Admin Dashboard access, and permissions for strictly lower ranks.',
    category: 'Governance',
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
    description: 'Control LC booking freezes, scoring period and mode, and view governance audit logs.',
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

export const ADMIN_DASHBOARD_CAPABILITIES = [
  'canManagePermissions',
  'canManageSeats',
  'canManageOrgUnits',
  'canManageConfig',
] as const satisfies readonly ConfigurableCapabilityKey[];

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

const ALL_FALSE_CAPABILITIES: SeatCapabilities = {
  canBookSlots: false,
  canBookAnyUnit: false,
  canMutateAnySlot: false,
  canBackfillPastDates: false,
  canManagePermissions: false,
  canManageSeats: false,
  canManageOrgUnits: false,
  canManageConfig: false,
  canSubmitScoringBatch: false,
  canApproveScores: false,
  canLogPrivateScores: false,
  canManageScoringRegistry: false,
  canSeeSuperAdmin: false,
};

const EB_STANDARD_CAPABILITIES: SeatCapabilities = {
  ...ALL_FALSE_CAPABILITIES,
  canBookSlots: true,
  canBookAnyUnit: true,
  canMutateAnySlot: true,
  canBackfillPastDates: true,
  canSubmitScoringBatch: true,
};

const OFFICER_STANDARD_CAPABILITIES: SeatCapabilities = {
  ...ALL_FALSE_CAPABILITIES,
  canBookSlots: true,
  canSubmitScoringBatch: true,
};

const CAPABILITY_BY_TIER: Record<SeatTier, SeatCapabilities> = {
  super_admin: {
    canBookSlots: true,
    canBookAnyUnit: true,
    canMutateAnySlot: true,
    canBackfillPastDates: true,
    canManagePermissions: true,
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
    ...EB_STANDARD_CAPABILITIES,
    canManagePermissions: true,
    canManageSeats: true,
    canManageOrgUnits: true,
    canManageConfig: true,
    canManageScoringRegistry: true,
  },
  eb_vp: { ...EB_STANDARD_CAPABILITIES },
  eb_secgen: {
    ...EB_STANDARD_CAPABILITIES,
    canManagePermissions: true,
    canManageSeats: true,
    canManageOrgUnits: true,
    canManageConfig: true,
    canApproveScores: true,
    canLogPrivateScores: true,
    canManageScoringRegistry: true,
  },
  eb_treasurer: { ...EB_STANDARD_CAPABILITIES },
  officer_sd_ops: { ...EB_STANDARD_CAPABILITIES },
  officer_sc: { ...OFFICER_STANDARD_CAPABILITIES },
  officer_sd: { ...OFFICER_STANDARD_CAPABILITIES },
  general_assistant: { ...ALL_FALSE_CAPABILITIES },
  coordinator: { ...ALL_FALSE_CAPABILITIES },
  member: { ...ALL_FALSE_CAPABILITIES },
};

export function getCapabilitiesForTier(tier: SeatTier): SeatCapabilities {
  return { ...CAPABILITY_BY_TIER[tier] };
}

export function hasAdminAccess(capabilities: SeatCapabilities): boolean {
  return ADMIN_DASHBOARD_CAPABILITIES.some((key) => capabilities[key]);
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
 * 4. Explicit per-seat or per-member overrides (boolean wins, null inherits)
 * 5. Force canSeeSuperAdmin = false for every non-super_admin tier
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

  resolved.canSeeSuperAdmin = false;
  return resolved;
}
