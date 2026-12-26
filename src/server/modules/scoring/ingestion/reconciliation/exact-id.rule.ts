import {
  findMemberById,
  type IReconciliationRule,
  type ReconciliationContext,
  type ReconciliationEntry,
} from './reconciliation.port';

/**
 * Matches incoming candidates against the existing directory by exact member ID
 * (case-insensitive fallback), covering both active and inactive members.
 */
export class ExactIdMatchRule implements IReconciliationRule {
  readonly name = 'exact-id';

  async apply(
    entries: ReconciliationEntry[],
    context: ReconciliationContext,
  ): Promise<void> {
    for (const entry of entries) {
      if (entry.outcome.kind !== 'NEW') continue;

      const rawId = entry.candidate.id?.trim();
      if (!rawId) continue;

      const matched = findMemberById(context.membersById, rawId);
      if (!matched) continue;

      entry.outcome = {
        kind: 'MATCHED',
        matchedMember: matched,
        candidateMatches: [matched],
        reasons: [`Matched existing member by exact ID (${matched.id}).`],
      };
    }
  }
}
