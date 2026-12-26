import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AssistantProposalView,
  AssistantUiArtifact,
  AssistantUiContext,
} from '@shared/types';
import {
  appendAssistantProposalMembers,
  cancelAssistantProposal,
  confirmAssistantProposal,
  fetchThreadMessages,
  parseStoredArtifacts,
  streamNourChat,
} from '../api/assistant.api';

export interface NourChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  artifacts?: AssistantUiArtifact[];
  durationMs?: number;
  isError?: boolean;
}

export function useNourChat(userId: string | null, uiContext?: AssistantUiContext) {
  const [messages, setMessages] = useState<NourChatMessage[]>([]);
  const [threadId, setThreadId] = useState<string | undefined>(undefined);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  // Clear conversation state immediately on sign-out or account switch (RFC 003 §6)
  useEffect(() => {
    abortRef.current?.abort();
    setMessages([]);
    setThreadId(undefined);
    setStatusText(null);
    setIsStreaming(false);
  }, [userId]);

  const stop = useCallback(() => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setStatusText(null);
  }, []);

  const clear = useCallback(() => {
    abortRef.current?.abort();
    setMessages([]);
    setThreadId(undefined);
    setStatusText(null);
    setIsStreaming(false);
  }, []);

  const updateProposalInMessages = useCallback((updated: AssistantProposalView) => {
    setMessages((prev) =>
      prev.map((m) => {
        if (!m.artifacts) return m;
        return {
          ...m,
          artifacts: m.artifacts.map((a) =>
            a.type === 'proposal' && a.proposal.id === updated.id
              ? { type: 'proposal', proposal: updated }
              : a,
          ),
        };
      }),
    );
  }, []);

  const loadThread = useCallback(
    async (targetThreadId: string) => {
      if (!userId) return;
      abortRef.current?.abort();
      setIsStreaming(false);
      setStatusText('Loading conversation…');
      try {
        const { thread, messages: stored } = await fetchThreadMessages(targetThreadId);
        setThreadId(thread.id);
        setMessages(
          stored.map((m) => {
            const parsedArtifacts = parseStoredArtifacts(m.artifactsJson);
            const metaArtifact = parsedArtifacts.find((a) => a.type === 'meta');
            return {
              id: m.id,
              role: m.role,
              content: m.contentText,
              artifacts: parsedArtifacts,
              durationMs: metaArtifact?.meta.durationMs,
            };
          }),
        );
      } finally {
        setStatusText(null);
      }
    },
    [userId],
  );

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || isStreaming || !userId) return;

      const userMsg: NourChatMessage = {
        id: crypto.randomUUID(),
        role: 'user',
        content: text,
      };
      const assistantId = crypto.randomUUID();
      const assistantMsg: NourChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        artifacts: [],
      };

      const historySnapshot = messages
        .filter((m) => !m.isError && m.content.trim().length > 0)
        .slice(-10)
        .map((m) => ({ role: m.role, content: m.content }));

      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      setIsStreaming(true);
      setStatusText('Thinking…');

      const controller = new AbortController();
      abortRef.current = controller;
      const sendStartedAt = Date.now();
      let receivedServerDuration = false;

      try {
        await streamNourChat(
          { threadId, message: text, history: historySnapshot, uiContext },
          controller.signal,
          (event) => {
            if (event.type === 'thread') {
              setThreadId(event.threadId);
            } else if (event.type === 'status') {
              setStatusText(event.message);
            } else if (event.type === 'text_delta') {
              setStatusText(null);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, content: m.content + event.delta } : m,
                ),
              );
            } else if (event.type === 'artifact') {
              if (event.artifact.type === 'meta') {
                receivedServerDuration = true;
                const serverDurationMs = event.artifact.meta.durationMs;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId ? { ...m, durationMs: serverDurationMs } : m,
                  ),
                );
                return;
              }
              setMessages((prev) =>
                prev.map((m) => {
                  if (m.id !== assistantId) return m;
                  const existing = m.artifacts ?? [];
                  if (event.artifact.type === 'tool_call') {
                    const tcId = event.artifact.toolCall.id;
                    const idx = existing.findIndex(
                      (a) => a.type === 'tool_call' && a.toolCall.id === tcId,
                    );
                    if (idx >= 0) {
                      const nextArtifacts = [...existing];
                      nextArtifacts[idx] = event.artifact;
                      return { ...m, artifacts: nextArtifacts };
                    }
                  } else if (event.artifact.type === 'disambiguation') {
                    const idx = existing.findIndex((a) => a.type === 'disambiguation');
                    if (idx >= 0) {
                      const nextArtifacts = [...existing];
                      nextArtifacts[idx] = event.artifact;
                      return { ...m, artifacts: nextArtifacts };
                    }
                  }
                  return { ...m, artifacts: [...existing, event.artifact] };
                }),
              );
            } else if (event.type === 'error') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, content: event.message, isError: true } : m,
                ),
              );
            }
          },
        );
      } catch (error) {
        if (!controller.signal.aborted) {
          const message =
            error instanceof Error
              ? error.message
              : 'Nour is temporarily unavailable. Manual controls remain usable.';
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, content: message, isError: true } : m,
            ),
          );
        }
      } finally {
        if (!receivedServerDuration && !controller.signal.aborted) {
          const fallbackDurationMs = Math.max(0, Date.now() - sendStartedAt);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId && m.durationMs === undefined
                ? { ...m, durationMs: fallbackDurationMs }
                : m,
            ),
          );
        }
        setIsStreaming(false);
        setStatusText(null);
      }
    },
    [isStreaming, messages, threadId, uiContext, userId],
  );

  const confirmProposal = useCallback(
    async (proposalId: string) => {
      const { proposal } = await confirmAssistantProposal(proposalId);
      updateProposalInMessages(proposal);
      return proposal;
    },
    [updateProposalInMessages],
  );

  const cancelProposal = useCallback(
    async (proposalId: string) => {
      const { proposal } = await cancelAssistantProposal(proposalId);
      updateProposalInMessages(proposal);
      return proposal;
    },
    [updateProposalInMessages],
  );

  const appendProposalMembers = useCallback(
    async (proposalId: string, addMemberIds: readonly string[]) => {
      const { proposal } = await appendAssistantProposalMembers(proposalId, addMemberIds);
      updateProposalInMessages(proposal);
      return proposal;
    },
    [updateProposalInMessages],
  );

  return {
    activeThreadId: threadId,
    messages,
    statusText,
    isStreaming,
    sendMessage,
    loadThread,
    stop,
    clear,
    confirmProposal,
    cancelProposal,
    appendProposalMembers,
  };
}
