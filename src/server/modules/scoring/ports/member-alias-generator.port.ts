import { generateDeterministicAliases } from '@shared/domain/scoring';

export interface MemberAliasInput {
  readonly id: string;
  readonly fullName: string;
  readonly existingAliases?: readonly string[];
}

/**
 * Port for generating write-time bilingual search aliases stored in
 * `scoring_members.search_aliases_json`. Keeps registry services decoupled
 * from whether aliases come from deterministic rules or an offline AI enricher.
 */
export interface IMemberAliasGenerator {
  generateAliases(fullName: string, existingAliases?: readonly string[]): Promise<string[]>;
  generateAliasesBatch(items: readonly MemberAliasInput[]): Promise<Map<string, string[]>>;
}

export class DeterministicMemberAliasGenerator implements IMemberAliasGenerator {
  async generateAliases(fullName: string, existingAliases?: readonly string[]): Promise<string[]> {
    return generateDeterministicAliases(fullName, existingAliases);
  }

  async generateAliasesBatch(items: readonly MemberAliasInput[]): Promise<Map<string, string[]>> {
    const out = new Map<string, string[]>();
    for (const item of items) {
      out.set(item.id, generateDeterministicAliases(item.fullName, item.existingAliases));
    }
    return out;
  }
}
