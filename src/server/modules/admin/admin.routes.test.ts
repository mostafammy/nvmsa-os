import { describe, expect, it } from 'vitest';
import type { D1Database } from '@cloudflare/workers-types';
import app from '../../index';
import type { Env } from '../../core/config/env';

function createMockEnv(): Env {
  return {
    DB: {} as D1Database,
    BETTER_AUTH_SECRET: 'test-secret-with-at-least-thirty-two-characters',
    BETTER_AUTH_URL: 'https://nvmsa-os.example.workers.dev',
    GOOGLE_CLIENT_ID: 'google-client-id',
    GOOGLE_CLIENT_SECRET: 'google-client-secret',
    SUPER_ADMIN_EMAIL: 'mostafa.yaser.developer@gmail.com',
    APP_ENV: 'production',
    APP_TIMEZONE: 'Africa/Cairo',
  };
}

describe('Admin Governance Routes Security Boundaries', () => {
  it('returns 401 when unauthenticated callers access expanded admin configuration endpoints', async () => {
    const env = createMockEnv();
    const endpoints: Array<[string, string]> = [
      ['GET', '/api/v1/admin/config'],
      ['PATCH', '/api/v1/admin/config'],
      ['GET', '/api/v1/admin/permissions'],
      ['PATCH', '/api/v1/admin/permissions/tiers/officer_sc'],
      ['PATCH', '/api/v1/admin/permissions/seats/LPO'],
      ['DELETE', '/api/v1/admin/permissions/seats/LPO'],
      ['PUT', '/api/v1/admin/seats/LPO/units'],
      ['GET', '/api/v1/admin/audit-logs'],
    ];

    for (const [method, path] of endpoints) {
      const res = await app.request(
        path,
        {
          method,
          ...(method !== 'GET' && method !== 'DELETE'
            ? {
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({}),
              }
            : {}),
        },
        env,
      );
      expect(res.status, `${method} ${path} should fail closed with 401`).toBe(401);
    }
  });
});
