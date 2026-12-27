import {
  ADMIN_DASHBOARD_CAPABILITIES,
  CONFIGURABLE_CAPABILITIES,
  getTierRank,
  resolveEffectiveCapabilities,
  type CapabilityCategory,
  type ConfigurableCapabilityKey,
  type SeatCapabilities,
  type SeatTier,
  type VisibleSeatTier,
} from '@shared/constants';
import type {
  LcConfig,
  NullableConfigurableCapabilitiesDto,
  TierPolicyView,
} from '@shared/types';

export const SUPER_ADMIN_REASON_PRESETS = [
  'Routine governance update',
  'Annual seat handover',
  'Permission delegation',
  'Emergency freeze',
] as const;

export const CATEGORY_ORDER: ReadonlyArray<{ key: CapabilityCategory; label: string }> = [
  { key: 'Governance', label: 'Admin & Governance' },
  { key: 'Calendar', label: 'Content Calendar' },
  { key: 'Scoring', label: 'Scoring Engine' },
];

export const GROUPED_CAPABILITIES = CATEGORY_ORDER.map((cat) => ({
  ...cat,
  items: CONFIGURABLE_CAPABILITIES.filter((cap) => cap.category === cat.key),
}));

export const GOVERNANCE_KEYS: ReadonlySet<ConfigurableCapabilityKey> = new Set(
  CONFIGURABLE_CAPABILITIES.filter((c) => c.category === 'Governance').map((c) => c.key),
);

export function wouldResetEscalate(
  tier: VisibleSeatTier,
  tierPolicy: TierPolicyView | undefined,
  overrides: NullableConfigurableCapabilitiesDto,
  lcConfig: LcConfig,
  actorCapabilities: SeatCapabilities,
): boolean {
  if (actorCapabilities.canSeeSuperAdmin) return false;
  const current = resolveEffectiveCapabilities({
    tier,
    tierPolicy,
    seatOverride: overrides,
    lcConfig,
  });
  const baseline = resolveEffectiveCapabilities({
    tier,
    tierPolicy,
    seatOverride: null,
    lcConfig,
  });
  return CONFIGURABLE_CAPABILITIES.some(
    ({ key }) => !current[key] && baseline[key] && !actorCapabilities[key],
  );
}

export function getLockBadgeText(actorTier: SeatTier, targetTier: SeatTier): string {
  if (actorTier !== 'super_admin' && getTierRank(actorTier) === getTierRank(targetTier)) {
    return 'Your Rank · Locked';
  }
  return 'Higher Authority · Locked';
}

export function hasAdminCapability(
  caps: Record<ConfigurableCapabilityKey, boolean>,
): boolean {
  return ADMIN_DASHBOARD_CAPABILITIES.some((key) => caps[key]);
}

export function countCategoryEnabled(
  caps: Record<ConfigurableCapabilityKey, boolean>,
  category: CapabilityCategory,
): { enabled: number; total: number } {
  const items = CONFIGURABLE_CAPABILITIES.filter((c) => c.category === category);
  let enabled = 0;
  for (const item of items) {
    if (caps[item.key]) enabled += 1;
  }
  return { enabled, total: items.length };
}

export interface AuditDiffSummary {
  reason: string | null;
  highlights: string[];
  prettyJson: string;
}

function formatScalar(value: unknown): string {
  if (value === null || value === undefined) return 'none';
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  if (typeof value === 'string') return value.length > 42 ? `${value.slice(0, 39)}…` : value;
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return `[${value.length}]`;
  return 'object';
}

export function parseAuditDiffSummary(diffJson: string): AuditDiffSummary {
  try {
    const parsed = JSON.parse(diffJson) as unknown;
    const prettyJson = JSON.stringify(parsed, null, 2);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { reason: null, highlights: [], prettyJson };
    }
    const obj = parsed as Record<string, unknown>;
    const reason = typeof obj.reason === 'string' && obj.reason.trim() ? obj.reason.trim() : null;
    const highlights: string[] = [];

    if (
      obj.before &&
      typeof obj.before === 'object' &&
      !Array.isArray(obj.before) &&
      obj.after &&
      typeof obj.after === 'object' &&
      !Array.isArray(obj.after)
    ) {
      const before = obj.before as Record<string, unknown>;
      const after = obj.after as Record<string, unknown>;
      const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
      for (const key of keys) {
        if (key === 'updatedAt' || key === 'createdAt') continue;
        if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
          highlights.push(`${key}: ${formatScalar(before[key])} → ${formatScalar(after[key])}`);
        }
        if (highlights.length >= 4) break;
      }
    } else if (
      obj.previousEmail !== undefined ||
      obj.nextEmail !== undefined ||
      obj.previousActive !== undefined ||
      obj.nextActive !== undefined
    ) {
      if (obj.previousEmail !== obj.nextEmail) {
        highlights.push(`email: ${formatScalar(obj.previousEmail)} → ${formatScalar(obj.nextEmail)}`);
      }
      if (obj.previousActive !== obj.nextActive) {
        highlights.push(`active: ${formatScalar(obj.previousActive)} → ${formatScalar(obj.nextActive)}`);
      }
      if (obj.revokedSessions === true) {
        highlights.push('sessions revoked');
      }
    } else if (obj.beforeRole !== undefined && obj.afterRole !== undefined) {
      highlights.push(`role: ${formatScalar(obj.beforeRole)} → ${formatScalar(obj.afterRole)}`);
    } else if (obj.clearBookingOverrides === true) {
      highlights.push('cleared booking overrides');
    }

    return { reason, highlights, prettyJson };
  } catch {
    return { reason: null, highlights: [], prettyJson: diffJson };
  }
}
