import {
  AI_MEMBER_RESOLVER_SYSTEM_PROMPT,
  AiMemberResolutionResponseSchema,
  buildAiMemberResolverUserPrompt,
  type AiMemberResolutionDecision,
  type AiUnresolvedQueryRequest,
  type IAiMemberResolver,
} from '../ai-fallback.port';

export const DEFAULT_GROQ_MODEL_ID = 'meta-llama/llama-4-scout-17b-16e-instruct';
const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';

export interface GroqMemberResolverConfig {
  readonly apiKey: string;
  readonly modelId?: string;
  readonly fetchFn?: typeof fetch;
}

interface GroqChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
}

/**
 * Zero-dependency Layer 3 adapter for Groq Cloud's OpenAI-compatible endpoint.
 * Defaults to Llama-4-Scout (stronger Arabic/Franco accuracy than Llama-3.1-8B).
 */
export class GroqMemberResolver implements IAiMemberResolver {
  readonly providerName = 'groq';

  constructor(private readonly config: GroqMemberResolverConfig) {}

  async resolveUnresolved(
    requests: readonly AiUnresolvedQueryRequest[],
    signal: AbortSignal,
  ): Promise<readonly AiMemberResolutionDecision[]> {
    if (requests.length === 0) return [];

    const doFetch = this.config.fetchFn ?? fetch;
    const response = await doFetch(GROQ_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: this.config.modelId?.trim() || DEFAULT_GROQ_MODEL_ID,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: AI_MEMBER_RESOLVER_SYSTEM_PROMPT },
          { role: 'user', content: buildAiMemberResolverUserPrompt(requests) },
        ],
      }),
      signal,
    });

    if (!response.ok) {
      throw new Error(`Groq resolver failed with HTTP ${response.status}`);
    }

    const payload = (await response.json()) as GroqChatCompletionResponse;
    const content = payload.choices?.[0]?.message?.content;
    if (!content) return [];

    const parsedJson: unknown = JSON.parse(content);
    const validated = AiMemberResolutionResponseSchema.safeParse(parsedJson);
    if (!validated.success) {
      return [];
    }
    return validated.data.decisions;
  }
}
