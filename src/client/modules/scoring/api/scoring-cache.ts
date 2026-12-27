import type { QueryClient } from '@tanstack/react-query';
import { scoringKeys } from './scoring.queries';

/**
 * Invalidates all scoring queries affected by mutating a member's ledger or registry profile.
 */
export async function invalidateMemberScoringQueries(
  queryClient: QueryClient,
  userId: string,
  memberId: string,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: scoringKeys.memberScorecard(userId, memberId) }),
    queryClient.invalidateQueries({ queryKey: scoringKeys.publicProfile(userId, memberId) }),
    queryClient.invalidateQueries({ queryKey: ['scoring', userId, 'me'] }),
    queryClient.invalidateQueries({ queryKey: ['scoring', userId, 'leaderboard'] }),
    queryClient.invalidateQueries({ queryKey: scoringKeys.registry(userId) }),
    queryClient.invalidateQueries({ queryKey: ['scoring', userId, 'audit'] }),
    queryClient.invalidateQueries({ queryKey: ['scoring', userId, 'queue'] }),
  ]);
}
