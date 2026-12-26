import { normalizeArabic } from '@shared/domain/scoring';
import type { ScoringMemberView } from '@shared/types';
import type { ExtractedCandidate } from '../extractors/input-extractor.port';
import { projectMember } from '../../scoring.projectors';
import type { ScoringMemberRow } from '../../scoring.table';

export type ReconciliationKind =
  | 'NEW'
  | 'MATCHED'
  | 'AMBIGUOUS'
  | 'CONFLICT'
  | 'BATCH_DUPLICATE';

export interface ReconciliationContext {
  readonly membersById: Map<string, ScoringMemberRow>;
  readonly membersByEmail: Map<string, ScoringMemberRow>;
  readonly allMembers: readonly ScoringMemberView[];
  readonly seenBatchEmails: Map<string, string>;
  readonly seenBatchIds: Map<string, string>;
  readonly seenBatchNames: Map<string, string>;
}

export interface ReconciliationOutcome {
  kind: ReconciliationKind;
  matchedMember: ScoringMemberRow | null;
  candidateMatches: ScoringMemberRow[];
  reasons: string[];
}

export interface ReconciliationEntry {
  readonly index: number;
  readonly candidate: ExtractedCandidate;
  outcome: ReconciliationOutcome;
}

export interface IReconciliationRule {
  readonly name: string;
  apply(
    entries: ReconciliationEntry[],
    context: ReconciliationContext,
    signal?: AbortSignal,
  ): Promise<void>;
}

export function createDefaultOutcome(): ReconciliationOutcome {
  return {
    kind: 'NEW',
    matchedMember: null,
    candidateMatches: [],
    reasons: [],
  };
}

export function normalizeIdentityName(raw: string): string {
  return normalizeArabic(raw.trim().replace(/\s+/g, ' '));
}

export function findMemberById(
  membersById: ReadonlyMap<string, ScoringMemberRow>,
  rawId: string,
): ScoringMemberRow | undefined {
  const trimmed = rawId.trim();
  if (!trimmed) return undefined;

  const direct = membersById.get(trimmed);
  if (direct) return direct;

  const upper = trimmed.toUpperCase();
  const upperHit = membersById.get(upper);
  if (upperHit) return upperHit;

  for (const [key, member] of membersById) {
    if (key.toUpperCase() === upper) return member;
  }
  return undefined;
}

export function createReconciliationContext(
  directory: readonly ScoringMemberRow[],
): ReconciliationContext {
  const membersById = new Map<string, ScoringMemberRow>();
  const membersByEmail = new Map<string, ScoringMemberRow>();

  for (const row of directory) {
    const idKey = row.id.trim();
    if (idKey) membersById.set(idKey, row);

    const emailKey = row.email.trim().toLowerCase();
    if (emailKey) membersByEmail.set(emailKey, row);
  }

  return {
    membersById,
    membersByEmail,
    allMembers: directory.map(projectMember),
    seenBatchEmails: new Map<string, string>(),
    seenBatchIds: new Map<string, string>(),
    seenBatchNames: new Map<string, string>(),
  };
}
