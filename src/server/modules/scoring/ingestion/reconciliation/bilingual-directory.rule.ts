import { MemberResolutionPipeline } from '@server/modules/assistant/tools/member-resolution/member-resolution.pipeline';
import type {
  MemberResolutionItem,
  MemberResolutionQuery,
} from '@server/modules/assistant/tools/member-resolution/types';
import type { ScoringMemberRow } from '../../scoring.table';
import type {
  IReconciliationRule,
  ReconciliationContext,
  ReconciliationEntry,
} from './reconciliation.port';

const MAX_DIRECTORY_CANDIDATES = 8;

function formatMatchedReason(result: MemberResolutionItem): string {
  const sourceLabel = result.matchSource.replace(/_/g, ' ');
  return result.rationale
    ? `Matched by bilingual directory (${sourceLabel}): ${result.rationale}`
    : `Matched by bilingual directory (${sourceLabel}).`;
}

function formatAmbiguousReason(
  result: MemberResolutionItem,
  rows: readonly ScoringMemberRow[],
): string {
  const summary = rows.map((row) => `${row.id} (${row.fullName})`).join(', ');
  return result.rationale
    ? `Ambiguous bilingual match (${summary}): ${result.rationale}`
    : `Ambiguous bilingual match across ${rows.length} candidate(s): ${summary}.`;
}

function resolveCandidateRows(
  result: MemberResolutionItem,
  membersById: ReadonlyMap<string, ScoringMemberRow>,
): ScoringMemberRow[] {
  const rows: ScoringMemberRow[] = [];
  for (const view of result.matches) {
    const row = membersById.get(view.id);
    if (row) rows.push(row);
  }
  return rows;
}

/**
 * Wraps the 3-layer MemberResolutionPipeline for rows not already matched by ID/email.
 * Only fullName and orgUnitId are queried — email addresses are never passed to Layer 3.
 */
export class BilingualDirectoryMatchRule implements IReconciliationRule {
  readonly name = 'bilingual-directory';

  constructor(
    private readonly pipeline: MemberResolutionPipeline = new MemberResolutionPipeline(),
  ) {}

  async apply(
    entries: ReconciliationEntry[],
    context: ReconciliationContext,
    signal?: AbortSignal,
  ): Promise<void> {
    const unresolved: ReconciliationEntry[] = [];
    const queries: MemberResolutionQuery[] = [];

    for (const entry of entries) {
      if (entry.outcome.kind !== 'NEW') continue;

      const fullName = entry.candidate.fullName?.trim();
      if (!fullName) continue;

      unresolved.push(entry);
      queries.push({
        query: fullName,
        orgUnitId: entry.candidate.orgUnitId,
      });
    }

    if (queries.length === 0) return;

    const results = await this.pipeline.resolveBatch(
      context.allMembers,
      queries,
      MAX_DIRECTORY_CANDIDATES,
      signal,
    );

    for (let i = 0; i < unresolved.length; i += 1) {
      const entry = unresolved[i]!;
      const result = results[i];
      if (!result || result.status === 'not_found') continue;

      const candidateRows = resolveCandidateRows(result, context.membersById);
      if (candidateRows.length === 0) continue;

      if (result.status === 'matched' && result.confidence === 'high') {
        const primary = candidateRows[0]!;
        entry.outcome = {
          kind: 'MATCHED',
          matchedMember: primary,
          candidateMatches: [primary],
          reasons: [formatMatchedReason(result)],
        };
        continue;
      }

      entry.outcome = {
        kind: 'AMBIGUOUS',
        matchedMember: null,
        candidateMatches: candidateRows,
        reasons: [formatAmbiguousReason(result, candidateRows)],
      };
    }
  }
}
