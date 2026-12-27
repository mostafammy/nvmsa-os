import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import type {
  LedgerEntryType,
  MemberRoleTier,
  MembershipStatus,
  ParticipationLevel,
  ReviewStatus,
  ScoreModifier,
  ScoringPillar,
} from '@shared/constants';
import { orgUnits } from '../admin/admin.table';

export const scoringMembers = sqliteTable(
  'scoring_members',
  {
    id: text('id').primaryKey(),
    fullName: text('full_name').notNull(),
    normalizedName: text('normalized_name').notNull(),
    searchAliasesJson: text('search_aliases_json').notNull().default('[]'),
    email: text('email').notNull().unique(),
    orgUnitId: text('org_unit_id')
      .notNull()
      .references(() => orgUnits.id, { onDelete: 'restrict' }),
    membershipStatus: text('membership_status').$type<MembershipStatus>().notNull(),
    roleTier: text('role_tier').$type<MemberRoleTier>().notNull().default('member'),
    scoringEligible: integer('scoring_eligible', { mode: 'boolean' }).notNull().default(true),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_scoring_members_unit_eligible').on(
      table.orgUnitId,
      table.scoringEligible,
      table.isActive,
    ),
    index('idx_scoring_members_norm_name').on(table.normalizedName),
    index('idx_scoring_members_role_tier').on(table.roleTier, table.isActive),
  ],
);

export const scoringRules = sqliteTable(
  'scoring_rules',
  {
    id: text('id').primaryKey(),
    ruleCode: text('rule_code').notNull().unique(),
    pillar: text('pillar').$type<ScoringPillar>().notNull(),
    category: text('category').notNull(),
    level: text('level').$type<ParticipationLevel>().notNull(),
    roleName: text('role_name').notNull(),
    levelMultiplierX100: integer('level_multiplier_x100').notNull(),
    roleMultiplierX100: integer('role_multiplier_x100').notNull(),
    baseUnitPointsX100: integer('base_unit_points_x100').notNull().default(600),
    isFlatPoints: integer('is_flat_points', { mode: 'boolean' }).notNull().default(false),
    flatPointsX100: integer('flat_points_x100'),
    isPrivateDefault: integer('is_private_default', { mode: 'boolean' }).notNull().default(false),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_scoring_rules_lookup').on(table.isActive, table.pillar, table.category, table.level),
  ],
);

export const scoringEvents = sqliteTable(
  'scoring_events',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    orgUnitId: text('org_unit_id')
      .notNull()
      .references(() => orgUnits.id, { onDelete: 'restrict' }),
    eventDate: text('event_date').notNull(),
    scoringPeriod: text('scoring_period').notNull(),
    category: text('category').notNull(),
    level: text('level').$type<ParticipationLevel>().notNull(),
    hasPhysicalPair: integer('has_physical_pair', { mode: 'boolean' }).notNull().default(false),
    proofUrl: text('proof_url').notNull(),
    submittedById: text('submitted_by_id').notNull(),
    submittedBySeat: text('submitted_by_seat').notNull(),
    status: text('status').$type<ReviewStatus>().notNull().default('PENDING'),
    reviewedById: text('reviewed_by_id'),
    reviewedAt: text('reviewed_at'),
    rejectionReason: text('rejection_reason'),
    version: integer('version').notNull().default(1),
    lastMutationId: text('last_mutation_id').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_scoring_events_status_created').on(table.status, table.createdAt),
    index('idx_scoring_events_submitter').on(table.submittedBySeat, table.createdAt),
  ],
);

export const scoreLedger = sqliteTable(
  'score_ledger',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').references(() => scoringEvents.id, { onDelete: 'cascade' }),
    memberId: text('member_id')
      .notNull()
      .references(() => scoringMembers.id, { onDelete: 'restrict' }),
    ruleId: text('rule_id')
      .notNull()
      .references(() => scoringRules.id, { onDelete: 'restrict' }),
    scoringPeriod: text('scoring_period').notNull(),
    pillar: text('pillar').$type<ScoringPillar>().notNull(),
    entryType: text('entry_type').$type<LedgerEntryType>().notNull().default('STANDARD'),
    modifier: text('modifier').$type<ScoreModifier>().notNull().default('NONE'),
    computedPointsX100: integer('computed_points_x100').notNull(),
    status: text('status').$type<ReviewStatus>().notNull().default('PENDING'),
    isPrivate: integer('is_private', { mode: 'boolean' }).notNull().default(false),
    proofUrl: text('proof_url'),
    notes: text('notes'),
    reversedEntryId: text('reversed_entry_id'),
    streakMilestoneKey: text('streak_milestone_key'),
    submittedById: text('submitted_by_id').notNull(),
    reviewedById: text('reviewed_by_id'),
    reviewedAt: text('reviewed_at'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_ledger_event_member_rule')
      .on(table.eventId, table.memberId, table.ruleId)
      .where(sql`${table.eventId} IS NOT NULL AND ${table.entryType} = 'STANDARD'`),
    uniqueIndex('uq_ledger_streak_milestone')
      .on(table.memberId, table.streakMilestoneKey)
      .where(sql`${table.streakMilestoneKey} IS NOT NULL`),
    uniqueIndex('uq_ledger_single_reversal')
      .on(table.reversedEntryId)
      .where(sql`${table.reversedEntryId} IS NOT NULL`),
    index('idx_ledger_member_period_approved')
      .on(table.memberId, table.scoringPeriod, table.createdAt)
      .where(sql`${table.status} = 'APPROVED'`),
    index('idx_ledger_pending_queue')
      .on(table.status, table.entryType, table.createdAt)
      .where(sql`${table.status} = 'PENDING'`),
    index('idx_ledger_event_id').on(table.eventId),
  ],
);

export const memberScoreSummaries = sqliteTable(
  'member_score_summaries',
  {
    memberId: text('member_id')
      .notNull()
      .references(() => scoringMembers.id, { onDelete: 'cascade' }),
    scoringPeriod: text('scoring_period').notNull(),
    repPointsX100: integer('rep_points_x100').notNull().default(0),
    mgrPointsX100: integer('mgr_points_x100').notNull().default(0),
    corePointsX100: integer('core_points_x100').notNull().default(0),
    discPointsX100: integer('disc_points_x100').notNull().default(0),
    behavPointsX100: integer('behav_points_x100').notNull().default(0),
    rawTotalX100: integer('raw_total_x100').notNull().default(0),
    weightedTotalX100: integer('weighted_total_x100').notNull().default(0),
    publicTotalX100: integer('public_total_x100').notNull().default(0),
    approvedEntryCount: integer('approved_entry_count').notNull().default(0),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.memberId, table.scoringPeriod] }),
    index('idx_summaries_period_raw').on(table.scoringPeriod, table.rawTotalX100),
    index('idx_summaries_period_weighted').on(table.scoringPeriod, table.weightedTotalX100),
  ],
);

export const scoringAuditLogs = sqliteTable(
  'scoring_audit_log',
  {
    id: text('id').primaryKey(),
    entityType: text('entity_type')
      .$type<'EVENT' | 'LEDGER' | 'MEMBER' | 'RULE' | 'SUMMARY'>()
      .notNull(),
    entityId: text('entity_id').notNull(),
    actorId: text('actor_id').notNull(),
    actorSeat: text('actor_seat').notNull(),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    diffJson: text('diff_json').notNull(),
    requestId: text('request_id').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_scoring_audit_entity').on(table.entityType, table.entityId, table.createdAt)],
);

export const scoreChangeEvents = sqliteTable(
  'score_change_events',
  {
    id: text('id').primaryKey(),
    memberId: text('member_id')
      .notNull()
      .references(() => scoringMembers.id, { onDelete: 'restrict' }),
    scoringPeriod: text('scoring_period').notNull(),
    eventId: text('event_id').references(() => scoringEvents.id, { onDelete: 'set null' }),
    ledgerIdsJson: text('ledger_ids_json').notNull(),
    operation: text('operation')
      .$type<
        | 'APPROVE_BATCH_ENTRY'
        | 'LATE_MINUTES_PENALTY'
        | 'APPROVE_CLAIM'
        | 'DIRECT_ENTRY'
        | 'STREAK_AWARD'
        | 'REVERSE_ENTRY'
        | 'REPLACE_ENTRY'
      >()
      .notNull(),
    pillar: text('pillar').$type<ScoringPillar>().notNull(),
    isPrivate: integer('is_private', { mode: 'boolean' }).notNull().default(false),
    beforeTotalX100: integer('before_total_x100').notNull(),
    deltaPointsX100: integer('delta_points_x100').notNull(),
    afterTotalX100: integer('after_total_x100').notNull(),
    reason: text('reason'),
    source: text('source').$type<'ui' | 'assistant' | 'api'>().notNull(),
    actorId: text('actor_id').notNull(),
    actorSeat: text('actor_seat').notNull(),
    actorRole: text('actor_role').notNull(),
    requestId: text('request_id').notNull(),
    proposalId: text('proposal_id'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_sce_member_time').on(table.memberId, table.createdAt, table.id),
    index('idx_sce_period_time').on(table.scoringPeriod, table.createdAt, table.id),
    index('idx_sce_actor_time').on(table.actorId, table.createdAt, table.id),
  ],
);

export type ScoringMemberRow = typeof scoringMembers.$inferSelect;
export type ScoringRuleRow = typeof scoringRules.$inferSelect;
export type ScoringEventRow = typeof scoringEvents.$inferSelect;
export type ScoreLedgerRow = typeof scoreLedger.$inferSelect;
export type MemberScoreSummaryRow = typeof memberScoreSummaries.$inferSelect;
export type ScoringAuditLogRow = typeof scoringAuditLogs.$inferSelect;
export type ScoreChangeEventRow = typeof scoreChangeEvents.$inferSelect;
