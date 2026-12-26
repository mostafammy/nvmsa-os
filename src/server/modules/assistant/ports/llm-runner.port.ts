import type { z } from 'zod';
import type { AssistantStreamEvent } from '@shared/types';

export interface BoundToolDescriptor {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: z.ZodTypeAny;
  execute(rawInput: unknown): Promise<string>;
}

export interface LlmConversationMessage {
  readonly role: 'user' | 'assistant';
  readonly content: string;
}

export interface LlmRunParams {
  readonly systemPrompt: string;
  readonly messages: readonly LlmConversationMessage[];
  readonly tools: readonly BoundToolDescriptor[];
  readonly maxSteps: number;
  readonly maxOutputTokens: number;
  readonly temperature?: number;
  readonly signal: AbortSignal;
  readonly emit: (event: AssistantStreamEvent) => void;
}

export interface LlmRunResult {
  readonly text: string;
}

export interface ILlmRunner {
  runBoundedTurn(params: LlmRunParams): Promise<LlmRunResult>;
}

export type ScriptedTurnStep =
  | { type: 'text'; delta: string }
  | { type: 'call_tool'; name: string; input: unknown };

/**
 * Deterministic in-process test double implementing ILlmRunner (DIP + LSP).
 */
export class ScriptedLlmRunner implements ILlmRunner {
  readonly seenToolNames: string[] = [];
  readonly seenToolOutputs: Array<{ name: string; output: string }> = [];

  constructor(private readonly steps: readonly ScriptedTurnStep[]) {}

  async runBoundedTurn(params: LlmRunParams): Promise<LlmRunResult> {
    this.seenToolNames.push(...params.tools.map((t) => t.name));
    const toolMap = new Map(params.tools.map((t) => [t.name, t]));
    let fullText = '';

    for (const step of this.steps) {
      if (params.signal.aborted) break;
      if (step.type === 'text') {
        fullText += step.delta;
        params.emit({ type: 'text_delta', delta: step.delta });
        continue;
      }
      const target = toolMap.get(step.name);
      if (!target) {
        this.seenToolOutputs.push({ name: step.name, output: 'TOOL_NOT_ALLOWED' });
        continue;
      }
      const output = await target.execute(step.input);
      this.seenToolOutputs.push({ name: step.name, output });
    }

    return { text: fullText };
  }
}
