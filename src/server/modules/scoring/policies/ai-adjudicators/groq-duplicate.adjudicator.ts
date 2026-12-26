import {
  AI_DUPLICATE_SYSTEM_PROMPT,
  AiDuplicateResponseSchema,
  buildAiDuplicateUserPrompt,
  type AiDuplicateCheckItem,
  type AiDuplicateDecision,
  type IAiDuplicateAdjudicator,
} from '../ai-duplicate-adjudicator.port';

export const DEFAULT_GROQ_DUPLICATE_MODEL_ID = 'meta-llama/llama-4-scout-17b-16e-instruct';
const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';

export interface GroqDuplicateAdjudicatorConfig {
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
 * Zero-dependency Groq adapter for Layer 2 semantic duplicate-award adjudication.
 */
export class GroqDuplicateAdjudicator implements IAiDuplicateAdjudicator {
  readonly providerName = 'groq';

  constructor(private readonly config: GroqDuplicateAdjudicatorConfig) {}

  async adjudicateBatch(
    items: readonly AiDuplicateCheckItem[],
    signal: AbortSignal,
  ): Promise<readonly AiDuplicateDecision[]> {
    if (items.length === 0) return [];

    const doFetch = this.config.fetchFn ?? fetch;
    const response = await doFetch(GROQ_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: this.config.modelId?.trim() || DEFAULT_GROQ_DUPLICATE_MODEL_ID,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: AI_DUPLICATE_SYSTEM_PROMPT },
          { role: 'user', content: buildAiDuplicateUserPrompt(items) },
        ],
      }),
      signal,
    });

    if (!response.ok) {
      throw new Error(`Groq duplicate adjudicator failed with HTTP ${response.status}`);
    }

    const payload = (await response.json()) as GroqChatCompletionResponse;
    const content = payload.choices?.[0]?.message?.content;
    if (!content) return [];

    const parsedJson: unknown = JSON.parse(content);
    const validated = AiDuplicateResponseSchema.safeParse(parsedJson);
    if (!validated.success) return [];
    return validated.data.decisions;
  }
}
