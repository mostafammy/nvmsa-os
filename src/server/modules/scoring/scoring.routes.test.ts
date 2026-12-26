import { afterEach, describe, expect, it, vi } from 'vitest';
import app from '../../index';
import type { Env } from '../../core/config/env';
import { D1ScoringRepository } from './repositories/d1-scoring.repository';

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
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns 401 for unauthenticated requests to all protected scoring endpoints', async () => {
    const requests = [
      ['/api/v1/scoring/rules', 'GET'],
      ['/api/v1/scoring/me', 'GET'],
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

  it('serves GET /api/v1/scoring/leaderboard publicly with no-store and no private breakdowns', async () => {
    vi.spyOn(D1ScoringRepository.prototype, 'getLcPolicy').mockResolvedValue({
      pnsddFollowsOfficerFreeze: false,
      officerBookingEnabled: true,
      bookingFreezeNotice: null,
      maxAdvanceBookingDays: null,
      relocationsEnabled: true,
      scoringAggregationMode: 'RAW_ACCUMULATIVE',
      activeScoringPeriod: '2026-2027',
      scoringSubmissionsEnabled: true,
    });
    vi.spyOn(D1ScoringRepository.prototype, 'listLeaderboard').mockResolvedValue({
      totalEligible: 1,
      rows: [
        {
          member: {
            id: 'NVMSA-2627-001',
            fullName: 'Sara Ahmed',
            normalizedName: 'sara ahmed',
            email: 'sara@nvmsa.us',
            orgUnitId: 'SCOME',
            membershipStatus: 'ACTIVE',
            scoringEligible: true,
            isActive: true,
            searchAliasesJson: '[]',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
          summary: {
            memberId: 'NVMSA-2627-001',
            scoringPeriod: '2026-2027',
            repPointsX100: 100,
            mgrPointsX100: 200,
            corePointsX100: 300,
            discPointsX100: -100,
            behavPointsX100: 50,
            rawTotalX100: 550,
            weightedTotalX100: 550,
            publicTotalX100: 600,
            approvedEntryCount: 2,
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        },
      ],
    });

    const res = await app.request('/api/v1/scoring/leaderboard', { method: 'GET' }, MOCK_ENV);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as {
      entries: Array<Record<string, unknown>>;
    };
    expect(body.entries).toHaveLength(1);
    const row = body.entries[0]!;
    expect(row.activeTotalX100).toBe(550);
    expect('email' in row).toBe(false);
    expect('discPointsX100' in row).toBe(false);
    expect('behavPointsX100' in row).toBe(false);
  });

  it('serves GET /api/v1/scoring/leaderboard/:memberId/profile publicly with no-store and allowlisted fields', async () => {
    vi.spyOn(D1ScoringRepository.prototype, 'getLcPolicy').mockResolvedValue({
      pnsddFollowsOfficerFreeze: false,
      officerBookingEnabled: true,
      bookingFreezeNotice: null,
      maxAdvanceBookingDays: null,
      relocationsEnabled: true,
      scoringAggregationMode: 'RAW_ACCUMULATIVE',
      activeScoringPeriod: '2026-2027',
      scoringSubmissionsEnabled: true,
    });
    vi.spyOn(D1ScoringRepository.prototype, 'findMemberById').mockResolvedValue({
      id: 'NVMSA-2627-001',
      fullName: 'Sara Ahmed',
      normalizedName: 'sara ahmed',
      email: 'sara@nvmsa.us',
      orgUnitId: 'SCOME',
      membershipStatus: 'ACTIVE',
      scoringEligible: true,
      isActive: true,
      searchAliasesJson: '[]',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    vi.spyOn(D1ScoringRepository.prototype, 'getMemberSummary').mockResolvedValue({
      memberId: 'NVMSA-2627-001',
      scoringPeriod: '2026-2027',
      repPointsX100: 100,
      mgrPointsX100: 200,
      corePointsX100: 300,
      discPointsX100: -100,
      behavPointsX100: 50,
      rawTotalX100: 550,
      weightedTotalX100: 550,
      publicTotalX100: 600,
      approvedEntryCount: 2,
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    vi.spyOn(D1ScoringRepository.prototype, 'listMemberLedger').mockResolvedValue([]);
    vi.spyOn(D1ScoringRepository.prototype, 'computeEligibleRank').mockResolvedValue({
      rank: 1,
      eligibleCount: 1,
    });

    const res = await app.request(
      '/api/v1/scoring/leaderboard/NVMSA-2627-001/profile',
      { method: 'GET' },
      MOCK_ENV,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as {
      member: Record<string, unknown>;
      totals: Record<string, unknown>;
      activeTotalX100: number;
    };
    expect(body.activeTotalX100).toBe(550);
    expect('email' in body.member).toBe(false);
    expect('discPointsX100' in body.totals).toBe(false);
    expect('behavPointsX100' in body.totals).toBe(false);
  });

  it('redirects /scoring and /scoring/* to /nvmsaOs/scoring*', async () => {
    const res = await app.request('https://nvmsa.us/scoring/queue', { method: 'GET' }, MOCK_ENV);
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('https://nvmsa.us/nvmsaOs/scoring/queue');
  });

  it('redirects /leaderboard and /leaderboard/* to /nvmsaOs/leaderboard* preserving query params', async () => {
    const cases = [
      ['https://nvmsa.us/leaderboard', 'https://nvmsa.us/nvmsaOs/leaderboard'],
      ['https://nvmsa.us/leaderboard?unit=SCOME', 'https://nvmsa.us/nvmsaOs/leaderboard?unit=SCOME'],
      ['https://nvmsa.us/leaderboard/extra', 'https://nvmsa.us/nvmsaOs/leaderboard/extra'],
    ] as const;

    for (const [from, expected] of cases) {
      const res = await app.request(from, { method: 'GET' }, MOCK_ENV);
      expect(res.status, from).toBe(301);
      expect(res.headers.get('location'), from).toBe(expected);
    }
  });
});
