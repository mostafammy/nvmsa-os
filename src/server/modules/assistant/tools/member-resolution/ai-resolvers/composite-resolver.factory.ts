import type { Env } from '../../../../../core/config/env';
import type { IAiMemberResolver } from '../ai-fallback.port';
import { GeminiFlashLiteMemberResolver } from './gemini-flash-lite.resolver';
import { GroqMemberResolver } from './groq.resolver';

export function createAiMemberResolverFromEnv(env: Partial<Env>): IAiMemberResolver | null {
  const mode = (env.MEMBER_RESOLVER_PROVIDER ?? 'auto').trim().toLowerCase();
  const geminiKey = env.GEMINI_API_KEY?.trim();
  const groqKey = env.GROQ_API_KEY?.trim();

  if (mode === 'off') return null;

  if (mode === 'groq') {
    if (!groqKey) return null;
    return new GroqMemberResolver({
      apiKey: groqKey,
      modelId: env.GROQ_MODEL_ID,
    });
  }

  if (mode === 'gemini') {
    if (!geminiKey) return null;
    return new GeminiFlashLiteMemberResolver({
      apiKey: geminiKey,
      modelId: env.GEMINI_FAST_MODEL_ID,
      aiGatewayBaseUrl: env.AI_GATEWAY_BASE_URL,
    });
  }

  // 'auto': prefer existing Gemini Flash-Lite + AI Gateway stack, fallback to Groq
  if (geminiKey) {
    return new GeminiFlashLiteMemberResolver({
      apiKey: geminiKey,
      modelId: env.GEMINI_FAST_MODEL_ID,
      aiGatewayBaseUrl: env.AI_GATEWAY_BASE_URL,
    });
  }
  if (groqKey) {
    return new GroqMemberResolver({
      apiKey: groqKey,
      modelId: env.GROQ_MODEL_ID,
    });
  }
  return null;
}
