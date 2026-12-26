import type { MembershipStatus } from '@shared/constants';
import type { IngestSourceType } from '@shared/types';

export const MAX_XLSX_UPLOAD_BYTES = 2 * 1024 * 1024;
export const MAX_ZIP_ENTRY_BYTES = 5 * 1024 * 1024;
export const MAX_ZIP_TOTAL_BYTES = 10 * 1024 * 1024;
export const MAX_EXTRACTED_CANDIDATES = 200;

export interface ExtractedCandidate {
  id?: string;
  fullName?: string;
  email?: string;
  orgUnitId?: string;
  membershipStatus?: MembershipStatus;
  searchAliases?: string[];
  rawSnippet: string;
}

export type ExtractionInput =
  | {
      kind: 'file';
      filename: string;
      bytes: Uint8Array;
      defaultOrgUnitId?: string;
    }
  | {
      kind: 'text';
      rawText: string;
      mode: 'auto' | 'single' | 'bulk';
      defaultOrgUnitId?: string;
    };

export interface ExtractionResult {
  source: IngestSourceType;
  candidates: ExtractedCandidate[];
  aiUsed: boolean;
  aiFallbackReason: string | null;
}

export interface IInputExtractorStrategy {
  canHandle(input: ExtractionInput): boolean;
  extract(input: ExtractionInput, signal?: AbortSignal): Promise<ExtractionResult>;
}
