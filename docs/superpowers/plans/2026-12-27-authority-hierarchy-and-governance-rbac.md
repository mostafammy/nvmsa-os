# Authority Hierarchy, Security Refactor & Governance RBAC Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor NVMSA OS around a single-source-of-truth downward-only Authority Ladder with immutable hidden SuperAdmin visibility, initial Admin access for SuperAdmin + President + SecGen, General Assistant / Coordinator / Member RBAC with per-person overrides, fail-closed CSRF + session revocation, and a redesigned `/admin` Governance UI.

**Architecture:** Extract pure authority domain logic into `src/shared/domain/authority/` (`ranks.ts`, `capabilities.ts`, `dominance.ts`) and re-export via `@shared/constants`. Add forward-only D1 migration `0009` splitting EB tiers by rank, adding `can_manage_permissions`, `scoring_members.role_tier`, and `member_capability_overrides`. Enforce dominance and anti-escalation in `AdminService`, remove hardcoded `isScoreAuthoritySeat` / `requireSeat()` split-brain checks across scoring, assistant, and calendar modules, and rebuild `/admin` with lazy-loaded grouped panels matching NVMSA OS's Warm Obsidian & Hibis Solar Gold theme.

**Tech Stack:** TypeScript 5.7, React 19, Tailwind CSS v4, Hono, Zod, Drizzle ORM, Cloudflare Workers + D1 (SQLite), Better Auth, Vitest.

**Spec:** [2026-12-27-authority-hierarchy-and-governance-rbac-design.md](../specs/2026-12-27-authority-hierarchy-and-governance-rbac-design.md)

## Global Constraints

- Strictly additive, forward-only D1 migration (`drizzle/0009_authority_hierarchy_and_member_rbac.sql`); preserve all existing rows in `office_seats`, `seat_allowed_units`, `seat_capability_overrides`, `scoring_members`, and `seat_audit_log`.
- Migration check (`scripts/check-migrations.mjs`) must validate all new schema invariants alongside existing ones.
- Bundle budgets (`scripts/check-bundle-budget.mjs`): entry bundle ≤ `108 kB` target / `115 kB` hard limit gzip; async chunks ≤ `32 kB` target / `40 kB` hard limit gzip; CSS ≤ `12 kB` gzip.
- `super_admin` is resolved strictly from Worker secret `SUPER_ADMIN_EMAIL`, never stored in D1, never exposed in directories/pickers/non-SuperAdmin audit logs (masked as `system` / `Platform Maintenance`), and short-circuits every policy with all 13 capabilities `true`.
- Authority ranks: `super_admin: 100`, `eb_president: 80`, `eb_vp: 70`, `eb_secgen: 60`, `eb_treasurer: 50`, `officer_sd_ops: 40`, `officer_sc: 40`, `officer_sd: 40`, `general_assistant: 30`, `coordinator: 20`, `member: 10`.
- Initial Admin Dashboard access: ON for `super_admin`, `eb_president`, `eb_secgen` only; OFF for `eb_vp`, `eb_treasurer`, `officer_sd_ops`, `officer_sc`, `officer_sd`, `general_assistant`, `coordinator`, `member`.
- Visual tokens: Warm Obsidian & Hibis Solar Gold from `src/client/index.css` (`panel`, `panel-glow`, `field`, `Badge`, `Button`, `BottomSheet`, `useSlidingPill`).
- Mandatory audit reason (≥ 3 chars) retained for `super_admin` mutating actions.

## Review Focus

1. **Dual-identity precedence (Seat + Member with same email):** When an email matches both an active `office_seats` row and a `scoring_members` row, `resolveSeatUser` must return the Official Seat's tier and capabilities (while still attaching `memberId`), and `GET /api/v1/admin/members` must report `linkedSeatCode`.
2. **Downward-only dominance boundary on promotions & edits:** `SecGen` (rank 60) editing `VP` (70), `PRES` (80), `SecGen` (60), or `SUPER_ADMIN` (100) must fail with `403`; a delegated `general_assistant` (30) with `canManagePermissions` must not be able to promote a `member` (10) to `general_assistant` (30).
3. **Anti-escalation grant ceiling:** `PRES` (80) has `canManagePermissions: true` and `canApproveScores: false` initially; attempting to grant `canApproveScores: true` to any lower seat or member must fail with `403`, while revoking (`false`) or resetting (`null`) remains allowed.
4. **Zero split-brain for delegated members / local team:** A `general_assistant` or `member` granted `canBookSlots` or `canApproveScores` must pass calendar routes (`POST /api/v1/calendar/slots`), scoring routes (`POST /api/v1/scoring/admin/events/:id/approve`), and assistant policies without hitting hardcoded `requireSeat()` or `isScoreAuthoritySeat` `403`s.
5. **Fail-closed CSRF and member session revocation:** Mutating `/api/v1/admin/*` and `/api/v1/scoring/admin/*` requests missing both `Origin` and `Sec-Fetch-Site: same-origin` must reject with `403`; changing a member's email or setting `isActive: false` must delete that user's active Better Auth sessions atomically.

## File Structure

- **Create:**
  - `src/shared/domain/authority/ranks.ts` — Tier lists, numeric ranks, display labels, rank helpers.
  - `src/shared/domain/authority/capabilities.ts` — Capability descriptors, groups, defaults, `hasAdminAccess`, `resolveEffectiveCapabilities`.
  - `src/shared/domain/authority/dominance.ts` — `canActorManageTargetTier`, `canActorChangeMemberRole`, `canActorGrantCapabilities`, `isImmutableTarget`.
  - `src/shared/domain/authority/index.ts` — Barrel exports.
  - `src/shared/domain/authority/authority.test.ts` — Comprehensive unit tests for ranks, defaults, resolution, dominance, anti-escalation.
  - `drizzle/0009_authority_hierarchy_and_member_rbac.sql` — Forward-only schema & data migration.
  - `src/client/modules/admin/components/MemberAccessPanel.tsx` — Lazy-loaded Local Team & Members role + permission editor with `BottomSheet` drawer.
- **Modify:**
  - `src/shared/constants/roles.ts` & `src/shared/constants/roles.test.ts` — Re-export from `@shared/domain/authority`; update tests for 11 tiers and 12 configurable capabilities.
  - `src/shared/schemas/auth.schema.ts`, `src/shared/schemas/admin.schema.ts`, `src/shared/schemas/scoring.schema.ts`, `src/shared/types/index.ts` — Add `canManagePermissions`, `MemberRoleTier`, `OfficialSeatTier`, member governance DTOs, expanded audit target types.
  - `src/server/modules/admin/admin.table.ts`, `src/server/modules/scoring/scoring.table.ts`, `src/server/core/db/schema.ts` — Drizzle definitions matching migration `0009`.
  - `scripts/check-migrations.mjs` — Verify `0009` invariants.
  - `src/server/core/auth/seat-resolver.ts` & `seat-resolver.test.ts` — Support `roleTier` and `member_capability_overrides` with seat-over-member precedence.
  - `src/server/modules/admin/admin.repository.ts`, `admin.service.ts`, `admin.service.test.ts` — Member governance queries/mutations, dominance + anti-escalation checks, `adminHolders` overview.
  - `src/server/modules/admin/admin.routes.ts` & `admin.routes.test.ts` — `requireSameOrigin()` on mutations, `canManagePermissions` guards, new `/members` and `/permissions/members/:memberId` routes.
  - `src/server/modules/scoring/scoring.policy.ts`, `scoring.routes.ts`, `scoring.routes.test.ts`, `services/scoring-registry.service.ts`, `repositories/scoring.repository.types.ts`, `repositories/d1-scoring.repository.ts`, `repositories/in-memory-scoring.repository.ts` — Remove `isScoreAuthoritySeat` hardcoding, add `requireSameOrigin()` on `/admin/*`, revoke Better Auth sessions on member email change / deactivation.
  - `src/server/modules/assistant/assistant.policy.ts`, `context/user-context.ts`, `assistant.test.ts`, `assistant-ingestion.test.ts` — Capability-only authorization, replace deprecated `eb` tier fixture.
  - `src/server/modules/calendar/calendar.policy.ts`, `calendar.routes.ts`, `calendar.routes.test.ts`, `calendar.service.test.ts` — Replace `requireSeat()` on mutations with capability checks so delegated members can book.
  - `src/client/app/modules.registry.ts`, `src/client/modules/admin/api/admin.queries.ts`, `src/client/modules/scoring/pages/ScoringShellPage.tsx`, `src/client/modules/scoring/pages/ScoreHistoryView.tsx`, `src/client/modules/scoring/components/MemberProfileModal.tsx`, `src/client/modules/scoring/components/ScoringExportModal.tsx`, `src/client/modules/assistant/components/NourPanel.tsx` — Align UI capability checks and add `canManagePermissions`.
  - `src/client/modules/admin/pages/AdminPage.tsx`, `src/client/modules/admin/components/PermissionsMatrixPanel.tsx`, `src/client/modules/admin/components/SeatRowCard.tsx`, `src/client/modules/admin/components/GovernanceAuditPanel.tsx` — Pretty Governance Control Center UI.
  - `docs/ROLE_HIERARCHY.md` — Update documentation to reflect final authority ladder and RBAC rules.

---

### Task 1: Shared Authority Domain Module & Schemas

**Files:**
- Create: `src/shared/domain/authority/ranks.ts`
- Create: `src/shared/domain/authority/capabilities.ts`
- Create: `src/shared/domain/authority/dominance.ts`
- Create: `src/shared/domain/authority/index.ts`
- Create: `src/shared/domain/authority/authority.test.ts`
- Modify: `src/shared/constants/roles.ts`
- Modify: `src/shared/constants/roles.test.ts`
- Modify: `src/shared/schemas/auth.schema.ts`
- Modify: `src/shared/schemas/admin.schema.ts`
- Modify: `src/shared/schemas/scoring.schema.ts`
- Modify: `src/shared/types/index.ts`

**Interfaces:**
- Produces (exported from `@shared/domain/authority` and re-exported from `@shared/constants`):
  - Types: `SeatTier`, `VisibleSeatTier`, `OfficialSeatTier`, `MemberRoleTier`, `SeatBranch`, `SeatCapabilities`, `ConfigurableCapabilityKey`, `ConfigurableCapabilities`, `NullableConfigurableCapabilities`, `CapabilityCategory`, `CapabilityDescriptor`, `LcPolicyFlags`, `ResolveCapabilitiesInput`
  - Constants: `SEAT_TIERS`, `VISIBLE_SEAT_TIERS`, `OFFICIAL_SEAT_TIERS`, `MEMBER_ROLE_TIERS`, `TIER_RANKS`, `TIER_LABELS`, `CONFIGURABLE_CAPABILITIES`, `ADMIN_DASHBOARD_CAPABILITIES`, `DEFAULT_LC_CONFIG`, `SUPER_ADMIN_SEAT_CODE`, `SCORE_AUTHORITY_SEAT_CODE`, `MASKED_SUPER_ADMIN_LABEL`, `MASKED_SUPER_ADMIN_ROLE`
  - Functions: `getTierRank(tier: SeatTier): number`, `isOfficialSeatTier(tier: SeatTier): tier is OfficialSeatTier`, `isMemberRoleTier(tier: string): tier is MemberRoleTier`, `getCapabilitiesForTier(tier: SeatTier): SeatCapabilities`, `hasAdminAccess(capabilities: SeatCapabilities): boolean`, `isTierAffectedByOfficerFreeze(tier: SeatTier, lcConfig: Pick<LcPolicyFlags, 'pnsddFollowsOfficerFreeze'>): boolean`, `resolveEffectiveCapabilities(input: ResolveCapabilitiesInput): SeatCapabilities`, `canActorManageTargetTier(actorTier: SeatTier, targetTier: SeatTier): boolean`, `canActorChangeMemberRole(actorTier: SeatTier, currentTier: MemberRoleTier, nextTier: MemberRoleTier): boolean`, `findEscalatedCapabilities(actorCapabilities: SeatCapabilities, patch: NullableConfigurableCapabilities): ConfigurableCapabilityKey[]`, `isImmutableTarget(target: { tier?: string; seatCode?: string }): boolean`
  - Zod schemas & DTOs: `OfficialSeatTierSchema`, `MemberRoleTierSchema`, `AdminHolderViewSchema`, `AdminMemberAccessViewSchema`, `UpdateMemberRoleInputSchema`, `UpdateMemberOverrideInputSchema`, `AdminMembersQuerySchema`, updated `SeatCapabilitiesSchema`, `PermissionsOverviewResponseSchema`, `GovernanceAuditTargetTypeSchema`, `ScoringMemberViewSchema`, `UpdateScoringMemberInputSchema`

- [ ] **Step 1: Write failing tests in `src/shared/domain/authority/authority.test.ts`**
  Assert:
  - `TIER_RANKS` matches exact values: `super_admin: 100`, `eb_president: 80`, `eb_vp: 70`, `eb_secgen: 60`, `eb_treasurer: 50`, `officer_sd_ops: 40`, `officer_sc: 40`, `officer_sd: 40`, `general_assistant: 30`, `coordinator: 20`, `member: 10`.
  - `general_assistant` rank > `coordinator` rank > `member` rank; all three officer tiers have equal rank (`40`).
  - `hasAdminAccess(getCapabilitiesForTier(t))` is `true` **only** for `super_admin`, `eb_president`, `eb_secgen`, and `false` for all other 8 tiers.
  - `eb_secgen` has all 4 Governance, all 4 Calendar, and all 4 Scoring capabilities `true`.
  - `eb_president` has all 4 Governance, all 4 Calendar, `canSubmitScoringBatch`, and `canManageScoringRegistry` `true`, and `canApproveScores` / `canLogPrivateScores` `false`.
  - `resolveEffectiveCapabilities` allows `member`, `coordinator`, and `general_assistant` to receive explicit `seatOverride` (used for per-member overrides too) when granted, while `super_admin` always returns all 13 `true` regardless of any DB row or freeze config.
  - `resolveEffectiveCapabilities` does NOT lock `eb_president` governance flags when overridden (no `PRESIDENT_LOCKED_CAPABILITIES`), and always forces `canSeeSuperAdmin: false` for non-`super_admin`.
  - `canActorManageTargetTier`: `super_admin` manages all visible tiers; `eb_secgen` (60) manages `eb_treasurer` (50) through `member` (10) and returns `false` for `eb_secgen`, `eb_vp`, `eb_president`, `super_admin`; `officer_sc` cannot manage `officer_sd` (equal rank).
  - `canActorChangeMemberRole`: `general_assistant` (30) cannot promote `member` (10) to `general_assistant` (30); `officer_sc` (40) can promote `member` (10) to `general_assistant` (30).
  - `findEscalatedCapabilities`: returns `['canApproveScores']` when `eb_president` tries to grant `{ canApproveScores: true }`, and returns `[]` when setting `{ canApproveScores: false }` or `{ canApproveScores: null }`, or when actor is `super_admin`.
  - `isImmutableTarget`: returns `true` for `seatCode: 'SUPER_ADMIN'` or `tier: 'super_admin'`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `pnpm vitest run src/shared/domain/authority/authority.test.ts`
  Expected: FAIL (module not found).

- [ ] **Step 3: Implement `ranks.ts`, `capabilities.ts`, `dominance.ts`, and `index.ts`**
  Keep each file concise, pure, and zero-dependency (import only `DEFAULT_SCORING_PERIOD` / `ScoringAggregationMode` from `../../constants/scoring`).
  Include `canManagePermissions` in `CONFIGURABLE_CAPABILITIES` under `category: 'Governance'`, and remove `PRESIDENT_LOCKED_CAPABILITIES` from `resolveEffectiveCapabilities`.

- [ ] **Step 4: Update `src/shared/constants/roles.ts` to re-export from `../domain/authority`**
  Also keep `isScoreAuthoritySeat` marked `@deprecated` returning `Boolean(user && (user.tier === 'super_admin' || user.capabilities.canApproveScores || user.capabilities.canLogPrivateScores))` only until Task 5/6 removes callers (or keep exported for backwards compatibility during the transition).

- [ ] **Step 5: Update Zod schemas and shared types**
  - `src/shared/schemas/auth.schema.ts`: Add `OfficialSeatTierSchema`, `MemberRoleTierSchema`, add `canManagePermissions: z.boolean()` to `SeatCapabilitiesSchema`, update `OfficeSeatViewSchema.tier` to `OfficialSeatTierSchema`.
  - `src/shared/schemas/admin.schema.ts`: Add `canManagePermissions` to `NullableConfigurableCapabilitiesSchema`, `UpdateTierPolicyInputSchema.refine`, `UpdateSeatOverrideInputSchema.refine`. Expand `GovernanceAuditTargetTypeSchema` with `'MEMBER_ROLE'` and `'MEMBER_OVERRIDE'`. Add `AdminHolderViewSchema`, `AdminMemberAccessViewSchema`, `AdminMembersQuerySchema`, `UpdateMemberRoleInputSchema`, `UpdateMemberOverrideInputSchema`, and add `adminHolders: z.array(AdminHolderViewSchema)` to `PermissionsOverviewResponseSchema`.
  - `src/shared/schemas/scoring.schema.ts`: Add `roleTier: MemberRoleTierSchema.optional()` to `ScoringMemberViewSchema` and `UpdateScoringMemberInputSchema` (optional on view only if needed, default `'member'`).
  - `src/shared/types/index.ts`: Export TypeScript types for all new schemas.

- [ ] **Step 6: Update `src/shared/constants/roles.test.ts` and run tests**
  Run: `pnpm vitest run src/shared/domain/authority/authority.test.ts src/shared/constants/roles.test.ts src/shared/utils/date.test.ts`
  Expected: PASS.

- [ ] **Step 7: Commit**
  ```bash
  git add src/shared/domain/authority src/shared/constants/roles.ts src/shared/constants/roles.test.ts src/shared/schemas/auth.schema.ts src/shared/schemas/admin.schema.ts src/shared/schemas/scoring.schema.ts src/shared/types/index.ts
  git commit -m "refactor(authority): extract single-source-of-truth ranks, capabilities, and dominance engine"
  ```

---

### Task 2: Additive D1 Migration `0009` & Drizzle Schema

**Files:**
- Create: `drizzle/0009_authority_hierarchy_and_member_rbac.sql`
- Modify: `src/server/modules/admin/admin.table.ts`
- Modify: `src/server/modules/scoring/scoring.table.ts`
- Modify: `src/server/core/db/schema.ts`
- Modify: `scripts/check-migrations.mjs`

**Interfaces:**
- Consumes: `OfficialSeatTier`, `VisibleSeatTier`, `MemberRoleTier` from `@shared/constants`
- Produces:
  - Drizzle tables: `memberCapabilityOverrides` (exported from `admin.table.ts` and `schema.ts`), updated `officeSeats` (`tier: OfficialSeatTier`), updated `tierCapabilities` (`canManagePermissions`), updated `seatCapabilityOverrides` (`canManagePermissions`), updated `scoringMembers` (`roleTier: MemberRoleTier`).

- [ ] **Step 1: Update `scripts/check-migrations.mjs` to assert `0009` invariants**
  Verify `drizzle/0009_authority_hierarchy_and_member_rbac.sql` includes:
  - `_mig_seat_allowed_units`, `_mig_seat_capability_overrides` staging before rebuilding `office_seats`
  - `'eb_vp'`, `'eb_secgen'`, `'eb_treasurer'`, `'general_assistant'`, `'coordinator'`, `'member'`
  - `can_manage_permissions`
  - `role_tier` on `scoring_members`
  - `member_capability_overrides`
  - `'MEMBER_ROLE'`, `'MEMBER_OVERRIDE'` in `seat_audit_log`

- [ ] **Step 2: Run migration check to verify it fails**
  Run: `pnpm check:migrations`
  Expected: FAIL (missing `0009_authority_hierarchy_and_member_rbac.sql`).

- [ ] **Step 3: Write `drizzle/0009_authority_hierarchy_and_member_rbac.sql`**
  Follow the exact 7 steps from Spec §7:
  1. Stage `seat_allowed_units` → `_mig_seat_allowed_units` and `seat_capability_overrides` → `_mig_seat_capability_overrides`.
  2. Rebuild `office_seats` with expanded `tier` CHECK (`'eb_president','eb_vp','eb_secgen','eb_treasurer','officer_sd_ops','officer_sc','officer_sd'`), mapping `VP` → `eb_vp`, `SecGen` → `eb_secgen`, `TREAS` → `eb_treasurer`.
  3. Rebuild `tier_capabilities` with all 10 visible tiers + `can_manage_permissions`, preserving existing officer/president rows where applicable and seeding `eb_president` (admin ON, scoring approve/private OFF), `eb_vp` (admin OFF), `eb_secgen` (admin ON, all 4 scoring ON), `eb_treasurer` (admin OFF), `officer_*` (admin OFF), `general_assistant` / `coordinator` / `member` (all 0).
  4. Restore `seat_allowed_units` from `_mig_seat_allowed_units`; rebuild `seat_capability_overrides` with `can_manage_permissions` (NULL default) and restore from `_mig_seat_capability_overrides`; drop `_mig_*` tables.
  5. `ALTER TABLE scoring_members ADD COLUMN role_tier TEXT NOT NULL DEFAULT 'member' CHECK (role_tier IN ('general_assistant', 'coordinator', 'member'));` + index `idx_scoring_members_role_tier`.
  6. `CREATE TABLE IF NOT EXISTS member_capability_overrides (...)` with all 12 nullable integer capability columns + `updated_at`.
  7. Rebuild `seat_audit_log` expanding `target_type` CHECK with `'MEMBER_ROLE'`, `'MEMBER_OVERRIDE'` and recreate `idx_seat_audit_target`.

- [ ] **Step 4: Update `admin.table.ts`, `scoring.table.ts`, and `src/server/core/db/schema.ts`**
  Add `canManagePermissions` to `tierCapabilities` and `seatCapabilityOverrides`, narrow `officeSeats.tier` to `OfficialSeatTier`, add `roleTier` to `scoringMembers`, add and export `memberCapabilityOverrides`.

- [ ] **Step 5: Verify migration check passes**
  Run: `pnpm check:migrations`
  Expected: PASS.

- [ ] **Step 6: Commit**
  ```bash
  git add drizzle/0009_authority_hierarchy_and_member_rbac.sql src/server/modules/admin/admin.table.ts src/server/modules/scoring/scoring.table.ts src/server/core/db/schema.ts scripts/check-migrations.mjs
  git commit -m "feat(db): add authority hierarchy tiers, can_manage_permissions, and member RBAC migration"
  ```

---

### Task 3: Seat & Member Session Resolver

**Files:**
- Modify: `src/server/core/auth/seat-resolver.ts`
- Modify: `src/server/core/auth/seat-resolver.test.ts`

**Interfaces:**
- Consumes: `resolveEffectiveCapabilities`, `getCapabilitiesForTier`, `SUPER_ADMIN_SEAT_CODE` from `@shared/constants`; `memberCapabilityOverrides`, `scoringMembers` from `../db/schema`
- Produces:
  - Updated `RegistryMemberSnapshot` including `roleTier?: MemberRoleTier`
  - Updated `SeatPolicySnapshot` including `memberTierPolicy?: Partial<ConfigurableCapabilities> | null`, `memberOverride?: NullableConfigurableCapabilities | null`
  - `resolveSeatUserFromSnapshot(identity, snapshot)` & `resolveSeatUser(db, env, identity)`

- [ ] **Step 1: Update & extend `src/server/core/auth/seat-resolver.test.ts` with failing tests**
  Add assertions for:
  - `super_admin` always resolves all 13 capabilities `true` including `canManagePermissions` and `canSeeSuperAdmin`.
  - Dual-identity (same email in active `office_seats` and `scoring_members`): Official Seat tier and capabilities win, while `memberId` is still populated (Review Focus #1).
  - Member with `roleTier: 'general_assistant'` and `memberOverride: { canBookSlots: true, canManageConfig: true }` resolves those capabilities via `resolveEffectiveCapabilities` while keeping `canSeeSuperAdmin: false`.
  - Member with `roleTier: 'coordinator'` and no overrides resolves all capabilities `false`.
  - Update existing `SecGen` / `VP` fixtures to `eb_secgen` / `eb_vp`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `pnpm vitest run src/server/core/auth/seat-resolver.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Update `src/server/core/auth/seat-resolver.ts`**
  - Read `roleTier: scoringMembers.roleTier` in `registryMember` queries (fallback safely to `'member'` if missing in older test snapshots).
  - When no active `office_seats` row exists and `registryMember` is active, fetch `tierCapabilities` for `member.roleTier` and `memberCapabilityOverrides` for `member.id`, and resolve capabilities through `resolveEffectiveCapabilities({ tier: member.roleTier, tierPolicy, seatOverride: memberOverride, lcConfig })`.
  - Keep `office_seats` resolution taking strict precedence over `registryMember` (while preserving `memberId`).

- [ ] **Step 4: Run test to verify it passes**
  Run: `pnpm vitest run src/server/core/auth/seat-resolver.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add src/server/core/auth/seat-resolver.ts src/server/core/auth/seat-resolver.test.ts
  git commit -m "feat(auth): resolve member role tiers and per-member capability overrides with seat precedence"
  ```

---

### Task 4: Admin Repository & Service Authority Enforcement

**Files:**
- Modify: `src/server/modules/admin/admin.repository.ts`
- Modify: `src/server/modules/admin/admin.service.ts`
- Modify: `src/server/modules/admin/admin.service.test.ts`

**Interfaces:**
- Consumes: `canActorManageTargetTier`, `canActorChangeMemberRole`, `findEscalatedCapabilities`, `isImmutableTarget`, `hasAdminAccess`, `resolveEffectiveCapabilities` from `@shared/domain/authority`
- Produces:
  - `IAdminRepository` / `D1AdminRepository` / `InMemoryAdminRepository` methods:
    - `listMembersWithAccess(query: AdminMembersQuery): Promise<AdminMemberRecord[]>`
    - `findMemberAccessById(memberId: string): Promise<AdminMemberRecord | null>`
    - `updateMemberRoleAtomic(cmd: UpdateMemberRoleAtomicCommand): Promise<AdminMemberRecord>`
    - `upsertMemberOverrideAtomic(cmd: UpsertMemberOverrideAtomicCommand): Promise<MemberOverrideRecord>`
    - `deleteMemberOverrideAtomic(cmd: DeleteMemberOverrideAtomicCommand): Promise<void>`
    - `listMemberOverrides(): Promise<MemberOverrideRecord[]>`
    - `findMemberOverride(memberId: string): Promise<MemberOverrideRecord | null>`
  - `AdminService` methods:
    - `getPermissionsOverview(actor)` (returns `{ lcConfig, tiers, seats, adminHolders }`)
    - `listMembersAccess(query, actor)`
    - `updateMemberRole(memberId, input, actor, requestId)`
    - `updateMemberOverride(memberId, input, actor, requestId)`
    - `resetMemberOverride(memberId, reason, actor, requestId)`
    - Updated `updateTierPolicy`, `updateSeatOverride`, `resetSeatOverride` (guarded by `canManagePermissions`) and `updateSeat`, `updateSeatScope` (guarded by `canManageSeats`), all enforcing dominance, anti-escalation, and immutable SuperAdmin guard.

- [ ] **Step 1: Update & expand `src/server/modules/admin/admin.service.test.ts` with failing tests**
  Assert:
  - Initial `eb_vp` and `eb_treasurer` actors are denied `getPermissionsOverview`, `listSeats`, `updateTierPolicy`, `updateSeat`, and `listMembersAccess`.
  - `eb_secgen` (rank 60) succeeds editing `TREAS` (`eb_treasurer`, 50), `LPO` (`officer_sc`, 40), and members (`member` → `coordinator` → `general_assistant`), and fails with `403 ForbiddenError` editing `eb_vp` (70), `eb_president` (80), `eb_secgen` (60), or `SUPER_ADMIN` (100) (Review Focus #2).
  - `eb_president` (rank 80) fails with `403 ForbiddenError` when trying to grant `canApproveScores: true` to `TREAS` or a member (anti-escalation), succeeds revoking `canBookSlots: false` on `TREAS`, and fails editing `eb_president` itself (Review Focus #3).
  - Delegated `general_assistant` (30) with `canManagePermissions: true` fails with `403` when trying to promote a `member` (10) to `general_assistant` (30) (Review Focus #2).
  - `super_admin` succeeds editing `eb_president` capabilities (including revoking `canManageSeats`), requires a ≥ 3-char `reason`, and remains masked in `listAuditLogs` for non-SuperAdmin viewers.
  - `getPermissionsOverview` includes `adminHolders` containing active seats/members with `hasAdminAccess === true` and never includes `SUPER_ADMIN`.
  - `listMembersAccess` marks a member whose email matches an active seat with `linkedSeatCode`.
  - `updateMemberOverride` and `resetMemberOverride` write `MEMBER_OVERRIDE` audit entries; `updateMemberRole` writes `MEMBER_ROLE` audit entries.

- [ ] **Step 2: Run test to verify it fails**
  Run: `pnpm vitest run src/server/modules/admin/admin.service.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement repository methods in `src/server/modules/admin/admin.repository.ts`**
  Add `canManagePermissions` to tier policy and seat override read/write mappings. Implement `listMembersWithAccess`, `findMemberAccessById`, `updateMemberRoleAtomic`, `listMemberOverrides`, `findMemberOverride`, `upsertMemberOverrideAtomic`, and `deleteMemberOverrideAtomic` on both `D1AdminRepository` (using `db.batch` for atomicity with `seatAuditLogs`) and `InMemoryAdminRepository` (with optional `seedMembers`).

- [ ] **Step 4: Implement dominance, anti-escalation, and member governance in `src/server/modules/admin/admin.service.ts`**
  - Guard `getPermissionsOverview`, `updateTierPolicy`, `updateSeatOverride`, `resetSeatOverride`, `listMembersAccess`, `updateMemberRole`, `updateMemberOverride`, `resetMemberOverride` with `canManagePermissions`.
  - In every mutation targeting a tier, seat, or member: check `isImmutableTarget`, check `canActorManageTargetTier` (and `canActorChangeMemberRole` for role changes), and check `findEscalatedCapabilities` (throwing `ForbiddenError` listing the escalated keys).
  - Remove `assertPresidentCapabilitiesNotDisabled` and `PRESIDENT_LOCKED_CAPABILITIES`.
  - Compute `adminHolders` in `getPermissionsOverview` from seats and members with `hasAdminAccess(effectiveCapabilities) === true`.
  - Populate `linkedSeatCode` in `listMembersAccess` by matching lowercased member emails against active `office_seats`.

- [ ] **Step 5: Run test to verify it passes**
  Run: `pnpm vitest run src/server/modules/admin/admin.service.test.ts`
  Expected: PASS.

- [ ] **Step 6: Commit**
  ```bash
  git add src/server/modules/admin/admin.repository.ts src/server/modules/admin/admin.service.ts src/server/modules/admin/admin.service.test.ts
  git commit -m "feat(admin): enforce downward-only dominance, anti-escalation, and member RBAC in AdminService"
  ```

---

### Task 5: Route Security Hardening, CSRF, Session Revocation & Cross-Module Policy Unification

**Files:**
- Modify: `src/server/modules/admin/admin.routes.ts`
- Modify: `src/server/modules/admin/admin.routes.test.ts`
- Modify: `src/server/modules/scoring/scoring.policy.ts`
- Modify: `src/server/modules/scoring/scoring.routes.ts`
- Modify: `src/server/modules/scoring/scoring.routes.test.ts`
- Modify: `src/server/modules/scoring/services/scoring-registry.service.ts`
- Modify: `src/server/modules/scoring/repositories/scoring.repository.types.ts`
- Modify: `src/server/modules/scoring/repositories/d1-scoring.repository.ts`
- Modify: `src/server/modules/scoring/repositories/in-memory-scoring.repository.ts`
- Modify: `src/server/modules/assistant/assistant.policy.ts`
- Modify: `src/server/modules/assistant/context/user-context.ts`
- Modify: `src/server/modules/assistant/assistant.test.ts`
- Modify: `src/server/modules/assistant/assistant-ingestion.test.ts`
- Modify: `src/server/modules/calendar/calendar.policy.ts`
- Modify: `src/server/modules/calendar/calendar.routes.ts`
- Modify: `src/server/modules/calendar/calendar.routes.test.ts`
- Modify: `src/server/modules/calendar/calendar.service.test.ts`

**Interfaces:**
- Consumes: `AdminService` member/permission methods (Task 4); `requireSameOrigin` from `../../core/middleware/security-headers`; `requireCapability` from `../../core/middleware/require-role`
- Produces:
  - New admin HTTP routes: `GET /api/v1/admin/members`, `PATCH /api/v1/admin/members/:memberId/role`, `PATCH /api/v1/admin/permissions/members/:memberId`, `DELETE /api/v1/admin/permissions/members/:memberId`
  - CSRF-protected mutating `/api/v1/admin/*` and `/api/v1/scoring/admin/*` routes
  - Capability-only scoring, assistant, and calendar authorization with zero split-brain `isScoreAuthoritySeat` / `requireSeat()` blocks

- [ ] **Step 1: Add failing security boundary tests**
  - `admin.routes.test.ts`: Test `401` on all new member endpoints when unauthenticated; test `403` when a mutating admin request omits both `Origin` and `Sec-Fetch-Site: same-origin` (Review Focus #5).
  - `scoring.routes.test.ts`: Test `403` CSRF rejection on mutating `/api/v1/scoring/admin/*` without same-origin header (Review Focus #5).
  - `calendar.routes.test.ts`: Verify unauthenticated `401` and that calendar mutation routes accept delegated `member` / `general_assistant` actors holding `canBookSlots` (Review Focus #4).
  - `scoring.service.test.ts` / `scoring-registry`: Verify `updateMember` revokes active Better Auth sessions atomically when `email` changes or `isActive` becomes `false` (Review Focus #5).

- [ ] **Step 2: Run targeted tests to verify they fail**
  Run: `pnpm vitest run src/server/modules/admin/admin.routes.test.ts src/server/modules/scoring/scoring.routes.test.ts src/server/modules/calendar/calendar.routes.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Update `admin.routes.ts`**
  - Switch `/permissions` routes to `requireCapability('canManagePermissions')`.
  - Add `requireSameOrigin()` to all `POST`, `PATCH`, `PUT`, `DELETE` routes.
  - Add `GET /members`, `PATCH /members/:memberId/role`, `PATCH /permissions/members/:memberId`, `DELETE /permissions/members/:memberId`.

- [ ] **Step 4: Unify `scoring.policy.ts`, `scoring.routes.ts`, and member session revocation**
  - Remove `isScoreAuthoritySeat` from `scoring.policy.ts`; rely strictly on `user.tier === 'super_admin' || Boolean(user.capabilities.canApproveScores)` (and similarly `canLogPrivateScores`).
  - Add `requireSameOrigin()` to all mutating `/admin/*` routes in `scoring.routes.ts`.
  - Update `updateMemberAtomic` signature across `scoring.repository.types.ts`, `d1-scoring.repository.ts`, `in-memory-scoring.repository.ts`, and `scoring-registry.service.ts` to accept `revokeSessionsForEmail?: string` and delete matching rows in `sessions` (via `users` subquery) inside `db.batch(...)` whenever a member's email changes or `isActive` is set to `false`. Also allow updating `roleTier` only via the dominance-checked admin route (omit `roleTier` mutation from `ScoringRegistryService.updateMember` or guard it with `canActorChangeMemberRole`).

- [ ] **Step 5: Unify `assistant.policy.ts`, `user-context.ts`, and `calendar.policy.ts` / `calendar.routes.ts`**
  - Remove `isScoreAuthoritySeat` from `assistant.policy.ts` and `user-context.ts`; check `user.tier === 'super_admin' || Boolean(user.capabilities.canApproveScores)` / `canLogPrivateScores`.
  - In `calendar.routes.ts`, replace `requireSeat()` on `POST /slots`, `PATCH /slots/:id`, `POST /slots/:id/queue-relocation`, `POST /slots/:id/relocate`, `DELETE /slots/:id` with `requireCapability('canBookSlots')` (or `requireAuthenticated()` where `CalendarService` already enforces `canMutateSlot` / `canBookSlots` — use `requireCapability('canBookSlots')` on `POST /slots` and `requireAuthenticated()` on slot updates/relocations/cancellations so delegated admins with `canMutateAnySlot` also pass).
  - In `calendar.policy.ts`, update `canViewManagedFields(user)` to return `Boolean(user && (isOfficialSeatTier(user.tier) || user.tier === 'super_admin' || user.capabilities.canBookSlots || user.capabilities.canMutateAnySlot || hasAdminAccess(user.capabilities)))`.
  - Update deprecated `'eb'` tier references in test fixtures (`assistant.test.ts`, `assistant-ingestion.test.ts`, `calendar.service.test.ts`, `scoring.service.test.ts`) to `'eb_vp'` / `'eb_secgen'`.

- [ ] **Step 6: Run server test suite**
  Run: `pnpm vitest run src/server`
  Expected: PASS.

- [ ] **Step 7: Commit**
  ```bash
  git add src/server/modules/admin/admin.routes.ts src/server/modules/admin/admin.routes.test.ts src/server/modules/scoring src/server/modules/assistant src/server/modules/calendar
  git commit -m "fix(security): enforce CSRF, member session revocation, and capability-only policies across modules"
  ```

---

### Task 6: Client API, Module Registry & Cross-Module UI Capability Alignment

**Files:**
- Modify: `src/client/app/modules.registry.ts`
- Modify: `src/client/modules/admin/api/admin.queries.ts`
- Modify: `src/client/modules/scoring/pages/ScoringShellPage.tsx`
- Modify: `src/client/modules/scoring/pages/ScoreHistoryView.tsx`
- Modify: `src/client/modules/scoring/components/MemberProfileModal.tsx`
- Modify: `src/client/modules/scoring/components/ScoringExportModal.tsx`
- Modify: `src/client/modules/assistant/components/NourPanel.tsx`

**Interfaces:**
- Consumes: `@shared/types` (`AdminMemberAccessView`, `UpdateMemberRoleInput`, `UpdateMemberOverrideInput`, `AdminMembersQuery`, `PermissionsOverviewResponse`)
- Produces:
  - `adminKeys.members(query)`
  - `fetchAdminMembers(query)`, `updateAdminMemberRole(memberId, input)`, `updateAdminMemberOverride(memberId, input)`, `resetAdminMemberOverride(memberId, reason)`
  - Updated `OS_MODULES` `admin` entry requiring any of `ADMIN_DASHBOARD_CAPABILITIES` (`canManagePermissions`, `canManageConfig`, `canManageSeats`, `canManageOrgUnits`)

- [ ] **Step 1: Update `src/client/app/modules.registry.ts`**
  Import `ADMIN_DASHBOARD_CAPABILITIES` from `@shared/constants` and use it as `requiredAnyCapabilities` for the `admin` module.

- [ ] **Step 2: Extend `src/client/modules/admin/api/admin.queries.ts`**
  Add `members` key and the 4 typed member governance API helpers (`fetchAdminMembers`, `updateAdminMemberRole`, `updateAdminMemberOverride`, `resetAdminMemberOverride`).

- [ ] **Step 3: Remove `isScoreAuthoritySeat` hardcoding in Scoring & Assistant UI**
  In `ScoringShellPage.tsx`, `ScoreHistoryView.tsx`, `MemberProfileModal.tsx`, `ScoringExportModal.tsx`, and `NourPanel.tsx`: replace `isScoreAuthoritySeat(user) && Boolean(user?.capabilities.X)` with `Boolean(user?.capabilities.X)` so UI matches server capability resolution cleanly.

- [ ] **Step 4: Run typecheck & lint**
  Run: `pnpm typecheck && pnpm lint`
  Expected: PASS (0 errors).

- [ ] **Step 5: Commit**
  ```bash
  git add src/client/app/modules.registry.ts src/client/modules/admin/api/admin.queries.ts src/client/modules/scoring/pages/ScoringShellPage.tsx src/client/modules/scoring/pages/ScoreHistoryView.tsx src/client/modules/scoring/components/MemberProfileModal.tsx src/client/modules/scoring/components/ScoringExportModal.tsx src/client/modules/assistant/components/NourPanel.tsx
  git commit -m "refactor(client): align module registry and scoring/assistant UI with capability-only RBAC"
  ```

---

### Task 7: Pretty Governance UI Redesign (`/admin`)

**Files:**
- Modify: `src/client/modules/admin/pages/AdminPage.tsx`
- Modify: `src/client/modules/admin/components/PermissionsMatrixPanel.tsx`
- Create: `src/client/modules/admin/components/MemberAccessPanel.tsx`
- Modify: `src/client/modules/admin/components/SeatRowCard.tsx`
- Modify: `src/client/modules/admin/components/GovernanceAuditPanel.tsx`

**Interfaces:**
- Consumes: `admin.queries.ts` helpers (Task 6); `getTierRank`, `canActorManageTargetTier`, `canActorChangeMemberRole`, `TIER_LABELS`, `TIER_RANKS`, `CONFIGURABLE_CAPABILITIES`, `MEMBER_ROLE_TIERS`, `ADMIN_DASHBOARD_CAPABILITIES` from `@shared/constants`; `BottomSheet`, `Badge`, `Button`, `useSlidingPill`
- Produces: Redesigned `/admin` Governance Control Center with lazy-loaded `MemberAccessPanel`.

- [ ] **Step 1: Redesign `AdminPage.tsx`**
  - Show current user's role badge and authority rank (`System · Platform` for `super_admin`, otherwise `<seatCode or label> · Rank <N>`).
  - Add **"Who Has Admin Access"** overview strip rendering gold chips from `permissionsQuery.data?.adminHolders` (with a subtle dot for custom overrides).
  - Gate tabs individually: `Access & Permissions` (`canManagePermissions`), `LC Controls` (`canManageConfig`), `Official Seats` (`canManageSeats`), `Org Units` (`canManageOrgUnits`), `Audit Log` (`canManageConfig`).
  - Default `selectedTab` to the first visible tab.

- [ ] **Step 2: Redesign `PermissionsMatrixPanel.tsx`**
  - Replace the cramped 11-column horizontal table with a clean **3-sub-view switcher** (`Authority Ladder`, `Official Seats`, `Local Team & Members`).
  - **Authority Ladder sub-view:** Vertical rank-ordered cards showing tier label, rank chip, Admin Access badge, and capabilities grouped into **Governance**, **Calendar**, and **Scoring**. Tiers where `!canActorManageTargetTier(actor.tier, policy.tier)` show **"Higher Authority · Locked"** and disable toggles. Capabilities the actor does not personally hold display locked with tooltip explaining why (anti-escalation UX).
  - **Official Seats sub-view:** Searchable cards with rank badge, "Admin Access" chip, grouped capability toggles, gold dot for overrides, "Reset to Tier" button, and lock state for equal/higher seats.
  - **Local Team & Members sub-view:** Lazy-load `MemberAccessPanel` with `React.lazy` + `Suspense` to respect async chunk budgets.

- [ ] **Step 3: Create `src/client/modules/admin/components/MemberAccessPanel.tsx`**
  - Filter pills: `All`, `General Assistants`, `Coordinators`, `Members`, `Custom Access`.
  - Live search input (name, email, org unit).
  - Member rows showing name, email, org unit badge, inline `roleTier` selector (`Member` / `Coordinator` / `General Assistant`, disabling options where `!canActorChangeMemberRole`), `Holds Seat: <code>` badge for dual-identity accounts, custom override indicator, and "Permissions" button.
  - Slide-over `BottomSheet` drawer displaying grouped toggles (`Governance`, `Calendar`, `Scoring`) with a prominent amber warning banner whenever toggling a Governance capability ON, anti-escalation lock states, `super_admin` audit reason field, and "Reset to Role Defaults" action.

- [ ] **Step 4: Update `SeatRowCard.tsx` and `GovernanceAuditPanel.tsx`**
  - In `SeatRowCard.tsx`: accept `canManageThisSeat: boolean` prop; show "Higher Authority · Locked" badge and disable inputs/toggle when `false`.
  - In `GovernanceAuditPanel.tsx`: add `MEMBER_ROLE` and `MEMBER_OVERRIDE` filter options.

- [ ] **Step 5: Build and verify bundle budgets**
  Run: `pnpm typecheck && pnpm lint && pnpm build && pnpm check:budgets`
  Expected: PASS with entry ≤ 115 kB gzip, all async chunks ≤ 40 kB gzip, CSS ≤ 12 kB gzip.

- [ ] **Step 6: Commit**
  ```bash
  git add src/client/modules/admin/pages/AdminPage.tsx src/client/modules/admin/components/PermissionsMatrixPanel.tsx src/client/modules/admin/components/MemberAccessPanel.tsx src/client/modules/admin/components/SeatRowCard.tsx src/client/modules/admin/components/GovernanceAuditPanel.tsx
  git commit -m "feat(admin-ui): redesign Governance Control Center with Authority Ladder and lazy-loaded Member Access panel"
  ```

---

### Task 8: Documentation Update & Full Verification

**Files:**
- Modify: `docs/ROLE_HIERARCHY.md`

- [ ] **Step 1: Update `docs/ROLE_HIERARCHY.md`**
  Update the role hierarchy diagram, rank table (including `eb_vp`, `eb_secgen`, `eb_treasurer`, `general_assistant`, `coordinator`, `member`), initial Admin Dashboard access, `canManagePermissions` capability, downward-only dominance, anti-escalation, and immutable hidden `super_admin` rules.

- [ ] **Step 2: Run full project verification suite**
  Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm check:migrations && pnpm build && pnpm check:budgets`
  Expected: All commands exit 0 with zero errors.

- [ ] **Step 3: Commit**
  ```bash
  git add docs/ROLE_HIERARCHY.md
  git commit -m "docs(governance): update role hierarchy spec for ranked authority ladder and member RBAC"
  ```
