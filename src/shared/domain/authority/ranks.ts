export const SEAT_TIERS = [
  'super_admin',
  'eb_president',
  'eb_vp',
  'eb_secgen',
  'eb_treasurer',
  'officer_sd_ops',
  'officer_sc',
  'officer_sd',
  'general_assistant',
  'coordinator',
  'member',
] as const;

export type SeatTier = (typeof SEAT_TIERS)[number];

export const VISIBLE_SEAT_TIERS = [
  'eb_president',
  'eb_vp',
  'eb_secgen',
  'eb_treasurer',
  'officer_sd_ops',
  'officer_sc',
  'officer_sd',
  'general_assistant',
  'coordinator',
  'member',
] as const;

export type VisibleSeatTier = (typeof VISIBLE_SEAT_TIERS)[number];

export const OFFICIAL_SEAT_TIERS = [
  'eb_president',
  'eb_vp',
  'eb_secgen',
  'eb_treasurer',
  'officer_sd_ops',
  'officer_sc',
  'officer_sd',
] as const;

export type OfficialSeatTier = (typeof OFFICIAL_SEAT_TIERS)[number];

export const MEMBER_ROLE_TIERS = [
  'general_assistant',
  'coordinator',
  'member',
] as const;

export type MemberRoleTier = (typeof MEMBER_ROLE_TIERS)[number];

export const SEAT_BRANCHES = [
  'EXECUTIVE_BOARD',
  'STANDING_COMMITTEE',
  'SUPPORT_DIVISION',
] as const;

export type SeatBranch = (typeof SEAT_BRANCHES)[number];

export const SUPER_ADMIN_SEAT_CODE = 'SUPER_ADMIN';
export const SCORE_AUTHORITY_SEAT_CODE = 'SecGen';
export const MASKED_SUPER_ADMIN_LABEL = 'Platform Maintenance';
export const MASKED_SUPER_ADMIN_ROLE = 'system';

export const TIER_RANKS: Record<SeatTier, number> = {
  super_admin: 100,
  eb_president: 80,
  eb_vp: 70,
  eb_secgen: 60,
  eb_treasurer: 50,
  officer_sd_ops: 40,
  officer_sc: 40,
  officer_sd: 40,
  general_assistant: 30,
  coordinator: 20,
  member: 10,
};

export const TIER_LABELS: Record<SeatTier, string> = {
  super_admin: MASKED_SUPER_ADMIN_LABEL,
  eb_president: 'President',
  eb_vp: 'Vice President',
  eb_secgen: 'Secretary General',
  eb_treasurer: 'Treasurer',
  officer_sd_ops: 'Calendar Ops Lead (PNSDD)',
  officer_sc: 'Standing Committee Officer',
  officer_sd: 'Support Division Director',
  general_assistant: 'General Assistant',
  coordinator: 'Coordinator',
  member: 'General Member',
};

const OFFICIAL_SEAT_TIER_SET: ReadonlySet<string> = new Set(OFFICIAL_SEAT_TIERS);
const MEMBER_ROLE_TIER_SET: ReadonlySet<string> = new Set(MEMBER_ROLE_TIERS);

export function getTierRank(tier: SeatTier): number {
  return TIER_RANKS[tier];
}

export function isOfficialSeatTier(tier: SeatTier): tier is OfficialSeatTier {
  return OFFICIAL_SEAT_TIER_SET.has(tier);
}

export function isMemberRoleTier(tier: string): tier is MemberRoleTier {
  return MEMBER_ROLE_TIER_SET.has(tier);
}
