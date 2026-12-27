import type {
  AssistantChatInput,
  AssistantStreamEvent,
  AssistantUiArtifact,
  SeatSessionUser,
} from '@shared/types';
import { ForbiddenError, UnauthorizedError } from '../../../core/errors/domain-errors';
import { canUseAssistant } from '../assistant.policy';
import { assembleNourSystemPrompt, type TurnContextInput } from '../context';
import type { ILlmRunner } from '../ports/llm-runner.port';
import type { IAssistantProposalRepository } from '../repositories/assistant-proposal.repository';
import { bindAuthorizedTools, type AssistantToolDefinition } from '../tools/tool-registry';

const MAX_STEPS = 8;
const MAX_OUTPUT_TOKENS = 2048;
const DEFAULT_TEMPERATURE = 0.2;
const REQUEST_TIMEOUT_MS = 35_000;
const THREAD_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 20;

const rateBuckets = new Map<string, number[]>();

function checkUserRateLimit(userId: string, nowMs: number): boolean {
  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
  const recent = (rateBuckets.get(userId) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    rateBuckets.set(userId, recent);
    return false;
  }
  recent.push(nowMs);
  rateBuckets.set(userId, recent);
  return true;
}

export function buildNourSystemPrompt(
  actor: SeatSessionUser,
  turnContext?: TurnContextInput,
): string {
  return assembleNourSystemPrompt({ actor, ...turnContext });
}

export class NourOrchestratorService {
  constructor(
    private readonly llmRunner: ILlmRunner,
    private readonly toolDefinitions: readonly AssistantToolDefinition<never>[],
    private readonly proposalRepo: IAssistantProposalRepository,
    private readonly clock: () => Date = () => new Date(),
    private readonly getActivePeriod?: () => Promise<string>,
  ) {}

  async runChatTurn(
    input: AssistantChatInput,
    actor: SeatSessionUser | null,
    requestId: string,
    emit: (event: AssistantStreamEvent) => void,
    externalSignal?: AbortSignal,
  ): Promise<void> {
    if (!canUseAssistant(actor) || !actor) {
      throw new UnauthorizedError('Sign in to chat with Nour');
    }

    const now = this.clock();
    if (!checkUserRateLimit(actor.id, now.getTime())) {
      emit({
        type: 'error',
        code: 'RATE_LIMITED',
        message: 'Too many requests. Please wait a few minutes and try again.',
      });
      return;
    }

    const threadId = input.threadId ?? crypto.randomUUID();
    const existingThread = input.threadId
      ? await this.proposalRepo.findThreadById(input.threadId)
      : null;
    if (existingThread && existingThread.userId !== actor.id) {
      throw new ForbiddenError('You do not have access to this conversation thread');
    }
    const verifiedHistory = existingThread
      ? (await this.proposalRepo.listRecentMessagesForThread(threadId, 12)).map((r) => ({
          role: r.role,
          content: r.contentText,
        }))
      : [];

    const nowIso = now.toISOString();
    const expiresAt = new Date(now.getTime() + THREAD_RETENTION_MS).toISOString();
    emit({ type: 'thread', threadId });

    await this.proposalRepo.upsertThread({
      id: threadId,
      userId: actor.id,
      title: input.message.slice(0, 60),
      createdAt: nowIso,
      updatedAt: nowIso,
      expiresAt,
    });

    const collectedArtifacts: AssistantUiArtifact[] = [];
    const boundTools = bindAuthorizedTools(this.toolDefinitions, {
      actor,
      requestId,
      dedupeCache: new Map(),
      onStatus: (message) => emit({ type: 'status', message }),
      onArtifact: (artifact) => {
        if (artifact.type === 'tool_call') {
          const existingIdx = collectedArtifacts.findIndex(
            (a) => a.type === 'tool_call' && a.toolCall.id === artifact.toolCall.id,
          );
          if (existingIdx >= 0) {
            collectedArtifacts[existingIdx] = artifact;
          } else {
            collectedArtifacts.push(artifact);
          }
        } else if (artifact.type === 'disambiguation') {
          const existingIdx = collectedArtifacts.findIndex(
            (a) => a.type === 'disambiguation',
          );
          if (existingIdx >= 0) {
            collectedArtifacts[existingIdx] = artifact;
          } else {
            collectedArtifacts.push(artifact);
          }
        } else if (artifact.type === 'citation') {
          const alreadyExists = collectedArtifacts.some(
            (a) =>
              a.type === 'citation' &&
              a.citation.kind === artifact.citation.kind &&
              a.citation.id === artifact.citation.id,
          );
          if (alreadyExists) return;
          collectedArtifacts.push(artifact);
        } else {
          collectedArtifacts.push(artifact);
        }
        emit({ type: 'artifact', artifact });
      },
    });

    const timeoutController = new AbortController();
    const timeoutId = setTimeout(() => timeoutController.abort(), REQUEST_TIMEOUT_MS);
    const signal = externalSignal
      ? AbortSignal.any([externalSignal, timeoutController.signal])
      : timeoutController.signal;

    try {
      const turnStartedAt = Date.now();
      const activePeriod = this.getActivePeriod
        ? await this.getActivePeriod().catch(() => undefined)
        : undefined;
      const result = await this.llmRunner.runBoundedTurn({
        systemPrompt: buildNourSystemPrompt(actor, {
          now,
          activePeriod,
          uiContext: input.uiContext,
        }),
        messages: [
          ...verifiedHistory,
          { role: 'user', content: input.message },
        ],
        tools: boundTools,
        maxSteps: MAX_STEPS,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        temperature: DEFAULT_TEMPERATURE,
        signal,
        emit,
      });

      const turnDurationMs = Math.max(0, Date.now() - turnStartedAt);
      const metaArtifact: AssistantUiArtifact = {
        type: 'meta',
        meta: { durationMs: turnDurationMs },
      };
      collectedArtifacts.push(metaArtifact);
      emit({ type: 'artifact', artifact: metaArtifact });

      let finalText = result.text;
      if (finalText.trim().length === 0) {
        finalText =
          'I checked the requested records, but could not complete the summary. Please try again or review the attached proposal.';
        emit({ type: 'text_delta', delta: finalText });
      }

      await this.proposalRepo.appendMessages([
        {
          id: crypto.randomUUID(),
          threadId,
          role: 'user',
          contentText: input.message,
          artifactsJson: null,
          createdAt: nowIso,
        },
        {
          id: crypto.randomUUID(),
          threadId,
          role: 'assistant',
          contentText: finalText,
          artifactsJson: collectedArtifacts.length > 0 ? JSON.stringify(collectedArtifacts) : null,
          createdAt: this.clock().toISOString(),
        },
      ]);

      emit({ type: 'done', threadId });
    } catch (error) {
      const message =
        timeoutController.signal.aborted
          ? 'Nour timed out. Please try again or use the manual Scoring tabs.'
          : 'Nour is temporarily unavailable. Manual scoring controls remain fully usable.';
      console.error(
        JSON.stringify({
          event: 'nour_turn_error',
          requestId,
          message: error instanceof Error ? error.message : 'Unknown assistant error',
        }),
      );
      emit({ type: 'error', code: 'PROVIDER_UNAVAILABLE', message });
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
