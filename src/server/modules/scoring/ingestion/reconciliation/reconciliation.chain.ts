import { MemberResolutionPipeline } from '@server/modules/assistant/tools/member-resolution/member-resolution.pipeline';
import type { ExtractedCandidate } from '../extractors/input-extractor.port';
import type { ScoringMemberRow } from '../../scoring.table';
import { BilingualDirectoryMatchRule } from './bilingual-directory.rule';
import { ExactEmailMatchRule } from './exact-email.rule';
import { ExactIdMatchRule } from './exact-id.rule';
import { IntraBatchDuplicateRule } from './intra-batch-duplicate.rule';
import {
  createDefaultOutcome,
  createReconciliationContext,
  type IReconciliationRule,
  type ReconciliationOutcome,
} from './reconciliation.port';

export interface ReconciliationChainOptions {
  readonly rules?: readonly IReconciliationRule[];
  readonly resolutionPipeline?: MemberResolutionPipeline;
}

/**
 * Chain of Responsibility orchestrating deterministic and bilingual reconciliation:
 *   1. ExactIdMatchRule
 *   2. ExactEmailMatchRule (cross-match ID vs email -> CONFLICT)
 *   3. BilingualDirectoryMatchRule (3-layer MemberResolutionPipeline, no emails to AI)
 *   4. IntraBatchDuplicateRule (dedupes IDs, emails, and normalized full names in-batch)
 */
export class ReconciliationChain {
  private readonly rules: readonly IReconciliationRule[];

  constructor(options: ReconciliationChainOptions = {}) {
    if (options.rules) {
      this.rules = options.rules;
      return;
    }

    const pipeline = options.resolutionPipeline ?? new MemberResolutionPipeline();
    this.rules = [
      new ExactIdMatchRule(),
      new ExactEmailMatchRule(),
      new BilingualDirectoryMatchRule(pipeline),
      new IntraBatchDuplicateRule(),
    ];
  }

  async reconcileBatch(
    candidates: readonly ExtractedCandidate[],
    directory: readonly ScoringMemberRow[],
    signal?: AbortSignal,
  ): Promise<ReconciliationOutcome[]> {
    if (candidates.length === 0) return [];

    const context = createReconciliationContext(directory);
    const entries = candidates.map((candidate, index) => ({
      index,
      candidate,
      outcome: createDefaultOutcome(),
    }));

    for (const rule of this.rules) {
      await rule.apply(entries, context, signal);
    }

    return entries.map((entry) => entry.outcome);
  }
}
