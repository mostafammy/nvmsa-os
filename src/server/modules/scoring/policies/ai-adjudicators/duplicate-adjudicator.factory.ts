import type { Env } from '../../../../core/config/env';
import type { IAiDuplicateAdjudicator } from '../ai-duplicate-adjudicator.port';
import { GeminiDuplicateAdjudicator } from './gemini-duplicate.adjudicator';
import { GroqDuplicateAdjudicator } from './groq-duplicate.adjudicator';

export function createAiDuplicateAdjudicatorFromEnv(
  env: Partial<Env>,
): IAiDuplicateAdjudicator | null {
  const mode = (env.MEMBER_RESOLVER_PROVIDER ?? 'auto').trim().toLowerCase();
  const geminiKey = env.GEMINI_API_KEY?.trim();
  const groqKey = env.GROQ_API_KEY?.trim();

  if (mode === 'off') return null;

  if (mode === 'groq') {
    return groqKey
      ? new GroqDuplicateAdjudicator({ apiKey: groqKey, modelId: env.GROQ_MODEL_ID })
      : null;
  }

  if (mode === 'gemini') {
    return geminiKey
      ? new GeminiDuplicateAdjudicator({
          apiKey: geminiKey,
          modelId: env.GEMINI_FAST_MODEL_ID,
          aiGatewayBaseUrl: env.AI_GATEWAY_BASE_URL,
        })
      : null;
  }

  if (geminiKey) {
    return new GeminiDuplicateAdjudicator({
      apiKey: geminiKey,
      modelId: env.GEMINI_FAST_MODEL_ID,
      aiGatewayBaseUrl: env.AI_GATEWAY_BASE_URL,
    });
  }
  if (groqKey) {
    return new GroqDuplicateAdjudicator({ apiKey: groqKey, modelId: env.GROQ_MODEL_ID });
  }
  return null;
}
