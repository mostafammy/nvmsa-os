import { describe, expect, it } from 'vitest';
import {
  AssistantUiArtifactSchema,
  IngestCommitDecisionSchema,
  ProposalPreviewSchema,
} from '../../schemas';
import {
  allocateNextMemberIds,
  COMMON_EMAIL_DOMAIN_TYPOS,
  hasBilingualAliasCoverage,
  mergeSearchAliases,
  parseMemberIdSequence,
  validateAndSuggestEmail,
} from './member-value-objects';

describe('validateAndSuggestEmail', () => {
  it('normalizes casing and whitespace and suggests Gmail typo correction', () => {
    expect(validateAndSuggestEmail('  Sara@GAMIL.COM ')).toEqual({
      normalized: 'sara@gamil.com',
      valid: true,
      suggestion: 'sara@gmail.com',
    });
  });

  it('detects all common email domain typos', () => {
    expect(validateAndSuggestEmail('ali@hotmial.com')).toEqual({
      normalized: 'ali@hotmial.com',
      valid: true,
      suggestion: 'ali@hotmail.com',
    });
    expect(validateAndSuggestEmail('nadia@outlok.com').suggestion).toBe('nadia@outlook.com');
    expect(validateAndSuggestEmail('omar@yaho.com').suggestion).toBe('omar@yahoo.com');
    expect(Object.keys(COMMON_EMAIL_DOMAIN_TYPOS)).toEqual(
      expect.arrayContaining([
        'gamil.com',
        'gmial.com',
        'gmal.com',
        'gmail.co',
        'hotmial.com',
        'hotmal.com',
        'outlok.com',
        'yaho.com',
        'yahoo.co',
      ]),
    );
  });

  it('returns null suggestion for valid non-typo emails and invalid=false for malformed addresses', () => {
    expect(validateAndSuggestEmail('Sara.Ahmed@gmail.com')).toEqual({
      normalized: 'sara.ahmed@gmail.com',
      valid: true,
      suggestion: null,
    });
    expect(validateAndSuggestEmail('bad-email')).toEqual({
      normalized: 'bad-email',
      valid: false,
      suggestion: null,
    });
    expect(validateAndSuggestEmail('   ')).toEqual({
      normalized: '',
      valid: false,
      suggestion: null,
    });
  });
});

describe('parseMemberIdSequence & allocateNextMemberIds', () => {
  it('parses sequential IDs with default and custom prefixes', () => {
    expect(parseMemberIdSequence('NVMSA-2627-001')).toBe(1);
    expect(parseMemberIdSequence('NVMSA-2627-059')).toBe(59);
    expect(parseMemberIdSequence('NVMSA-2627-1000')).toBe(1000);
    expect(parseMemberIdSequence('LEGACY-99')).toBeNull();
    expect(parseMemberIdSequence('NVMSA-2627-ABC')).toBeNull();
    expect(parseMemberIdSequence('CUSTOM-042', 'CUSTOM-')).toBe(42);
  });

  it('allocates zero-padded sequential IDs past the highest existing sequence', () => {
    expect(
      allocateNextMemberIds(['NVMSA-2627-001', 'NVMSA-2627-059', 'LEGACY-99'], 2),
    ).toEqual(['NVMSA-2627-060', 'NVMSA-2627-061']);
  });

  it('expands naturally beyond 3 digits after 999', () => {
    expect(allocateNextMemberIds(['NVMSA-2627-999'], 1)).toEqual(['NVMSA-2627-1000']);
  });

  it('starts from 001 when directory is empty and returns empty array for count <= 0', () => {
    expect(allocateNextMemberIds([], 2)).toEqual(['NVMSA-2627-001', 'NVMSA-2627-002']);
    expect(allocateNextMemberIds(['NVMSA-2627-005'], 0)).toEqual([]);
  });
});

describe('mergeSearchAliases', () => {
  it('preserves existing aliases first, dedupes Arabic variants, omits fullName from incoming, and caps at max', () => {
    const incoming = [
      'احمد علي',
      'Ahmed A.',
      'Alias 3',
      'Alias 4',
      'Alias 5',
      'Alias 6',
      'Alias 7',
      'Alias 8',
      'Alias 9',
      'Alias 10',
      'Alias 11',
      'Alias 12',
      'Alias 13',
      'Alias 14',
    ];

    const merged = mergeSearchAliases(
      ['أحمد علي', 'Ahmed Ali'],
      incoming,
      'أحمد علي',
      12,
    );

    expect(merged).toHaveLength(12);
    expect(merged[0]).toBe('أحمد علي');
    expect(merged[1]).toBe('Ahmed Ali');
    expect(merged[2]).toBe('Ahmed A.');
    expect(merged).not.toContain('احمد علي');
    expect(merged).not.toContain('Alias 13');
  });

  it('omits normalized duplicates of fullName from incoming even when not in existing', () => {
    const merged = mergeSearchAliases(
      ['Sara Ali'],
      ['ساره علي', 'سارة علي', 'Sara A.'],
      'سارة علي',
      12,
    );

    expect(merged).toEqual(['Sara Ali', 'Sara A.']);
  });
});

describe('hasBilingualAliasCoverage', () => {
  it('requires Arabic alias for Latin-only names and Latin alias for Arabic names', () => {
    expect(hasBilingualAliasCoverage('Sara Ahmed', [])).toBe(false);
    expect(hasBilingualAliasCoverage('Sara Ahmed', ['Sara A.'])).toBe(false);
    expect(hasBilingualAliasCoverage('Sara Ahmed', ['سارة أحمد'])).toBe(true);
    expect(hasBilingualAliasCoverage('دينا عبدالله خلف', ['دينا خلف'])).toBe(false);
    expect(hasBilingualAliasCoverage('دينا عبدالله خلف', ['Dina Abdallah'])).toBe(true);
  });
});

describe('ingestion & assistant schema contracts', () => {
  it('validates CREATE/UPDATE fields while allowing SKIP rows with incomplete fields', () => {
    expect(
      IngestCommitDecisionSchema.safeParse({
        clientKey: 'row-1',
        action: 'SKIP',
        fullName: '',
        email: '',
        orgUnitId: '',
      }).success,
    ).toBe(true);

    expect(
      IngestCommitDecisionSchema.safeParse({
        clientKey: 'row-2',
        action: 'CREATE',
        fullName: 'Sara Ahmed',
        email: 'bad-email',
        orgUnitId: 'CBSDD',
      }).success,
    ).toBe(false);

    expect(
      IngestCommitDecisionSchema.safeParse({
        clientKey: 'row-3',
        action: 'CREATE',
        fullName: 'Sara Ahmed',
        email: 'sara@gmail.com',
        orgUnitId: 'CBSDD',
        membershipStatus: 'ACTIVE',
      }).success,
    ).toBe(true);
  });

  it('supports ingestion_handoff artifact and ingestionPreview on ProposalPreviewSchema', () => {
    const handoffResult = AssistantUiArtifactSchema.safeParse({
      type: 'ingestion_handoff',
      handoff: {
        source: 'unstructured_text',
        aiUsed: true,
        aiFallbackReason: null,
        summary: {
          total: 1,
          needsDecision: 1,
          createNew: 0,
          enrichExisting: 0,
          noChange: 0,
        },
        items: [],
      },
    });
    expect(handoffResult.success).toBe(true);

    const previewResult = ProposalPreviewSchema.safeParse({
      title: 'Ingest 1 member',
      operation: 'INGEST_MEMBERS',
      memberId: null,
      memberName: null,
      ruleLabel: null,
      beforeTotalX100: null,
      deltaPointsX100: null,
      afterTotalX100: null,
      reason: 'Add new committee member',
      warnings: [],
      isPrivate: false,
      ingestionPreview: {
        source: 'unstructured_text',
        total: 1,
        createCount: 1,
        updateCount: 0,
        items: [
          {
            action: 'CREATE',
            id: 'NVMSA-2627-060',
            fullName: 'Sara Ahmed',
            email: 'sara@gmail.com',
            orgUnitId: 'CBSDD',
            membershipStatus: 'ACTIVE',
            newAliases: ['سارة أحمد'],
          },
        ],
      },
    });
    expect(previewResult.success).toBe(true);
  });
});
