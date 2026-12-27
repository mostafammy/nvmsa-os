# NVMSA OS — Role Hierarchy & Governance Specification

**Document Version:** 2.0  
**Applies To:** NVMSA OS (Platform Core, Content Calendar, Scoring Engine, Nour AI Assistant, Governance `/admin`)  
**Audience:** NVMSA Executive Board, Standing Committee Officers, Support Division Directors, Local/Core Team, and Technical Maintainers  

---

## 1. Purpose & Design Philosophy

NVMSA OS models **New Valley Medical Students' Association (NVMSA)** around three core governance principles:

1. **Ranked Authority Ladder & Hidden Platform Layer**  
   Every visible seat and member tier occupies a numeric rank on a strict **Authority Ladder** (`10` through `80`), governed from above by an immutable, hidden `super_admin` platform layer (`100`). `super_admin` is resolved solely from the Cloudflare Worker secret `SUPER_ADMIN_EMAIL` and is never exposed in user-facing directories, role pickers, seat lists, or non-SuperAdmin audit logs.
2. **Seat-Based Leadership + Manageable Local/Core Team & Members**  
   Because student association leadership rotates every term, Executive Board and Officer authority belongs to an **Official Seat** (`office_seats`, e.g., `PRES`, `SecGen`, `LPO`, `PNSDD`), allowing annual email handovers with full audit history and immediate session revocation. Alongside the 13 Official Seats, **General Assistants** (`30`), **Coordinators** (`20`), and **General Members** (`10`) are first-class manageable roles in `scoring_members` with per-tier defaults and per-person capability overrides.
3. **Single-Source-of-Truth Capability RBAC**  
   All API routes, domain policies, and client UI views resolve effective permissions deterministically through `src/shared/domain/authority/` (`ranks.ts`, `capabilities.ts`, `dominance.ts`) rather than hardcoded seat-code checks.

---

## 2. Authority Ladder Overview

```text
[HIDDEN SYSTEM LAYER — Invisible in UI & Directories]
└── Rank 100: Super Admin (`super_admin`) ─── Resolved via `SUPER_ADMIN_EMAIL` Worker secret; immutable & universal visibility

[VISIBLE NVMSA ORGANIZATIONAL HIERARCHY]
├── Rank 80: President (`eb_president` / `PRES`) ─────────────────── Highest visible authority; initial Admin Dashboard ON
├── Rank 70: Vice President (`eb_vp` / `VP`) ─────────────────────── Executive calendar & scoring submission; Admin Dashboard OFF initially
├── Rank 60: Secretary General (`eb_secgen` / `SecGen`) ──────────── Governance, scoring authority & private pillars; initial Admin Dashboard ON
├── Rank 50: Treasurer (`eb_treasurer` / `TREAS`) ────────────────── Executive calendar & scoring submission; Admin Dashboard OFF initially
│
├── Rank 40: Officers & Support Division Directors ───────────────── Equal authority rank (40); Admin Dashboard OFF initially
│   ├── Calendar Ops Lead (`officer_sd_ops` / `PNSDD`) ──────────── Cross-unit calendar operations & backfill
│   ├── Standing Committee Officers (`officer_sc`) ───────────────── `LPO`, `LORP`, `LOME`, `LORA`, `LEO & LORE`
│   └── Support Division Directors (`officer_sd`) ────────────────── `CBSDD`, `PSDD`, `RSDD`
│
├── Rank 30: General Assistant (`general_assistant`) ─────────────── Local/Core Team; higher than Coordinator; all capabilities OFF initially
├── Rank 20: Coordinator (`coordinator`) ─────────────────────────── Local/Core Team; all capabilities OFF initially
├── Rank 10: General Member (`member`) ───────────────────────────── Registered NVMSA member; all capabilities OFF initially
│
└── Unauthenticated / Public ─────────────────────────────────────── Read-only public Content Calendar view (no sign-in required)
```

---

## 3. Official Seat Directory (13 Visible Positions) & Org Units

### 3.1 Canonical Organization Units (11 Units)

Following migration `0008_rename_support_division_units.sql`, Support Division unit codes (`CBSD`, `PSD`, `PNSD`, `RSD`) are strictly separated from Support Division Director seat codes (`CBSDD`, `PSDD`, `PNSDD`, `RSDD`):

- **Standing Committees (6):** `SCOPH`, `SCORP`, `SCOME`, `SCORA`, `SCOPE`, `SCORE`
- **Support Divisions (4):** `CBSD`, `PSD`, `PNSD`, `RSD`
- **Board (1):** `EB`

### 3.2 Official Seats (`office_seats`)

| # | Branch | Official Title | Seat Code | Default Official Email | System Tier | Rank | Allowed Units |
| :-: | --- | --- | --- | --- | --- | :-: | --- |
| 1 | Executive Board | President | `PRES` | `president.nvmsa@gmail.com` | `eb_president` | **80** | `EB` |
| 2 | Executive Board | Vice President | `VP` | `vp.nvmsa@gmail.com` | `eb_vp` | **70** | `EB` |
| 3 | Executive Board | Secretary General | `SecGen` | `sec.gen.nvmsa@gmail.com` | `eb_secgen` | **60** | `EB` |
| 4 | Executive Board | Treasurer | `TREAS` | `treasurer.nvmsa@gmail.com` | `eb_treasurer` | **50** | `EB` |
| 5 | Standing Committee | Local Public Health Officer | `LPO` | `lpoo.nvmsa@gmail.com` | `officer_sc` | **40** | `SCOPH` |
| 6 | Standing Committee | Local Officer on Human Rights and Peace | `LORP` | `lorp.nvmsa@gmail.com` | `officer_sc` | **40** | `SCORP` |
| 7 | Standing Committee | Local Officer on Medical Education | `LOME` | `lome.nvmsa@gmail.com` | `officer_sc` | **40** | `SCOME` |
| 8 | Standing Committee | Local Officer on Sexual & Reproductive Health and Rights | `LORA` | `lora.nvmsa@gmail.com` | `officer_sc` | **40** | `SCORA` |
| 9 | Standing Committee | Local Exchange Officer & Local Officer on Research Exchange | `LEO & LORE` | `leo.lore.nvmsa@gmail.com` | `officer_sc` | **40** | `SCOPE`, `SCORE` |
| 10 | Support Division | Capacity Building Support Division Director | `CBSDD` | `cbsdd.nvmsa@gmail.com` | `officer_sd` | **40** | `CBSD` |
| 11 | Support Division | Project Support Division Director | `PSDD` | `psdd.nvmsa@gmail.com` | `officer_sd` | **40** | `PSD` |
| 12 | Support Division | Publication & New Technology Support Division Director | `PNSDD` | `pnsdd.nvmsa@gmail.com` | `officer_sd_ops` | **40** | `PNSD` |
| 13 | Support Division | Research Support Division Director | `RSDD` | `rsdd.nvmsa@gmail.com` | `officer_sd` | **40** | `RSD` |

### 3.3 Hidden Background Role (Excluded from Directories & DB Seats)

| Tier / Seat Code | Rank | Visibility | Provisioning | Purpose |
| --- | :-: | --- | --- | --- |
| `super_admin` / `SUPER_ADMIN` | **100** | **Hidden** (omitted from seat lists, `adminHolders`, directories, and role pickers; masked as `system` / `Platform Maintenance` to non-SuperAdmin viewers) | `SUPER_ADMIN_EMAIL` Cloudflare Worker secret only (never stored in `office_seats`, never assignable via HTTP) | Platform maintenance, break-glass recovery, full-visibility audit & governance administration |

---

## 4. Capabilities & Permission Matrix

NVMSA OS defines **12 configurable capabilities** across three domains plus **1 hidden immutable system capability** (`canSeeSuperAdmin`).

### 4.1 Capability Definitions

- **Governance (4 — any one unlocks `/admin` Admin Dashboard access):**
  - `canManagePermissions` *(split from `canManageConfig`)*: Edit member roles, Admin Dashboard access, tier defaults, and per-seat/per-member overrides for strictly lower ranks.
  - `canManageSeats`: Reassign official seat emails, toggle active status, and update seat unit scopes for strictly lower ranks.
  - `canManageOrgUnits`: Create or edit committees, support divisions, and board units.
  - `canManageConfig`: Control LC operational switches (booking freeze, scoring period/mode) and view governance audit logs.
- **Calendar (4):**
  - `canBookSlots`: Create new calendar post bookings for permitted committees or divisions.
  - `canBookAnyUnit`: Schedule posts on behalf of any active committee, division, or board.
  - `canMutateAnySlot`: Edit, relocate, override, or cancel slots owned by any seat.
  - `canBackfillPastDates`: Book or place slots onto past Cairo calendar dates.
- **Scoring (4):**
  - `canSubmitScoringBatch`: Submit batch event attendance lists for the Scoring Engine.
  - `canApproveScores`: Approve, reject, reverse ledger entries, and award streak milestones.
  - `canLogPrivateScores`: Log and view private Pillar 4 (Discipline) and Pillar 5 (Behaviors) entries.
  - `canManageScoringRegistry`: Import members, toggle scoring eligibility, and export LGA CSVs.
- **Hidden System Capability (1):**
  - `canSeeSuperAdmin`: Immutable `true` strictly for `super_admin`; unconditionally forced to `false` for every other tier.

### 4.2 Default Capabilities by Tier (`CAPABILITY_BY_TIER`)

**Initial Admin Dashboard Access (`/admin`):** **ON** only for `super_admin` (100), `eb_president` (80), and `eb_secgen` (60). **OFF** for all other tiers until explicitly granted via tier policy or per-seat/per-member overrides.

| Tier | Rank | Admin Dashboard | Governance (`Permissions` / `Seats` / `OrgUnits` / `Config`) | Calendar (`Book` / `AnyUnit` / `MutateAny` / `Backfill`) | Scoring (`Submit` / `Approve` / `Private` / `Registry`) | `canSeeSuperAdmin` |
| --- | :-: | :-: | :---: | :---: | :---: | :-: |
| `super_admin` *(hidden)* | **100** | **ON (Always)** | ON / ON / ON / ON | ON / ON / ON / ON | ON / ON / ON / ON | **ON (Immutable)** |
| `eb_president` | **80** | **ON** | ON / ON / ON / ON | ON / ON / ON / ON | ON / OFF / OFF / ON | OFF |
| `eb_vp` | **70** | OFF | OFF / OFF / OFF / OFF | ON / ON / ON / ON | ON / OFF / OFF / OFF | OFF |
| `eb_secgen` | **60** | **ON** | ON / ON / ON / ON | ON / ON / ON / ON | ON / ON / ON / ON | OFF |
| `eb_treasurer` | **50** | OFF | OFF / OFF / OFF / OFF | ON / ON / ON / ON | ON / OFF / OFF / OFF | OFF |
| `officer_sd_ops` (`PNSDD`) | **40** | OFF | OFF / OFF / OFF / OFF | ON / ON / ON / ON | ON / OFF / OFF / OFF | OFF |
| `officer_sc` | **40** | OFF | OFF / OFF / OFF / OFF | ON / OFF / OFF / OFF | ON / OFF / OFF / OFF | OFF |
| `officer_sd` | **40** | OFF | OFF / OFF / OFF / OFF | ON / OFF / OFF / OFF | ON / OFF / OFF / OFF | OFF |
| `general_assistant` | **30** | OFF | OFF / OFF / OFF / OFF | OFF / OFF / OFF / OFF | OFF / OFF / OFF / OFF | OFF |
| `coordinator` | **20** | OFF | OFF / OFF / OFF / OFF | OFF / OFF / OFF / OFF | OFF / OFF / OFF / OFF | OFF |
| `member` | **10** | OFF | OFF / OFF / OFF / OFF | OFF / OFF / OFF / OFF | OFF / OFF / OFF / OFF | OFF |

---

## 5. Policy Resolution & Seat Precedence

### 5.1 Deterministic Policy Chain (`resolveEffectiveCapabilities`)

1. **SuperAdmin Short-Circuit:** If `tier === 'super_admin'`, return all 13 capabilities `true` immediately (cannot be overridden by DB rows or LC config).
2. **Tier Baseline:** Start from `CAPABILITY_BY_TIER[tier]` and overlay persisted `tier_capabilities[tier]` flags.
3. **Global LC Officer Freeze Guard:** When `lc_config.officerBookingEnabled === false`, force `canBookSlots = false` for `officer_sc`, `officer_sd`, and (when `lc_config.pnsddFollowsOfficerFreeze === true`) `officer_sd_ops`.
4. **Per-Seat / Per-Member Overrides:** Apply `seat_capability_overrides` (for official seats) or `member_capability_overrides` (for non-seat members). Explicit `true`/`false` booleans override tier defaults and freezes; `null` inherits the tier/freeze result.
5. **Hidden Flag Guard:** Unconditionally clamp `canSeeSuperAdmin = false` for every non-`super_admin` tier.

### 5.2 Seat-Over-Member Precedence (`linkedSeatCode`)

When a user's email matches both an active row in `office_seats` and a row in `scoring_members`:
- **Runtime Auth (`resolveSeatUserFromSnapshot`):** The active Official Seat takes precedence and determines the user's `seatCode`, `tier`, `allowedOrgUnits`, and `capabilities` (while still attaching `memberId` for scoring attribution).
- **Governance Visibility (`linkedSeatCode`):** `GET /api/v1/admin/members` annotates dual-identity member rows with `linkedSeatCode`, and `adminHolders` counts them once under their Official Seat to avoid duplicate admin badges.

---

## 6. Governance & Security Invariants

1. **Immutable Hidden SuperAdmin:**  
   - Any governance request targeting `super_admin` or `SUPER_ADMIN` is unconditionally rejected with `403 Forbidden`.  
   - `super_admin` is excluded from `GET /api/v1/admin/seats`, `GET /api/v1/admin/permissions` (`adminHolders`), directories, and role pickers.
2. **Mandatory Audit Reason & Viewer Masking:**  
   - Mutations performed by `super_admin` across Governance, Calendar, and Scoring require an audit `reason` of **at least 3 characters**.  
   - Governance and slot audit logs retain the raw `super_admin` actor for `canSeeSuperAdmin` viewers, and mask it as `actorRole: 'system'` (`Platform Maintenance`, `actorId: null`) for all other viewers.
3. **Strict Downward-Only Dominance (`canActorManageTargetTier` / `canActorChangeMemberRole`):**  
   - Non-SuperAdmin actors may only manage tiers, seats, or members whose rank is strictly lower than their own (`getTierRank(targetTier) < getTierRank(actorTier)`).  
   - Changing a member's `role_tier` (`member` ↔ `coordinator` ↔ `general_assistant`) requires strictly outranking **both** the member's current tier and the target tier.  
   - No visible rank can edit itself or an equal/higher rank (e.g., `eb_president` [80] cannot edit `eb_president` or `super_admin`; `eb_secgen` [60] cannot edit `eb_president` [80], `eb_vp` [70], or `eb_secgen` [60]).  
   - The sole active `eb_president` (`PRES`) seat cannot be deactivated, even by `super_admin`.
4. **Anti-Privilege-Escalation Ceiling (`findEscalatedCapabilities` & `assertNoEffectiveEscalation`):**  
   - Non-SuperAdmin actors cannot grant (`true`) any capability they do not personally hold.  
   - Effective-capability transition checks (`before` → `after`) also block privilege escalation across `null`-override updates, `DELETE` override resets (`resetSeatOverride`, `resetMemberOverride`), and `updateMemberRole` promotions—preventing a lower-privileged admin from resetting a `false` override back to an inherited `true` tier capability they do not hold.
5. **Immediate Session Revocation:**  
   - Changing a seat's `assignedEmail` or setting `isActive = false` atomically deletes active Better Auth `sessions` for the previous seat holder's email.  
   - Changing a `scoring_members` record's `email` or setting `isActive = false` atomically deletes active Better Auth `sessions` for that member's email.
6. **Fail-Closed CSRF (`requireSameOrigin()`):**  
   - All mutating endpoints under `/api/v1/admin/*`, `/api/v1/scoring/admin/*`, and `/api/v1/assistant/proposals/*` enforce `requireSameOrigin()` (noting that `POST /api/v1/assistant/chat` and `DELETE /api/v1/assistant/threads/:id` rely on `securityHeaders` Origin validation when an `Origin` header is present).
7. **Capability-Only Authorization (Zero Split-Brain):**  
   - Scoring, Calendar, Assistant, and Admin routes/UI gate strictly on resolved capabilities (`canApproveScores`, `canLogPrivateScores`, `canManageScoringRegistry`, `canBookSlots`, etc.) rather than hardcoded `seatCode === 'SecGen'` or `requireSeat()` checks, so delegated `general_assistant`, `coordinator`, and `member` accounts operate consistently end-to-end.
