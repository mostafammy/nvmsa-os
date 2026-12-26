import { and, eq, gte } from 'drizzle-orm';
import type { D1Database } from '@cloudflare/workers-types';
import type { AppDatabase } from '../db/client';
import { idempotencyKeys } from '../db/schema';
import { UnprocessableEntityError } from '../errors/domain-errors';

export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export interface MutationContext {
  requestId: string;
  idempotencyKey?: string;
  routeKey: string;
  scheduleBackground?: (promise: Promise<unknown>) => void;
}

export interface IdempotentReplayResult<T> {
  replayed: true;
  statusCode: number;
  body: T;
}

export interface IdempotencyRecordInput {
  key: string;
  userId: string;
  route: string;
  requestHash: string;
  responseCode: number;
  responseBody: string;
  createdAt: string;
  expiresAt: string;
}

export interface StoredIdempotencyRecord {
  requestHash: string;
  responseCode: number;
  responseBody: string;
}

export interface IIdempotencyStore {
  findIdempotencyRecord(
    key: string,
    userId: string,
    route: string,
    nowIso: string,
  ): Promise<StoredIdempotencyRecord | null>;
  pruneExpiredIdempotencyKeys(nowIso: string, limit?: number): Promise<void>;
}

export async function computeRequestHash(payload: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function checkIdempotencyRecord<T>(
  store: IIdempotencyStore,
  ctx: MutationContext | undefined,
  actorId: string,
  requestHash: string,
  nowIso: string,
): Promise<IdempotentReplayResult<T> | null> {
  if (!ctx?.idempotencyKey) return null;
  ctx.scheduleBackground?.(store.pruneExpiredIdempotencyKeys(nowIso, 20));

  const existing = await store.findIdempotencyRecord(
    ctx.idempotencyKey,
    actorId,
    ctx.routeKey,
    nowIso,
  );
  if (!existing) return null;

  if (existing.requestHash !== requestHash) {
    throw new UnprocessableEntityError(
      'Idempotency-Key was reused with a different request payload',
    );
  }

  return {
    replayed: true,
    statusCode: existing.responseCode,
    body: JSON.parse(existing.responseBody) as T,
  };
}

export function buildIdempotencyInput(
  ctx: MutationContext | undefined,
  actorId: string,
  requestHash: string,
  responseCode: number,
  responseBody: unknown,
  now: Date,
): IdempotencyRecordInput | undefined {
  if (!ctx?.idempotencyKey) return undefined;
  return {
    key: ctx.idempotencyKey,
    userId: actorId,
    route: ctx.routeKey,
    requestHash,
    responseCode,
    responseBody: JSON.stringify(responseBody),
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS).toISOString(),
  };
}

export class D1IdempotencyStore implements IIdempotencyStore {
  constructor(
    private readonly db: AppDatabase,
    private readonly d1: D1Database,
  ) {}

  async findIdempotencyRecord(
    key: string,
    userId: string,
    route: string,
    nowIso: string,
  ): Promise<StoredIdempotencyRecord | null> {
    const [row] = await this.db
      .select({
        requestHash: idempotencyKeys.requestHash,
        responseCode: idempotencyKeys.responseCode,
        responseBody: idempotencyKeys.responseBody,
      })
      .from(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.key, key),
          eq(idempotencyKeys.userId, userId),
          eq(idempotencyKeys.route, route),
          gte(idempotencyKeys.expiresAt, nowIso),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async pruneExpiredIdempotencyKeys(nowIso: string, limit = 20): Promise<void> {
    await this.d1
      .prepare(
        'DELETE FROM idempotency_keys WHERE rowid IN (SELECT rowid FROM idempotency_keys WHERE expires_at < ? LIMIT ?)',
      )
      .bind(nowIso, limit)
      .run();
  }
}
