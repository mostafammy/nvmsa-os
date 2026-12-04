# NVMSA OS — Expanded Admin Configuration & Hybrid D1 Policy Engine Design

**Date:** 2026-12-03  
**Status:** Proposed for Approval (Builder Check Passed)  
**Target Modules:** `src/shared/*`, `src/server/core/auth/*`, `src/server/modules/admin/*`, `src/server/modules/calendar/*`, `src/client/modules/admin/*`, `src/client/modules/calendar/*`

---

## 1. Intent & Why

NVMSA OS currently hardcodes all seat permissions in `CAPABILITY_BY_TIER` (`src/shared/constants/roles.ts`) and treats calendar spot booking as an implicit consequence of having `allowedOrgUnits` in `seat_allowed_units` (`src/server/modules/calendar/calendar.policy.ts`). As a result:

1. The Executive Board cannot pause or re-enable committee/division officer booking from the UI without editing TypeScript constants and redeploying the Worker.
2. The Admin Dashboard (`src/client/modules/admin/pages/AdminPage.tsx`) only supports editing seat emails/active status and creating/editing org units. It cannot edit permission toggles, adjust a seat's `allowedOrgUnits` scopes, configure LC-wide calendar rules, or inspect governance audit logs.
3. `AdminPage.tsx` (503 lines) and `AdminService` are growing toward monoliths and need surgical decomposition aligned with the project's refactoring standards (single-responsibility components/services, Strategy / Chain-of-Responsibility policy resolution, data-driven UI rendering, zero duplicated logic).

**Immediate LC Use Case:** Allow the President / authorized governance admins to immediately disable spot booking for officers (leaving Executive Board members—and optionally `PNSDD`—able to book) via a single UI switch, make individual seat exceptions if needed, and restore officer booking access later in one click.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Explicit Booking & Config Capabilities:** Add `canBookSlots` and `canManageConfig` to `SeatCapabilities` across shared schemas, server auth, calendar policy, and client UI.
- **Hybrid D1 Policy Engine:** Resolve effective seat capabilities at runtime via a deterministic layered chain: **Tier Defaults (`tier_capabilities`) -> LC Operational Guards (`lc_config`) -> Per-Seat Overrides (`seat_capability_overrides`)**, with `CAPABILITY_BY_TIER` serving as safe fallback defaults.
- **Expanded Admin Dashboard (`/admin`):**
  1. **LC Controls (Quick Switches):** 1-click *Officer Booking Enabled* switch, *PNSDD Follows Officer Freeze* toggle, customizable *Booking Freeze Notice* banner, *Max Advance Booking Days* limit, and *Relocations Enabled* toggle.
  2. **Permissions Matrix:** Edit tier-level capability defaults and per-seat overrides (with explicit "Inherited" vs "Overridden" indicators and one-click "Reset to Tier Default").
  3. **Seats & Scopes:** Existing seat email/active controls plus multi-unit `allowedOrgUnits` scope editing in the UI.
  4. **Org Units:** Existing committee/division/board management extracted into focused components.
  5. **Audit Log:** Read-only filterable view of `seat_audit_log` (respecting `super_admin` masking rules).
- **End-to-End Enforcement:** Enforce all capabilities and LC policy rules identically in Hono middleware/services (`CalendarService`, `AdminService`) and reflect them cleanly in the React UI (`CalendarPage`, `DayCell`, `BookingSheet`, `RelocationDrawer`).
- **Atomic Governance Auditing:** Record every LC config, tier policy, seat override, and seat-scope change atomically with `db.batch(...)` in `seat_audit_log`.

### Non-Goals
- Replacing `better-auth` Google OAuth authentication or `office_seats` email allowlisting.
- Implementing v2.0 open member self-registration (`member` role) or multi-post-per-day scheduling.
- Integrating external feature-flag SaaS tools (e.g., LaunchDarkly, Flagsmith, Cloudflare Flagship).
- Exposing `super_admin` in any UI directory, permission matrix, or non-`super_admin` audit response.

### Anti-Goals
- **UI-only gating:** Never hide buttons on the client without equivalent `CalendarPolicy` / `AdminService` enforcement on the server.
- **Admin lockout:** Never allow `eb_president` to lose `canManageSeats` or `canManageConfig` via DB configuration or seat deactivation of the sole active President.
- **Privilege escalation:** Never allow `canSeeSuperAdmin` to be stored in D1 or toggled via API, and never allow `super_admin` capabilities to be modified in the DB.
- **Split-brain config:** Never maintain duplicate permission truth in both an external service and D1.

---

## 3. Constraints & Existing Codebase Rules

- **Stack:** Cloudflare Workers, Hono, Cloudflare D1 (SQLite), Drizzle ORM, Zod (`@shared/schemas`), React 19, TanStack Query, Vitest.
- **Timezone:** All date boundary checks (`isPastDate`, `maxAdvanceBookingDays`) MUST use `Africa/Cairo` via `getTodayCairoDate` and `addDaysIsoDate` in `src/shared/utils/date.ts`.
- **Migrations:** Forward-only additive SQL migration in `drizzle/0002_lc_policy_engine.sql`. Must NOT alter `drizzle/0000_baseline.sql` or `drizzle/0001_seed_nvmsa.sql`, preserving `scripts/check-migrations.mjs` guarantees.
- **Super Admin Protection:** `super_admin` stays resolved from `env.SUPER_ADMIN_EMAIL`, remains hidden from non-`super_admin` users (`isSuperAdminMasked` / `canSeeSuperAdmin`), and requires `reason` (>= 3 chars) for mutating admin/calendar calls.
- **Bundle Budget:** Keep `/admin` lazy-loaded via `OS_MODULES` in `src/client/app/modules.registry.ts` so `scripts/check-bundle-budget.mjs` stays green.
- **Module Access:** Update `OS_MODULES` (`admin` entry) and `AdminPage` tab visibility so a seat with `canManageConfig` OR `canManageSeats` OR `canManageOrgUnits` can access the Admin module and see the tabs it is authorized to manage.

---

## 4. Approaches Considered

1. **Hybrid D1 Policy Engine (Selected):** Tier defaults + global LC operational switches + sparse per-seat overrides in D1. Gives 1-click "freeze/restore all officers" ergonomics while supporting single-seat exceptions, delegateable admin permissions, editable `seat_allowed_units`, and atomic audit logs.
2. **Global LC Feature-Flag Table Only (Rejected):** Hardcodes tier capabilities in TS and only stores a handful of global booleans in D1. Too rigid for individual officer exceptions, seat scope editing, or delegating config access to EB seats.
3. **Flat Per-Seat ACL Only (Rejected):** Stores independent booleans per seat with no tier inheritance or master LC switch. Tedious to operate across 13 seats and loses clean role baselines for handovers.

---

## 5. Architecture & Detailed Design

### 5.1 Capability Model (`src/shared/constants/roles.ts` & `src/shared/schemas/auth.schema.ts`)

Extend `SeatCapabilities` to 8 booleans:
- `canBookSlots: boolean` *(new — required to create new bookings; default `true` for all 6 tiers)*
- `canBookAnyUnit: boolean`
- `canMutateAnySlot: boolean`
- `canBackfillPastDates: boolean`
- `canManageSeats: boolean`
- `canManageOrgUnits: boolean`
- `canManageConfig: boolean` *(new — controls `/admin` LC Controls, Permissions Matrix, and Audit Log; default `true` for `super_admin` and `eb_president`, `false` for others)*
- `canSeeSuperAdmin: boolean` *(system-only invariant: `true` strictly for `super_admin`, never stored or editable in D1)*

Define a single `CONFIGURABLE_CAPABILITIES` metadata list (7 keys excluding `canSeeSuperAdmin`) with `{ key, label, description, category }` in `src/shared/constants/roles.ts` so UI tables, Zod schemas, and repository mappers iterate over one source of truth without duplicated `if/else` or JSX blocks.

### 5.2 D1 Database Schema & Migration (`drizzle/0002_lc_policy_engine.sql` & `admin.table.ts`)

1. **`lc_config`** (singleton operational policy row `id = 'default'`):
   - `id TEXT PRIMARY KEY NOT NULL` (`'default'`)
   - `officer_booking_enabled INTEGER NOT NULL DEFAULT 1` (boolean)
   - `pnsdd_follows_officer_freeze INTEGER NOT NULL DEFAULT 0` (boolean)
   - `booking_freeze_notice TEXT` (nullable, max 280 chars)
   - `max_advance_booking_days INTEGER` (nullable, null = unlimited, else 1..365)
   - `relocations_enabled INTEGER NOT NULL DEFAULT 1` (boolean)
   - `updated_at TEXT NOT NULL`

2. **`tier_capabilities`** (5 rows seeded for `VISIBLE_SEAT_TIERS`):
   - `tier TEXT PRIMARY KEY NOT NULL CHECK (tier IN ('eb_president', 'eb', 'officer_sd_ops', 'officer_sc', 'officer_sd'))`
   - `can_book_slots INTEGER NOT NULL`
   - `can_book_any_unit INTEGER NOT NULL`
   - `can_mutate_any_slot INTEGER NOT NULL`
   - `can_backfill_past_dates INTEGER NOT NULL`
   - `can_manage_seats INTEGER NOT NULL`
   - `can_manage_org_units INTEGER NOT NULL`
   - `can_manage_config INTEGER NOT NULL`
   - `updated_at TEXT NOT NULL`

3. **`seat_capability_overrides`** (sparse per-seat overrides; `NULL` means inherit from tier/LC policy):
   - `seat_code TEXT PRIMARY KEY NOT NULL REFERENCES office_seats(seat_code) ON DELETE CASCADE`
   - `can_book_slots INTEGER` (nullable boolean)
   - `can_book_any_unit INTEGER` (nullable boolean)
   - `can_mutate_any_slot INTEGER` (nullable boolean)
   - `can_backfill_past_dates INTEGER` (nullable boolean)
   - `can_manage_seats INTEGER` (nullable boolean)
   - `can_manage_org_units INTEGER` (nullable boolean)
   - `can_manage_config INTEGER` (nullable boolean)
   - `updated_at TEXT NOT NULL`

4. **`seat_audit_log` Table Rebuild (SQLite constraint expansion):**
   - `0000_baseline.sql` defines `CHECK (target_type IN ('SEAT', 'ORG_UNIT'))`.
   - `0002_lc_policy_engine.sql` rebuilds `seat_audit_log` (preserving all existing rows and recreating `idx_seat_audit_target`) with `CHECK (target_type IN ('SEAT', 'SEAT_SCOPE', 'SEAT_OVERRIDE', 'TIER_POLICY', 'ORG_UNIT', 'LC_CONFIG'))`.

### 5.3 Layered Capability Resolution (Chain of Responsibility / Pure Resolver)

Extract a pure, side-effect-free resolver `resolveEffectiveCapabilities(...)` (usable in both `seat-resolver.ts` and `AdminService` previews, and directly unit-testable):

- **Input:** `{ tier: SeatTier, tierPolicyRow?: Partial<ConfigurableCapabilities>, seatOverrideRow?: Partial<NullableConfigurableCapabilities>, lcConfig: LcConfig }`
- **Resolution Order (Deterministic):**
  1. **Code Super Admin Short-Circuit:** If `tier === 'super_admin'`, return `CAPABILITY_BY_TIER.super_admin` immediately (ignores all DB overrides/freezes).
  2. **Layer 1 — Tier Baseline:** Start from `CAPABILITY_BY_TIER[tier]`, overlaid with `tierPolicyRow` if present.
  3. **Layer 2 — LC Officer Freeze Guard:** Determine `isAffectedByOfficerFreeze`:
     - `tier === 'officer_sc' || tier === 'officer_sd'` -> `true`
     - `tier === 'officer_sd_ops'` -> `lcConfig.pnsddFollowsOfficerFreeze`
     - `eb_president` / `eb` -> `false`
     If `!lcConfig.officerBookingEnabled && isAffectedByOfficerFreeze`, set `canBookSlots = false`.
  4. **Layer 3 — Per-Seat Override:** For each of the 7 configurable keys, if `seatOverrideRow?.[key]` is `boolean` (not `null`/`undefined`), apply that explicit override. (This allows giving e.g. `LPO` an explicit exception during a freeze, or blocking one specific seat while others remain enabled; the UI displays an explicit *"Exception active"* indicator whenever a seat override differs from its frozen/tier value, and toggling `officerBookingEnabled = false` offers an optional `clearBookingOverrides?: boolean` action so an admin won't accidentally leave stale exceptions active.)
  5. **Layer 4 — Presidential Safety Invariant:** If `tier === 'eb_president'`, force `canManageSeats = true`, `canManageOrgUnits = true`, `canManageConfig = true`, `canSeeSuperAdmin = false` (and API rejects attempts to set these false on `eb_president`).
  6. **System Invariant:** Always force `canSeeSuperAdmin = false` for all non-`super_admin` tiers.

### 5.4 Calendar Policy & Runtime Enforcement (`src/server/modules/calendar/*`)

Update `CalendarPolicy` methods to accept `lcConfig: LcConfig` (injected/loaded by `CalendarService` from `ISlotRepository.getLcConfig()` with a safe default fallback if missing):

1. **Booking (`bookSlot`):**
   - Check `user.capabilities.canBookSlots`. If `false`, throw `ForbiddenError` using `lcConfig.bookingFreezeNotice` when present or `'Slot booking is currently restricted to Executive Board members.'`.
   - Check `canBookForOrgUnit(user, orgUnitId)` (must have `canBookAnyUnit` or `orgUnitId` in `allowedOrgUnits`).
   - Check `maxAdvanceBookingDays`: if `lcConfig.maxAdvanceBookingDays !== null` and `actor.tier !== 'super_admin'` and `!actor.capabilities.canMutateAnySlot`, reject dates `> addDaysIsoDate(todayCairo, lcConfig.maxAdvanceBookingDays)` with `ValidationError`.
2. **Existing Slot Edits & Cancellations (`updateSlot`, `cancelSlot`):**
   - Continue to use `canMutateSlot(user, slot)` (`canMutateAnySlot || slot.ownerSeatCode === user.seatCode`). Freezing `canBookSlots` blocks *new bookings*, while allowing seat holders to fix typos or cancel their already-booked slots.
3. **Relocations (`queueRelocation`, `relocateSlot`):**
   - If `!lcConfig.relocationsEnabled` and `!user.capabilities.canMutateAnySlot`, throw `ForbiddenError('Slot relocations are currently paused by LC administration')`.
   - Note: `relocateSlot` moves an *existing* slot rather than creating a net-new booking, so `relocationsEnabled` governs relocation access independently of `canBookSlots`, while `maxAdvanceBookingDays` still applies to `targetDate` for non-privileged seats.
4. **Overrides (`overrideSlot` — Engineering Call):**
   - `canOverrideSlot(user)` MUST require **both** `user.capabilities.canMutateAnySlot && user.capabilities.canBookSlots` (and `canBookForOrgUnit` enforces `canBookSlots` as well). Because `overrideSlot` creates a brand-new `BOOKED` slot owned by the actor (even on open dates), requiring `canBookSlots` ensures that if `pnsddFollowsOfficerFreeze` is turned on—or an individual seat has `canBookSlots` disabled—they cannot bypass the booking freeze via `/slots/override`. When `pnsddFollowsOfficerFreeze` is `false` (the default), `PNSDD` retains both `canBookSlots` and override rights.
5. **Month Schedule DTO (`MonthScheduleResponseSchema`):**
   - Include `lcPolicy: LcConfigPublicView` (`officerBookingEnabled`, `pnsddFollowsOfficerFreeze`, `bookingFreezeNotice`, `maxAdvanceBookingDays`, `relocationsEnabled`) in `GET /api/v1/calendar/month` responses so both authenticated and public calendar views stay in sync with active LC rules.

### 5.5 Admin API & Authorization (`src/server/modules/admin/*`)

Split admin route access cleanly by capability:
- **Seat & Scope management** (`GET /seats`, `PATCH /seats/:seatCode`, `PUT /seats/:seatCode/units`): `requireCapability('canManageSeats')`.
- **Org Unit management** (`GET /org-units`, `POST /org-units`, `PATCH /org-units/:id`): `requireCapability('canManageOrgUnits')`.
- **LC Config, Permissions & Audit Log** (`GET /config`, `PATCH /config`, `GET /permissions`, `PATCH /permissions/tiers/:tier`, `PATCH /permissions/seats/:seatCode`, `DELETE /permissions/seats/:seatCode`, `GET /audit-logs`): `requireCapability('canManageConfig')`.

**Seat Scope Update (`PUT /api/v1/admin/seats/:seatCode/units`):**
- Body: `{ allowedOrgUnits: string[], reason?: string }`.
- Validates that every `orgUnitId` exists in `org_units` (returns `400/422` if unknown).
- Atomically replaces rows in `seat_allowed_units` for `seatCode` + inserts `SEAT_SCOPE` entry into `seat_audit_log`.

**LC Config Update (`PATCH /api/v1/admin/config`):**
- Body: partial `LcConfig` fields + optional `clearBookingOverrides?: boolean` + optional `reason`.
- When `clearBookingOverrides === true`, atomically resets `can_book_slots = NULL` on all `seat_capability_overrides` in the same `db.batch(...)` alongside updating `lc_config` and writing `LC_CONFIG` audit entry.

**Permissions Update (`PATCH /permissions/tiers/:tier`, `PATCH /permissions/seats/:seatCode`):**
- Rejects `super_admin` tier or `SUPER_ADMIN` seat with `400/403`.
- Rejects disabling `canManageSeats`, `canManageOrgUnits`, or `canManageConfig` on `eb_president` tier or `PRES` seat with `409 ConflictError`.
- Writes atomic update + `TIER_POLICY` / `SEAT_OVERRIDE` audit entry.
- `DELETE /permissions/seats/:seatCode` clears all overrides for a seat back to tier defaults.

**Audit Log Query (`GET /audit-logs`):**
- Supports optional query filters (`targetType`, `targetId`, `limit` default 50 max 200).
- Masks `actorRole === 'super_admin'` (`actorId: null`, `actorRole: MASKED_SUPER_ADMIN_ROLE`) when viewer lacks `canSeeSuperAdmin`, matching `calendar.service.ts` masking rules.

### 5.6 Client Architecture (`src/client/modules/admin/*` & `calendar/*`)

1. **Module Guard & Navigation (`src/client/app/modules.registry.ts`, `router.tsx`, `MobileShell`):**
   - Replace single `requiredCapability` check with `requiredAnyCapability?: Array<keyof SeatCapabilities>` (or keep `requiredCapability` + support array) so users with *any* of `canManageSeats`, `canManageOrgUnits`, or `canManageConfig` can open `/admin` and see only the tabs they hold capabilities for.
2. **Decomposed `AdminPage` (`src/client/modules/admin/`):**
   - `AdminPage.tsx`: Thin shell coordinating header, permission-filtered tab bar (`LC Controls`, `Permissions`, `Official Seats`, `Org Units`, `Audit Log`), and data fetching.
   - `components/ActiveToggle.tsx`: Reusable accessible switch primitive.
   - `components/LcControlsPanel.tsx`: Master *"Allow Officers to Book Spots"* switch (with visual status pill: *Open to Officers* vs *EB Only Freeze*, option to clear per-seat booking exceptions on freeze, PNSDD freeze toggle, freeze notice input, max advance days input, relocations toggle).
   - `components/PermissionsMatrixPanel.tsx`: Two clean sections driven by `CONFIGURABLE_CAPABILITIES`:
     - *Tier Defaults Matrix* (5 visible tiers × configurable capabilities).
     - *Per-Seat Overrides* (expandable or per-seat card showing inherited state vs explicit override badge + "Reset to Default" action).
   - `components/SeatRowCard.tsx`: Existing seat email/active editor + inline multi-select `allowedOrgUnits` chips/checkboxes.
   - `components/OrgUnitsPanel.tsx` & `components/OrgUnitRowCard.tsx`: Extracted unit creation & row editing.
   - `components/GovernanceAuditPanel.tsx`: Audit timeline with target-type filter and readable diff summary.
   - All admin mutations invalidate `adminKeys.*`, `['auth', 'session']` (so `/api/v1/me` updates immediately), and `['calendar', 'month']`.
3. **Calendar UI Sync (`CalendarPage.tsx`, `DayCell.tsx`, `BookingSheet.tsx`, `RelocationDrawer.tsx`):**
   - `CalendarPage.tsx`: Render a sleek top notice banner when `!lcPolicy.officerBookingEnabled && lcPolicy.bookingFreezeNotice` (or default freeze copy).
   - `DayCell.tsx`: Show `+` hover affordance on open cells only when `viewer?.capabilities.canBookSlots` is true (and date passes past/max-advance guards).
   - `BookingSheet.tsx`: When `!slot && user && !user.capabilities.canBookSlots`, render a dedicated *"Booking Restricted"* state (analogous to `blockedPastBooking`) showing `lcPolicy.bookingFreezeNotice` or a clear message that booking is currently restricted to Executive Board / authorized seats. Gate `canOverride` on `user.capabilities.canMutateAnySlot && user.capabilities.canBookSlots`. Also enforce `maxAdvanceBookingDays` client-side with clear explanation.
   - `RelocationDrawer.tsx`: Disable relocation placement when `!lcPolicy.relocationsEnabled && !user?.capabilities.canMutateAnySlot` with clear notice.

---

## 6. What Is Left to the Builder

- Exact Tailwind utility classes, responsive breakpoints, and icon choices for the new Admin tabs and Calendar freeze banner (matching the existing `panel`, `panel-glow`, `field`, `Badge`, and `Button` design system).
- Exact helper function decomposition inside `AdminService` / `D1AdminRepository` and `InMemoryAdminRepository` test fixtures.
- Exact ordering of Vitest unit/integration/contract test cases across `roles`/`capability-resolver`, `admin.service.test.ts`, `calendar.service.test.ts`, `calendar.routes.test.ts`, and `admin.routes.test.ts`.
