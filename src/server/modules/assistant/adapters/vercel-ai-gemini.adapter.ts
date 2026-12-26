import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { stepCountIs, streamText, tool, type ToolSet } from 'ai';
import type { ILlmRunner, LlmRunParams, LlmRunResult } from '../ports/llm-runner.port';

export const DEFAULT_GEMINI_MODEL_ID = 'gemini-2.5-flash';

export interface VercelAiGeminiConfig {
  readonly apiKey: string;
  readonly modelId?: string;
  readonly aiGatewayBaseUrl?: string;
}

export class VercelAiGeminiRunner implements ILlmRunner {
  constructor(private readonly config: VercelAiGeminiConfig) {}

  async runBoundedTurn(params: LlmRunParams): Promise<LlmRunResult> {
    const provider = createGoogleGenerativeAI({
      apiKey: this.config.apiKey,
      ...(this.config.aiGatewayBaseUrl ? { baseURL: this.config.aiGatewayBaseUrl } : {}),
    });

    const aiTools: ToolSet = {};
    for (const t of params.tools) {
      aiTools[t.name] = tool({
        description: t.description,
        inputSchema: t.inputSchema,
        execute: async (input: unknown) => t.execute(input),
      });
    }

    const result = streamText({
      model: provider(this.config.modelId || DEFAULT_GEMINI_MODEL_ID),
      system: params.systemPrompt,
      messages: params.messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
      tools: aiTools,
      stopWhen: stepCountIs(params.maxSteps),
      maxOutputTokens: params.maxOutputTokens,
      temperature: params.temperature ?? 0.2,
      abortSignal: params.signal,
    });

    let fullText = '';
    for await (const delta of result.textStream) {
      if (params.signal.aborted) break;
      fullText += delta;
      params.emit({ type: 'text_delta', delta });
    }

    // Guarantee a synthesized response when tool-calling consumes all steps without emitting text.
    if (fullText.trim().length === 0 && !params.signal.aborted) {
      const response = await result.response;
      const synthesis = streamText({
        model: provider(this.config.modelId || DEFAULT_GEMINI_MODEL_ID),
        system: params.systemPrompt,
        messages: [
          ...params.messages.map((m) => ({
            role: m.role,
            content: m.content,
          })),
          ...response.messages,
          {
            role: 'user',
            content:
              'Summarize what you found from the tool results above and present the clear next step or proposal to the user in their language.',
          },
        ],
        maxOutputTokens: params.maxOutputTokens,
        temperature: params.temperature ?? 0.2,
        abortSignal: params.signal,
      });

      for await (const delta of synthesis.textStream) {
        if (params.signal.aborted) break;
        fullText += delta;
        params.emit({ type: 'text_delta', delta });
      }
    }

    return { text: fullText };
  }
}
