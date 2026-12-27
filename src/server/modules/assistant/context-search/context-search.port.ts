import type {
  AssistantContextKind,
  AssistantContextSearchHit,
  SeatSessionUser,
} from '@shared/types';

export interface ContextSearchProviderResult {
  readonly hits: AssistantContextSearchHit[];
  readonly total: number;
}

export interface ContextSearchProvider {
  readonly kind: AssistantContextKind;
  canSearch(actor: SeatSessionUser): boolean;
  search(
    query: string,
    actor: SeatSessionUser,
    limit: number,
  ): Promise<AssistantContextSearchHit[]>;
  searchWithTotal?(
    query: string,
    actor: SeatSessionUser,
    limit: number,
  ): Promise<ContextSearchProviderResult>;
}
