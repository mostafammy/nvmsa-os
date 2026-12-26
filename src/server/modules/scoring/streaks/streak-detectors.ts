import { STREAK_THRESHOLDS, SYSTEM_RULE_CODES } from '@shared/constants';
import type { EnrichedLedgerRow } from '../repositories/scoring.repository.types';

export interface StreakAlertCandidate {
  readonly memberId: string;
  readonly memberName: string;
  readonly orgUnitId: string;
  readonly detectorType: 'PARTICIPATION_STREAK' | 'DEADLINE_STREAK';
  readonly milestoneKey: string;
  readonly suggestedRuleCode: string;
  readonly currentCount: number;
  readonly evidenceLedgerIds: readonly string[];
}

export interface MemberStreakInput {
  readonly memberId: string;
  readonly memberName: string;
  readonly orgUnitId: string;
  readonly period: string;
  readonly approvedEntries: readonly EnrichedLedgerRow[];
  readonly existingMilestoneKeys: ReadonlySet<string>;
}

export interface IStreakDetector {
  readonly detectorType: 'PARTICIPATION_STREAK' | 'DEADLINE_STREAK';
  detect(input: MemberStreakInput): StreakAlertCandidate[];
}

export const participationStreakDetector: IStreakDetector = {
  detectorType: 'PARTICIPATION_STREAK',
  detect(input) {
    const relevant = input.approvedEntries.filter(
      (e) =>
        e.entryType === 'STANDARD' ||
        e.entryType === 'CLAIM' ||
        e.ruleCode === SYSTEM_RULE_CODES.UNEXCUSED_ABSENCE,
    );

    let consecutive = 0;
    const evidence: string[] = [];
    for (const entry of relevant) {
      if (entry.ruleCode === SYSTEM_RULE_CODES.UNEXCUSED_ABSENCE) {
        consecutive = 0;
        evidence.length = 0;
        continue;
      }
      consecutive += 1;
      evidence.push(entry.id);
    }

    const alerts: StreakAlertCandidate[] = [];
    const tiers = [
      { count: STREAK_THRESHOLDS.PARTICIPATION_T1, ruleCode: SYSTEM_RULE_CODES.STREAK_PARTICIPATION_5 },
      { count: STREAK_THRESHOLDS.PARTICIPATION_T2, ruleCode: SYSTEM_RULE_CODES.STREAK_PARTICIPATION_10 },
    ];

    for (const tier of tiers) {
      if (consecutive < tier.count) continue;
      const bucket = Math.floor(consecutive / tier.count) * tier.count;
      const milestoneKey = `${input.period}:PARTICIPATION:${tier.count}:${bucket}`;
      if (input.existingMilestoneKeys.has(milestoneKey)) continue;

      alerts.push({
        memberId: input.memberId,
        memberName: input.memberName,
        orgUnitId: input.orgUnitId,
        detectorType: 'PARTICIPATION_STREAK',
        milestoneKey,
        suggestedRuleCode: tier.ruleCode,
        currentCount: consecutive,
        evidenceLedgerIds: evidence.slice(-tier.count),
      });
    }

    return alerts;
  },
};

export const deadlineStreakDetector: IStreakDetector = {
  detectorType: 'DEADLINE_STREAK',
  detect(input) {
    const relevant = input.approvedEntries.filter(
      (e) =>
        e.ruleCode === SYSTEM_RULE_CODES.LATE_MINUTES_PENALTY ||
        e.roleName.toLowerCase().includes('minutes taker'),
    );

    let consecutive = 0;
    const evidence: string[] = [];
    for (const entry of relevant) {
      if (entry.ruleCode === SYSTEM_RULE_CODES.LATE_MINUTES_PENALTY) {
        consecutive = 0;
        evidence.length = 0;
        continue;
      }
      consecutive += 1;
      evidence.push(entry.id);
    }

    const alerts: StreakAlertCandidate[] = [];
    const tiers = [
      { count: STREAK_THRESHOLDS.DEADLINE_T1, ruleCode: SYSTEM_RULE_CODES.STREAK_DEADLINE_2 },
      { count: STREAK_THRESHOLDS.DEADLINE_T2, ruleCode: SYSTEM_RULE_CODES.STREAK_DEADLINE_5 },
    ];

    for (const tier of tiers) {
      if (consecutive < tier.count) continue;
      const bucket = Math.floor(consecutive / tier.count) * tier.count;
      const milestoneKey = `${input.period}:DEADLINE:${tier.count}:${bucket}`;
      if (input.existingMilestoneKeys.has(milestoneKey)) continue;

      alerts.push({
        memberId: input.memberId,
        memberName: input.memberName,
        orgUnitId: input.orgUnitId,
        detectorType: 'DEADLINE_STREAK',
        milestoneKey,
        suggestedRuleCode: tier.ruleCode,
        currentCount: consecutive,
        evidenceLedgerIds: evidence.slice(-tier.count),
      });
    }

    return alerts;
  },
};

export const DEFAULT_STREAK_DETECTORS: readonly IStreakDetector[] = [
  participationStreakDetector,
  deadlineStreakDetector,
];
