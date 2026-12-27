# NVMSA OS — Authority Hierarchy, Security Refactor & Governance RBAC Design

**Date:** 2026-12-27  
**Status:** Approved  
**Applies To:** NVMSA OS (Platform Core, Content Calendar, Scoring Engine, Nour AI Assistant, Governance `/admin`)

---

## 1. Intent & Why

NVMSA OS originally granted governance powers (`canManageSeats`, `canManageOrgUnits`, `canManageConfig`, `canManageScoringRegistry`) to `eb_president` with hardcoded locks while locking `SecGen` out of `/admin`, scattered hardcoded `isScoreAuthoritySeat` (`seatCode === 'SecGen'`) and `requireSeat()` checks across modules, left general members unmanageable, lacked fail-closed CSRF (`requireSameOrigin()`) on admin endpoints, and did not model NVMSA's real local/core team hierarchy (**General Assistants** and **Coordinators**).

This design establishes a clean, single-source-of-truth Authority Ladder and full RBAC system (refactored per `.agents/skills/refactor`) so that:

1. **SuperAdmin** (hidden, configured strictly via Worker secret `SUPER_ADMIN_EMAIL`) sits above the entire platform, sees everything by default, and cannot be weakened by any user, API call, or DB row.
2. **Initial Admin Dashboard access** is **ON** for **SuperAdmin**, **President (`PRES`)**, and **Secretary General (`SecGen`)**, and **OFF** for everyone else (`VP`, `Treasurer`, Officers, General Assistants, Coordinators, Members) until explicitly granted.
3. **Downward-only authority** prevents any lower rank from viewing, editing, or revoking a higher or equal rank, and prevents self-escalation.
4. **General Assistants** (higher than Coordinators), **Coordinators**, and **General Members** are first-class manageable roles with per-person permission overrides and a clear Governance UI.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Enforce NVMSA's strict **Authority Ladder** consistently across API routes, domain services, D1 schema, policies, and client UI.
- Guarantee **SuperAdmin** (`SUPER_ADMIN_EMAIL`) is hidden, immutable at code level, sees all data and private pillars by default, and can edit any role, seat, member, or permission.
- Ship initial Admin Dashboard access **ON** for **SuperAdmin**, **President (`PRES`)**, and **SecGen (`SecGen`)**, and **OFF** for everyone else until granted.
- Add **General Assistants** (rank 30, higher than Coordinators), **Coordinators** (rank 20), and **General Members** (rank 10) as manageable roles with per-member permission overrides.
- Refactor governance/authority logic into a pure, zero-dependency shared domain module (`src/shared/domain/authority/`) with no scattered hardcoded seat/tier checks.
- Redesign `/admin` into a clear Governance Control Center matching NVMSA OS's Warm Obsidian & Hibis Solar Gold design system.

### Non-Goals
- Building a runtime custom-role-name / arbitrary-rank creator (the fixed, extensible NVMSA hierarchy is simpler and safer to audit).
- Changing the Google OAuth / Better Auth login mechanism.

### Anti-Goals
- Never expose `super_admin` in directories, role pickers, seat lists, or non-SuperAdmin audit logs.
- Never allow split-brain permissions where the UI displays "Allowed" while the backend rejects with `403`.
- Never break existing D1 data in `office_seats`, `seat_allowed_units`, `seat_capability_overrides`, `scoring_members`, or `seat_audit_log`.

---

## 3. Constraints

- **Runtime & Storage:** Cloudflare Workers + Hono + D1 (SQLite) with Drizzle ORM.
- **Migrations:** Strictly additive, forward-only SQL migrations (`drizzle/0009_authority_hierarchy_and_member_rbac.sql`), verified by `scripts/check-migrations.mjs`.
- **Bundle Budgets (`scripts/check-bundle-budget.mjs`):**
  - Entry bundle: target ≤ `108 kB` gzip, hard limit ≤ `115 kB` gzip.
  - Async chunks: target ≤ `32 kB` gzip, hard limit ≤ `40 kB` gzip.
  - CSS: hard limit ≤ `12 kB` gzip.
- **Visual System:** Warm Obsidian & Hibis Solar Gold tokens in `src/client/index.css` (`--color-paper`, `--color-surface`, `--color-brand`, Chivo Variable + Chivo Mono).
- **Refactor Discipline:** Follow `.agents/skills/refactor` — small focused modules, named constants, guard clauses, strict types, zero dead code, tests preserving invariants at every step.

---

## 4. Approaches Considered

| Approach | Description | Tradeoff | Decision |
| --- | --- | --- | --- |
| **Approach 1 — Unified Authority Engine + Full Local/Core Team & Member RBAC** | Extract `src/shared/domain/authority/`, split EB tiers by rank, add `general_assistant` & `coordinator` tiers + `member_capability_overrides`, harden CSRF/session revocation, and redesign `/admin` with lazy-loaded panels. | More upfront work across schema, server, and UI, but produces a single auditable foundation ready for future NVMSA growth. | **Chosen** |
| **Approach 2 — Official Seats Only Now, Local Team & Members Later** | Fix rank ladder and security bugs for the 13 official seats only; defer General Assistants, Coordinators, and per-member permissions. | Faster short-term, but leaves members/local team unmanageable and requires a second refactor later. | Rejected |
| **Approach 3 — Dynamic Custom-Roles Builder** | Replace fixed tiers with DB-driven custom role names and runtime numeric ranks. | Maximum flexibility, but high complexity and misconfiguration risk for a well-defined org chart. | Rejected |

---

## 5. Authority Ladder & Single Source of Truth

Extract a pure, zero-dependency domain module at `src/shared/domain/authority/`:
- `ranks.ts`: `SEAT_TIERS`, `VISIBLE_SEAT_TIERS`, `OFFICIAL_SEAT_TIERS`, `MEMBER_ROLE_TIERS`, `TIER_RANKS`, `TIER_LABELS`, `getTierRank()`, `isHigherOrEqualRank()`, `isOfficialSeatTier()`.
- `capabilities.ts`: `CONFIGURABLE_CAPABILITIES`, `CAPABILITY_GROUPS`, `ADMIN_DASHBOARD_CAPABILITIES`, `CAPABILITY_BY_TIER`, `getCapabilitiesForTier()`, `hasAdminAccess()`, `isTierAffectedByOfficerFreeze()`, `resolveEffectiveCapabilities()`.
- `dominance.ts`: `canActorManageTargetTier()`, `canActorChangeMemberRole()`, `canActorGrantCapabilities()`, `assertSuperAdminImmutableTarget()`.
- `index.ts`: barrel exports.

Re-export from `src/shared/constants/roles.ts` so existing `@shared/constants` imports continue working cleanly without breaking consumers.

| Rank | Tier Key | Display Label | Initial Admin Dashboard | Default Capabilities Highlights |
| :---: | --- | --- | :---: | --- |
| **100** | `super_admin` *(hidden)* | Platform Maintenance *(masked)* | **ON (Always)** | **All 13 capabilities immutable in code** (`canSeeSuperAdmin: true`, sees all private scores, scorecards, audits, and admin controls) |
| **80** | `eb_president` | President (`PRES`) | **ON** | All 4 Governance + All 4 Calendar + Submit Scoring + Score Registry |
| **70** | `eb_vp` | Vice President (`VP`) | OFF | All 4 Calendar + Submit Scoring |
| **60** | `eb_secgen` | Secretary General (`SecGen`) | **ON** | All 4 Governance + All 4 Calendar + **All 4 Scoring** (Submit, Approve, Private Pillars, Registry) |
| **50** | `eb_treasurer` | Treasurer (`TREAS`) | OFF | All 4 Calendar + Submit Scoring |
| **40** | `officer_sd_ops` | Calendar Ops Lead (`PNSDD`) | OFF | All 4 Calendar + Submit Scoring *(same authority rank as all officers)* |
| **40** | `officer_sc` | Standing Committee Officer | OFF | Book Own Unit + Submit Scoring |
| **40** | `officer_sd` | Support Division Director | OFF | Book Own Unit + Submit Scoring |
| **30** | `general_assistant` | General Assistant *(Local/Core Team)* | OFF | All OFF initially *(editable per tier or per person)* |
| **20** | `coordinator` | Coordinator *(Local/Core Team)* | OFF | All OFF initially *(editable per tier or per person)* |
| **10** | `member` | General Member | OFF | All OFF initially *(editable per tier or per person)* |

### Capabilities (12 Configurable + 1 Hidden Immutable)
- **Governance (4):**
  - `canManagePermissions` *(NEW — split from `canManageConfig`)*: Edit roles, Admin Dashboard access, and permissions for strictly lower ranks.
  - `canManageSeats`: Reassign official seat emails, active state, and org-unit scopes for strictly lower ranks.
  - `canManageOrgUnits`: Create/edit committees, divisions, and board units.
  - `canManageConfig`: Control LC operational switches (booking freeze, scoring period/mode) and view governance audit logs.
- **Calendar (4):** `canBookSlots`, `canBookAnyUnit`, `canMutateAnySlot`, `canBackfillPastDates`
- **Scoring (4):** `canSubmitScoringBatch`, `canApproveScores`, `canLogPrivateScores`, `canManageScoringRegistry`
- **Hidden System (1):** `canSeeSuperAdmin` (`true` ONLY for `super_admin`)

**Admin Dashboard Access:** Any user holding at least one Governance capability (`ADMIN_DASHBOARD_CAPABILITIES`: `canManagePermissions`, `canManageSeats`, `canManageOrgUnits`, `canManageConfig`) unlocks `/admin`, seeing **only** the tabs they have permission for.

### Policy Resolution Chain (`resolveEffectiveCapabilities`)
1. `tier === 'super_admin'` → immediate immutable short-circuit returning all 13 capabilities `true`.
2. Tier baseline (`CAPABILITY_BY_TIER[tier]` overlaid with DB `tier_capabilities[tier]`).
3. Global LC officer freeze guard (`lc_config.officerBookingEnabled === false` disables `canBookSlots` for tiers where `isTierAffectedByOfficerFreeze(tier, lcConfig)` is true).
4. Explicit per-seat or per-member override (`seat_capability_overrides` or `member_capability_overrides`; boolean overrides win over tier/freeze, `null` inherits).
5. Force `canSeeSuperAdmin = false` for every non-`super_admin` tier.

---

## 6. Security Invariants (Bug Fixes & Hardening)

1. **Immutable Hidden SuperAdmin:**
   - `SUPER_ADMIN_EMAIL` stays exclusively in Cloudflare Worker secrets (never in D1, never editable via HTTP).
   - `resolveEffectiveCapabilities`, `resolveSeatUserFromSnapshot`, and every policy short-circuit `tier === 'super_admin'` before reading overrides or policies, returning all capabilities `true` (`canSeeSuperAdmin: true`).
   - All admin mutation endpoints unconditionally reject any request targeting `SUPER_ADMIN` or `super_admin` (`403 Forbidden`).
   - Non-SuperAdmin viewers never see `super_admin` in seat lists, directories, or audit logs (masked as `system` / `Platform Maintenance`).
2. **Strict Downward-Only Dominance (`canActorManageTargetTier`):**
   - Non-SuperAdmin actors can only edit tiers, official seats, or members with `getTierRank(targetTier) < getTierRank(actorTier)`.
   - When changing a member's `role_tier` (`member` ↔ `coordinator` ↔ `general_assistant`), the actor must strictly outrank **both** the member's current tier and the target tier.
   - `SecGen` (60) can edit `TREAS` (50), Officers (40), General Assistants (30), Coordinators (20), and Members (10) — never `PRES` (80), `VP` (70), or `SecGen` (60) itself.
   - `PRES` (80) can edit `VP` (70), `SecGen` (60), `TREAS` (50), Officers (40), General Assistants (30), Coordinators (20), and Members (10) — never `PRES` (80) itself or `SuperAdmin` (100).
   - `SuperAdmin` (100) can edit all visible tiers, seats, and members.
3. **Anti-Privilege-Escalation Ceiling (`canActorGrantCapabilities`):**
   - Non-SuperAdmin actors can never grant (`true`) a capability they do not personally hold (e.g., `PRES` cannot grant `canApproveScores` unless `SuperAdmin` grants it to `PRES` first).
   - Revoking (`false`) or resetting (`null`) on a strictly lower target is permitted when the actor holds `canManagePermissions`.
4. **Zero Split-Brain Permissions:**
   - Remove hardcoded `isScoreAuthoritySeat` (`seatCode === 'SecGen'`) gating from `scoring.policy.ts`, `assistant.policy.ts`, `user-context.ts`, `ScoringShellPage.tsx`, `ScoreHistoryView.tsx`, `MemberProfileModal.tsx`, `ScoringExportModal.tsx`, and `NourPanel.tsx` — rely purely on capabilities (`canApproveScores`, `canLogPrivateScores`, `canManageScoringRegistry`).
   - Replace `requireSeat()` on mutating calendar routes (`POST /slots`, `PATCH /slots/:id`, `POST /slots/:id/queue-relocation`, `POST /slots/:id/relocate`, `DELETE /slots/:id`) with `requireCapability('canBookSlots')` / `requireAuthenticated()` + policy checks so a General Assistant, Coordinator, or Member explicitly granted booking permissions works end-to-end.
   - Update `defaultCalendarPolicy.canViewManagedFields(user)` so users holding any calendar/governance capability (not just official seats) see managed fields, while plain `member` users without elevated permissions still see the public view.
   - Update `requireCapability` in `require-role.ts` to keep `authOutcome === 'seat_revoked'` handling accurate.
5. **Fail-Closed CSRF & Member Session Revocation:**
   - Apply `requireSameOrigin()` to all mutating `/api/v1/admin/*` and `/api/v1/scoring/admin/*` endpoints.
   - Revoke Better-Auth `session` rows immediately when a `scoring_members` email changes or `isActive` is set to `false` (in both `ScoringRegistryService.updateMember` and atomic D1 batch in `D1ScoringRepository.updateMemberAtomic`).
6. **Admin Audit Reason:**
   - Keep mandatory `reason` (≥ 3 chars) for `super_admin` mutations on governance, calendar, and scoring actions so every platform action stays traceable (unmasked to `super_admin`, masked as `system` to others).

---

## 7. Database Migration (`drizzle/0009_authority_hierarchy_and_member_rbac.sql`)

Additive, zero-data-loss, forward-only SQLite/D1 migration:

1. **Stage FK child tables before rebuilding `office_seats`:**
   - Create temp copies `_mig_seat_allowed_units` and `_mig_seat_capability_overrides` from existing rows so `ON DELETE CASCADE` never destroys seat scopes or overrides when dropping/recreating `office_seats`.
2. **Rebuild `office_seats`:**
   - Expand `tier` CHECK constraint to `('eb_president', 'eb_vp', 'eb_secgen', 'eb_treasurer', 'officer_sd_ops', 'officer_sc', 'officer_sd')`.
   - Migrate rows mapping `VP` → `eb_vp`, `SecGen` → `eb_secgen`, `TREAS` → `eb_treasurer`.
   - Swap table (`DROP TABLE office_seats; ALTER TABLE office_seats_new RENAME TO office_seats;`).
3. **Rebuild `tier_capabilities`:**
   - Expand `tier` CHECK constraint to all 10 visible tiers (`eb_president`, `eb_vp`, `eb_secgen`, `eb_treasurer`, `officer_sd_ops`, `officer_sc`, `officer_sd`, `general_assistant`, `coordinator`, `member`).
   - Add column `can_manage_permissions INTEGER NOT NULL DEFAULT 0`.
   - Seed defaults:
     - `eb_president`: Governance (all 4 = 1), Calendar (all 4 = 1), `can_submit_scoring_batch = 1`, `can_manage_scoring_registry = 1`, `can_approve_scores = 0`, `can_log_private_scores = 0`.
     - `eb_vp`: Calendar (all 4 = 1), `can_submit_scoring_batch = 1`, Governance = 0.
     - `eb_secgen`: Governance (all 4 = 1), Calendar (all 4 = 1), Scoring (all 4 = 1).
     - `eb_treasurer`: Calendar (all 4 = 1), `can_submit_scoring_batch = 1`, Governance = 0.
     - `officer_sd_ops`: Calendar (all 4 = 1), `can_submit_scoring_batch = 1`, Governance = 0.
     - `officer_sc`, `officer_sd`: `can_book_slots = 1`, `can_submit_scoring_batch = 1`, rest = 0.
     - `general_assistant`, `coordinator`, `member`: all 12 = 0.
   - Preserve any existing custom values for unchanged tiers (`eb_president`, `officer_sd_ops`, `officer_sc`, `officer_sd`) while ensuring initial defaults above apply cleanly for the newly split EB tiers and `can_manage_permissions`.
4. **Restore `seat_allowed_units` and `seat_capability_overrides`:**
   - Restore `seat_allowed_units` from `_mig_seat_allowed_units`.
   - Add `can_manage_permissions` column when recreating `seat_capability_overrides` and restore from `_mig_seat_capability_overrides` (leaving `can_manage_permissions = NULL` to inherit from tier).
   - Drop temporary `_mig_*` tables.
5. **Add `role_tier` to `scoring_members`:**
   - `ALTER TABLE scoring_members ADD COLUMN role_tier TEXT NOT NULL DEFAULT 'member' CHECK (role_tier IN ('general_assistant', 'coordinator', 'member'));`
   - Add index `idx_scoring_members_role_tier ON scoring_members (role_tier, is_active)`.
6. **Create `member_capability_overrides`:**
   - Keyed by `member_id TEXT PRIMARY KEY NOT NULL REFERENCES scoring_members(id) ON DELETE CASCADE`.
   - All 12 nullable integer capability columns (`can_book_slots` through `can_manage_scoring_registry`, including `can_manage_permissions`) + `updated_at TEXT NOT NULL`.
7. **Expand `seat_audit_log.target_type`:**
   - Rebuild `seat_audit_log` preserving all rows, expanding CHECK to `('SEAT', 'SEAT_SCOPE', 'SEAT_OVERRIDE', 'TIER_POLICY', 'ORG_UNIT', 'LC_CONFIG', 'MEMBER_ROLE', 'MEMBER_OVERRIDE')`, and recreate `idx_seat_audit_target`.

---

## 8. API Surface (`/api/v1/admin/*`)

All mutating routes apply `requireSameOrigin()`.

| Method & Path | Guard | Purpose |
| --- | --- | --- |
| `GET /permissions` | `canManagePermissions` | Returns `{ lcConfig, tiers, seats, adminHolders }` for the Access & Permissions overview |
| `PATCH /permissions/tiers/:tier` | `canManagePermissions` | Update tier baseline (enforces downward-only dominance + anti-escalation) |
| `PATCH /permissions/seats/:seatCode` | `canManagePermissions` | Set/unset per-seat overrides (enforces dominance + anti-escalation + SuperAdmin immutable guard) |
| `DELETE /permissions/seats/:seatCode` | `canManagePermissions` | Reset seat overrides to tier defaults (enforces dominance) |
| `GET /members` | `canManagePermissions` | Searchable list of `scoring_members` with `roleTier`, `overrides`, `effectiveCapabilities`, `hasAdminAccess`, and `linkedSeatCode` (if same email holds an official seat) |
| `PATCH /members/:memberId/role` | `canManagePermissions` | Change member `roleTier` (`member` / `coordinator` / `general_assistant`; actor must outrank both current and target tiers) |
| `PATCH /permissions/members/:memberId` | `canManagePermissions` | Set/unset per-member capability overrides (dominance + anti-escalation) |
| `DELETE /permissions/members/:memberId` | `canManagePermissions` | Reset member overrides to tier defaults (dominance) |
| `GET /seats` | `canManageSeats` | List official seats (never includes `super_admin`) |
| `PATCH /seats/:seatCode` | `canManageSeats` | Reassign seat email or active status (dominance + immediate session revocation) |
| `PUT /seats/:seatCode/units` | `canManageSeats` | Update seat allowed org units (dominance) |
| `GET /org-units`, `POST /org-units`, `PATCH /org-units/:id` | `canManageOrgUnits` | Manage committees, divisions, board units |
| `GET /config`, `PATCH /config` | `canManageConfig` | Manage LC operational flags (booking freeze, scoring period/mode) |
| `GET /audit-logs` | `canManageConfig` | List governance audit trail (masks `super_admin` for non-SuperAdmin viewers) |

---

## 9. Governance UI (`/admin`)

Designed with Warm Obsidian & Hibis Solar Gold tokens (`panel`, `panel-glow`, `field`, `Badge`, `Button`, `BottomSheet`, `useSlidingPill`).

1. **Authority & Admin Access Summary Header:**
   - Displays current user's authority label & rank badge (e.g., `SecGen · Rank 60` or `System · Platform`).
   - Live **"Who Has Admin Access"** strip showing gold chips for every visible seat/member who currently holds any Admin Dashboard capability, with a dot indicator when granted via custom override.
2. **Tabs (only visible when user holds the matching capability):**
   - `Access & Permissions` (`canManagePermissions`) — 3 sub-views:
     - **Authority Ladder & Tier Defaults:** Vertical rank-ordered cards (replacing the cramped horizontal scroll table). Capabilities grouped into **Admin & Governance**, **Calendar**, and **Scoring**. Tiers at or above the viewer's rank display **"Higher Authority · Locked"** and disable controls.
     - **Official Seats (EB & Officers):** Searchable cards with rank badge, "Admin Access" pill, grouped toggles, gold override dot, and "Reset to Tier".
     - **Local Team & Members** *(lazy-loaded chunk)*: Filter pills (`All`, `General Assistants`, `Coordinators`, `Members`, `Custom Access`) + live search by name/email/unit. Inline role dropdown (`Member` / `Coordinator` / `General Assistant`), `Holds Seat: <code>` indicator for dual-identity accounts, and a `BottomSheet` permission drawer to toggle any capability (with a prominent warning banner before granting any Governance capability).
   - `LC Controls` (`canManageConfig`)
   - `Official Seats` (`canManageSeats`) — seat email handover & org-unit scope management (higher/equal seats locked in UI)
   - `Org Units` (`canManageOrgUnits`)
   - `Audit Log` (`canManageConfig`) — includes `MEMBER_ROLE` and `MEMBER_OVERRIDE` filters.
3. **Code-Splitting:** Lazy-load `MemberAccessPanel` and keep chunks modular so async JS stays under 40 kB gzipped and CSS under 12 kB gzipped.

---

## 10. Explicit Design Calls

1. **Separated `canManagePermissions` from `canManageConfig`:** Operational LC switches (booking freeze, scoring period) can be delegated without granting control over the Permissions Matrix.
2. **Seat-over-Member Precedence:** If an email matches both an active `office_seats` row and a `scoring_members` row, the Official Seat determines permissions; the Members tab displays `Holds Seat: <code>` so admins never get confused.
3. **Removed Hardcoded `PRESIDENT_LOCKED_CAPABILITIES`:** Because `SuperAdmin` (100) outranks `President` (80), `SuperAdmin` can modify any capability on `President`. `President` still cannot lock themselves out because downward-only dominance prevents editing their own rank.
4. **SuperAdmin Audit Reason Retained:** `super_admin` continues supplying a ≥ 3 character audit reason on mutations so platform actions remain traceable (unmasked to `super_admin`, masked as `system` to others).
