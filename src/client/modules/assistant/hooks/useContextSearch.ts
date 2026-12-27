import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import type { AssistantContextKind, AssistantContextSearchHit } from '@shared/types';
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

  const infiniteQuery = useInfiniteQuery({
    queryKey: [
      'assistant',
      'context-search',
      userId,
      normalizedQuery,
      kindsKey,
      limit,
    ],
    initialPageParam: 0,
    enabled: enabled && Boolean(userId),
    placeholderData: keepPreviousData,
    staleTime: SEARCH_STALE_TIME_MS,
    queryFn: ({ pageParam, signal }) =>
      searchAssistantContext({
        q: normalizedQuery,
        kinds,
        limit,
        offset: pageParam,
        signal,
      }),
    getNextPageParam: (lastPage, allPages) => {
      if (!lastPage.hasMore) return undefined;
      return allPages.reduce((sum, page) => sum + page.items.length, 0);
    },
  });

  const data = useMemo(() => {
    const pages = infiniteQuery.data?.pages;
    if (!pages || pages.length === 0) return undefined;
    const seen = new Set<string>();
    const items: AssistantContextSearchHit[] = [];
    for (const page of pages) {
      for (const hit of page.items) {
        const key = `${hit.item.kind}:${hit.item.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        items.push(hit);
      }
    }
    const latest = pages[pages.length - 1];
    return {
      query: latest?.query ?? normalizedQuery,
      items,
      countsByKind: latest?.countsByKind ?? { member: 0, rule: 0, unit: 0 },
      hasMore: Boolean(latest?.hasMore),
    };
  }, [infiniteQuery.data?.pages, normalizedQuery]);

  return {
    ...infiniteQuery,
    data,
  };
}
