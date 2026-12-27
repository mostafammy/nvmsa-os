import type { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { invalidateMemberScoringQueries } from './scoring-cache';
import { scoringKeys } from './scoring.queries';

describe('invalidateMemberScoringQueries', () => {
  it('invalidates all 7 member scoring query keys and awaits every call', async () => {
    const pendingResolvers: Array<() => void> = [];
    const invalidateQueries = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          pendingResolvers.push(resolve);
        }),
    );
    const qc = { invalidateQueries } as unknown as QueryClient;

    let settled = false;
    const promise = invalidateMemberScoringQueries(qc, 'u1', 'M1').then(() => {
      settled = true;
    });

    expect(invalidateQueries).toHaveBeenCalledTimes(7);
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: scoringKeys.memberScorecard('u1', 'M1'),
    });
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: scoringKeys.publicProfile('u1', 'M1'),
    });
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['scoring', 'u1', 'me'],
    });
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['scoring', 'u1', 'leaderboard'],
    });
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: scoringKeys.registry('u1'),
    });
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['scoring', 'u1', 'audit'],
    });
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['scoring', 'u1', 'queue'],
    });

    // Ensure promise has not resolved before all invalidateQueries promises settle
    await Promise.resolve();
    expect(settled).toBe(false);

    for (const resolve of pendingResolvers) {
      resolve();
    }
    await promise;
    expect(settled).toBe(true);
  });
});
