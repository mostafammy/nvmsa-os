import { validateAndSuggestEmail } from '@shared/domain/scoring';
import {
  normalizeIdentityName,
  type IReconciliationRule,
  type ReconciliationContext,
  type ReconciliationEntry,
} from './reconciliation.port';

function describeEntry(entry: ReconciliationEntry): string {
  const { candidate, index } = entry;
  return (
    candidate.fullName?.trim() ||
    candidate.email?.trim() ||
    candidate.id?.trim() ||
    `row #${index + 1}`
  );
}

function collectDuplicateReasons(
  entry: ReconciliationEntry,
  context: ReconciliationContext,
  seenMatchedMemberIds: ReadonlyMap<string, string>,
  normId: string,
  normEmail: string,
  normName: string,
  matchedMemberIdKey: string,
): string[] {
  const reasons: string[] = [];

  if (normId) {
    const first = context.seenBatchIds.get(normId);
    if (first) {
      reasons.push(`Duplicate member ID "${normId}" within batch (first seen at ${first}).`);
    }
  }

  if (matchedMemberIdKey && (matchedMemberIdKey !== normId || !context.seenBatchIds.has(normId))) {
    const first = seenMatchedMemberIds.get(matchedMemberIdKey);
    if (first) {
      reasons.push(
        `Duplicate resolved member "${entry.outcome.matchedMember!.id}" within batch (first matched at ${first}).`,
      );
    }
  }

  if (normEmail) {
    const first = context.seenBatchEmails.get(normEmail);
    if (first) {
      reasons.push(`Duplicate email "${normEmail}" within batch (first seen at ${first}).`);
    }
  }

  if (normName) {
    const first = context.seenBatchNames.get(normName);
    if (first) {
      reasons.push(
        `Duplicate full name "${entry.candidate.fullName?.trim()}" within batch (first seen at ${first}).`,
      );
    }
  }

  return reasons;
}

/**
 * Detects duplicate IDs, resolved directory member IDs, normalized emails, and normalized
 * full names within a single batch. Tracks seen keys across all rows so later rows are
 * flagged as BATCH_DUPLICATE even when the first occurrence was NEW or matched via a different key.
 */
export class IntraBatchDuplicateRule implements IReconciliationRule {
  readonly name = 'intra-batch-duplicate';

  async apply(
    entries: ReconciliationEntry[],
    context: ReconciliationContext,
  ): Promise<void> {
    const seenMatchedMemberIds = new Map<string, string>();

    for (const entry of entries) {
      const label = describeEntry(entry);
      const normId = entry.candidate.id?.trim().toUpperCase() ?? '';
      const rawEmail = entry.candidate.email?.trim() ?? '';
      const normEmail = rawEmail ? validateAndSuggestEmail(rawEmail).normalized : '';
      const rawName = entry.candidate.fullName?.trim() ?? '';
      const normName = rawName ? normalizeIdentityName(rawName) : '';
      const matchedMemberIdKey =
        entry.outcome.kind === 'MATCHED' && entry.outcome.matchedMember
          ? entry.outcome.matchedMember.id.trim().toUpperCase()
          : '';

      const duplicateReasons = collectDuplicateReasons(
        entry,
        context,
        seenMatchedMemberIds,
        normId,
        normEmail,
        normName,
        matchedMemberIdKey,
      );

      if (duplicateReasons.length > 0) {
        if (entry.outcome.kind === 'NEW' || entry.outcome.kind === 'MATCHED') {
          entry.outcome = {
            kind: 'BATCH_DUPLICATE',
            matchedMember: entry.outcome.matchedMember,
            candidateMatches: entry.outcome.candidateMatches,
            reasons: [...entry.outcome.reasons, ...duplicateReasons],
          };
        } else {
          entry.outcome.reasons.push(...duplicateReasons);
        }
      }

      if (normId && !context.seenBatchIds.has(normId)) {
        context.seenBatchIds.set(normId, label);
      }
      if (matchedMemberIdKey && !seenMatchedMemberIds.has(matchedMemberIdKey)) {
        seenMatchedMemberIds.set(matchedMemberIdKey, label);
      }
      if (normEmail && !context.seenBatchEmails.has(normEmail)) {
        context.seenBatchEmails.set(normEmail, label);
      }
      if (normName && !context.seenBatchNames.has(normName)) {
        context.seenBatchNames.set(normName, label);
      }
    }
  }
}
