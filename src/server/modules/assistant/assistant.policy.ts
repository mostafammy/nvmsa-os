import { isScoreAuthoritySeat } from '@shared/constants';
import type { SeatSessionUser } from '@shared/types';
import type { AssistantProposalRow } from './assistant.table';

export const READ_TOOLS = [
  'search_members',
  'get_scorecard',
  'list_scoring_rules',
  'search_score_audit',
  'get_score_entry',
  'get_leaderboard',
  'get_pending_queue',
  'verify_member_score_integrity',
] as const;

export const ALL_ASSISTANT_TOOLS = [
  ...READ_TOOLS,
  'prepare_score_change',
  'prepare_member_ingestion',
] as const;
export type AssistantToolName = (typeof ALL_ASSISTANT_TOOLS)[number];

export function canUseAssistant(user: SeatSessionUser | null): boolean {
  return user !== null;
}

export function canPrepareScoreChange(user: SeatSessionUser | null): boolean {
  if (!user) return false;
  return (
    isScoreAuthoritySeat(user) &&
    Boolean(user.capabilities.canApproveScores || user.capabilities.canLogPrivateScores)
  );
}

export function canPrepareMemberIngestion(user: SeatSessionUser | null): boolean {
  return Boolean(user?.capabilities.canManageScoringRegistry);
}

export function canVerifyScoreIntegrity(user: SeatSessionUser | null): boolean {
  if (!user) return false;
  return (
    isScoreAuthoritySeat(user) &&
    Boolean(user.capabilities.canApproveScores || user.capabilities.canLogPrivateScores)
  );
}

export function canSearchMembersTool(user: SeatSessionUser | null): boolean {
  if (!user) return false;
  return (
    user.capabilities.canSubmitScoringBatch ||
    canPrepareScoreChange(user) ||
    user.capabilities.canManageScoringRegistry
  );
}

export function canUseTool(user: SeatSessionUser | null, toolName: AssistantToolName): boolean {
  if (!user) return false;
  switch (toolName) {
    case 'search_members':
      return canSearchMembersTool(user);
    case 'prepare_score_change':
      return canPrepareScoreChange(user);
    case 'prepare_member_ingestion':
      return canPrepareMemberIngestion(user);
    case 'verify_member_score_integrity':
    case 'get_pending_queue':
      return canVerifyScoreIntegrity(user);
    case 'get_scorecard':
    case 'list_scoring_rules':
    case 'search_score_audit':
    case 'get_score_entry':
    case 'get_leaderboard':
      return true;
  }
}

export function canConfirmProposal(
  user: SeatSessionUser | null,
  proposal: Pick<AssistantProposalRow, 'actorId' | 'operation'>,
): boolean {
  if (!user || proposal.actorId !== user.id) return false;
  if (proposal.operation === 'INGEST_MEMBERS') {
    return canPrepareMemberIngestion(user);
  }
  if (!isScoreAuthoritySeat(user)) return false;
  if (proposal.operation === 'DIRECT_ENTRY') {
    return user.capabilities.canLogPrivateScores;
  }
  return user.capabilities.canApproveScores;
}
