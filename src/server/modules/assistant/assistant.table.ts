import { index, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { scoringMembers } from '../scoring/scoring.table';

export type AssistantProposalOperation =
  | 'DIRECT_ENTRY'
  | 'REVERSE_ENTRY'
  | 'REPLACE_ENTRY'
  | 'APPROVE_EVENT'
  | 'REJECT_EVENT'
  | 'REVIEW_CLAIM'
  | 'AWARD_STREAK'
  | 'INGEST_MEMBERS';

export type AssistantProposalStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'SUPERSEDED';

export const assistantProposals = sqliteTable(
  'assistant_proposals',
  {
    id: text('id').primaryKey(),
    actorId: text('actor_id').notNull(),
    actorSeat: text('actor_seat').notNull(),
    operation: text('operation').$type<AssistantProposalOperation>().notNull(),
    targetMemberId: text('target_member_id').references(() => scoringMembers.id, {
      onDelete: 'restrict',
    }),
    targetEntityId: text('target_entity_id'),
    scoringPeriod: text('scoring_period').notNull(),
    normalizedInputJson: text('normalized_input_json').notNull(),
    ruleSnapshotJson: text('rule_snapshot_json').notNull(),
    stateFingerprint: text('state_fingerprint').notNull(),
    previewJson: text('preview_json').notNull(),
    reason: text('reason').notNull(),
    status: text('status').$type<AssistantProposalStatus>().notNull().default('PENDING'),
    committedAuditId: text('committed_audit_id'),
    committedLedgerIds: text('committed_ledger_ids'),
    lastMutationId: text('last_mutation_id').notNull(),
    expiresAt: text('expires_at').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_proposals_actor_status').on(table.actorId, table.status, table.expiresAt),
  ],
);

export const assistantThreads = sqliteTable(
  'assistant_threads',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    title: text('title').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    expiresAt: text('expires_at').notNull(),
  },
  (table) => [index('idx_threads_user_updated').on(table.userId, table.updatedAt)],
);

export const assistantMessages = sqliteTable(
  'assistant_messages',
  {
    id: text('id').primaryKey(),
    threadId: text('thread_id')
      .notNull()
      .references(() => assistantThreads.id, { onDelete: 'cascade' }),
    role: text('role').$type<'user' | 'assistant'>().notNull(),
    contentText: text('content_text').notNull(),
    artifactsJson: text('artifacts_json'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_messages_thread_time').on(table.threadId, table.createdAt)],
);

export type AssistantProposalRow = typeof assistantProposals.$inferSelect;
export type AssistantThreadRow = typeof assistantThreads.$inferSelect;
export type AssistantMessageRow = typeof assistantMessages.$inferSelect;
