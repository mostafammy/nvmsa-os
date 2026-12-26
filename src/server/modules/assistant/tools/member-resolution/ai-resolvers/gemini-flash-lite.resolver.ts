import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { generateObject } from 'ai';
import {
  AI_MEMBER_RESOLVER_SYSTEM_PROMPT,
  AiMemberResolutionResponseSchema,
  buildAiMemberResolverUserPrompt,
  type AiMemberResolutionDecision,
  type AiUnresolvedQueryRequest,
  type IAiMemberResolver,
} from '../ai-fallback.port';

export const DEFAULT_GEMINI_FAST_MODEL_ID = 'gemini-3.5-flash-lite';

export interface GeminiFlashLiteResolverConfig {
  readonly apiKey: string;
  readonly modelId?: string;
  readonly aiGatewayBaseUrl?: string;
}

/**
 * Layer 3 adapter reusing the existing @ai-sdk/google + Cloudflare AI Gateway stack
 * with thinkingBudget: 0 for low-latency structured Arabic/English member matching.
 */
export class GeminiFlashLiteMemberResolver implements IAiMemberResolver {
  readonly providerName = 'gemini-flash-lite';

  constructor(private readonly config: GeminiFlashLiteResolverConfig) {}

  async resolveUnresolved(
    requests: readonly AiUnresolvedQueryRequest[],
    signal: AbortSignal,
  ): Promise<readonly AiMemberResolutionDecision[]> {
    if (requests.length === 0) return [];

    const provider = createGoogleGenerativeAI({
      apiKey: this.config.apiKey,
      ...(this.config.aiGatewayBaseUrl ? { baseURL: this.config.aiGatewayBaseUrl } : {}),
    });

    const { object } = await generateObject({
      model: provider(this.config.modelId?.trim() || DEFAULT_GEMINI_FAST_MODEL_ID),
      schema: AiMemberResolutionResponseSchema,
      system: AI_MEMBER_RESOLVER_SYSTEM_PROMPT,
      prompt: buildAiMemberResolverUserPrompt(requests),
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
