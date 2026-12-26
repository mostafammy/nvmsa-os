import { MAX_BATCH_ATTENDEES } from '@shared/constants';
import { isModifierAllowedForPillar, isSafeProofUrl } from '@shared/domain/scoring';
import type { BatchEntryInput, ScoringRuleView, ScoringMemberView } from '@shared/types';

export interface BatchValidationErrorItem {
  readonly field: string;
  readonly index?: number;
  readonly memberId?: string;
  readonly code: string;
  readonly message: string;
}

export interface BatchValidationContext {
  readonly orgUnitActive: boolean;
  readonly orgUnitId: string;
  readonly proofUrl: string;
  readonly entries: readonly BatchEntryInput[];
  readonly membersById: ReadonlyMap<string, ScoringMemberView>;
  readonly rulesById: ReadonlyMap<string, ScoringRuleView>;
}

export interface BatchValidatorStep {
  validate(ctx: BatchValidationContext): BatchValidationErrorItem[];
}

const orgUnitValidator: BatchValidatorStep = {
  validate(ctx) {
    if (!ctx.orgUnitActive) {
      return [
        {
          field: 'orgUnitId',
          code: 'ORG_UNIT_INVALID',
          message: `Organization unit "${ctx.orgUnitId}" is invalid or inactive`,
        },
      ];
    }
    return [];
  },
};

const proofUrlValidator: BatchValidatorStep = {
  validate(ctx) {
    if (!isSafeProofUrl(ctx.proofUrl)) {
      return [
        {
          field: 'proofUrl',
          code: 'UNSAFE_PROOF_URL',
          message: 'Proof URL must be a valid public https:// link',
        },
      ];
    }
    return [];
  },
};

const batchSizeValidator: BatchValidatorStep = {
  validate(ctx) {
    if (ctx.entries.length === 0) {
      return [
        {
          field: 'entries',
          code: 'EMPTY_BATCH',
          message: 'At least one attendee entry is required',
        },
      ];
    }
    if (ctx.entries.length > MAX_BATCH_ATTENDEES) {
      return [
        {
          field: 'entries',
          code: 'BATCH_TOO_LARGE',
          message: `Batch cannot exceed ${MAX_BATCH_ATTENDEES} entries`,
        },
      ];
    }
    return [];
  },
};

const membersExistValidator: BatchValidatorStep = {
  validate(ctx) {
    const errors: BatchValidationErrorItem[] = [];
    for (let i = 0; i < ctx.entries.length; i += 1) {
      const entry = ctx.entries[i];
      if (!entry) continue;
      const member = ctx.membersById.get(entry.memberId);
      if (!member || !member.isActive) {
        errors.push({
          field: `entries[${i}].memberId`,
          index: i,
          memberId: entry.memberId,
          code: 'MEMBER_NOT_FOUND',
          message: `Member "${entry.memberId}" does not exist or is inactive`,
        });
      }
    }
    return errors;
  },
};

const rulesAndModifierValidator: BatchValidatorStep = {
  validate(ctx) {
    const errors: BatchValidationErrorItem[] = [];
    for (let i = 0; i < ctx.entries.length; i += 1) {
      const entry = ctx.entries[i];
      if (!entry) continue;
      const rule = ctx.rulesById.get(entry.ruleId);
      if (!rule || !rule.isActive) {
        errors.push({
          field: `entries[${i}].ruleId`,
          index: i,
          memberId: entry.memberId,
          code: 'RULE_NOT_FOUND',
          message: `Scoring rule "${entry.ruleId}" does not exist or is inactive`,
        });
        continue;
      }
      if (!isModifierAllowedForPillar(entry.modifier, rule.pillar)) {
        errors.push({
          field: `entries[${i}].modifier`,
          index: i,
          memberId: entry.memberId,
          code: 'MODIFIER_INCOMPATIBLE',
          message: `Modifier "${entry.modifier}" is not allowed on pillar "${rule.pillar}"`,
        });
      }
    }
    return errors;
  },
};

const duplicateEntryValidator: BatchValidatorStep = {
  validate(ctx) {
    const errors: BatchValidationErrorItem[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < ctx.entries.length; i += 1) {
      const entry = ctx.entries[i];
      if (!entry) continue;
      const key = `${entry.memberId}::${entry.ruleId}`;
      if (seen.has(key)) {
        errors.push({
          field: `entries[${i}]`,
          index: i,
          memberId: entry.memberId,
          code: 'DUPLICATE_ENTRY',
          message: `Duplicate entry for member "${entry.memberId}" with the same role in this event`,
        });
      }
      seen.add(key);
    }
    return errors;
  },
};

const DEFAULT_BATCH_VALIDATORS: readonly BatchValidatorStep[] = [
  orgUnitValidator,
  proofUrlValidator,
  batchSizeValidator,
  membersExistValidator,
  rulesAndModifierValidator,
  duplicateEntryValidator,
];

export function runBatchValidationChain(
  ctx: BatchValidationContext,
  chain: readonly BatchValidatorStep[] = DEFAULT_BATCH_VALIDATORS,
): BatchValidationErrorItem[] {
  const errors: BatchValidationErrorItem[] = [];
  for (const step of chain) {
    errors.push(...step.validate(ctx));
  }
  return errors;
}
