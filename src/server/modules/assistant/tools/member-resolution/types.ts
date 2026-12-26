import type { ScoringMemberView } from '@shared/types';

export type ResolutionStatus = 'matched' | 'ambiguous' | 'not_found';
export type MatchConfidence = 'high' | 'medium' | 'low';
export type MatchSource =
  | 'exact_id'
  | 'deterministic'
  | 'alias'
  | 'fuzzy'
  | 'ai_fallback'
  | 'ai_suggested'
  | 'none';

export interface MemberResolutionQuery {
  readonly query: string;
  readonly orgUnitId?: string;
}

export interface ScoredCandidate {
  readonly member: ScoringMemberView;
  readonly score: number;
  readonly minTokenSimilarity: number;
  readonly matchedAllTokens: boolean;
  readonly matchedFirstToken: boolean;
  readonly orgUnitMatched: boolean;
  readonly matchedViaAlias: boolean;
  readonly tokenSimilarities: readonly number[];
}

export interface MemberResolutionItem {
  readonly query: string;
  readonly orgUnitId: string | null;
  readonly status: ResolutionStatus;
  readonly confidence: MatchConfidence;
  readonly matchSource: MatchSource;
  readonly matches: ScoringMemberView[];
  readonly rationale?: string;
}
