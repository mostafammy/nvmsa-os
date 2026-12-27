import type {
  AssistantChatInput,
  AssistantContextKind,
  AssistantContextSearchResponse,
  AssistantProposalView,
  AssistantStreamEvent,
  AssistantUiArtifact,
} from '@shared/types';
import { createIdempotencyKey, parseApiError } from '../../../core/api/client';

export interface AssistantThreadSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface AssistantStoredMessage {
  id: string;
  threadId: string;
  role: 'user' | 'assistant';
  contentText: string;
  artifactsJson: string | null;
  createdAt: string;
}

export async function fetchAssistantThreads(): Promise<{ threads: AssistantThreadSummary[] }> {
  const res = await fetch('/api/v1/assistant/threads', {
    method: 'GET',
    credentials: 'include',
  });
  if (!res.ok) throw await parseApiError(res, 'Could not load recent chats');
  return (await res.json()) as { threads: AssistantThreadSummary[] };
}

export async function fetchThreadMessages(threadId: string): Promise<{
  thread: AssistantThreadSummary;
  messages: AssistantStoredMessage[];
}> {
  const res = await fetch(`/api/v1/assistant/threads/${encodeURIComponent(threadId)}/messages`, {
    method: 'GET',
    credentials: 'include',
  });
  if (!res.ok) throw await parseApiError(res, 'Could not load conversation');
  return (await res.json()) as {
    thread: AssistantThreadSummary;
    messages: AssistantStoredMessage[];
  };
}

export async function deleteAssistantThread(threadId: string): Promise<{ deleted: boolean }> {
  const res = await fetch(`/api/v1/assistant/threads/${encodeURIComponent(threadId)}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  if (!res.ok) throw await parseApiError(res, 'Could not delete conversation');
  return (await res.json()) as { deleted: boolean };
}

export function parseStoredArtifacts(raw: string | null): AssistantUiArtifact[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as AssistantUiArtifact[]) : [];
  } catch {
    return [];
  }
}

export async function confirmAssistantProposal(
  proposalId: string,
): Promise<{ proposal: AssistantProposalView }> {
  const res = await fetch(`/api/v1/assistant/proposals/${encodeURIComponent(proposalId)}/confirm`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'content-type': 'application/json',
      'Idempotency-Key': createIdempotencyKey(),
    },
    body: JSON.stringify({}),
  });
  if (!res.ok) throw await parseApiError(res, 'Could not confirm proposal');
  return (await res.json()) as { proposal: AssistantProposalView };
}

export async function cancelAssistantProposal(
  proposalId: string,
): Promise<{ proposal: AssistantProposalView }> {
  const res = await fetch(`/api/v1/assistant/proposals/${encodeURIComponent(proposalId)}/cancel`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
  });
  if (!res.ok) throw await parseApiError(res, 'Could not cancel proposal');
  return (await res.json()) as { proposal: AssistantProposalView };
}

export async function appendAssistantProposalMembers(
  proposalId: string,
  addMemberIds: readonly string[],
): Promise<{ proposal: AssistantProposalView }> {
  const res = await fetch(`/api/v1/assistant/proposals/${encodeURIComponent(proposalId)}/members`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ addMemberIds }),
  });
  if (!res.ok) throw await parseApiError(res, 'Could not add selected members to review card');
  return (await res.json()) as { proposal: AssistantProposalView };
}

export async function searchAssistantContext(params: {
  q: string;
  kinds?: readonly AssistantContextKind[];
  limit?: number;
  offset?: number;
  signal?: AbortSignal;
}): Promise<AssistantContextSearchResponse> {
  const search = new URLSearchParams();
  search.set('q', params.q);
  if (params.kinds && params.kinds.length > 0) {
    search.set('kinds', params.kinds.join(','));
  }
  if (params.limit !== undefined) {
    search.set('limit', String(params.limit));
  }
  if (params.offset !== undefined && params.offset > 0) {
    search.set('offset', String(params.offset));
  }

  const res = await fetch(`/api/v1/assistant/context/search?${search.toString()}`, {
    method: 'GET',
    credentials: 'include',
    signal: params.signal,
  });
  if (!res.ok) throw await parseApiError(res, 'Could not search context items');
  return (await res.json()) as AssistantContextSearchResponse;
}

export async function streamNourChat(
  input: AssistantChatInput,
  signal: AbortSignal,
  onEvent: (event: AssistantStreamEvent) => void,
): Promise<void> {
  const res = await fetch('/api/v1/assistant/chat', {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
    signal,
  });

  if (!res.ok || !res.body) {
    throw await parseApiError(res, 'Nour is temporarily unavailable');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() ?? '';

    for (const part of parts) {
      const line = part.trim();
      if (!line.startsWith('data:')) continue;
      const jsonText = line.slice(5).trim();
      if (!jsonText) continue;
      try {
        onEvent(JSON.parse(jsonText) as AssistantStreamEvent);
      } catch {
        // Ignore malformed SSE fragment
      }
    }
  }
}
