import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { generateObject } from 'ai';
import {
  AI_DUPLICATE_SYSTEM_PROMPT,
  AiDuplicateResponseSchema,
  buildAiDuplicateUserPrompt,
  type AiDuplicateCheckItem,
  type AiDuplicateDecision,
  type IAiDuplicateAdjudicator,
} from '../ai-duplicate-adjudicator.port';

export const DEFAULT_GEMINI_DUPLICATE_MODEL_ID = 'gemini-3.5-flash-lite';

export interface GeminiDuplicateAdjudicatorConfig {
  readonly apiKey: string;
  readonly modelId?: string;
  readonly aiGatewayBaseUrl?: string;
}

/**
 * Layer 2 duplicate-award adjudicator reusing @ai-sdk/google + Cloudflare AI Gateway.
 */
export class GeminiDuplicateAdjudicator implements IAiDuplicateAdjudicator {
  readonly providerName = 'gemini-flash-lite';

  constructor(private readonly config: GeminiDuplicateAdjudicatorConfig) {}

  async adjudicateBatch(
    items: readonly AiDuplicateCheckItem[],
    signal: AbortSignal,
  ): Promise<readonly AiDuplicateDecision[]> {
    if (items.length === 0) return [];

    const provider = createGoogleGenerativeAI({
      apiKey: this.config.apiKey,
      ...(this.config.aiGatewayBaseUrl ? { baseURL: this.config.aiGatewayBaseUrl } : {}),
    });

    const { object } = await generateObject({
      model: provider(this.config.modelId?.trim() || DEFAULT_GEMINI_DUPLICATE_MODEL_ID),
      schema: AiDuplicateResponseSchema,
      system: AI_DUPLICATE_SYSTEM_PROMPT,
      prompt: buildAiDuplicateUserPrompt(items),
      temperature: 0,
      abortSignal: signal,
      providerOptions: {
        google: {
          thinkingConfig: { thinkingBudget: 0 },
        },
      },
    });

    return object.decisions;
  }
}
