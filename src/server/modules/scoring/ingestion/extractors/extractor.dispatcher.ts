import { ValidationError } from '../../../../core/errors/domain-errors';
import {
  AiUnstructuredTextExtractor,
  type AiUnstructuredTextExtractorConfig,
} from './ai-unstructured.extractor';
import { DelimitedSheetExtractor } from './delimited-sheet.extractor';
import type {
  ExtractionInput,
  ExtractionResult,
  IInputExtractorStrategy,
} from './input-extractor.port';
import { XlsxOoxmlExtractor } from './xlsx-ooxml.extractor';

export interface ExtractorDispatcherOptions {
  readonly strategies?: readonly IInputExtractorStrategy[];
  readonly aiConfig?: AiUnstructuredTextExtractorConfig;
}

/**
 * Selects the first matching extractor strategy in deterministic priority order:
 * XLSX (zero LLM) -> CSV/TSV (zero LLM) -> AI unstructured text fallback.
 */
export class InputExtractorDispatcher {
  private readonly strategies: readonly IInputExtractorStrategy[];

  constructor(options: ExtractorDispatcherOptions = {}) {
    this.strategies = options.strategies ?? [
      new XlsxOoxmlExtractor(),
      new DelimitedSheetExtractor(),
      new AiUnstructuredTextExtractor(options.aiConfig),
    ];
  }

  async extract(input: ExtractionInput, signal?: AbortSignal): Promise<ExtractionResult> {
    const strategy = this.strategies.find((candidate) => candidate.canHandle(input));
    if (!strategy) {
      const target = input.kind === 'file' ? `"${input.filename}"` : 'this input';
      throw new ValidationError(
        `Unsupported ingestion format for ${target}. Upload .xlsx, .csv, or .tsv, or paste text directly.`,
      );
    }
    return strategy.extract(input, signal);
  }
}
