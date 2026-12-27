import type { D1Database } from '@cloudflare/workers-types';
import { and, asc, desc, eq } from 'drizzle-orm';
import type { AppDatabase } from '../../../core/db/client';
import {
  assistantMessages,
  assistantProposals,
  assistantThreads,
  type AssistantMessageRow,
  type AssistantProposalRow,
  type AssistantProposalStatus,
  type AssistantThreadRow,
} from '../assistant.table';

export interface IAssistantProposalRepository {
  createProposal(row: AssistantProposalRow): Promise<AssistantProposalRow>;
  findProposalById(id: string): Promise<AssistantProposalRow | null>;
  updateProposalStatus(
    id: string,
    expectedStatus: AssistantProposalStatus,
    next: {
      status: AssistantProposalStatus;
      committedAuditId?: string | null;
      committedLedgerIds?: string | null;
      nextMutationId: string;
      updatedAt: string;
    },
  ): Promise<AssistantProposalRow | null>;
  updatePendingProposalPayload(
    id: string,
    next: {
      targetMemberId: string | null;
      normalizedInputJson: string;
      stateFingerprint: string;
      previewJson: string;
      nextMutationId: string;
      updatedAt: string;
    },
  ): Promise<AssistantProposalRow | null>;
  upsertThread(row: AssistantThreadRow): Promise<void>;
  findThreadById(id: string): Promise<AssistantThreadRow | null>;
  listThreadsForUser(userId: string, limit?: number): Promise<AssistantThreadRow[]>;
  deleteThreadForUser(id: string, userId: string): Promise<boolean>;
  appendMessages(rows: readonly AssistantMessageRow[]): Promise<void>;
  listMessagesForThread(threadId: string, limit?: number): Promise<AssistantMessageRow[]>;
  listRecentMessagesForThread(threadId: string, limit?: number): Promise<AssistantMessageRow[]>;
}

export class D1AssistantProposalRepository implements IAssistantProposalRepository {
  constructor(
    private readonly db: AppDatabase,
    private readonly d1: D1Database,
  ) {}

  async createProposal(row: AssistantProposalRow): Promise<AssistantProposalRow> {
    await this.db.insert(assistantProposals).values(row);
    return row;
  }

  async findProposalById(id: string): Promise<AssistantProposalRow | null> {
    const [row] = await this.db
      .select()
      .from(assistantProposals)
      .where(eq(assistantProposals.id, id))
      .limit(1);
    return row ?? null;
  }

  async updateProposalStatus(
    id: string,
    expectedStatus: AssistantProposalStatus,
    next: {
      status: AssistantProposalStatus;
      committedAuditId?: string | null;
      committedLedgerIds?: string | null;
      nextMutationId: string;
      updatedAt: string;
    },
  ): Promise<AssistantProposalRow | null> {
    const res = await this.d1
      .prepare(
        `UPDATE assistant_proposals
         SET status = ?, committed_audit_id = COALESCE(?, committed_audit_id),
             committed_ledger_ids = COALESCE(?, committed_ledger_ids),
             last_mutation_id = ?, updated_at = ?
         WHERE id = ? AND status = ?`,
      )
      .bind(
        next.status,
        next.committedAuditId ?? null,
        next.committedLedgerIds ?? null,
        next.nextMutationId,
        next.updatedAt,
        id,
        expectedStatus,
      )
      .run();
    if ((res.meta?.changes ?? 0) === 0) return null;
    return this.findProposalById(id);
  }

  async updatePendingProposalPayload(
    id: string,
    next: {
      targetMemberId: string | null;
      normalizedInputJson: string;
      stateFingerprint: string;
      previewJson: string;
      nextMutationId: string;
      updatedAt: string;
    },
  ): Promise<AssistantProposalRow | null> {
    const res = await this.d1
      .prepare(
        `UPDATE assistant_proposals
         SET target_member_id = ?, normalized_input_json = ?, state_fingerprint = ?,
             preview_json = ?, last_mutation_id = ?, updated_at = ?
         WHERE id = ? AND status = 'PENDING'`,
      )
      .bind(
        next.targetMemberId,
        next.normalizedInputJson,
        next.stateFingerprint,
        next.previewJson,
        next.nextMutationId,
        next.updatedAt,
        id,
      )
      .run();
    if ((res.meta?.changes ?? 0) === 0) return null;
    return this.findProposalById(id);
  }

  async upsertThread(row: AssistantThreadRow): Promise<void> {
    await this.db
      .insert(assistantThreads)
      .values(row)
      .onConflictDoUpdate({
        target: assistantThreads.id,
        set: { updatedAt: row.updatedAt, expiresAt: row.expiresAt },
      });
  }

  async findThreadById(id: string): Promise<AssistantThreadRow | null> {
    const [row] = await this.db
      .select()
      .from(assistantThreads)
      .where(eq(assistantThreads.id, id))
      .limit(1);
    return row ?? null;
  }

  async listThreadsForUser(userId: string, limit = 20): Promise<AssistantThreadRow[]> {
    return this.db
      .select()
      .from(assistantThreads)
      .where(eq(assistantThreads.userId, userId))
      .orderBy(desc(assistantThreads.updatedAt))
      .limit(limit);
  }

  async deleteThreadForUser(id: string, userId: string): Promise<boolean> {
    const res = await this.d1
      .prepare('DELETE FROM assistant_threads WHERE id = ? AND user_id = ?')
      .bind(id, userId)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  async appendMessages(rows: readonly AssistantMessageRow[]): Promise<void> {
    if (rows.length === 0) return;
    const [first, ...rest] = rows.map((r) => this.db.insert(assistantMessages).values(r));
    if (!first) return;
    await this.db.batch([first, ...rest]);
  }

  async listMessagesForThread(threadId: string, limit = 40): Promise<AssistantMessageRow[]> {
    return this.db
      .select()
      .from(assistantMessages)
      .where(eq(assistantMessages.threadId, threadId))
      .orderBy(asc(assistantMessages.createdAt))
      .limit(limit);
  }

  async listRecentMessagesForThread(threadId: string, limit = 12): Promise<AssistantMessageRow[]> {
    const rows = await this.db
      .select()
      .from(assistantMessages)
      .where(eq(assistantMessages.threadId, threadId))
      .orderBy(desc(assistantMessages.createdAt))
      .limit(limit);
    return rows.reverse();
  }
}

export class InMemoryAssistantProposalRepository implements IAssistantProposalRepository {
  readonly proposals = new Map<string, AssistantProposalRow>();
  readonly threads = new Map<string, AssistantThreadRow>();
  readonly messages: AssistantMessageRow[] = [];

  async createProposal(row: AssistantProposalRow): Promise<AssistantProposalRow> {
    this.proposals.set(row.id, { ...row });
    return { ...row };
  }

  async findProposalById(id: string): Promise<AssistantProposalRow | null> {
    const r = this.proposals.get(id);
    return r ? { ...r } : null;
  }

  async updateProposalStatus(
    id: string,
    expectedStatus: AssistantProposalStatus,
    next: {
      status: AssistantProposalStatus;
      committedAuditId?: string | null;
      committedLedgerIds?: string | null;
      nextMutationId: string;
      updatedAt: string;
    },
  ): Promise<AssistantProposalRow | null> {
    const prev = this.proposals.get(id);
    if (!prev || prev.status !== expectedStatus) return null;
    const updated: AssistantProposalRow = {
      ...prev,
      status: next.status,
      committedAuditId: next.committedAuditId ?? prev.committedAuditId,
      committedLedgerIds: next.committedLedgerIds ?? prev.committedLedgerIds,
      lastMutationId: next.nextMutationId,
      updatedAt: next.updatedAt,
    };
    this.proposals.set(id, updated);
    return { ...updated };
  }

  async updatePendingProposalPayload(
    id: string,
    next: {
      targetMemberId: string | null;
      normalizedInputJson: string;
      stateFingerprint: string;
      previewJson: string;
      nextMutationId: string;
      updatedAt: string;
    },
  ): Promise<AssistantProposalRow | null> {
    const prev = this.proposals.get(id);
    if (!prev || prev.status !== 'PENDING') return null;
    const updated: AssistantProposalRow = {
      ...prev,
      targetMemberId: next.targetMemberId,
      normalizedInputJson: next.normalizedInputJson,
      stateFingerprint: next.stateFingerprint,
      previewJson: next.previewJson,
      lastMutationId: next.nextMutationId,
      updatedAt: next.updatedAt,
    };
    this.proposals.set(id, updated);
    return { ...updated };
  }

  async upsertThread(row: AssistantThreadRow): Promise<void> {
    const prev = this.threads.get(row.id);
    this.threads.set(row.id, prev ? { ...prev, updatedAt: row.updatedAt, expiresAt: row.expiresAt } : { ...row });
  }

  async findThreadById(id: string): Promise<AssistantThreadRow | null> {
    const r = this.threads.get(id);
    return r ? { ...r } : null;
  }

  async listThreadsForUser(userId: string, limit = 20): Promise<AssistantThreadRow[]> {
    return [...this.threads.values()]
      .filter((t) => t.userId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit)
      .map((t) => ({ ...t }));
  }

  async deleteThreadForUser(id: string, userId: string): Promise<boolean> {
    const existing = this.threads.get(id);
    if (!existing || existing.userId !== userId) return false;
    this.threads.delete(id);
    for (let i = this.messages.length - 1; i >= 0; i -= 1) {
      if (this.messages[i]?.threadId === id) this.messages.splice(i, 1);
    }
    return true;
  }

  async appendMessages(rows: readonly AssistantMessageRow[]): Promise<void> {
    for (const r of rows) this.messages.push({ ...r });
  }

  async listMessagesForThread(threadId: string, limit = 40): Promise<AssistantMessageRow[]> {
    return this.messages
      .filter((m) => m.threadId === threadId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(0, limit)
      .map((m) => ({ ...m }));
  }

  async listRecentMessagesForThread(threadId: string, limit = 12): Promise<AssistantMessageRow[]> {
    return this.messages
      .filter((m) => m.threadId === threadId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .reverse()
      .map((m) => ({ ...m }));
  }
}

export { eq, and };
