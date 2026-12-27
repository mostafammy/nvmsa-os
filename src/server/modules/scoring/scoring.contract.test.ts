import { describe, expect, it } from 'vitest';
import { CANONICAL_ORG_UNITS, DEFAULT_SCORING_PERIOD } from '@shared/constants';
import type { OrgUnit } from '@shared/types';
import { ConflictError, PreconditionFailedError } from '../../core/errors/domain-errors';
import { InMemoryScoringRepository } from './repositories/in-memory-scoring.repository';
import { buildPillarDelta } from './repositories/scoring.repository.types';
import type { ScoringMemberRow, ScoringRuleRow } from './scoring.table';

const SEED_UNITS: OrgUnit[] = CANONICAL_ORG_UNITS.map((u) => ({
  id: u.code,
  code: u.code,
  name: u.name,
  kind: u.kind,
  accentToken: u.accentToken,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}));

const SEED_RULES: ScoringRuleRow[] = [
  {
    id: 'r-att',
    ruleCode: 'P2_MEETING_LOCAL_ATTENDEE',
    pillar: 'MANAGERIAL',
    category: 'Meetings',
    level: 'LOCAL',
    roleName: 'Attendee',
    levelMultiplierX100: 100,
    roleMultiplierX100: 100,
    baseUnitPointsX100: 600,
    isFlatPoints: false,
    flatPointsX100: null,
    isPrivateDefault: false,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const SEED_MEMBERS: ScoringMemberRow[] = [
  {
    id: 'NVMSA-2627-001',
    fullName: 'Sara Ahmed',
    normalizedName: 'sara ahmed',
    searchAliasesJson: '[]',
    email: 'sara@nvmsa.org',
    orgUnitId: 'SCOME',
    membershipStatus: 'ACTIVE',
    roleTier: 'member',
    scoringEligible: true,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('IScoringRepository Contract (InMemory)', () => {
  it('enforces duplicate member+role rejection within the same event batch', async () => {
    const repo = new InMemoryScoringRepository({
      orgUnits: SEED_UNITS,
      rules: SEED_RULES,
      members: SEED_MEMBERS,
    });

    const baseEntry = {
      eventId: 'ev-1',
      memberId: 'NVMSA-2627-001',
      ruleId: 'r-att',
      scoringPeriod: DEFAULT_SCORING_PERIOD,
      pillar: 'MANAGERIAL' as const,
      entryType: 'STANDARD' as const,
      modifier: 'NONE' as const,
      computedPointsX100: 600,
      status: 'PENDING' as const,
      isPrivate: false,
      proofUrl: 'https://drive.google.com/ev1',
      notes: null,
      reversedEntryId: null,
      streakMilestoneKey: null,
      submittedById: 'u-lome',
      reviewedById: null,
      reviewedAt: null,
      createdAt: '2026-12-24T12:00:00.000Z',
    };

    await expect(
      repo.submitEventBatchAtomic({
        event: {
          id: 'ev-1',
          title: 'Meeting',
          orgUnitId: 'SCOME',
          eventDate: '2026-12-24',
          scoringPeriod: DEFAULT_SCORING_PERIOD,
          category: 'Meetings',
          level: 'LOCAL',
          hasPhysicalPair: false,
          proofUrl: 'https://drive.google.com/ev1',
          submittedById: 'u-lome',
          submittedBySeat: 'LOME',
          status: 'PENDING',
          reviewedById: null,
          reviewedAt: null,
          rejectionReason: null,
          version: 1,
          lastMutationId: 'm1',
          createdAt: '2026-12-24T12:00:00.000Z',
          updatedAt: '2026-12-24T12:00:00.000Z',
        },
        entries: [
          { ...baseEntry, id: 'l-1' },
          { ...baseEntry, id: 'l-2' },
        ],
        audit: {
          id: 'a-1',
          entityType: 'EVENT',
          entityId: 'ev-1',
          actorId: 'u-lome',
          actorSeat: 'LOME',
          actorRole: 'officer_sc',
          action: 'SUBMIT',
          diffJson: '{}',
          requestId: 'req-1',
          createdAt: '2026-12-24T12:00:00.000Z',
        },
      }),
    ).rejects.toThrow(ConflictError);
  });

  it('throws PreconditionFailedError (412) when approving a stale or already-approved event', async () => {
    const repo = new InMemoryScoringRepository({
      orgUnits: SEED_UNITS,
      rules: SEED_RULES,
      members: SEED_MEMBERS,
    });

    await repo.submitEventBatchAtomic({
      event: {
        id: 'ev-occ',
        title: 'Meeting OCC',
        orgUnitId: 'SCOME',
        eventDate: '2026-12-24',
        scoringPeriod: DEFAULT_SCORING_PERIOD,
        category: 'Meetings',
        level: 'LOCAL',
        hasPhysicalPair: false,
        proofUrl: 'https://drive.google.com/ev',
        submittedById: 'u-lome',
        submittedBySeat: 'LOME',
        status: 'PENDING',
        reviewedById: null,
        reviewedAt: null,
        rejectionReason: null,
        version: 1,
        lastMutationId: 'm1',
        createdAt: '2026-12-24T12:00:00.000Z',
        updatedAt: '2026-12-24T12:00:00.000Z',
      },
      entries: [],
      audit: {
        id: 'a-1',
        entityType: 'EVENT',
        entityId: 'ev-occ',
        actorId: 'u-lome',
        actorSeat: 'LOME',
        actorRole: 'officer_sc',
        action: 'SUBMIT',
        diffJson: '{}',
        requestId: 'req-1',
        createdAt: '2026-12-24T12:00:00.000Z',
      },
    });

    await repo.approveEventBatchAtomic({
      eventId: 'ev-occ',
      expectedVersion: 1,
      nextMutationId: 'm2',
      reviewedById: 'u-sg',
      reviewedAt: '2026-12-24T13:00:00.000Z',
      ledgerUpdates: [],
      extraApprovedEntries: [],
      summaryDeltas: [],
      changeEvents: [],
      audit: {
        id: 'a-2',
        entityType: 'EVENT',
        entityId: 'ev-occ',
        actorId: 'u-sg',
        actorSeat: 'SecGen',
        actorRole: 'eb',
        action: 'APPROVE',
        diffJson: '{}',
        requestId: 'req-2',
        createdAt: '2026-12-24T13:00:00.000Z',
      },
    });

    await expect(
      repo.approveEventBatchAtomic({
        eventId: 'ev-occ',
        expectedVersion: 1,
        nextMutationId: 'm3',
        reviewedById: 'u-sg',
        reviewedAt: '2026-12-24T13:05:00.000Z',
        ledgerUpdates: [],
        extraApprovedEntries: [],
        summaryDeltas: [],
        changeEvents: [],
        audit: {
          id: 'a-3',
          entityType: 'EVENT',
          entityId: 'ev-occ',
          actorId: 'u-sg',
          actorSeat: 'SecGen',
          actorRole: 'eb',
          action: 'APPROVE',
          diffJson: '{}',
          requestId: 'req-3',
          createdAt: '2026-12-24T13:05:00.000Z',
        },
      }),
    ).rejects.toThrow(PreconditionFailedError);
  });

  it('prevents double reversal and double streak milestone awarding', async () => {
    const repo = new InMemoryScoringRepository({
      orgUnits: SEED_UNITS,
      rules: SEED_RULES,
      members: SEED_MEMBERS,
    });

    const mkEntry = (id: string, extras: Partial<{ reversedEntryId: string | null; streakMilestoneKey: string | null }>) => ({
      id,
      eventId: null,
      memberId: 'NVMSA-2627-001',
      ruleId: 'r-att',
      scoringPeriod: DEFAULT_SCORING_PERIOD,
      pillar: 'DISCIPLINE' as const,
      entryType: 'DIRECT' as const,
      modifier: 'NONE' as const,
      computedPointsX100: 600,
      status: 'APPROVED' as const,
      isPrivate: true,
      proofUrl: null,
      notes: null,
      reversedEntryId: extras.reversedEntryId ?? null,
      streakMilestoneKey: extras.streakMilestoneKey ?? null,
      submittedById: 'u-sg',
      reviewedById: 'u-sg',
      reviewedAt: '2026-12-24T12:00:00.000Z',
      createdAt: '2026-12-24T12:00:00.000Z',
    });

    const mkAudit = (id: string) => ({
      id,
      entityType: 'LEDGER' as const,
      entityId: id,
      actorId: 'u-sg',
      actorSeat: 'SecGen',
      actorRole: 'eb',
      action: 'TEST',
      diffJson: '{}',
      requestId: id,
      createdAt: '2026-12-24T12:00:00.000Z',
    });

    const mkChangeEvent = (id: string, ledgerId: string) => ({
      id,
      memberId: 'NVMSA-2627-001',
      scoringPeriod: DEFAULT_SCORING_PERIOD,
      eventId: null,
      ledgerIdsJson: JSON.stringify([ledgerId]),
      operation: 'DIRECT_ENTRY' as const,
      pillar: 'DISCIPLINE' as const,
      isPrivate: true,
      beforeTotalX100: 0,
      deltaPointsX100: 600,
      afterTotalX100: 600,
      reason: 'test',
      source: 'ui' as const,
      actorId: 'u-sg',
      actorSeat: 'SecGen',
      actorRole: 'eb',
      requestId: id,
      proposalId: null,
      createdAt: '2026-12-24T12:00:00.000Z',
    });

    await repo.insertApprovedEntryAtomic({
      entry: mkEntry('rev-1', { reversedEntryId: 'orig-1' }),
      summaryDelta: buildPillarDelta('NVMSA-2627-001', DEFAULT_SCORING_PERIOD, 'DISCIPLINE', 600, 1),
      changeEvent: mkChangeEvent('ce-1', 'rev-1'),
      audit: mkAudit('a-1'),
    });
    await expect(
      repo.insertApprovedEntryAtomic({
        entry: mkEntry('rev-2', { reversedEntryId: 'orig-1' }),
        summaryDelta: buildPillarDelta('NVMSA-2627-001', DEFAULT_SCORING_PERIOD, 'DISCIPLINE', 600, 1),
        changeEvent: mkChangeEvent('ce-2', 'rev-2'),
        audit: mkAudit('a-2'),
      }),
    ).rejects.toThrow(ConflictError);

    await repo.insertApprovedEntryAtomic({
      entry: mkEntry('str-1', { streakMilestoneKey: 'TERM-26-27:PARTICIPATION:5:5' }),
      summaryDelta: buildPillarDelta('NVMSA-2627-001', DEFAULT_SCORING_PERIOD, 'DISCIPLINE', 600, 1),
      changeEvent: mkChangeEvent('ce-3', 'str-1'),
      audit: mkAudit('a-3'),
    });
    await expect(
      repo.insertApprovedEntryAtomic({
        entry: mkEntry('str-2', { streakMilestoneKey: 'TERM-26-27:PARTICIPATION:5:5' }),
        summaryDelta: buildPillarDelta('NVMSA-2627-001', DEFAULT_SCORING_PERIOD, 'DISCIPLINE', 600, 1),
        changeEvent: mkChangeEvent('ce-4', 'str-2'),
        audit: mkAudit('a-4'),
      }),
    ).rejects.toThrow(ConflictError);
  });

  it('computes live before/after balances and supports reverse entry lookup', async () => {
    const repo = new InMemoryScoringRepository({
      orgUnits: SEED_UNITS,
      rules: SEED_RULES,
      members: SEED_MEMBERS,
    });

    const mkEntry = (id: string, points: number, reversedEntryId: string | null = null) => ({
      id,
      eventId: null,
      memberId: 'NVMSA-2627-001',
      ruleId: 'r-att',
      scoringPeriod: DEFAULT_SCORING_PERIOD,
      pillar: 'MANAGERIAL' as const,
      entryType: (reversedEntryId ? 'REVERSAL' : 'DIRECT') as 'REVERSAL' | 'DIRECT',
      modifier: 'NONE' as const,
      computedPointsX100: points,
      status: 'APPROVED' as const,
      isPrivate: false,
      proofUrl: null,
      notes: null,
      reversedEntryId,
      streakMilestoneKey: null,
      submittedById: 'u-sg',
      reviewedById: 'u-sg',
      reviewedAt: '2026-12-24T12:00:00.000Z',
      createdAt: '2026-12-24T12:00:00.000Z',
    });

    const mkChangeEvent = (id: string, ledgerId: string, delta: number, createdAt: string) => ({
      id,
      memberId: 'NVMSA-2627-001',
      scoringPeriod: DEFAULT_SCORING_PERIOD,
      eventId: null,
      ledgerIdsJson: JSON.stringify([ledgerId]),
      operation: 'DIRECT_ENTRY' as const,
      pillar: 'MANAGERIAL' as const,
      isPrivate: false,
      beforeTotalX100: 999999, // intentionally stale to verify repo recomputes live
      deltaPointsX100: delta,
      afterTotalX100: 999999,
      reason: 'test',
      source: 'ui' as const,
      actorId: 'u-sg',
      actorSeat: 'SecGen',
      actorRole: 'eb',
      requestId: id,
      proposalId: null,
      createdAt,
    });

    const mkAudit = (id: string) => ({
      id,
      entityType: 'LEDGER' as const,
      entityId: id,
      actorId: 'u-sg',
      actorSeat: 'SecGen',
      actorRole: 'eb',
      action: 'TEST',
      diffJson: '{}',
      requestId: id,
      createdAt: '2026-12-24T12:00:00.000Z',
    });

    await repo.insertApprovedEntryAtomic({
      entry: mkEntry('orig-100', 600),
      summaryDelta: buildPillarDelta('NVMSA-2627-001', DEFAULT_SCORING_PERIOD, 'MANAGERIAL', 600, 1),
      changeEvent: mkChangeEvent('ce-a', 'orig-100', 600, '2026-12-24T12:00:00.000Z'),
      audit: mkAudit('a-a'),
    });
    await repo.insertApprovedEntryAtomic({
      entry: mkEntry('rev-100', -600, 'orig-100'),
      summaryDelta: buildPillarDelta('NVMSA-2627-001', DEFAULT_SCORING_PERIOD, 'MANAGERIAL', -600, -1),
      changeEvent: mkChangeEvent('ce-b', 'rev-100', -600, '2026-12-24T12:05:00.000Z'),
      audit: mkAudit('a-b'),
    });

    const events = await repo.listMemberScoreChangeEventsForPeriod(
      'NVMSA-2627-001',
      DEFAULT_SCORING_PERIOD,
    );
    expect(events).toHaveLength(2);
    expect(events[0]?.beforeTotalX100).toBe(0);
    expect(events[0]?.afterTotalX100).toBe(600);
    expect(events[1]?.beforeTotalX100).toBe(600);
    expect(events[1]?.afterTotalX100).toBe(0);

    const foundReversal = await repo.findReversalForEntry('orig-100');
    expect(foundReversal?.id).toBe('rev-100');
  });
});
