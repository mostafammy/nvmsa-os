import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCapabilitiesForTier } from '@shared/domain/authority';
import type { SeatSessionUser } from '@shared/types';
import app from '../../index';
import * as authModule from '../../core/auth/auth';
import * as seatResolverModule from '../../core/auth/seat-resolver';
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
      ['/api/v1/scoring/admin/export/periods', 'GET'],
      ['/api/v1/scoring/admin/export?type=leaderboard', 'GET'],
      ['/api/v1/scoring/admin/export?scope=full&format=xlsx', 'GET'],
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
            roleTier: 'member',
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
      roleTier: 'member',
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
    const ledgerSpy = vi
      .spyOn(D1ScoringRepository.prototype, 'listMemberLedger')
      .mockResolvedValue([
        {
          id: 'l-approved-public',
          eventId: 'ev-1',
          eventTitle: 'Public Workshop',
          memberId: 'NVMSA-2627-001',
          ruleId: 'r-1',
          ruleCode: 'MGR_WORKSHOP',
          category: 'Workshop',
          roleName: 'Coordinator',
          level: 'LOCAL',
          pillar: 'MANAGERIAL',
          entryType: 'STANDARD',
          modifier: 'NONE',
          computedPointsX100: 600,
          status: 'APPROVED',
          isPrivate: false,
          proofUrl: 'https://example.com/secret-proof',
          notes: 'Internal reviewer note',
          reversedEntryId: null,
          scoringPeriod: '2026-2027',
          submittedById: 'u-1',
          reviewedById: 'u-2',
          reviewedAt: '2026-01-01T00:00:00.000Z',
          streakMilestoneKey: null,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'l-private',
          eventId: null,
          eventTitle: 'Private Discipline',
          memberId: 'NVMSA-2627-001',
          ruleId: 'r-2',
          ruleCode: 'DISC_LATE',
          category: 'Discipline',
          roleName: 'Penalty',
          level: 'LOCAL',
          pillar: 'DISCIPLINE',
          entryType: 'DIRECT',
          modifier: 'NONE',
          computedPointsX100: -100,
          status: 'APPROVED',
          isPrivate: true,
          proofUrl: 'https://example.com/private-proof',
          notes: 'Private HR note',
          reversedEntryId: null,
          scoringPeriod: '2026-2027',
          submittedById: 'u-2',
          reviewedById: 'u-2',
          reviewedAt: '2026-01-02T00:00:00.000Z',
          streakMilestoneKey: null,
          createdAt: '2026-01-02T00:00:00.000Z',
        },
        {
          id: 'l-pending',
          eventId: null,
          eventTitle: 'Pending Claim',
          memberId: 'NVMSA-2627-001',
          ruleId: 'r-1',
          ruleCode: 'MGR_WORKSHOP',
          category: 'Workshop',
          roleName: 'Speaker',
          level: 'LOCAL',
          pillar: 'MANAGERIAL',
          entryType: 'CLAIM',
          modifier: 'NONE',
          computedPointsX100: 300,
          status: 'PENDING',
          isPrivate: false,
          proofUrl: 'https://example.com/pending-proof',
          notes: 'Unverified note',
          reversedEntryId: null,
          scoringPeriod: '2026-2027',
          submittedById: 'u-1',
          reviewedById: null,
          reviewedAt: null,
          streakMilestoneKey: null,
          createdAt: '2026-01-03T00:00:00.000Z',
        },
      ]);
    vi.spyOn(D1ScoringRepository.prototype, 'computeEligibleRank').mockResolvedValue({
      rank: 1,
      eligibleCount: 1,
    });

    const res = await app.request(
      '/api/v1/scoring/leaderboard/NVMSA-2627-001/profile?period=2025-2026',
      { method: 'GET' },
      MOCK_ENV,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(ledgerSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        memberId: 'NVMSA-2627-001',
        period: '2025-2026',
        includePrivate: false,
        onlyApproved: true,
      }),
    );
    const body = (await res.json()) as {
      period: string;
      member: Record<string, unknown>;
      totals: Record<string, unknown>;
      history: Array<Record<string, unknown>>;
      activeTotalX100: number;
    };
    expect(body.period).toBe('2025-2026');
    expect(body.activeTotalX100).toBe(550);
    expect('email' in body.member).toBe(false);
    expect('discPointsX100' in body.totals).toBe(false);
    expect('behavPointsX100' in body.totals).toBe(false);
    expect('rawTotalX100' in body.totals).toBe(false);
    expect('weightedTotalX100' in body.totals).toBe(false);
    expect(body.history).toHaveLength(1);
    const entry = body.history[0]!;
    expect(entry.id).toBe('l-approved-public');
    expect('proofUrl' in entry).toBe(false);
    expect('notes' in entry).toBe(false);
    expect('isPrivate' in entry).toBe(false);
    expect('status' in entry).toBe(false);
  });

  it('returns 404 for alumni, inactive, missing, and encoded unknown IDs on public profile route', async () => {
    const memberMap = new Map([
      [
        'NVMSA-2627-ALUMNI',
        {
          id: 'NVMSA-2627-ALUMNI',
          fullName: 'Omar Alumni',
          normalizedName: 'omar alumni',
          email: 'omar@nvmsa.us',
          orgUnitId: 'SCOME',
          membershipStatus: 'ALUMNI' as const,
          roleTier: 'member' as const,
          scoringEligible: false,
          isActive: true,
          searchAliasesJson: '[]',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      [
        'NVMSA-2627-INACTIVE',
        {
          id: 'NVMSA-2627-INACTIVE',
          fullName: 'Lina Inactive',
          normalizedName: 'lina inactive',
          email: 'lina@nvmsa.us',
          orgUnitId: 'SCOME',
          membershipStatus: 'ACTIVE' as const,
          roleTier: 'member' as const,
          scoringEligible: true,
          isActive: false,
          searchAliasesJson: '[]',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    ]);
    vi.spyOn(D1ScoringRepository.prototype, 'findMemberById').mockImplementation(
      async (id) => memberMap.get(id) ?? null,
    );

    for (const id of ['NVMSA-2627-ALUMNI', 'NVMSA-2627-INACTIVE', 'DOES-NOT-EXIST', '%25ZZ']) {
      const res = await app.request(
        `/api/v1/scoring/leaderboard/${id}/profile`,
        { method: 'GET' },
        MOCK_ENV,
      );
      expect(res.status, id).toBe(404);
    }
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

  it('rejects mutating /api/v1/scoring/admin/* requests with 403 when same-origin headers are missing', async () => {
    const secGen: SeatSessionUser = {
      id: 'u-secgen',
      name: 'SecGen',
      email: 'secgen@nvmsa.us',
      seatCode: 'SecGen',
      seatTitle: 'Secretary General',
      tier: 'eb_secgen',
      allowedOrgUnits: ['EB'],
      defaultOrgUnitId: 'EB',
      capabilities: getCapabilitiesForTier('eb_secgen'),
    };
    vi.spyOn(authModule, 'createAuth').mockReturnValue({
      api: {
        getSession: vi.fn().mockResolvedValue({
          user: { id: secGen.id, name: secGen.name, email: secGen.email },
        }),
      },
    } as unknown as ReturnType<typeof authModule.createAuth>);
    vi.spyOn(seatResolverModule, 'resolveSeatUser').mockResolvedValue(secGen);

    const mutatingEndpoints: Array<[string, string]> = [
      ['POST', '/api/v1/scoring/admin/events/ev-1/approve'],
      ['POST', '/api/v1/scoring/admin/events/ev-1/reject'],
      ['POST', '/api/v1/scoring/admin/claims/c-1/review'],
      ['POST', '/api/v1/scoring/admin/ledger/direct'],
      ['POST', '/api/v1/scoring/admin/ledger/l-1/reverse'],
      ['POST', '/api/v1/scoring/admin/ledger/l-1/replace'],
      ['POST', '/api/v1/scoring/admin/streaks/award'],
      ['POST', '/api/v1/scoring/admin/registry/import'],
      ['POST', '/api/v1/scoring/admin/registry/ingest/analyze'],
      ['POST', '/api/v1/scoring/admin/registry/ingest/commit'],
      ['POST', '/api/v1/scoring/admin/registry/ingest/audit-aliases'],
      ['PATCH', '/api/v1/scoring/admin/registry/members/NVMSA-2627-001'],
      ['POST', '/api/v1/scoring/admin/summaries/reconcile'],
    ];

    for (const [method, path] of mutatingEndpoints) {
      const res = await app.request(
        path,
        {
          method,
          headers: {
            cookie: 'better-auth.session_token=valid-token',
            'content-type': 'application/json',
          },
          body: JSON.stringify({}),
        },
        MOCK_ENV,
      );
      expect(res.status, `${method} ${path} should reject missing same-origin header with 403`).toBe(403);
      const body = (await res.json()) as { error?: { message?: string } };
      expect(body.error?.message).toBe('Missing same-origin verification header');
    }
  });
});
