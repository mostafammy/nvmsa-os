import { normalizeArabic, transliterateArabicToLatin } from '@shared/domain/scoring';
import type { ScoringMemberView } from '@shared/types';
import {
  defaultDeterministicMatcher,
  normalizeOrgUnitAlias,
  ORG_UNIT_ALIASES,
} from './member-resolution/deterministic-matcher';
import type { ResolutionStatus } from './member-resolution/types';

export { normalizeArabic, normalizeOrgUnitAlias, ORG_UNIT_ALIASES, transliterateArabicToLatin };

export interface MemberMatchResult {
  status: ResolutionStatus;
  matches: ScoringMemberView[];
}

/**
 * Backwards-compatible facade delegating to Layer 1+2 DeterministicMemberMatcher.
 */
export function matchMembersInDirectory(
  members: readonly ScoringMemberView[],
  query: string,
  orgUnitId?: string,
  limit = 8,
): MemberMatchResult {
  const result = defaultDeterministicMatcher.resolve(members, { query, orgUnitId }, limit);
  return {
    status: result.status,
    matches: result.matches,
  };
}
