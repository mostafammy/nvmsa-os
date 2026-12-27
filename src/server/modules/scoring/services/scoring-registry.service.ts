import {
  canActorManageTargetTier,
  CONFIGURABLE_CAPABILITIES,
  INELIGIBLE_MEMBERSHIP_STATUSES,
  resolveCanonicalOrgUnitId,
} from '@shared/constants';
import {
  normalizeArabicEnglishName,
  parseSearchAliasesJson,
  serializeSearchAliases,
} from '@shared/domain/scoring';
import type {
  ImportMembersInput,
  ImportMembersResult,
  ScoringMemberView,
  SeatSessionUser,
  UpdateScoringMemberInput,
} from '@shared/types';
import {
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../../../core/errors/domain-errors';
import { projectMember } from '../scoring.projectors';
import { defaultScoringPolicy, type ScoringPolicy } from '../scoring.policy';
import {
  DeterministicMemberAliasGenerator,
  type IMemberAliasGenerator,
} from '../ports/member-alias-generator.port';
import type { ScoringMemberRow } from '../scoring.table';
import type {
  IMemberRegistryRepository,
  IScoringReadRepository,
  UpsertMemberRecord,
} from '../repositories/scoring.repository.types';

export async function getMemberIdentityMutationError(
  actor: SeatSessionUser,
  existing: ScoringMemberRow,
  registryRepo: Pick<IMemberRegistryRepository, 'getMemberSecurityContext'>,
): Promise<string | null> {
  if (actor.tier === 'super_admin') return null;
  if (!canActorManageTargetTier(actor.tier, existing.roleTier)) {
    return `Insufficient rank to change email or deactivate member "${existing.id}" (${existing.roleTier})`;
  }
  const sec = await registryRepo.getMemberSecurityContext(existing.id);
  if (!sec) return null;
  if (sec.activeSeatTier && !canActorManageTargetTier(actor.tier, sec.activeSeatTier)) {
    return `Insufficient rank to change email or deactivate member "${existing.id}" linked to active seat (${sec.activeSeatTier})`;
  }
  const higherCaps = CONFIGURABLE_CAPABILITIES.filter(
    ({ key }) => sec.effectiveCapabilities[key] === true && !actor.capabilities[key],
  ).map(({ key }) => key);
  if (higherCaps.length > 0) {
    return `Cannot change email or deactivate member "${existing.id}" holding capabilities you lack: ${higherCaps.join(', ')}`;
  }
  return null;
}

export class ScoringRegistryService {
  constructor(
    private readonly readRepo: IScoringReadRepository,
    private readonly registryRepo: IMemberRegistryRepository,
    private readonly policy: ScoringPolicy = defaultScoringPolicy,
    private readonly clock: () => Date = () => new Date(),
    private readonly aliasGenerator: IMemberAliasGenerator = new DeterministicMemberAliasGenerator(),
  ) {}

  private assertManager(actor: SeatSessionUser | null, reason?: string): SeatSessionUser {
    if (!actor) throw new UnauthorizedError('Sign in to manage the scoring registry');
    if (!this.policy.canManageRegistry(actor)) {
      throw new ForbiddenError('Missing capability: canManageScoringRegistry');
    }
    if (this.policy.requiresSuperAdminReason(actor) && (!reason || reason.trim().length < 3)) {
      throw new ValidationError('A reason (at least 3 characters) is required for platform actions');
    }
    return actor;
  }

  async listMembers(actor: SeatSessionUser | null): Promise<ScoringMemberView[]> {
    this.assertManager(actor, 'read');
    const rows = await this.registryRepo.listMembers({ includeInactive: true, limit: 500 });
    return rows.map(projectMember);
  }

  async importMembers(
    input: ImportMembersInput,
    actor: SeatSessionUser | null,
    requestId = 'unknown',
  ): Promise<ImportMembersResult> {
    const validActor = this.assertManager(actor, input.reason);
    const activeUnits = new Set((await this.readRepo.listOrgUnits()).map((u) => u.id));
    const existingRows = await this.registryRepo.findMembersByIds(input.members.map((m) => m.id));
    const existingById = new Map(existingRows.map((row) => [row.id, row]));

    const errors: ImportMembersResult['errors'] = [];
    const seenIds = new Set<string>();
    const seenEmails = new Set<string>();
    const revokeSessionsForEmails: string[] = [];
    const nowIso = this.clock().toISOString();
    const toUpsert: UpsertMemberRecord[] = [];
    let toCreate = 0;
    let toUpdate = 0;

    for (let i = 0; i < input.members.length; i += 1) {
      const m = input.members[i];
      if (!m) continue;
      const email = m.email.trim().toLowerCase();
      const canonicalOrgUnitId = resolveCanonicalOrgUnitId(m.orgUnitId);

      if (!activeUnits.has(canonicalOrgUnitId)) {
        errors.push({
          index: i,
          memberId: m.id,
          message: `Unknown or inactive org unit "${canonicalOrgUnitId}"`,
        });
        continue;
      }
      if (seenIds.has(m.id)) {
        errors.push({ index: i, memberId: m.id, message: `Duplicate member ID "${m.id}" in payload` });
        continue;
      }
      if (seenEmails.has(email)) {
        errors.push({ index: i, memberId: m.id, message: `Duplicate email "${email}" in payload` });
        continue;
      }
      seenIds.add(m.id);
      seenEmails.add(email);

      const existing = existingById.get(m.id);
      if (existing) {
        const nextIsActive = m.isActive ?? true;
        const emailChanged = email !== existing.email.trim().toLowerCase();
        const deactivated = nextIsActive === false && existing.isActive;
        if (emailChanged || deactivated) {
          const guardError = await getMemberIdentityMutationError(
            validActor,
            existing,
            this.registryRepo,
          );
          if (guardError) {
            errors.push({ index: i, memberId: m.id, message: guardError });
            continue;
          }
          revokeSessionsForEmails.push(existing.email.trim().toLowerCase());
        }
        toUpdate += 1;
      } else {
        toCreate += 1;
      }

      const defaultEligible = !INELIGIBLE_MEMBERSHIP_STATUSES.includes(m.membershipStatus);
      toUpsert.push({
        id: m.id,
        fullName: m.fullName,
        normalizedName: normalizeArabicEnglishName(m.fullName),
        searchAliasesJson: '[]',
        email,
        orgUnitId: canonicalOrgUnitId,
        membershipStatus: m.membershipStatus,
        scoringEligible: m.scoringEligible ?? defaultEligible,
        isActive: m.isActive ?? true,
        nowIso,
      });
    }

    if (input.dryRun || errors.length > 0) {
      return {
        dryRun: input.dryRun,
        totalReceived: input.members.length,
        toCreate,
        toUpdate,
        errors,
      };
    }

    const providedById = new Map(input.members.map((m) => [m.id, m.searchAliases]));
    const aliasesMap = await this.aliasGenerator.generateAliasesBatch(
      toUpsert.map((row) => ({
        id: row.id,
        fullName: row.fullName,
        existingAliases: [
          ...parseSearchAliasesJson(existingById.get(row.id)?.searchAliasesJson),
          ...(providedById.get(row.id) ?? []),
        ],
      })),
    );
    const enrichedToUpsert: UpsertMemberRecord[] = toUpsert.map((row) => ({
      ...row,
      searchAliasesJson: serializeSearchAliases(aliasesMap.get(row.id) ?? []),
    }));

    const result = await this.registryRepo.upsertMembersAtomic(
      enrichedToUpsert,
      {
        id: crypto.randomUUID(),
        entityType: 'MEMBER',
        entityId: 'BULK_IMPORT',
        actorId: validActor.id,
        actorSeat: validActor.seatCode,
        actorRole: validActor.tier,
        action: 'IMPORT_MEMBERS',
        diffJson: JSON.stringify({
          totalReceived: input.members.length,
          toCreate,
          toUpdate,
          revokedSessionCount: revokeSessionsForEmails.length,
          reason: input.reason ?? null,
        }),
        requestId,
        createdAt: nowIso,
      },
      undefined,
      revokeSessionsForEmails,
    );

    return {
      dryRun: false,
      totalReceived: input.members.length,
      toCreate: result.created,
      toUpdate: result.updated,
      errors: [],
    };
  }

  async updateMember(
    memberId: string,
    input: UpdateScoringMemberInput,
    actor: SeatSessionUser | null,
    requestId = 'unknown',
  ): Promise<ScoringMemberView> {
    const validActor = this.assertManager(actor, input.reason);
    const existing = await this.registryRepo.findMemberById(memberId);
    if (!existing) throw new NotFoundError(`Member "${memberId}" not found`);

    const normalizedNextEmail = input.email?.trim().toLowerCase();
    const emailChanged =
      normalizedNextEmail !== undefined &&
      normalizedNextEmail !== existing.email.trim().toLowerCase();
    const deactivated = input.isActive === false && existing.isActive;
    const revokeSessionsForEmail = emailChanged || deactivated ? existing.email : undefined;

    if (emailChanged || deactivated) {
      const guardError = await getMemberIdentityMutationError(
        validActor,
        existing,
        this.registryRepo,
      );
      if (guardError) throw new ForbiddenError(guardError);
    }

    const canonicalOrgUnitId = input.orgUnitId
      ? resolveCanonicalOrgUnitId(input.orgUnitId)
      : undefined;

    if (canonicalOrgUnitId) {
      const unit = await this.readRepo.findOrgUnitById(canonicalOrgUnitId);
      if (!unit || !unit.isActive) {
        throw new ValidationError(
          `Organization unit "${canonicalOrgUnitId}" is invalid or inactive`,
        );
      }
    }

    const nowIso = this.clock().toISOString();
    const shouldRefreshAliases = input.fullName !== undefined || input.searchAliases !== undefined;
    const nextFullName = input.fullName ?? existing.fullName;
    const mergedExtraAliases =
      input.searchAliases !== undefined
        ? input.searchAliases
        : parseSearchAliasesJson(existing.searchAliasesJson);
    const nextAliasesJson = shouldRefreshAliases
      ? serializeSearchAliases(
          await this.aliasGenerator.generateAliases(nextFullName, mergedExtraAliases),
        )
      : undefined;

    const patch = {
      ...(input.fullName !== undefined
        ? {
            fullName: input.fullName,
            normalizedName: normalizeArabicEnglishName(input.fullName),
          }
        : {}),
      ...(nextAliasesJson !== undefined ? { searchAliasesJson: nextAliasesJson } : {}),
      ...(normalizedNextEmail !== undefined ? { email: normalizedNextEmail } : {}),
      ...(canonicalOrgUnitId !== undefined ? { orgUnitId: canonicalOrgUnitId } : {}),
      ...(input.membershipStatus !== undefined ? { membershipStatus: input.membershipStatus } : {}),
      ...(input.scoringEligible !== undefined ? { scoringEligible: input.scoringEligible } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      updatedAt: nowIso,
    };

    const updated = await this.registryRepo.updateMemberAtomic(
      memberId,
      patch,
      {
        id: crypto.randomUUID(),
        entityType: 'MEMBER',
        entityId: memberId,
        actorId: validActor.id,
        actorSeat: validActor.seatCode,
        actorRole: validActor.tier,
        action: 'UPDATE_MEMBER',
        diffJson: JSON.stringify({
          before: existing,
          after: patch,
          revokedSessions: Boolean(revokeSessionsForEmail),
          reason: input.reason ?? null,
        }),
        requestId,
        createdAt: nowIso,
      },
      revokeSessionsForEmail,
    );

    return projectMember(updated);
  }
}
