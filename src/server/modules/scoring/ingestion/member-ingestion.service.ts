import {
  INELIGIBLE_MEMBERSHIP_STATUSES,
  resolveCanonicalOrgUnitId,
} from '@shared/constants';
import {
  allocateNextMemberIds,
  DEFAULT_MAX_SEARCH_ALIASES,
  hasBilingualAliasCoverage,
  mergeSearchAliases,
  normalizeArabic,
  normalizeArabicEnglishName,
  parseSearchAliasesJson,
  serializeSearchAliases,
  validateAndSuggestEmail,
} from '@shared/domain/scoring';
import type {
  IngestAction,
  IngestAnalyzeResponse,
  IngestAnalyzeSummary,
  IngestCandidateItem,
  IngestCommitError,
  IngestCommitInput,
  IngestCommitResult,
  IngestFieldDiff,
  IngestMemberSnapshot,
  IngestMissingField,
  IngestTriageBucket,
  SeatSessionUser,
} from '@shared/types';
import {
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
} from '../../../core/errors/domain-errors';
import {
  buildIdempotencyInput,
  checkIdempotencyRecord,
  computeRequestHash,
  type IIdempotencyStore,
  type MutationContext,
} from '../../../core/idempotency/idempotency.service';
import type { MemberAliasInput } from '../ports/member-alias-generator.port';
import type {
  IMemberRegistryRepository,
  IScoringReadRepository,
  UpsertMemberRecord,
} from '../repositories/scoring.repository.types';
import { defaultScoringPolicy, type ScoringPolicy } from '../scoring.policy';
import type { ScoringMemberRow } from '../scoring.table';
import { getMemberIdentityMutationError } from '../services/scoring-registry.service';
import type { HybridAiMemberAliasGenerator } from './enrichment/hybrid-ai-alias.generator';
import type { InputExtractorDispatcher } from './extractors/extractor.dispatcher';
import type { ExtractedCandidate, ExtractionInput } from './extractors/input-extractor.port';
import type { ReconciliationChain } from './reconciliation/reconciliation.chain';
import {
  findMemberById,
  type ReconciliationOutcome,
} from './reconciliation/reconciliation.port';

const MAX_DIRECTORY_LOAD = 500;
const MAX_ALIAS_AUDIT_BATCH = 100;
const MIN_FULL_NAME_LENGTH = 2;
const AUDIT_ACTION_AI_INGEST = 'AI_INGEST_MEMBERS';

function toMemberSnapshot(row: ScoringMemberRow): IngestMemberSnapshot {
  const aliases = parseSearchAliasesJson(row.searchAliasesJson).slice(0, DEFAULT_MAX_SEARCH_ALIASES);
  return {
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    orgUnitId: row.orgUnitId,
    membershipStatus: row.membershipStatus,
    scoringEligible: row.scoringEligible,
    isActive: row.isActive,
    searchAliases: aliases,
    updatedAt: row.updatedAt,
  };
}

function summarizeItems(items: readonly IngestCandidateItem[]): IngestAnalyzeSummary {
  let needsDecision = 0;
  let createNew = 0;
  let enrichExisting = 0;
  let noChange = 0;

  for (const item of items) {
    if (item.bucket === 'NEEDS_DECISION') needsDecision += 1;
    else if (item.bucket === 'CREATE_NEW') createNew += 1;
    else if (item.bucket === 'ENRICH_EXISTING') enrichExisting += 1;
    else noChange += 1;
  }

  return {
    total: items.length,
    needsDecision,
    createNew,
    enrichExisting,
    noChange,
  };
}

function diffNewAliases(
  existingAliases: readonly string[],
  mergedAliases: readonly string[],
): string[] {
  const existingKeys = new Set(existingAliases.map((alias) => normalizeArabic(alias)));
  return mergedAliases.filter((alias) => !existingKeys.has(normalizeArabic(alias)));
}

function computeFieldDiffs(params: {
  existing: ScoringMemberRow;
  candidate: ExtractedCandidate;
  nextFullName: string;
  nextEmail: string;
  nextOrgUnitId: string;
  nextMembershipStatus: ScoringMemberRow['membershipStatus'];
  existingAliases: readonly string[];
  mergedAliases: readonly string[];
  suggestedNewAliases: readonly string[];
}): IngestFieldDiff[] {
  const diffs: IngestFieldDiff[] = [];
  const { existing, candidate } = params;

  if (candidate.fullName?.trim() && params.nextFullName !== existing.fullName) {
    diffs.push({ field: 'fullName', before: existing.fullName, after: params.nextFullName });
  }
  if (candidate.email?.trim() && params.nextEmail !== existing.email.toLowerCase()) {
    diffs.push({ field: 'email', before: existing.email, after: params.nextEmail });
  }
  if (candidate.orgUnitId?.trim() && params.nextOrgUnitId !== existing.orgUnitId) {
    diffs.push({ field: 'orgUnitId', before: existing.orgUnitId, after: params.nextOrgUnitId });
  }
  if (
    candidate.membershipStatus !== undefined &&
    params.nextMembershipStatus !== existing.membershipStatus
  ) {
    diffs.push({
      field: 'membershipStatus',
      before: existing.membershipStatus,
      after: params.nextMembershipStatus,
    });
  }
  if (params.suggestedNewAliases.length > 0) {
    diffs.push({
      field: 'searchAliases',
      before: params.existingAliases.length > 0 ? params.existingAliases.join(', ') : null,
      after: params.mergedAliases.length > 0 ? params.mergedAliases.join(', ') : null,
    });
  }

  return diffs;
}

function validateCandidateFields(params: {
  candidate: ExtractedCandidate;
  matchedMember: ScoringMemberRow | null;
  activeOrgUnits: ReadonlySet<string>;
}): {
  fullName: string;
  email: string;
  emailSuggestion: string | null;
  orgUnitId: string;
  missingFields: IngestMissingField[];
  reasons: string[];
} {
  const { candidate, matchedMember, activeOrgUnits } = params;
  const missingFields: IngestMissingField[] = [];
  const reasons: string[] = [];

  const fullName = candidate.fullName?.trim() || matchedMember?.fullName || '';
  if (fullName.length < MIN_FULL_NAME_LENGTH) {
    missingFields.push('fullName');
    reasons.push('Missing or invalid full name');
  }

  const rawEmail = candidate.email?.trim() || matchedMember?.email || '';
  const emailInfo = validateAndSuggestEmail(rawEmail);
  if (!rawEmail) {
    missingFields.push('email');
    reasons.push('Missing email address');
  } else if (!emailInfo.valid) {
    missingFields.push('email');
    reasons.push(`Invalid email address "${rawEmail}"`);
  } else if (emailInfo.suggestion) {
    reasons.push(`Possible email domain typo; did you mean "${emailInfo.suggestion}"?`);
  }

  const rawOrgUnit = candidate.orgUnitId?.trim() || matchedMember?.orgUnitId || '';
  const orgUnitId = rawOrgUnit ? resolveCanonicalOrgUnitId(rawOrgUnit) : '';
  if (!orgUnitId) {
    missingFields.push('orgUnitId');
    reasons.push('Missing committee / org unit');
  } else if (!activeOrgUnits.has(orgUnitId)) {
    missingFields.push('orgUnitId');
    reasons.push(`Unknown or inactive org unit "${orgUnitId}"`);
  }

  return {
    fullName,
    email: emailInfo.normalized,
    emailSuggestion: emailInfo.suggestion,
    orgUnitId,
    missingFields,
    reasons,
  };
}

function classifyOutcome(params: {
  outcome: ReconciliationOutcome;
  missingFields: readonly IngestMissingField[];
  emailSuggestion: string | null;
  fieldDiffs: readonly IngestFieldDiff[];
}): { bucket: IngestTriageBucket; defaultAction: IngestAction } {
  const { outcome, missingFields, emailSuggestion, fieldDiffs } = params;

  if (
    outcome.kind === 'CONFLICT' ||
    outcome.kind === 'AMBIGUOUS' ||
    outcome.kind === 'BATCH_DUPLICATE'
  ) {
    return { bucket: 'NEEDS_DECISION', defaultAction: 'SKIP' };
  }

  if (missingFields.length > 0 || emailSuggestion !== null) {
    return { bucket: 'NEEDS_DECISION', defaultAction: 'SKIP' };
  }

  if (outcome.kind === 'NEW') {
    return { bucket: 'CREATE_NEW', defaultAction: 'CREATE' };
  }

  if (fieldDiffs.length > 0) {
    return { bucket: 'ENRICH_EXISTING', defaultAction: 'UPDATE' };
  }

  return { bucket: 'NO_CHANGE', defaultAction: 'SKIP' };
}

function buildAliasInputs(
  candidates: readonly ExtractedCandidate[],
  outcomes: readonly ReconciliationOutcome[],
): MemberAliasInput[] {
  const inputs: MemberAliasInput[] = [];
  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i]!;
    const matched = outcomes[i]!.matchedMember;
    const fullName = candidate.fullName?.trim() || matched?.fullName || '';
    if (fullName.length < MIN_FULL_NAME_LENGTH) continue;

    const existingAliases = matched
      ? mergeSearchAliases(
          parseSearchAliasesJson(matched.searchAliasesJson),
          candidate.searchAliases ?? [],
          matched.fullName,
          DEFAULT_MAX_SEARCH_ALIASES,
        )
      : (candidate.searchAliases ?? []);

    // Explicit PII-free allowlist: never pass email addresses to alias generation.
    inputs.push({
      id: `row-${i + 1}`,
      fullName,
      existingAliases,
    });
  }
  return inputs;
}

function buildAnalyzeItem(params: {
  index: number;
  candidate: ExtractedCandidate;
  outcome: ReconciliationOutcome;
  activeOrgUnits: ReadonlySet<string>;
  aliasesById: ReadonlyMap<string, readonly string[]>;
  reservedIds: Set<string>;
}): IngestCandidateItem {
  const { index, candidate, outcome, activeOrgUnits, aliasesById, reservedIds } = params;
  const clientKey = `row-${index + 1}`;
  const matchedMember = outcome.matchedMember;

  const validated = validateCandidateFields({ candidate, matchedMember, activeOrgUnits });
  const membershipStatus = candidate.membershipStatus ?? matchedMember?.membershipStatus ?? 'ACTIVE';
  const scoringEligible =
    matchedMember && membershipStatus === matchedMember.membershipStatus
      ? matchedMember.scoringEligible
      : !INELIGIBLE_MEMBERSHIP_STATUSES.includes(membershipStatus);

  const existingAliases = matchedMember
    ? parseSearchAliasesJson(matchedMember.searchAliasesJson)
    : [];
  const generatedAliases = aliasesById.get(clientKey) ?? [];
  const mergedAliases = matchedMember
    ? mergeSearchAliases(
        existingAliases,
        [...(candidate.searchAliases ?? []), ...generatedAliases],
        validated.fullName,
        DEFAULT_MAX_SEARCH_ALIASES,
      )
    : mergeSearchAliases(
        candidate.searchAliases ?? [],
        generatedAliases,
        validated.fullName,
        DEFAULT_MAX_SEARCH_ALIASES,
      );

  const suggestedNewAliases = matchedMember
    ? diffNewAliases(existingAliases, mergedAliases)
    : [...mergedAliases];

  const fieldDiffs = matchedMember
    ? computeFieldDiffs({
        existing: matchedMember,
        candidate,
        nextFullName: validated.fullName,
        nextEmail: validated.email,
        nextOrgUnitId: validated.orgUnitId,
        nextMembershipStatus: membershipStatus,
        existingAliases,
        mergedAliases,
        suggestedNewAliases,
      })
    : [];

  const { bucket, defaultAction } = classifyOutcome({
    outcome,
    missingFields: validated.missingFields,
    emailSuggestion: validated.emailSuggestion,
    fieldDiffs,
  });

  let proposedId: string | null = matchedMember?.id ?? (candidate.id?.trim() || null);
  if (outcome.kind === 'NEW' && bucket === 'CREATE_NEW') {
    if (!proposedId || reservedIds.has(proposedId.toUpperCase())) {
      const [allocated] = allocateNextMemberIds(reservedIds, 1);
      proposedId = allocated ?? null;
    }
    if (proposedId) reservedIds.add(proposedId.toUpperCase());
  }

  return {
    clientKey,
    bucket,
    defaultAction,
    reasons: [...outcome.reasons, ...validated.reasons],
    proposed: {
      id: proposedId,
      fullName: validated.fullName,
      email: validated.email,
      orgUnitId: validated.orgUnitId,
      membershipStatus,
      scoringEligible,
      searchAliases: mergedAliases,
    },
    matchedMember: matchedMember ? toMemberSnapshot(matchedMember) : null,
    candidateMatches: outcome.candidateMatches.map(toMemberSnapshot),
    fieldDiffs,
    suggestedNewAliases,
    emailSuggestion: validated.emailSuggestion,
    missingFields: validated.missingFields,
    rawSnippet: candidate.rawSnippet,
  };
}

interface PreparedCommitPlan {
  upserts: UpsertMemberRecord[];
  createdIds: string[];
  updatedIds: string[];
  revokeSessionsForEmails: string[];
  skipped: number;
  errors: IngestCommitError[];
}

interface ValidatedCommitFields {
  readonly fullName: string;
  readonly email: string;
  readonly orgUnitId: string;
}

function validateCommitDecision(
  decision: IngestCommitInput['decisions'][number],
  activeOrgUnits: ReadonlySet<string>,
): ValidatedCommitFields | IngestCommitError {
  const memberId = decision.targetMemberId ?? decision.id ?? null;
  const fullName = decision.fullName.trim();
  if (fullName.length < MIN_FULL_NAME_LENGTH) {
    return {
      clientKey: decision.clientKey,
      memberId,
      message: 'Full name must be at least 2 characters',
    };
  }

  const emailInfo = validateAndSuggestEmail(decision.email);
  if (!emailInfo.valid) {
    return {
      clientKey: decision.clientKey,
      memberId,
      message: `Invalid email address "${decision.email}"`,
    };
  }

  const orgUnitId = resolveCanonicalOrgUnitId(decision.orgUnitId);
  if (!activeOrgUnits.has(orgUnitId)) {
    return {
      clientKey: decision.clientKey,
      memberId,
      message: `Unknown or inactive org unit "${orgUnitId}"`,
    };
  }

  return { fullName, email: emailInfo.normalized, orgUnitId };
}

interface CommitPlanContext {
  readonly actor: SeatSessionUser;
  readonly registryRepo: Pick<IMemberRegistryRepository, 'getMemberSecurityContext'>;
  readonly membersById: Map<string, ScoringMemberRow>;
  readonly membersByEmail: Map<string, ScoringMemberRow>;
  readonly reservedIds: Set<string>;
  readonly claimedEmails: Map<string, string>;
  readonly seenUpdateTargets: Set<string>;
  readonly revokeSessionsForEmails: string[];
  readonly nowIso: string;
}

async function planUpdateUpsert(
  decision: IngestCommitInput['decisions'][number],
  fields: ValidatedCommitFields,
  ctx: CommitPlanContext,
): Promise<UpsertMemberRecord | IngestCommitError> {
  const targetId = decision.targetMemberId?.trim() || decision.id?.trim() || '';
  const existing = findMemberById(ctx.membersById, targetId);
  if (!existing) {
    return {
      clientKey: decision.clientKey,
      memberId: targetId || null,
      message: `Member "${targetId}" not found for update`,
    };
  }

  if (ctx.seenUpdateTargets.has(existing.id)) {
    return {
      clientKey: decision.clientKey,
      memberId: existing.id,
      message: `Duplicate update targeting member "${existing.id}" in the same commit`,
    };
  }

  const liveEmailOwner = ctx.membersByEmail.get(fields.email);
  const batchEmailOwner = ctx.claimedEmails.get(fields.email);
  if (
    (liveEmailOwner && liveEmailOwner.id !== existing.id) ||
    (batchEmailOwner && batchEmailOwner !== existing.id)
  ) {
    return {
      clientKey: decision.clientKey,
      memberId: existing.id,
      message: `Email "${fields.email}" is already assigned to another member`,
    };
  }

  const previousEmail = existing.email.trim().toLowerCase();
  const emailChanged = fields.email !== previousEmail;
  if (emailChanged) {
    const guardError = await getMemberIdentityMutationError(
      ctx.actor,
      existing,
      ctx.registryRepo,
    );
    if (guardError) {
      return {
        clientKey: decision.clientKey,
        memberId: existing.id,
        message: guardError,
      };
    }
    ctx.revokeSessionsForEmails.push(previousEmail);
  }

  const existingAliases = parseSearchAliasesJson(existing.searchAliasesJson);
  const mergedAliases = mergeSearchAliases(
    existingAliases,
    decision.searchAliases,
    fields.fullName,
    DEFAULT_MAX_SEARCH_ALIASES,
  );

  ctx.seenUpdateTargets.add(existing.id);
  ctx.claimedEmails.set(fields.email, existing.id);

  const scoringEligible =
    decision.scoringEligible !== undefined
      ? decision.scoringEligible
      : decision.membershipStatus !== existing.membershipStatus
        ? !INELIGIBLE_MEMBERSHIP_STATUSES.includes(decision.membershipStatus)
        : existing.scoringEligible;

  return {
    id: existing.id,
    fullName: fields.fullName,
    normalizedName: normalizeArabicEnglishName(fields.fullName),
    searchAliasesJson: serializeSearchAliases(mergedAliases),
    email: fields.email,
    orgUnitId: fields.orgUnitId,
    membershipStatus: decision.membershipStatus,
    scoringEligible,
    isActive: existing.isActive,
    nowIso: ctx.nowIso,
  };
}

function planCreateUpsert(
  decision: IngestCommitInput['decisions'][number],
  fields: ValidatedCommitFields,
  ctx: CommitPlanContext,
): UpsertMemberRecord | IngestCommitError {
  if (ctx.membersByEmail.has(fields.email) || ctx.claimedEmails.has(fields.email)) {
    return {
      clientKey: decision.clientKey,
      memberId: decision.id ?? null,
      message: `Email "${fields.email}" is already assigned to another member`,
    };
  }

  const requestedId = decision.id?.trim() ?? '';
  const finalId =
    requestedId && !ctx.reservedIds.has(requestedId.toUpperCase())
      ? requestedId
      : allocateNextMemberIds(ctx.reservedIds, 1)[0]!;

  ctx.reservedIds.add(finalId.toUpperCase());
  ctx.claimedEmails.set(fields.email, finalId);

  const aliases = mergeSearchAliases(
    [],
    decision.searchAliases,
    fields.fullName,
    DEFAULT_MAX_SEARCH_ALIASES,
  );
  const defaultEligible = !INELIGIBLE_MEMBERSHIP_STATUSES.includes(decision.membershipStatus);

  return {
    id: finalId,
    fullName: fields.fullName,
    normalizedName: normalizeArabicEnglishName(fields.fullName),
    searchAliasesJson: serializeSearchAliases(aliases),
    email: fields.email,
    orgUnitId: fields.orgUnitId,
    membershipStatus: decision.membershipStatus,
    scoringEligible: decision.scoringEligible ?? defaultEligible,
    isActive: true,
    nowIso: ctx.nowIso,
  };
}

function isCommitError(value: unknown): value is IngestCommitError {
  return typeof value === 'object' && value !== null && 'message' in value && 'clientKey' in value;
}

async function buildCommitPlan(params: {
  actor: SeatSessionUser;
  registryRepo: Pick<IMemberRegistryRepository, 'getMemberSecurityContext'>;
  decisions: IngestCommitInput['decisions'];
  directory: readonly ScoringMemberRow[];
  activeOrgUnits: ReadonlySet<string>;
  nowIso: string;
}): Promise<PreparedCommitPlan> {
  const ctx: CommitPlanContext = {
    actor: params.actor,
    registryRepo: params.registryRepo,
    membersById: new Map(),
    membersByEmail: new Map(),
    reservedIds: new Set(),
    claimedEmails: new Map(),
    seenUpdateTargets: new Set(),
    revokeSessionsForEmails: [],
    nowIso: params.nowIso,
  };
  for (const row of params.directory) {
    ctx.membersById.set(row.id, row);
    ctx.reservedIds.add(row.id.trim().toUpperCase());
    ctx.membersByEmail.set(row.email.trim().toLowerCase(), row);
  }

  const upserts: UpsertMemberRecord[] = [];
  const createdIds: string[] = [];
  const updatedIds: string[] = [];
  const errors: IngestCommitError[] = [];
  let skipped = 0;

  for (const decision of params.decisions) {
    if (decision.action === 'SKIP') {
      skipped += 1;
      continue;
    }

    const validated = validateCommitDecision(decision, params.activeOrgUnits);
    if (isCommitError(validated)) {
      errors.push(validated);
      continue;
    }

    if (decision.action === 'UPDATE') {
      const planned = await planUpdateUpsert(decision, validated, ctx);
      if (isCommitError(planned)) {
        errors.push(planned);
      } else {
        updatedIds.push(planned.id);
        upserts.push(planned);
      }
      continue;
    }

    const planned = planCreateUpsert(decision, validated, ctx);
    if (isCommitError(planned)) {
      errors.push(planned);
    } else {
      createdIds.push(planned.id);
      upserts.push(planned);
    }
  }

  return {
    upserts,
    createdIds,
    updatedIds,
    revokeSessionsForEmails: ctx.revokeSessionsForEmails,
    skipped,
    errors,
  };
}

function buildAuditItem(
  row: ScoringMemberRow,
  generatedAliases: readonly string[],
): IngestCandidateItem {
  const existingAliases = parseSearchAliasesJson(row.searchAliasesJson);
  const mergedAliases = mergeSearchAliases(
    existingAliases,
    generatedAliases,
    row.fullName,
    DEFAULT_MAX_SEARCH_ALIASES,
  );
  const suggestedNewAliases = diffNewAliases(existingAliases, mergedAliases);
  const hasNewAliases = suggestedNewAliases.length > 0;
  const snapshot = toMemberSnapshot(row);

  return {
    clientKey: `audit-${row.id}`,
    bucket: hasNewAliases ? 'ENRICH_EXISTING' : 'NO_CHANGE',
    defaultAction: hasNewAliases ? 'UPDATE' : 'SKIP',
    reasons: [
      hasNewAliases
        ? 'Missing opposite-script search alias'
        : 'No additional bilingual aliases generated',
    ],
    proposed: {
      id: row.id,
      fullName: row.fullName,
      email: row.email,
      orgUnitId: row.orgUnitId,
      membershipStatus: row.membershipStatus,
      scoringEligible: row.scoringEligible,
      searchAliases: mergedAliases,
    },
    matchedMember: snapshot,
    candidateMatches: [snapshot],
    fieldDiffs: hasNewAliases
      ? [
          {
            field: 'searchAliases',
            before: existingAliases.length > 0 ? existingAliases.join(', ') : null,
            after: mergedAliases.length > 0 ? mergedAliases.join(', ') : null,
          },
        ]
      : [],
    suggestedNewAliases,
    emailSuggestion: null,
    missingFields: [],
    rawSnippet: `${row.id} · ${row.fullName}`,
  };
}

/**
 * Facade coordinating extraction, reconciliation, bilingual alias enrichment,
 * sequential ID allocation, and atomic idempotent commits for member ingestion.
 */
export class MemberIngestionService {
  constructor(
    private readonly readRepo: IScoringReadRepository,
    private readonly registryRepo: IMemberRegistryRepository,
    private readonly idempotencyStore: IIdempotencyStore,
    private readonly extractor: InputExtractorDispatcher,
    private readonly reconciler: ReconciliationChain,
    private readonly aliasGenerator: HybridAiMemberAliasGenerator,
    private readonly policy: ScoringPolicy = defaultScoringPolicy,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  private assertManager(
    actor: SeatSessionUser | null,
    reason?: string,
    requireReason = false,
  ): SeatSessionUser {
    if (!actor) throw new UnauthorizedError('Sign in to manage the scoring registry');
    if (!this.policy.canManageRegistry(actor)) {
      throw new ForbiddenError('Missing capability: canManageScoringRegistry');
    }
    if (
      requireReason &&
      this.policy.requiresSuperAdminReason(actor) &&
      (!reason || reason.trim().length < 3)
    ) {
      throw new ValidationError('A reason (at least 3 characters) is required for platform actions');
    }
    return actor;
  }

  private async loadDirectory(): Promise<ScoringMemberRow[]> {
    const directory = await this.registryRepo.listMembers({
      includeInactive: true,
      limit: MAX_DIRECTORY_LOAD,
    });
    if (directory.length >= MAX_DIRECTORY_LOAD) {
      throw new ValidationError(
        'Member directory exceeds ingestion safety cap (500 members). Pagination required before bulk ingestion.',
      );
    }
    return directory;
  }

  async analyze(
    input: ExtractionInput,
    actor: SeatSessionUser | null,
    signal?: AbortSignal,
  ): Promise<IngestAnalyzeResponse> {
    this.assertManager(actor);

    const extraction = await this.extractor.extract(input, signal);
    const [directory, orgUnits] = await Promise.all([
      this.loadDirectory(),
      this.readRepo.listOrgUnits(),
    ]);
    const activeOrgUnits = new Set(orgUnits.map((unit) => unit.id));

    const outcomes = await this.reconciler.reconcileBatch(
      extraction.candidates,
      directory,
      signal,
    );

    const aliasInputs = buildAliasInputs(extraction.candidates, outcomes);
    const aliasResult = await this.aliasGenerator.generateAliasesBatchWithMeta(aliasInputs, signal);

    const reservedIds = new Set(directory.map((member) => member.id.trim().toUpperCase()));
    const items = extraction.candidates.map((candidate, index) =>
      buildAnalyzeItem({
        index,
        candidate,
        outcome: outcomes[index]!,
        activeOrgUnits,
        aliasesById: aliasResult.aliasesById,
        reservedIds,
      }),
    );

    return {
      source: extraction.source,
      aiUsed: extraction.aiUsed || aliasResult.aiUsed,
      aiFallbackReason: extraction.aiFallbackReason ?? aliasResult.fallbackReason,
      summary: summarizeItems(items),
      items,
    };
  }

  async commit(
    input: IngestCommitInput,
    actor: SeatSessionUser | null,
    ctx: MutationContext,
  ): Promise<IngestCommitResult & { replayed?: boolean }> {
    const validActor = this.assertManager(actor, input.reason, true);

    const requestHash = await computeRequestHash(input);
    const now = this.clock();
    const nowIso = now.toISOString();

    const replay = await checkIdempotencyRecord<IngestCommitResult>(
      this.idempotencyStore,
      ctx,
      validActor.id,
      requestHash,
      nowIso,
    );
    if (replay) {
      return { ...replay.body, replayed: true };
    }

    const [directory, orgUnits] = await Promise.all([
      this.loadDirectory(),
      this.readRepo.listOrgUnits(),
    ]);
    const activeOrgUnits = new Set(orgUnits.map((unit) => unit.id));

    const plan = await buildCommitPlan({
      actor: validActor,
      registryRepo: this.registryRepo,
      decisions: input.decisions,
      directory,
      activeOrgUnits,
      nowIso,
    });
    if (plan.errors.length > 0) {
      throw new ValidationError('Member ingestion commit failed validation', {
        errors: plan.errors,
      });
    }

    const resultPayload: IngestCommitResult = {
      created: plan.createdIds.length,
      updated: plan.updatedIds.length,
      skipped: plan.skipped,
      createdIds: plan.createdIds,
      updatedIds: plan.updatedIds,
      errors: [],
    };

    if (plan.upserts.length === 0) {
      return resultPayload;
    }

    const idempotency = buildIdempotencyInput(
      ctx,
      validActor.id,
      requestHash,
      200,
      resultPayload,
      now,
    );

    await this.registryRepo.upsertMembersAtomic(
      plan.upserts,
      {
        id: crypto.randomUUID(),
        entityType: 'MEMBER',
        entityId: 'AI_INGEST',
        actorId: validActor.id,
        actorSeat: validActor.seatCode,
        actorRole: validActor.tier,
        action: AUDIT_ACTION_AI_INGEST,
        diffJson: JSON.stringify({
          source: input.source,
          createdIds: plan.createdIds,
          updatedIds: plan.updatedIds,
          skippedCount: plan.skipped,
          revokedSessionCount: plan.revokeSessionsForEmails.length,
          reason: input.reason ?? null,
        }),
        requestId: ctx.requestId,
        createdAt: nowIso,
      },
      idempotency,
      plan.revokeSessionsForEmails,
    );

    return resultPayload;
  }

  async auditMissingAliases(
    actor: SeatSessionUser | null,
    signal?: AbortSignal,
  ): Promise<IngestAnalyzeResponse> {
    this.assertManager(actor);

    const directory = await this.loadDirectory();
    const missing = directory
      .filter(
        (row) =>
          !hasBilingualAliasCoverage(row.fullName, parseSearchAliasesJson(row.searchAliasesJson)),
      )
      .slice(0, MAX_ALIAS_AUDIT_BATCH);

    if (missing.length === 0) {
      return {
        source: 'alias_audit',
        aiUsed: false,
        aiFallbackReason: null,
        summary: summarizeItems([]),
        items: [],
      };
    }

    // Explicit PII-free allowlist: never include emails in alias enrichment requests.
    const aliasInputs: MemberAliasInput[] = missing.map((row) => ({
      id: row.id,
      fullName: row.fullName,
      existingAliases: parseSearchAliasesJson(row.searchAliasesJson),
    }));
    const aliasResult = await this.aliasGenerator.generateAliasesBatchWithMeta(aliasInputs, signal);
    const items = missing.map((row) =>
      buildAuditItem(row, aliasResult.aliasesById.get(row.id) ?? []),
    );

    return {
      source: 'alias_audit',
      aiUsed: aliasResult.aiUsed,
      aiFallbackReason: aliasResult.fallbackReason,
      summary: summarizeItems(items),
      items,
    };
  }
}
