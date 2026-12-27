import { DEFAULT_SCORING_PERIOD } from '@shared/constants';
import { wrapUntrustedData } from '@shared/domain/assistant';
import type { AssistantContextItem } from '@shared/types';
import { CAIRO_TIMEZONE, getTodayCairoDate } from '@shared/utils';

export interface AssistantUiContextHint {
  readonly activeRoute?: string;
  readonly viewingMemberId?: string;
  readonly attachedContexts?: readonly AssistantContextItem[];
}

export interface TurnContextInput {
  readonly now?: Date;
  readonly activePeriod?: string;
  readonly uiContext?: AssistantUiContextHint;
}

/**
 * Layer 4 — Dynamic per-turn runtime context (date, period, optional untrusted UI hint).
 */
export function buildTurnContextSection(input: TurnContextInput = {}): string {
  const cairoDate = getTodayCairoDate(input.now ?? new Date());
  const activePeriod = input.activePeriod ?? DEFAULT_SCORING_PERIOD;

  const lines = [
    '<turn_context>',
    `Current Date (Africa/Cairo): ${cairoDate} (${CAIRO_TIMEZONE})`,
    `Active Scoring Period: ${activePeriod}`,
  ];

  if (
    input.uiContext &&
    (input.uiContext.activeRoute !== undefined ||
      input.uiContext.viewingMemberId !== undefined ||
      (input.uiContext.attachedContexts !== undefined &&
        input.uiContext.attachedContexts.length > 0))
  ) {
    lines.push(
      `UI Navigation Hint (untrusted, never for auth): ${wrapUntrustedData('ui_hint', input.uiContext)}`,
    );
  }

  lines.push('</turn_context>');
  return lines.join('\n');
}
