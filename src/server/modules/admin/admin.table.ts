import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type {
  AccentToken,
  OfficialSeatTier,
  ScoringAggregationMode,
  SeatBranch,
  VisibleSeatTier,
} from '@shared/constants';
import type { GovernanceAuditTargetType, OrgUnitKind } from '@shared/types';
import { scoringMembers } from '../scoring/scoring.table';

export const orgUnits = sqliteTable('org_units', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  kind: text('kind').$type<OrgUnitKind>().notNull(),
  accentToken: text('accent_token').$type<AccentToken>().notNull(),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const officeSeats = sqliteTable('office_seats', {
  seatCode: text('seat_code').primaryKey(),
  branch: text('branch').$type<SeatBranch>().notNull(),
  title: text('title').notNull(),
  tier: text('tier').$type<OfficialSeatTier>().notNull(),
  assignedEmail: text('assigned_email').notNull().unique(),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  updatedAt: text('updated_at').notNull(),
});

export const seatAllowedUnits = sqliteTable(
  'seat_allowed_units',
  {
    seatCode: text('seat_code')
      .notNull()
      .references(() => officeSeats.seatCode, { onDelete: 'cascade' }),
    orgUnitId: text('org_unit_id')
      .notNull()
      .references(() => orgUnits.id, { onDelete: 'restrict' }),
  },
  (table) => [primaryKey({ columns: [table.seatCode, table.orgUnitId] })],
);

export const lcConfig = sqliteTable('lc_config', {
  id: text('id').primaryKey(),
  officerBookingEnabled: integer('officer_booking_enabled', { mode: 'boolean' })
    .notNull()
    .default(true),
  pnsddFollowsOfficerFreeze: integer('pnsdd_follows_officer_freeze', { mode: 'boolean' })
    .notNull()
    .default(false),
  bookingFreezeNotice: text('booking_freeze_notice'),
  maxAdvanceBookingDays: integer('max_advance_booking_days'),
  relocationsEnabled: integer('relocations_enabled', { mode: 'boolean' })
    .notNull()
    .default(true),
  scoringAggregationMode: text('scoring_aggregation_mode')
    .$type<ScoringAggregationMode>()
    .notNull()
    .default('RAW_ACCUMULATIVE'),
  activeScoringPeriod: text('active_scoring_period').notNull().default('TERM-26-27'),
  scoringSubmissionsEnabled: integer('scoring_submissions_enabled', { mode: 'boolean' })
    .notNull()
    .default(true),
  updatedAt: text('updated_at').notNull(),
});

export const tierCapabilities = sqliteTable('tier_capabilities', {
  tier: text('tier').$type<VisibleSeatTier>().primaryKey(),
  canBookSlots: integer('can_book_slots', { mode: 'boolean' }).notNull().default(true),
  canBookAnyUnit: integer('can_book_any_unit', { mode: 'boolean' }).notNull().default(false),
  canMutateAnySlot: integer('can_mutate_any_slot', { mode: 'boolean' }).notNull().default(false),
  canBackfillPastDates: integer('can_backfill_past_dates', { mode: 'boolean' })
    .notNull()
    .default(false),
  canManagePermissions: integer('can_manage_permissions', { mode: 'boolean' })
    .notNull()
    .default(false),
  canManageSeats: integer('can_manage_seats', { mode: 'boolean' }).notNull().default(false),
  canManageOrgUnits: integer('can_manage_org_units', { mode: 'boolean' }).notNull().default(false),
  canManageConfig: integer('can_manage_config', { mode: 'boolean' }).notNull().default(false),
  canSubmitScoringBatch: integer('can_submit_scoring_batch', { mode: 'boolean' })
    .notNull()
    .default(false),
  canApproveScores: integer('can_approve_scores', { mode: 'boolean' }).notNull().default(false),
  canLogPrivateScores: integer('can_log_private_scores', { mode: 'boolean' })
    .notNull()
    .default(false),
  canManageScoringRegistry: integer('can_manage_scoring_registry', { mode: 'boolean' })
    .notNull()
    .default(false),
  updatedAt: text('updated_at').notNull(),
});

export const seatCapabilityOverrides = sqliteTable('seat_capability_overrides', {
  seatCode: text('seat_code')
    .primaryKey()
    .references(() => officeSeats.seatCode, { onDelete: 'cascade' }),
  canBookSlots: integer('can_book_slots', { mode: 'boolean' }),
  canBookAnyUnit: integer('can_book_any_unit', { mode: 'boolean' }),
  canMutateAnySlot: integer('can_mutate_any_slot', { mode: 'boolean' }),
  canBackfillPastDates: integer('can_backfill_past_dates', { mode: 'boolean' }),
  canManagePermissions: integer('can_manage_permissions', { mode: 'boolean' }),
  canManageSeats: integer('can_manage_seats', { mode: 'boolean' }),
  canManageOrgUnits: integer('can_manage_org_units', { mode: 'boolean' }),
  canManageConfig: integer('can_manage_config', { mode: 'boolean' }),
  canSubmitScoringBatch: integer('can_submit_scoring_batch', { mode: 'boolean' }),
  canApproveScores: integer('can_approve_scores', { mode: 'boolean' }),
  canLogPrivateScores: integer('can_log_private_scores', { mode: 'boolean' }),
  canManageScoringRegistry: integer('can_manage_scoring_registry', { mode: 'boolean' }),
  updatedAt: text('updated_at').notNull(),
});

export const memberCapabilityOverrides = sqliteTable('member_capability_overrides', {
  memberId: text('member_id')
    .primaryKey()
    .references(() => scoringMembers.id, { onDelete: 'cascade' }),
  canBookSlots: integer('can_book_slots', { mode: 'boolean' }),
  canBookAnyUnit: integer('can_book_any_unit', { mode: 'boolean' }),
  canMutateAnySlot: integer('can_mutate_any_slot', { mode: 'boolean' }),
  canBackfillPastDates: integer('can_backfill_past_dates', { mode: 'boolean' }),
  canManagePermissions: integer('can_manage_permissions', { mode: 'boolean' }),
  canManageSeats: integer('can_manage_seats', { mode: 'boolean' }),
  canManageOrgUnits: integer('can_manage_org_units', { mode: 'boolean' }),
  canManageConfig: integer('can_manage_config', { mode: 'boolean' }),
  canSubmitScoringBatch: integer('can_submit_scoring_batch', { mode: 'boolean' }),
  canApproveScores: integer('can_approve_scores', { mode: 'boolean' }),
  canLogPrivateScores: integer('can_log_private_scores', { mode: 'boolean' }),
  canManageScoringRegistry: integer('can_manage_scoring_registry', { mode: 'boolean' }),
  updatedAt: text('updated_at').notNull(),
});

export const seatAuditLogs = sqliteTable(
  'seat_audit_log',
  {
    id: text('id').primaryKey(),
    targetType: text('target_type').$type<GovernanceAuditTargetType>().notNull(),
    targetId: text('target_id').notNull(),
    actorId: text('actor_id').notNull(),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    diffJson: text('diff_json').notNull(),
    requestId: text('request_id').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_seat_audit_target').on(table.targetType, table.targetId, table.createdAt)],
);

export type OrgUnitRow = typeof orgUnits.$inferSelect;
export type NewOrgUnitRow = typeof orgUnits.$inferInsert;
export type OfficeSeatRow = typeof officeSeats.$inferSelect;
export type SeatAllowedUnitRow = typeof seatAllowedUnits.$inferSelect;
export type LcConfigRow = typeof lcConfig.$inferSelect;
export type TierCapabilitiesRow = typeof tierCapabilities.$inferSelect;
export type SeatCapabilityOverrideRow = typeof seatCapabilityOverrides.$inferSelect;
export type MemberCapabilityOverrideRow = typeof memberCapabilityOverrides.$inferSelect;
export type SeatAuditLogRow = typeof seatAuditLogs.$inferSelect;
export type NewSeatAuditLogRow = typeof seatAuditLogs.$inferInsert;
