import { DEFAULT_SCORING_PERIOD } from '@shared/constants';
import type { SeatSessionUser } from '@shared/types';
import { AGENT_IDENTITY_PROMPT } from './agent-identity';
import { buildNvmsaOrganizationIdentityPrompt } from './nvmsa-identity';
import { buildTurnContextSection, type AssistantUiContextHint } from './turn-context';
import { buildUserContextPrompt } from './user-context';

/**
 * Builds the byte-identical static prefix across all users within a term (Layers 1–2).
 * Placed first to maximize provider KV/prefix cache hit rates.
 */
export function buildNourStaticSystemPrefix(
  activePeriod: string = DEFAULT_SCORING_PERIOD,
): string {
  return [
    AGENT_IDENTITY_PROMPT,
    buildNvmsaOrganizationIdentityPrompt(activePeriod),
  ].join('\n\n');
}

export const NOUR_STATIC_SYSTEM_PREFIX = buildNourStaticSystemPrefix(DEFAULT_SCORING_PERIOD);

export interface AssembleNourPromptInput {
  readonly actor: SeatSessionUser;
  readonly now?: Date;
  readonly activePeriod?: string;
  readonly uiContext?: AssistantUiContextHint;
}

/**
 * Assembles Nour's system prompt strictly ordered from most static to most dynamic:
 * 1. <agent_identity>         (static prefix across all users)
 * 2. <organization_identity>  (static per term, memoized)
 * 3. <user_context>           (dynamic per session, server-verified)
 * 4. <turn_context>           (dynamic per turn)
 */
export function assembleNourSystemPrompt(input: AssembleNourPromptInput): string {
  const activePeriod = input.activePeriod ?? DEFAULT_SCORING_PERIOD;
  return [
    buildNourStaticSystemPrefix(activePeriod),
    buildUserContextPrompt(input.actor, input.now),
    buildTurnContextSection({
      now: input.now,
      activePeriod,
      uiContext: input.uiContext,
    }),
  ].join('\n\n');
}
