import { describe, expect, it } from 'vitest';
import app from '../../index';
import type { Env } from '../../core/config/env';

const MOCK_ENV = {
  APP_ENV: 'production',
  APP_TIMEZONE: 'Africa/Cairo',
  BETTER_AUTH_SECRET: 'test-secret-that-is-longer-than-32-chars!!',
  BETTER_AUTH_URL: 'https://nvmsa.us',
  GOOGLE_CLIENT_ID: 'test-client',
  GOOGLE_CLIENT_SECRET: 'test-secret',
  SUPER_ADMIN_EMAIL: 'super@nvmsa.us',
  DB: {} as Env['DB'],
} as Env;

describe('Scoring Engine HTTP Security Boundaries', () => {
  it('returns 401 for unauthenticated requests to all scoring endpoints', async () => {
    const requests = [
      ['/api/v1/scoring/rules', 'GET'],
      ['/api/v1/scoring/me', 'GET'],
      ['/api/v1/scoring/leaderboard', 'GET'],
      ['/api/v1/scoring/leaderboard/NVMSA-2627-001/profile', 'GET'],
      ['/api/v1/scoring/leaderboard/%25ZZ/profile', 'GET'],
      ['/api/v1/scoring/members/search', 'GET'],
      ['/api/v1/scoring/claims', 'POST'],
      ['/api/v1/scoring/events/batch', 'POST'],
      ['/api/v1/scoring/events/mine', 'GET'],
      ['/api/v1/scoring/admin/queue', 'GET'],
      ['/api/v1/scoring/admin/events/ev-1/approve', 'POST'],
      ['/api/v1/scoring/admin/events/ev-1/reject', 'POST'],
      ['/api/v1/scoring/admin/claims/c-1/review', 'POST'],
      ['/api/v1/scoring/admin/ledger/direct', 'POST'],
      ['/api/v1/scoring/admin/ledger/l-1/reverse', 'POST'],
      ['/api/v1/scoring/admin/streaks/award', 'POST'],
      ['/api/v1/scoring/admin/registry/members', 'GET'],
      ['/api/v1/scoring/admin/registry/import', 'POST'],
      ['/api/v1/scoring/admin/registry/ingest/analyze', 'POST'],
      ['/api/v1/scoring/admin/registry/ingest/commit', 'POST'],
      ['/api/v1/scoring/admin/registry/ingest/audit-aliases', 'POST'],
      ['/api/v1/scoring/admin/export?type=leaderboard', 'GET'],
      ['/api/v1/scoring/admin/summaries/reconcile', 'POST'],
      ['/api/v1/scoring/audit', 'GET'],
      ['/api/v1/scoring/admin/integrity/NVMSA-2627-001', 'GET'],
      ['/api/v1/scoring/admin/ledger/l-1/replace', 'POST'],
    ] as const;

    for (const [path, method] of requests) {
      const res = await app.request(path, { method }, MOCK_ENV);
      expect(res.status, `${method} ${path} must return 401`).toBe(401);
    }
  });

  it('redirects /scoring and /scoring/* to /nvmsaOs/scoring*', async () => {
    const res = await app.request('https://nvmsa.us/scoring/queue', { method: 'GET' }, MOCK_ENV);
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('https://nvmsa.us/nvmsaOs/scoring/queue');
  });
});
