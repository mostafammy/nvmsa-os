# Expanded Admin Configuration & Hybrid D1 Policy Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Migrate NVMSA OS seat capabilities and LC operational rules from static TypeScript constants into a D1-backed Hybrid Policy Engine with an expanded, refactored Admin Dashboard UI and end-to-end Calendar enforcement.

**Architecture:** Use a deterministic Chain-of-Responsibility capability resolver (`resolveEffectiveCapabilities`) layering `tier_capabilities` -> `lc_config` freeze guards -> `seat_capability_overrides` -> Presidential/`super_admin` safety invariants. Decompose `AdminPage` and `AdminService` by single responsibility, centralize shared HTTP mutation helpers and module access guards (DRY), and enforce all rules identically in Hono/D1 and React.

**Tech Stack:** TypeScript, Hono, Cloudflare D1 (SQLite), Drizzle ORM, Zod, Vitest, React 19, TanStack Query, Tailwind CSS.

**Spec:** [2026-12-03-admin-lc-config-policy-engine-design.md](file:///Users/mac/Documents/NVMSA%20OS/docs/superpowers/specs/2026-12-03-admin-lc-config-policy-engine-design.md)

## Global Constraints
- Preserve `drizzle/0000_baseline.sql` and `drizzle/0001_seed_nvmsa.sql` untouched (`pnpm check:migrations` must pass).
- Never expose `super_admin` in visible seat lists, permission matrices, or non-`super_admin` audit logs; `super_admin` capabilities remain immutable in code.
- Never allow `eb_president` / `PRES` to disable `canManageSeats`, `canManageOrgUnits`, or `canManageConfig`.
- Keep all date checks in `Africa/Cairo` using `src/shared/utils/date.ts`.
- Keep bundle sizes within `scripts/check-bundle-budget.mjs` limits (Entry <= 115 kB, Async chunks <= 40 kB gzipped).

## Review Focus
- `overrideSlot` (`POST /api/v1/calendar/slots/override`) MUST fail with `403 Forbidden` if `canBookSlots === false` so frozen seats cannot bypass booking freezes.
- `seat_audit_log` SQLite `CHECK` constraint MUST be rebuilt in `0002_lc_policy_engine.sql` before inserting `'LC_CONFIG'`, `'TIER_POLICY'`, `'SEAT_OVERRIDE'`, or `'SEAT_SCOPE'` rows.
- `maxAdvanceBookingDays` MUST apply identically in `bookSlot` and `relocateSlot` for non-`canMutateAnySlot` seats using `addDaysIsoDate(todayCairo, maxAdvanceBookingDays)`.
- `PUT /api/v1/admin/seats/:seatCode/units` MUST reject empty or unknown org unit IDs cleanly and preserve atomic audit logging.
- Removing `canBookSlots` MUST NOT prevent officers from editing or cancelling their own already-booked slots (unless `relocationsEnabled === false` for relocations).

---

### Task 1: Shared Capability Registry, Policy Resolver & Schemas

**Files:**
- Modify: `src/shared/constants/roles.ts`
- Create: `src/shared/schemas/admin.schema.ts`
- Modify: `src/shared/schemas/auth.schema.ts`, `src/shared/schemas/calendar.schema.ts`, `src/shared/schemas/index.ts`, `src/shared/types/index.ts`
- Test: `src/shared/constants/roles.test.ts`, `src/shared/utils/date.test.ts`

**Interfaces:**
- Produces: `SeatCapabilities` (adds `canBookSlots`, `canManageConfig`), `ConfigurableCapabilityKey`, `CONFIGURABLE_CAPABILITIES`, `DEFAULT_LC_CONFIG`, `resolveEffectiveCapabilities(params)`, `LcConfig`, `TierPolicyView`, `SeatOverrideView`, `SeatGovernanceAuditEntry`, `GovernanceAuditTargetType`.

- [ ] **Step 1:** Write failing unit tests in `src/shared/constants/roles.test.ts` verifying `resolveEffectiveCapabilities` layer precedence (`super_admin` immutability, `officer_sc`/`officer_sd` freeze, `pnsddFollowsOfficerFreeze`, per-seat override exceptions, and `eb_president` lockout protection).
- [ ] **Step 2:** Run `pnpm test src/shared/constants/roles.test.ts` to confirm failure.
- [ ] **Step 3:** Update `src/shared/constants/roles.ts` with `canBookSlots`, `canManageConfig`, `CONFIGURABLE_CAPABILITIES`, `DEFAULT_LC_CONFIG`, and `resolveEffectiveCapabilities`. Create `src/shared/schemas/admin.schema.ts` and update `auth.schema.ts`, `calendar.schema.ts`, `schemas/index.ts`, and `types/index.ts`.
- [ ] **Step 4:** Run `pnpm test src/shared/constants/roles.test.ts src/shared/utils/date.test.ts` and confirm PASS.

---

### Task 2: D1 Schema, Migration & Auth Seat Resolver

**Files:**
- Create: `drizzle/0002_lc_policy_engine.sql`
- Modify: `src/server/modules/admin/admin.table.ts`, `src/server/core/db/schema.ts`, `src/server/core/auth/seat-resolver.ts`
- Create: `src/server/core/auth/seat-resolver.test.ts`

**Interfaces:**
- Produces: Drizzle tables `lcConfig`, `tierCapabilities`, `seatCapabilityOverrides`, updated `seatAuditLogs` `targetType`; `resolveSeatUser(db, env, identity)` reading D1 policy tables and delegating to `resolveEffectiveCapabilities`.

- [ ] **Step 1:** Write failing unit tests in `src/server/core/auth/seat-resolver.test.ts` (mocking/exercising policy resolution with D1 fallback when policy tables have custom rows vs defaults).
- [ ] **Step 2:** Add `drizzle/0002_lc_policy_engine.sql` (creating `lc_config`, `tier_capabilities`, `seat_capability_overrides`, seeding 5 `VISIBLE_SEAT_TIERS` + `'default'` row, and rebuilding `seat_audit_log` with expanded `target_type` CHECK).
- [ ] **Step 3:** Update `src/server/modules/admin/admin.table.ts` and `src/server/core/db/schema.ts` exports, and refactor `resolveSeatUser` in `src/server/core/auth/seat-resolver.ts` to load `tier_capabilities`, `seat_capability_overrides`, and `lc_config` and compute capabilities via `resolveEffectiveCapabilities`.
- [ ] **Step 4:** Run `pnpm check:migrations && pnpm test src/server/core/auth/seat-resolver.test.ts` to verify PASS.

---

### Task 3: Admin Repository, Refactored Service & Governance Routes

**Files:**
- Modify: `src/server/modules/admin/admin.repository.ts`, `src/server/modules/admin/admin.service.ts`, `src/server/modules/admin/admin.routes.ts`
- Modify: `src/server/modules/admin/admin.service.test.ts`
- Create: `src/server/modules/admin/admin.routes.test.ts`

**Interfaces:**
- Produces: `IAdminRepository`, `D1AdminRepository`, `InMemoryAdminRepository` methods (`getLcConfig`, `updateLcConfigAtomic`, `listTierPolicies`, `updateTierPolicyAtomic`, `listSeatOverrides`, `upsertSeatOverrideAtomic`, `deleteSeatOverrideAtomic`, `updateSeatAllowedUnitsAtomic`, `listGovernanceAuditLogs`); `AdminService` methods; Hono routes `/config`, `/permissions`, `/permissions/tiers/:tier`, `/permissions/seats/:seatCode`, `/seats/:seatCode/units`, `/audit-logs`.

- [ ] **Step 1:** Extend `src/server/modules/admin/admin.service.test.ts` and create `src/server/modules/admin/admin.routes.test.ts` with failing tests for LC config freeze + `clearBookingOverrides`, tier policy updates + `eb_president` protection, seat override create/reset, seat org-unit scope validation, `super_admin` reason/masking rules, and route 401/403 boundaries.
- [ ] **Step 2:** Run `pnpm test src/server/modules/admin/` to verify new tests fail.
- [ ] **Step 3:** Implement repository interfaces + D1/InMemory atomic implementations, refactor `AdminService` with focused private invariant validators, and wire new routes in `admin.routes.ts` with `requireCapability(...)`.
- [ ] **Step 4:** Run `pnpm test src/server/modules/admin/` and verify all tests PASS.

---

### Task 4: Calendar Policy & Service Enforcement

**Files:**
- Modify: `src/server/modules/calendar/calendar.policy.ts`, `src/server/modules/calendar/calendar.repository.ts`, `src/server/modules/calendar/calendar.service.ts`
- Modify: `src/server/modules/calendar/calendar.service.test.ts`

**Interfaces:**
- Produces: Updated `CalendarPolicy` (`canBookForOrgUnit`, `canBookOnDate`, `canRelocateSlots`, `canOverrideSlot` requiring `canMutateAnySlot && canBookSlots`), `ISlotRepository.getLcConfig()`, `MonthScheduleResponse.lcPolicy`.

- [ ] **Step 1:** Add failing tests in `src/server/modules/calendar/calendar.service.test.ts` covering: blocked `bookSlot` when `canBookSlots: false`, blocked `overrideSlot` when `canBookSlots: false`, allowed own-slot `updateSlot`/`cancelSlot` during freeze, `maxAdvanceBookingDays` enforcement in Cairo time, `relocationsEnabled: false` enforcement, and `lcPolicy` returned from `listMonth`.
- [ ] **Step 2:** Run `pnpm test src/server/modules/calendar/` to verify new tests fail.
- [ ] **Step 3:** Update `calendar.policy.ts`, `calendar.repository.ts` (`D1SlotRepository` + `InMemorySlotRepository`), and `calendar.service.ts` to load `lcConfig` and enforce all rules cleanly.
- [ ] **Step 4:** Run `pnpm test src/server/modules/calendar/` and confirm all tests PASS.

---

### Task 5: Client Module Access Helper & Admin API Client

**Files:**
- Modify: `src/client/app/modules.registry.ts`, `src/client/app/router.tsx`, `src/client/app/layout/BottomNav.tsx`, `src/client/app/layout/SafeAreaHeader.tsx`, `src/client/modules/admin/api/admin.queries.ts`

**Interfaces:**
- Produces: `canAccessModule(user, mod)` and `getVisibleModules(user)` shared across router & nav bars; `sendAdminMutation` DRY helper + queries/mutations for `/config`, `/permissions`, `/seats/:seatCode/units`, and `/audit-logs`.

- [ ] **Step 1:** Update `modules.registry.ts` with `requiredAnyCapabilities` and `canAccessModule`/`getVisibleModules`, then update `router.tsx`, `BottomNav.tsx`, and `SafeAreaHeader.tsx` to use them.
- [ ] **Step 2:** Refactor `admin.queries.ts` using a single `sendAdminMutation` helper and add typed fetchers/mutators for all new Admin endpoints.
- [ ] **Step 3:** Run `pnpm typecheck` to confirm types align cleanly.

---

### Task 6: Expanded Admin Dashboard UI (SRP Component Decomposition)

**Files:**
- Create: `src/client/modules/admin/components/ActiveToggle.tsx`, `LcControlsPanel.tsx`, `PermissionsMatrixPanel.tsx`, `SeatRowCard.tsx`, `OrgUnitsPanel.tsx`, `OrgUnitRowCard.tsx`, `GovernanceAuditPanel.tsx`
- Modify: `src/client/modules/admin/pages/AdminPage.tsx`

- [ ] **Step 1:** Extract `ActiveToggle`, `SeatRowCard` (adding multi-select `allowedOrgUnits` scope editor), `OrgUnitRowCard`, and `OrgUnitsPanel` from `AdminPage.tsx`.
- [ ] **Step 2:** Build `LcControlsPanel`, `PermissionsMatrixPanel` (data-driven via `CONFIGURABLE_CAPABILITIES`), and `GovernanceAuditPanel`.
- [ ] **Step 3:** Refactor `AdminPage.tsx` into a clean capability-filtered tab shell calling `refreshSession()` and invalidating calendar/admin queries after governance writes.
- [ ] **Step 4:** Run `pnpm typecheck && pnpm lint`.

---

### Task 7: Calendar UI Policy Sync & Full Verification

**Files:**
- Modify: `src/client/modules/calendar/hooks/useCalendarMonth.ts`, `src/client/modules/calendar/pages/CalendarPage.tsx`, `src/client/modules/calendar/components/DayCell.tsx`, `src/client/modules/calendar/components/BookingSheet.tsx`, `src/client/modules/calendar/components/RelocationDrawer.tsx`

- [ ] **Step 1:** Expose `lcPolicy` from `useCalendarMonth.ts` (with safe fallback) and display the freeze notice banner in `CalendarPage.tsx`.
- [ ] **Step 2:** Update `DayCell.tsx`, `BookingSheet.tsx`, and `RelocationDrawer.tsx` to respect `canBookSlots`, `maxAdvanceBookingDays`, `relocationsEnabled`, and `canMutateAnySlot && canBookSlots` for overrides.
- [ ] **Step 3:** Run full verification: `pnpm typecheck && pnpm lint && pnpm test && pnpm check:migrations && pnpm build && pnpm check:budgets`.
