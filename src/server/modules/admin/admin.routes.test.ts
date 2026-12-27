import { afterEach, describe, expect, it, vi } from 'vitest';
import type { D1Database } from '@cloudflare/workers-types';
import { getCapabilitiesForTier } from '@shared/domain/authority';
import type { SeatSessionUser } from '@shared/types';
import app from '../../index';
import * as authModule from '../../core/auth/auth';
import * as seatResolverModule from '../../core/auth/seat-resolver';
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

function mockAuthenticatedUser(user: SeatSessionUser): void {
  vi.spyOn(authModule, 'createAuth').mockReturnValue({
    api: {
      getSession: vi.fn().mockResolvedValue({
        user: { id: user.id, name: user.name, email: user.email },
      }),
    },
  } as unknown as ReturnType<typeof authModule.createAuth>);
  vi.spyOn(seatResolverModule, 'resolveSeatUser').mockResolvedValue(user);
}

describe('Admin Governance Routes Security Boundaries', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns 401 when unauthenticated callers access expanded admin configuration endpoints', async () => {
    const env = createMockEnv();
    const endpoints: Array<[string, string]> = [
      ['GET', '/api/v1/admin/config'],
      ['PATCH', '/api/v1/admin/config'],
      ['GET', '/api/v1/admin/permissions'],
      ['PATCH', '/api/v1/admin/permissions/tiers/officer_sc'],
      ['PATCH', '/api/v1/admin/permissions/seats/LPO'],
      ['DELETE', '/api/v1/admin/permissions/seats/LPO'],
      ['GET', '/api/v1/admin/members'],
      ['PATCH', '/api/v1/admin/members/NVMSA-2627-001/role'],
      ['PATCH', '/api/v1/admin/permissions/members/NVMSA-2627-001'],
      ['DELETE', '/api/v1/admin/permissions/members/NVMSA-2627-001'],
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

  it('rejects mutating admin requests with 403 when Origin and Sec-Fetch-Site: same-origin are both missing', async () => {
    const president: SeatSessionUser = {
      id: 'u-pres',
      name: 'President',
      email: 'president@nvmsa.us',
      seatCode: 'PRES',
      seatTitle: 'President',
      tier: 'eb_president',
      allowedOrgUnits: ['EB'],
      defaultOrgUnitId: 'EB',
      capabilities: getCapabilitiesForTier('eb_president'),
    };
    mockAuthenticatedUser(president);
    const env = createMockEnv();

    const mutatingEndpoints: Array<[string, string]> = [
      ['PATCH', '/api/v1/admin/seats/LPO'],
      ['PUT', '/api/v1/admin/seats/LPO/units'],
      ['POST', '/api/v1/admin/org-units'],
      ['PATCH', '/api/v1/admin/org-units/SCOME'],
      ['PATCH', '/api/v1/admin/config'],
      ['PATCH', '/api/v1/admin/permissions/tiers/officer_sc'],
      ['PATCH', '/api/v1/admin/permissions/seats/LPO'],
      ['DELETE', '/api/v1/admin/permissions/seats/LPO'],
      ['PATCH', '/api/v1/admin/members/NVMSA-2627-001/role'],
      ['PATCH', '/api/v1/admin/permissions/members/NVMSA-2627-001'],
      ['DELETE', '/api/v1/admin/permissions/members/NVMSA-2627-001'],
    ];

    for (const [method, path] of mutatingEndpoints) {
      const res = await app.request(
        path,
        {
          method,
          headers: {
            cookie: 'better-auth.session_token=valid-token',
            ...(method !== 'DELETE' ? { 'content-type': 'application/json' } : {}),
          },
          ...(method !== 'DELETE' ? { body: JSON.stringify({}) } : {}),
        },
        env,
      );
      expect(res.status, `${method} ${path} should reject missing same-origin header with 403`).toBe(403);
      const body = (await res.json()) as { error?: { message?: string } };
      expect(body.error?.message).toBe('Missing same-origin verification header');
    }
  });
});
