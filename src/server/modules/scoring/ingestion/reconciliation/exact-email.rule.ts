import { validateAndSuggestEmail } from '@shared/domain/scoring';
import type {
  IReconciliationRule,
  ReconciliationContext,
  ReconciliationEntry,
} from './reconciliation.port';

/**
 * Matches incoming candidates by normalized email (case-insensitive).
 * When an entry already matched a different member by ID, emits CONFLICT
 * with both members so operators can resolve the cross-match explicitly.
 */
export class ExactEmailMatchRule implements IReconciliationRule {
  readonly name = 'exact-email';

  async apply(
    entries: ReconciliationEntry[],
    context: ReconciliationContext,
  ): Promise<void> {
    for (const entry of entries) {
      if (entry.outcome.kind === 'CONFLICT') continue;

      const rawEmail = entry.candidate.email?.trim();
      if (!rawEmail) continue;

      const normalizedEmail = validateAndSuggestEmail(rawEmail).normalized;
      if (!normalizedEmail) continue;

      const emailMatch = context.membersByEmail.get(normalizedEmail);
      if (!emailMatch) continue;

      if (entry.outcome.kind === 'MATCHED' && entry.outcome.matchedMember) {
        if (entry.outcome.matchedMember.id === emailMatch.id) {
          entry.outcome.reasons.push(
            `Confirmed by exact email match (${normalizedEmail}).`,
          );
          continue;
        }

        const idMember = entry.outcome.matchedMember;
        entry.outcome = {
          kind: 'CONFLICT',
          matchedMember: null,
          candidateMatches: [idMember, emailMatch],
          reasons: [
            `ID matched ${idMember.id} (${idMember.fullName}), but email ${normalizedEmail} belongs to ${emailMatch.id} (${emailMatch.fullName}).`,
          ],
        };
        continue;
      }

      if (entry.outcome.kind === 'NEW') {
        entry.outcome = {
          kind: 'MATCHED',
          matchedMember: emailMatch,
          candidateMatches: [emailMatch],
          reasons: [`Matched existing member by exact email (${normalizedEmail}).`],
        };
      }
    }
  }
}
