import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { AssistantContextKind } from '@shared/types';
import { useSession } from '../../../core/auth/useSession';
import { searchAssistantContext } from '../api/assistant.api';

const SEARCH_DEBOUNCE_MS = 180;
const SEARCH_STALE_TIME_MS = 30_000;

export interface UseContextSearchParams {
  enabled: boolean;
  query: string;
  kinds?: readonly AssistantContextKind[];
  limit?: number;
}

export function useContextSearch({
  enabled,
  query,
  kinds,
  limit = 12,
}: UseContextSearchParams) {
  const { user } = useSession();
  const userId = user?.id ?? null;
  const [debouncedQuery, setDebouncedQuery] = useState(query);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  const normalizedQuery = debouncedQuery.trim();
  const kindsKey =
    kinds && kinds.length > 0 ? [...kinds].sort().join(',') : 'all';

  return useQuery({
    queryKey: [
      'assistant',
      'context-search',
      userId,
      normalizedQuery,
      kindsKey,
      limit,
    ],
    enabled: enabled && Boolean(userId),
    placeholderData: keepPreviousData,
    staleTime: SEARCH_STALE_TIME_MS,
    queryFn: ({ signal }) =>
      searchAssistantContext({
        q: normalizedQuery,
        kinds,
        limit,
        signal,
      }),
  });
}
