# NVMSA-RFC-002: NVMSA Members’ Scoring Engine — Native Integration Specification

| Field | Details |
| :--- | :--- |
| **Document ID** | `NVMSA-RFC-002` (extends [NVMSA_OS_MASTER_SPEC.md](./NVMSA_OS_MASTER_SPEC.md)) |
| **Status** | `PROPOSED — READY FOR ARCHITECTURE & SECGEN SIGN-OFF` |
| **Author** | Principal Full-Stack Software Engineer |
| **Target Platform** | NVMSA OS Modular Monolith (**Cloudflare Workers · Hono RPC · Cloudflare D1 (SQLite) · Drizzle ORM · Better Auth · React 19 + Vite · Tailwind CSS v4 · TanStack Query**) |
| **Policy Reference** | NVMSA Members’ Scoring System (26–27 Edition) & [ROLE_HIERARCHY.md](../ROLE_HIERARCHY.md) |
| **Primary Timezone** | `Africa/Cairo` via `src/shared/utils/date.ts` |

---

## 1. Executive Summary & Architectural Reconciliation

The initial draft TDD proposed standing up an independent **Next.js + PostgreSQL (Supabase/Neon)** application. Shipping a separate stack would fracture NVMSA OS’s single-PWA strategy, duplicate authentication and org-unit governance, introduce a second database to operate, and lose the existing D1 policy engine and audit infrastructure.

Integrating the Scoring Engine directly into **NVMSA OS** as a first-class vertical slice (`src/server/modules/scoring/` + `src/client/modules/scoring/` + `src/shared/domain/scoring/`) achieves **zero-cost edge infrastructure**, **unified Google OAuth**, **shared canonical `org_units`**, and **compile-time end-to-end type safety** via Hono RPC (`hc<AppType>`).

### 1.1 Critical Draft-vs-Codebase Reconciliations (Architectural Delta)

| # | Draft TDD Assumption | Actual NVMSA OS Ground Truth | Principal Engineering Resolution (`RFC-002`) |
| :-: | :--- | :--- | :--- |
| **1** | Next.js + PostgreSQL (`NUMERIC(8,2)`, `ENUM`, Materialized Views, SQL `BEGIN/COMMIT`) | Cloudflare Workers + **Cloudflare D1 (SQLite)**. SQLite has no fixed-point `NUMERIC` (falls back to IEEE-754 float), no interactive transactions, and a **100 bind-parameter limit per statement**. | Store all points & multipliers as **scaled integer hundredths** (`points_x100 INTEGER`), use `TEXT CHECK (...)` constraints, execute atomic writes via **parameter-chunked `d1.batch()`**, and maintain a **transactionally updated CQRS-lite summary table** (`member_score_summaries`). |
| **2** | `SECGEN` is a separate DB role enum | In `drizzle/0001_seed_nvmsa.sql`, `SecGen` shares `tier = 'eb'` with `VP` and `TREAS`. Granting approval to `tier = 'eb'` would leak SecGen-exclusive powers to VP & Treasurer. | Extend `SeatCapabilities` in `src/shared/constants/roles.ts` with 4 scoring capabilities (`canSubmitScoringBatch`, `canApproveScores`, `canLogPrivateScores`, `canManageScoringRegistry`) defaulted to `false` for approval/private on all visible tiers and **granted exclusively via `seat_capability_overrides` to `seat_code = 'SecGen'`** (plus `super_admin` break-glass with mandatory `reason`). |
| **3** | Members sign in to view `/me` & submit claims | `src/server/core/auth/auth.ts` strictly allowlists only the 13 `office_seats` emails + `SUPER_ADMIN_EMAIL`. Furthermore, `requireSeat` and `calendar.policy.ts` (`canViewManagedFields`) treat `user !== null` as an Official Seat. | Introduce a **Chain-of-Responsibility Identity Resolver** (`SuperAdmin -> OfficialSeat -> RegistryMember`) adding `tier: 'member'` allowlisted against `scoring_members.email` (keeping auth 100% fail-closed). Split `requireAuthenticated()` from `requireOfficialSeat()` (`tier !== 'member'`) so general members never leak internal calendar notes or relocation queues. |
| **4** | `committee_sd VARCHAR(64)` free-text column | Canonical units already live in `org_units` (`SCOPH`, `SCORP`, `SCOME`, `SCORA`, `SCOPE`, `SCORE`, `CBSDD`, `PSDD`, `PNSDD`, `RSDD`, `EB`). | Reference `org_unit_id TEXT NOT NULL REFERENCES org_units(id) ON DELETE RESTRICT` across `scoring_members` and `scoring_events`—eliminating string drift (`"Pubs"` vs `"PNSDD"`). |
| **5** | Monolithic service & repository structure | `calendar.service.ts` (940 LOC) and `calendar.repository.ts` (998 LOC) are already large; `idempotency_keys` and super-admin masking are trapped inside `calendar`. | Apply `.agents/skills/refactor`: execute a **behavior-preserving Phase 0 pre-refactor** extracting `IdempotencyService` and `maskSuperAdminActor` into `src/server/core/`, then decompose `scoring` into **5 focused services** (< 250 LOC each) and **segregated repositories**. |
| **6** | Direct edits/deletes of approved scores | Append-only audit integrity requires zero in-place mutation of approved ledger rows. | Enforce a strict **Ledger State Machine** (`PENDING -> APPROVED \| REJECTED`). Post-approval corrections are strictly **compensating `REVERSAL` ledger rows** linked via `reversed_entry_id`. |
| **7** | Unconstrained frontend bundle size | `scripts/check-bundle-budget.mjs` hard-fails CI if entry > `115 kB` gzipped (warn `108 kB`), any async chunk > `40 kB` gzipped (warn `32 kB`), or CSS > `12 kB` gzipped. | Use **nested lazy sub-routes** inside `src/client/modules/scoring/` (`MemberScorecardView`, `OfficerBatchSubmitView`, `SecGenQueueView`, `ScoringRegistryView`) and zero external charting/command-palette libraries. |

---

## 2. System Architecture, SOLID Matrix & Refactoring Discipline

### 2.1 Vertical Slice Topology (Respecting `eslint.config.js` Zone Boundaries)

```text
src/
├── shared/                                  # PURE TS ONLY (zero React, Hono, Drizzle)
│   ├── constants/
│   │   ├── roles.ts                         # + 'member' tier, + 4 scoring capabilities, SECGEN guard
│   │   └── scoring.ts                       # Named constants: PILLAR_WEIGHTS_BPS, BASE_UNIT_POINTS_X100, STREAK_THRESHOLDS
│   ├── domain/scoring/                      # Shared deterministic core (server authoritative + client preview)
│   │   ├── value-objects.ts                 # Branded PointsScaled, MultiplierScaled, MemberCode, ProofUrl
│   │   ├── modifier.strategies.ts           # Strategy Pattern: 5 policy modifiers
│   │   ├── aggregation.strategies.ts        # Strategy Pattern: RawAccumulative vs WeightedPillar
│   │   ├── scoring-engine.ts                # Pure calculateLedgerPoints() & aggregateMemberScore()
│   │   └── scoring-engine.test.ts           # 100% branch coverage (property + edge-case tests)
│   └── schemas/scoring.schema.ts            # Segregated Zod DTOs (public, member, officer, secgen, commands)
│
├── server/
│   ├── core/                                # Shared infrastructure (zero imports from server/modules/*)
│   │   ├── auth/
│   │   │   ├── seat-resolver.ts             # Chain of Responsibility: SuperAdmin -> Seat -> RegistryMember
│   │   │   └── masking.ts                   # Extracted from calendar (Phase 0 refactor)
│   │   ├── idempotency/
│   │   │   └── idempotency.service.ts       # Extracted from calendar (Phase 0 refactor)
│   │   └── middleware/require-role.ts       # Split: requireAuthenticated() vs requireSeat() vs requireCapability()
│   └── modules/scoring/                     # Vertical Slice — Module 2
│       ├── scoring.table.ts                 # Drizzle SQLite tables (re-exported in core/db/schema.ts)
│       ├── scoring.policy.ts                # Specification Pattern: pure RBAC & privacy predicates
│       ├── scoring.validators.ts            # Chain of Responsibility: batch & claim pre-write validators
│       ├── scoring.projectors.ts            # Privacy-by-construction DTO mappers & CSV-safe exporter
│       ├── repositories/
│       │   ├── scoring.repository.types.ts  # ISP: IScoringReadRepo, IScoringWriteRepo, IRuleRepo, IRegistryRepo
│       │   ├── d1-scoring.repository.ts     # Parameter-chunked d1.batch() + guarded OCC + CQRS summary updates
│       │   ├── in-memory-scoring.repository.ts
│       │   └── scoring.contract.test.ts     # LSP: shared contract suite run against D1 & InMemory
│       ├── services/
│       │   ├── scoring-submission.service.ts
│       │   ├── scoring-approval.service.ts
│       │   ├── scoring-discipline.service.ts
│       │   ├── scoring-query.service.ts
│       │   └── scoring-registry.service.ts
│       ├── streaks/
│       │   └── streak-detectors.ts          # Pluggable IStreakDetector (Participation + Deadline)
│       ├── scoring.routes.ts                # Thin Hono RPC router mounted at /api/v1/scoring
│       └── index.ts                         # Module barrel
│
└── client/modules/scoring/                  # Mirrors server/modules/scoring/ 1-to-1
    ├── index.ts                             # ONLY public barrel (enforced by ESLint)
    ├── api/scoring.queries.ts               # Role- & user-scoped TanStack Query keys + hc<AppType> calls
    ├── hooks/                               # Gesture/filter/keyboard/optimistic state hooks
    ├── components/                          # Focused components (< 150 LOC each)
    └── pages/                               # Sub-lazy views keeping every async chunk < 32 kB gzip
        ├── ScoringShellPage.tsx
        ├── MemberScorecardView.tsx
        ├── OfficerBatchSubmitView.tsx
        ├── SecGenQueueView.tsx
        └── ScoringRegistryView.tsx
```

### 2.2 Mechanically Enforced SOLID Matrix

| Principle | Concrete Design in `scoring` | Mechanical Enforcement |
| :--- | :--- | :--- |
| **SRP** | Each server service owns one bounded workflow (Submission, Approval, Discipline, Query, Registry). Calculation math lives in pure `scoring-engine.ts`; authorization lives in `scoring.policy.ts`; SQL lives in `repositories/`. | File-level unit test suites; target **< 50 lines/function**, **< 250 lines/service**. |
| **OCP** | Adding a new 27–28 modifier, aggregation formula, streak rule, or OS module requires adding a strategy/detector entry without modifying engine or shell orchestration. | `OS_MODULES` registry, `MODIFIER_STRATEGIES` record, `STREAK_DETECTORS` array. |
| **LSP** | `D1ScoringRepository` and `InMemoryScoringRepository` are strictly interchangeable across uniqueness constraints, OCC `version` checks, atomic `d1.batch()` rollbacks, and summary projections. | Shared `scoring.contract.test.ts` suite executing identical assertions against both implementations. |
| **ISP** | Repositories are split into 4 minimal interfaces (`IRuleRepo`, `IRegistryRepo`, `IScoringWriteRepo`, `IScoringReadRepo`) so `ScoringQueryService` cannot invoke write commands and `ScoringRegistryService` does not depend on event batching. DTOs are segregated by caller trust level. | TypeScript interface boundaries + separate Zod schemas in `scoring.schema.ts`. |
| **DIP** | High-level services import only domain interfaces and pure `@shared/*` modules—never `drizzle-orm`, `@cloudflare/workers-types`, or Hono `Context`. Composition happens in a tiny factory inside `scoring.routes.ts`. | `eslint.config.js` + `tsconfig.worker.json` + zero-D1 Vitest unit tests. |

### 2.3 Application of `.agents/skills/refactor` Code-Smell Guardrails

| Refactoring Smell | Concrete Prevention / Fix in NVMSA OS |
| :--- | :--- |
| **Long Method / God Object** | Avoid repeating the 940-LOC `CalendarService` pattern; split `scoring` into 5 focused services and decompose UI into small, single-purpose panels. |
| **Duplicated Code** | Extract `IdempotencyService` and `maskSuperAdminActor` from `calendar` into `src/server/core/` in **Phase 0** before writing `scoring`. Place `scoring-engine.ts` in `src/shared/domain/scoring/` so server authority and client live-preview share one calculation function. |
| **Primitive Obsession** | Replace raw `number`/`string` with branded Value Objects (`PointsScaled`, `MultiplierScaled`, `MemberCode`, `ProofUrl`) validated at construction boundaries. |
| **Magic Numbers / Strings** | Eliminate inline `6`, `0.3`, `2/3`, `0.5`, `5`, `10` literals; export typed `as const` policy tables in `src/shared/constants/scoring.ts`. |
| **Nested Conditionals** | Use flat guard clauses (`assertAuthenticated`, `assertCanApprove`, `assertValidPeriod`) + `ValidationChain` returning structured field/row errors instead of arrow-shaped `if/else` pyramids. |
| **Feature Envy / Inappropriate Intimacy** | Client components never compute privacy filters or raw score math inline; services never construct raw SQL or reach into `d1` handles directly. |
| **Golden Rule #5 ("One thing at a time")** | Phase 0 (pure behavior-preserving refactor of shared core utilities + auth middleware split) ships and passes all existing tests **before** any `scoring` feature code is added. |

---

## 3. Design Patterns Catalog (Mapped to Domain Requirements)

### 3.1 Fixed-Point Value Objects + Strategy Pattern (Deterministic Scoring Engine)

SQLite `NUMERIC` loses precision on `2/3` (`ONLINE_PAIR_MINUS_THIRD`). All arithmetic operates on **integer hundredths (`x100`)**:

```ts
// src/shared/domain/scoring/value-objects.ts
export type PointsScaled = number & { readonly __brand: 'PointsScaled' };
export type MultiplierScaled = number & { readonly __brand: 'MultiplierScaled' };

export const PointsScaled = {
  fromUnits(units: number): PointsScaled {
    if (!Number.isFinite(units)) throw new Error('Points must be finite');
    return Math.round(units * 100) as PointsScaled;
  },
  fromRaw(rawInt: number): PointsScaled {
    if (!Number.isSafeInteger(rawInt)) throw new Error('PointsScaled requires safe integer');
    return rawInt as PointsScaled;
  },
  toDisplay(scaled: PointsScaled): number {
    return scaled / 100;
  },
  add(a: PointsScaled, b: PointsScaled): PointsScaled {
    return (a + b) as PointsScaled;
  },
  negate(a: PointsScaled): PointsScaled {
    return (-a) as PointsScaled;
  },
};
```

```ts
// src/shared/domain/scoring/modifier.strategies.ts
export interface ScoreModifierStrategy {
  readonly code: ScoreModifier;
  readonly allowedPillars?: readonly PillarType[];
  apply(base: PointsScaled): PointsScaled;
}

export const MODIFIER_STRATEGIES: Record<ScoreModifier, ScoreModifierStrategy> = {
  NONE: { code: 'NONE', apply: (base) => base },
  ONLINE_PAIR_MINUS_THIRD: {
    code: 'ONLINE_PAIR_MINUS_THIRD',
    allowedPillars: ['CORE_WORK', 'REPRESENTATION'],
    apply: (base) => PointsScaled.fromRaw(Math.round((base * 2) / 3)),
  },
  CI_VIOLATION_MINUS_50: {
    code: 'CI_VIOLATION_MINUS_50',
    allowedPillars: ['CORE_WORK'],
    apply: (base) => PointsScaled.fromRaw(Math.round(base / 2)),
  },
  ACTIVE_BONUS_PLUS_2: {
    code: 'ACTIVE_BONUS_PLUS_2',
    allowedPillars: ['CORE_WORK', 'REPRESENTATION'],
    apply: (base) => PointsScaled.add(base, ACTIVE_BONUS_POINTS_X100), // +200
  },
  FAIR_WIN_DOUBLE_BONUS: {
    code: 'FAIR_WIN_DOUBLE_BONUS',
    allowedPillars: ['REPRESENTATION', 'CORE_WORK'],
    apply: (base) => PointsScaled.fromRaw(base * 2),
  },
};
```

**Core Deterministic Computation (`calculateLedgerPoints`)**:
1. If `rule.isFlatPoints === true`: `base = rule.flatPointsX100`
2. Else: `base = Math.round((rule.levelMultiplierX100 * rule.roleMultiplierX100 * rule.baseUnitPointsX100) / 10_000)`
   *(e.g., National `150` × Moderator `200` × Base `600` ÷ `10_000` = `1800` → `18.00 pts` — exact integer math!)*
3. `final = MODIFIER_STRATEGIES[modifier].apply(base)`.

**Aggregation Strategy (`ScoreAggregationStrategy`)**:
- `RAW_ACCUMULATIVE` (default): `P1 + P2 + P3 + P4 + P5`
- `WEIGHTED_PILLAR`: `Math.round((3000*P1 + 2000*P2 + 4000*P3 + 500*P4 + 500*P5) / 10_000)`
- Controlled by `lc_config.scoring_aggregation_mode`—switching modes requires **zero ledger migration** because `score_ledger` stores raw `computed_points_x100`.

### 3.2 Chain of Responsibility — Dual-Track Identity & Batch Validation

1. **Identity Resolution Chain** (`src/server/core/auth/seat-resolver.ts`):
   - `SuperAdminResolver` → checks `env.SUPER_ADMIN_EMAIL`
   - `OfficialSeatResolver` → checks active `office_seats` + `tier_capabilities` + `lc_config` + `seat_capability_overrides`, and attaches optional `memberId` if the seat email maps to a `scoring_members` record
   - `RegistryMemberResolver` → checks active `scoring_members` (`is_active = 1`) → resolves `tier: 'member'`, `seatCode: member.id`, `memberId: member.id`, with zero administrative/calendar-mutation capabilities
   - Rejects all other emails (fail-closed allowlist in `src/server/core/auth/auth.ts`).
2. **Batch Submission Validation Chain** (`src/server/modules/scoring/scoring.validators.ts`):
   - `OrgUnitActiveAndScopedValidator` → `ProofUrlSafetyValidator` → `MembersExistValidator` → `RulesActiveValidator` → `ModifierPolicyCompatibilityValidator` → `DuplicateEntryValidator`.
   - Returns structured per-entry diagnostics (`{ index, memberId, code, message }`) in a single `400 VALIDATION_ERROR` payload.

### 3.3 Formal State Machine + Append-Only Compensating Reversals

```text
ScoringEvent:   PENDING ──(approve)──► APPROVED   (terminal)
                   └──────(reject)───► REJECTED   (terminal)

ScoreLedger:    PENDING ──(approve)──► APPROVED ──(reverse)──► [new APPROVED row with entry_type='REVERSAL', -points]
                   └──────(reject)───► REJECTED   (terminal)
```

- **Invariant**: Once `status = 'APPROVED'`, `computed_points_x100`, `rule_id`, `member_id`, and `status` are **never updated or deleted**.
- **Late Minutes Atomic Command**: In `ScoringApprovalService.approveEventBatch()`, marking a `Minutes Taker` row with `{ action: 'LATE_MINUTES_PENALTY' }` executes inside **one `d1.batch()`**:
  1. Updates the `Minutes Taker` ledger row to `status = 'REJECTED'`
  2. Inserts an `APPROVED`, `is_private = 1` Pillar 4 row (`rule_code = 'P4_MISSING_DEADLINE'`, `-x1`)
  3. Updates `member_score_summaries` atomically
  4. Writes a single correlated `scoring_audit_log` entry (`action = 'APPROVE_BATCH_WITH_LATE_PENALTY'`).

### 3.4 Pluggable Streak Detectors (`IStreakDetector`)

```ts
export interface StreakAlertCandidate {
  readonly memberId: string;
  readonly detectorType: 'PARTICIPATION_STREAK' | 'DEADLINE_STREAK';
  readonly milestoneKey: string; // e.g., 'TERM-26-27:PARTICIPATION:5:2026-12-20'
  readonly suggestedRuleCode: string; // 'P4_PARTICIPATION_STREAK_5' | 'P4_PARTICIPATION_STREAK_10' | 'P4_DEADLINE_STREAK_2' | 'P4_DEADLINE_STREAK_5'
  readonly currentCount: number;
  readonly evidenceLedgerIds: readonly string[];
}
```
- **No Auto-Award**: Detectors surface actionable alerts on SecGen’s queue; clicking **"Award Streak"** writes an `APPROVED` Pillar 4 row tagged with `UNIQUE(member_id, streak_milestone_key)` so the same milestone can never be double-awarded even under concurrent clicks.

---

## 4. Database Schema, Indexing & Cloudflare D1 Atomicity

### 4.1 Forward-Only Migrations (`drizzle/0003_scoring_engine.sql` & `drizzle/0004_seed_scoring_rules_2627.sql`)

Strictly additive—`0000_baseline.sql`, `0001_seed_nvmsa.sql`, and `0002_lc_policy_engine.sql` remain untouched.

#### A. Governance Policy Extensions (`ALTER TABLE`)
- `lc_config`: add `scoring_aggregation_mode TEXT NOT NULL DEFAULT 'RAW_ACCUMULATIVE' CHECK (scoring_aggregation_mode IN ('RAW_ACCUMULATIVE', 'WEIGHTED_PILLAR'))`, `active_scoring_period TEXT NOT NULL DEFAULT 'TERM-26-27'`, `scoring_submissions_enabled INTEGER NOT NULL DEFAULT 1`.
- `tier_capabilities` & `seat_capability_overrides`: add 4 capability columns (`can_submit_scoring_batch`, `can_approve_scores`, `can_log_private_scores`, `can_manage_scoring_registry`), with **`seat_capability_overrides` seeded for `seat_code = 'SecGen'`** granting `can_approve_scores = 1`, `can_log_private_scores = 1`, `can_manage_scoring_registry = 1`.

#### B. Core Scoring Tables (SQLite / D1 DDL)

```sql
-- 1. Synced 26-27 Membership Registry
CREATE TABLE scoring_members (
  id                TEXT PRIMARY KEY,
  full_name         TEXT NOT NULL,
  normalized_name   TEXT NOT NULL,
  email             TEXT NOT NULL UNIQUE,
  org_unit_id       TEXT NOT NULL REFERENCES org_units(id) ON DELETE RESTRICT,
  membership_status TEXT NOT NULL CHECK (membership_status IN ('ACTIVE', 'EB', 'TO', 'ALUMNI', 'SUPCO')),
  scoring_eligible  INTEGER NOT NULL DEFAULT 1,
  is_active         INTEGER NOT NULL DEFAULT 1,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX idx_scoring_members_unit_eligible ON scoring_members (org_unit_id, scoring_eligible, is_active);
CREATE INDEX idx_scoring_members_norm_name ON scoring_members (normalized_name);

-- 2. Flattened 26-27 Policy Rubric
CREATE TABLE scoring_rules (
  id                    TEXT PRIMARY KEY,
  rule_code             TEXT NOT NULL UNIQUE,
  pillar                TEXT NOT NULL CHECK (pillar IN ('REPRESENTATION','MANAGERIAL','CORE_WORK','DISCIPLINE','BEHAVIORS')),
  category              TEXT NOT NULL,
  level                 TEXT NOT NULL CHECK (level IN ('LOCAL','NATIONAL','INTERNATIONAL','GLOBAL')),
  role_name             TEXT NOT NULL,
  level_multiplier_x100 INTEGER NOT NULL,
  role_multiplier_x100  INTEGER NOT NULL,
  base_unit_points_x100 INTEGER NOT NULL DEFAULT 600,
  is_flat_points        INTEGER NOT NULL DEFAULT 0,
  flat_points_x100      INTEGER,
  is_private_default    INTEGER NOT NULL DEFAULT 0,
  is_active             INTEGER NOT NULL DEFAULT 1,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  UNIQUE (pillar, category, level, role_name)
);
CREATE INDEX idx_scoring_rules_lookup ON scoring_rules (is_active, pillar, category, level);

-- 3. Batch Event Container
CREATE TABLE scoring_events (
  id                TEXT PRIMARY KEY,
  title             TEXT NOT NULL,
  org_unit_id       TEXT NOT NULL REFERENCES org_units(id) ON DELETE RESTRICT,
  event_date        TEXT NOT NULL,
  scoring_period    TEXT NOT NULL,
  category          TEXT NOT NULL,
  level             TEXT NOT NULL CHECK (level IN ('LOCAL','NATIONAL','INTERNATIONAL','GLOBAL')),
  has_physical_pair INTEGER NOT NULL DEFAULT 0,
  proof_url         TEXT NOT NULL,
  submitted_by_id   TEXT NOT NULL,
  submitted_by_seat TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  reviewed_by_id    TEXT,
  reviewed_at       TEXT,
  rejection_reason  TEXT,
  version           INTEGER NOT NULL DEFAULT 1,
  last_mutation_id  TEXT NOT NULL,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX idx_scoring_events_status_created ON scoring_events (status, created_at DESC);
CREATE INDEX idx_scoring_events_submitter ON scoring_events (submitted_by_seat, created_at DESC);

-- 4. Append-Only Score Ledger
CREATE TABLE score_ledger (
  id                   TEXT PRIMARY KEY,
  event_id             TEXT REFERENCES scoring_events(id) ON DELETE CASCADE,
  member_id            TEXT NOT NULL REFERENCES scoring_members(id) ON DELETE RESTRICT,
  rule_id              TEXT NOT NULL REFERENCES scoring_rules(id) ON DELETE RESTRICT,
  scoring_period       TEXT NOT NULL,
  pillar               TEXT NOT NULL CHECK (pillar IN ('REPRESENTATION','MANAGERIAL','CORE_WORK','DISCIPLINE','BEHAVIORS')),
  entry_type           TEXT NOT NULL DEFAULT 'STANDARD' CHECK (entry_type IN ('STANDARD','CLAIM','DIRECT','STREAK','REVERSAL')),
  modifier             TEXT NOT NULL DEFAULT 'NONE' CHECK (modifier IN ('NONE','ONLINE_PAIR_MINUS_THIRD','CI_VIOLATION_MINUS_50','ACTIVE_BONUS_PLUS_2','FAIR_WIN_DOUBLE_BONUS')),
  computed_points_x100 INTEGER NOT NULL,
  status               TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  is_private           INTEGER NOT NULL DEFAULT 0,
  proof_url            TEXT,
  notes                TEXT,
  reversed_entry_id    TEXT REFERENCES score_ledger(id) ON DELETE RESTRICT,
  streak_milestone_key TEXT,
  submitted_by_id      TEXT NOT NULL,
  reviewed_by_id       TEXT,
  reviewed_at          TEXT,
  created_at           TEXT NOT NULL
);
CREATE UNIQUE INDEX uq_ledger_event_member_rule
  ON score_ledger (event_id, member_id, rule_id)
  WHERE event_id IS NOT NULL AND entry_type = 'STANDARD';
CREATE UNIQUE INDEX uq_ledger_streak_milestone
  ON score_ledger (member_id, streak_milestone_key)
  WHERE streak_milestone_key IS NOT NULL;
CREATE UNIQUE INDEX uq_ledger_single_reversal
  ON score_ledger (reversed_entry_id)
  WHERE reversed_entry_id IS NOT NULL;
CREATE INDEX idx_ledger_member_period_approved
  ON score_ledger (member_id, scoring_period, created_at DESC)
  WHERE status = 'APPROVED';
CREATE INDEX idx_ledger_pending_queue
  ON score_ledger (status, entry_type, created_at DESC)
  WHERE status = 'PENDING';
CREATE INDEX idx_ledger_event_id ON score_ledger (event_id);

-- 5. CQRS-Lite Read Projection
CREATE TABLE member_score_summaries (
  member_id            TEXT NOT NULL REFERENCES scoring_members(id) ON DELETE CASCADE,
  scoring_period       TEXT NOT NULL,
  rep_points_x100      INTEGER NOT NULL DEFAULT 0,
  mgr_points_x100      INTEGER NOT NULL DEFAULT 0,
  core_points_x100     INTEGER NOT NULL DEFAULT 0,
  disc_points_x100     INTEGER NOT NULL DEFAULT 0,
  behav_points_x100    INTEGER NOT NULL DEFAULT 0,
  raw_total_x100       INTEGER NOT NULL DEFAULT 0,
  weighted_total_x100  INTEGER NOT NULL DEFAULT 0,
  public_total_x100    INTEGER NOT NULL DEFAULT 0,
  approved_entry_count INTEGER NOT NULL DEFAULT 0,
  updated_at           TEXT NOT NULL,
  PRIMARY KEY (member_id, scoring_period)
);
CREATE INDEX idx_summaries_period_raw ON member_score_summaries (scoring_period, raw_total_x100 DESC);
CREATE INDEX idx_summaries_period_weighted ON member_score_summaries (scoring_period, weighted_total_x100 DESC);

-- 6. Immutable Scoring Audit Log
CREATE TABLE scoring_audit_log (
  id          TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('EVENT','LEDGER','MEMBER','RULE','SUMMARY')),
  entity_id   TEXT NOT NULL,
  actor_id    TEXT NOT NULL,
  actor_seat  TEXT NOT NULL,
  actor_role  TEXT NOT NULL,
  action      TEXT NOT NULL,
  diff_json   TEXT NOT NULL,
  request_id  TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_scoring_audit_entity ON scoring_audit_log (entity_type, entity_id, created_at DESC);
```

### 4.2 D1 Batch Atomicity & 100-Parameter Limit Safety
1. Emit 1 prepared statement per ledger row (well below D1’s 100 bind-parameter limit per statement) inside one `this.d1.batch(statements)` call—guaranteed atomic rollback on any constraint error even at 150+ attendees.
2. Guard multi-statement approvals with `UPDATE scoring_events SET status = 'APPROVED', version = version + 1, last_mutation_id = ? WHERE id = ? AND status = 'PENDING' AND version = ?` and guard subsequent statements with `WHERE EXISTS (SELECT 1 FROM scoring_events WHERE id = ? AND last_mutation_id = ?)`. If a stale tab clicks Approve concurrently, 0 rows mutate and the service throws `412 PreconditionFailedError`.

---

## 5. Security, Privacy & RBAC Architecture

### 5.1 Extended Capability Matrix

| Capability | `member` *(Registry)* | `officer_sc` / `officer_sd` / `officer_sd_ops` | `eb` (`VP`, `TREAS`) | `SecGen` *(Seat Override)* | `eb_president` | `super_admin` *(Hidden)* |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| View own scorecard, pillar breakdown & own Pillar 4/5 history | ✅ | ✅ *(if linked)* | ✅ *(if linked)* | ✅ | ✅ | ✅ |
| Submit standalone External / National Claim | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `canSubmitScoringBatch` (scoped to `allowedOrgUnits` or any unit if `canBookAnyUnit`) | ❌ | ✅ *(scoped)* | ✅ *(any unit)* | ✅ | ✅ | ✅ |
| `canApproveScores` (Approve / Reject / Override / Reverse / Award Streak) | ❌ | ❌ | ❌ | **✅ (Sole)** | ❌ | ✅ *(break-glass + reason)* |
| `canLogPrivateScores` (Direct Pillar 4/5 + read others' private rows) | ❌ | ❌ | ❌ | **✅ (Sole)** | ❌ | ✅ *(break-glass + reason)* |
| `canManageScoringRegistry` (Import members / manage rules / LGA CSV export) | ❌ | ❌ | ❌ | **✅** | ✅ | ✅ |
| Calendar `requireSeat()` (Notes, Relocation Queue, Booking) | **❌ Blocked** | ✅ | ✅ | ✅ | ✅ | ✅ |

### 5.2 Defense-in-Depth Privacy & STRIDE Mitigations

1. **SQL-Level + Projector-Level Pillar 4/5 Isolation**: Non-`canLogPrivateScores` queries enforce `AND (is_private = 0 OR member_id = ?)` in SQL and strip `reviewedById` / mask `super_admin` actors as `Platform Maintenance`. Leaderboards never expose Pillar 4/5 breakdowns.
2. **Proof URL Hardening**: `isSafeProofUrl()` parses via `new URL()`, requires `protocol === 'https:'`, rejects credentials-in-URL, blocks loopback/private hostnames, and caps length at `1024` chars.
3. **CSV Formula Injection Protection**: `escapeCsvCell()` prefixes leading `=`, `+`, `-`, `@`, `\t`, or `\r` with `'` before RFC-4180 quoting; sets `Content-Disposition: attachment` + `X-Content-Type-Options: nosniff`.
4. **Idempotency Replay Safety**: All `POST`/`PATCH` scoring mutations support `Idempotency-Key` via the shared `src/server/core/idempotency/idempotency.service.ts` (24h TTL, SHA-256 payload hash check returning `422 IDEMPOTENCY_CONFLICT` on mismatch).
5. **Client Cache Privacy**: All `/api/v1/scoring/*` responses (except static `/rules`) emit `Cache-Control: private, no-store`. TanStack Query keys embed `[user.id]` and are purged immediately in `useSession().signOut()`.

---

## 6. Typed Hono RPC API Contract (`/api/v1/scoring`)

| Method & Path | Middleware Guard | Purpose |
| :--- | :--- | :--- |
| `GET /rules` | `requireAuthenticated()` | Active 26–27 rubric catalog |
| `GET /members/search?q=&orgUnitId=` | `requireCapability('canSubmitScoringBatch')` | Fast indexed member picker for Officer batch form & SecGen `Cmd+K` |
| `GET /me?period=` | `requireAuthenticated()` | Own scorecard (total, eligibility, rank, 5 pillars) + cursor-paginated ledger history |
| `GET /leaderboard?period=&orgUnitId=&cursor=` | `requireAuthenticated()` | Eligible-only ranked leaderboard from `member_score_summaries` (P4/P5 breakdowns stripped) |
| `POST /claims` | `requireAuthenticated()` | Member standalone external/national claim (`status = 'PENDING'`, `entry_type = 'CLAIM'`) |
| `POST /events/batch` | `requireCapability('canSubmitScoringBatch')` | Officer atomic batch event submission (`1` event + `N` ledger rows, `Idempotency-Key` supported) |
| `GET /events/mine?cursor=` | `requireCapability('canSubmitScoringBatch')` | Officer’s own submitted events with live status |
| `GET /admin/queue` | `requireCapability('canApproveScores')` | Pending events (grouped with attendees) + pending claims + active Streak Alerts |
| `POST /admin/events/:id/approve` | `requireCapability('canApproveScores')` | 1-click atomic batch approval with optional inline `overrides[]` & `LATE_MINUTES_PENALTY` (`expectedVersion` OCC) |
| `POST /admin/events/:id/reject` | `requireCapability('canApproveScores')` | Atomic batch rejection with mandatory `rejectionReason` (`expectedVersion` OCC) |
| `POST /admin/claims/:id/review` | `requireCapability('canApproveScores')` | Approve or reject a standalone member claim |
| `POST /admin/ledger/direct` | `requireCapability('canLogPrivateScores')` | SecGen `Cmd+K` direct Pillar 4/5 entry (immediately `APPROVED`, `is_private = 1`) |
| `POST /admin/ledger/:id/reverse` | `requireCapability('canApproveScores')` | Append-only compensating `REVERSAL` entry for post-approval dispute resolution |
| `POST /admin/streaks/award` | `requireCapability('canApproveScores')` | 1-click award for a detected streak milestone (idempotent via `streak_milestone_key`) |
| `POST /admin/registry/import` | `requireCapability('canManageScoringRegistry')` | Bulk upsert 26–27 members (`dryRun: true` preview mode supported) |
| `GET /admin/export?type=leaderboard\|ledger&period=` | `requireCapability('canManageScoringRegistry')` | Formula-safe RFC-4180 CSV export for LGA reporting |
| `POST /admin/summaries/reconcile` | `requireCapability('canApproveScores')` | Verifies & repairs `member_score_summaries` against `SUM(score_ledger)` |

---

## 7. Performance, Scalability & Mobile-First UX Budgets

| Dimension | Target / Hard Budget | Architectural Mechanism |
| :--- | :--- | :--- |
| **Leaderboard & `/me` API p95** | `< 80 ms` (edge + D1) | Single-table indexed read from `member_score_summaries` (no runtime `SUM`/`GROUP BY` scans). |
| **Batch Event Submit / Approve (50 attendees)** | `< 250 ms` p95 | Single round-trip `d1.batch()` with 1 statement per ledger row. |
| **Officer Submission UX** | `< 45 s` / event | Committee-filtered fast checklist, smart default role (`Attendee`), inline role pills, live server-identical point preview via shared `scoring-engine.ts`. |
| **SecGen Weekly Review UX** | `< 5 min` / week | Event-grouped collapsible cards with 1-click Approve, inline override drawer, `Cmd+K` quick Pillar 4/5 drawer, Streak Alert banner. |
| **Client Entry Bundle** | `<= 108 kB` warn / `115 kB` fail | `scoring` registered lazily in `modules.registry.ts`; zero impact on initial Calendar load. |
| **Client Async Chunks** | `<= 32 kB` warn / `40 kB` fail | Nested `React.lazy()` per scoring view + zero third-party chart/cmdk packages. |
| **Worker Redirect Parity** | Zero 404s on deep links | Add `/scoring` & `/scoring/*` redirects in `wrangler.jsonc` (`run_worker_first`) and `src/server/index.ts`. |

---

## 8. Adversarial Edge-Case & Failure Mode Matrix (FMEA)

| Scenario | Failure Risk | Built-In Guardrail |
| :--- | :--- | :--- |
| **1. Concurrent SecGen double-click on "Approve Batch"** | Double-counting summary points or duplicate audit rows | `Idempotency-Key` replay + `version` OCC + `last_mutation_id` guard in `d1.batch()` → second request replays or returns `412`. |
| **2. General `member` hits `GET /api/v1/calendar/relocations`** | Exposure of internal EB/Officer calendar notes | Phase 0 splits `requireSeat()` (`tier !== 'member'`) from `requireAuthenticated()`. Returns `403 FORBIDDEN`. |
| **3. `VP` or `TREAS` calls `POST /admin/events/:id/approve`** | Violation of SecGen-exclusive mutation authority | `canApproveScores` is `false` on `eb` tier and granted solely via `seat_capability_overrides` for `SecGen`. Returns `403 FORBIDDEN`. |
| **4. 120-attendee General Assembly submission** | Exceeding D1’s 100 bind-parameter limit per SQL statement | `d1-scoring.repository.ts` emits 1 statement per row inside one atomic `d1.batch()`. |
| **5. `ONLINE_PAIR_MINUS_THIRD` on 6.00 base points** | Floating-point drift (`3.9999999996`) across 30 entries | Integer hundredths (`Math.round(600 * 2 / 3) = 400` → exact `4.00`); zero IEEE-754 drift. |
| **6. Officer submits duplicate attendee for same role** | Double points for 1 member in 1 event | Caught by `DuplicateEntryValidator` (`400`) AND backed by DB partial unique index `uq_ledger_event_member_rule`. |
| **7. Late Minutes Taker clicked on approval** | Partial state (rejected minutes without Pillar 4 penalty) | Single `d1.batch()` rejects `Minutes Taker` row, inserts `APPROVED` private Pillar 4 `-x1` row, updates summary, and logs audit atomically. |
| **8. Malicious event title `=HYPERLINK(...)` exported to CSV** | Excel/Sheets formula execution on SecGen's laptop | `escapeCsvCell()` prefixes leading `= + - @ \t \r` with `'` before RFC-4180 quoting. |
| **9. Registry member email changed after handover** | Stale session accessing old/wrong member profile | `sessionMiddleware` resolves live `scoring_members` & `office_seats` on every request; deactivated emails return `authOutcome = 'seat_revoked'`. |
| **10. Summary drift from manual DB maintenance** | Leaderboard total diverges from ledger sum | `POST /admin/summaries/reconcile` recomputes `member_score_summaries` directly from `score_ledger WHERE status = 'APPROVED'` and logs any diff. |

---

## 9. Phased Execution & Verification Roadmap

| Phase | Scope | Verification Gate |
| :--- | :--- | :--- |
| **Phase 0: Pre-Integration Surgical Refactor** | Extract `IdempotencyService` & `maskSuperAdminActor` from `calendar` to `src/server/core/`. Split `requireSeat()` vs `requireAuthenticated()`. Update `calendar.policy.ts` (`canViewManagedFields` checks `tier !== 'member'`). | `pnpm test && pnpm lint && pnpm typecheck` — 100% existing tests pass unchanged. |
| **Phase 1: Pure Domain, Schema & Dual-Track Auth** | Build `src/shared/domain/scoring/`. Author `0003_scoring_engine.sql` & `0004_seed_scoring_rules_2627.sql`. Extend `scripts/check-migrations.mjs`. Wire dual-track identity resolution & 4 scoring capabilities with `SecGen` override. | `scoring-engine.test.ts`; `pnpm db:migrate:local && pnpm check:migrations`; auth tests prove `VP`/`TREAS` cannot approve & `member` cannot access calendar managed routes. |
| **Phase 2: Server Vertical Slice & Contract Tests** | Implement segregated repositories (`D1` + `InMemory` + shared LSP `scoring.contract.test.ts`), validation chain, privacy projectors, streak detectors, 5 focused services, and Hono routes at `/api/v1/scoring`. | Full service, contract, privacy-isolation, OCC `412`, idempotency, and 150-attendee batch tests green. |
| **Phase 3: Mobile-First Client Slice & Shell Integration** | Register `scoring` in `modules.registry.ts` and add `/scoring*` Worker redirects. Build sub-lazy views: Member Scorecard + Claim Modal, Officer `< 45s` Batch Form, SecGen Event Queue + `Cmd+K` Drawer + Streak Banner + Safe CSV Export, and Registry Importer. | `pnpm build && pnpm check:budgets` (all async chunks `< 32 kB`, entry `< 108 kB`, CSS `< 12 kB`), `pnpm lint && pnpm typecheck && pnpm test`. |
| **Phase 4: Pilot UAT & Production Cutover** | Dry-run import of 26–27 Membership Registry; UAT with 2 Local Officers + SecGen + 5 Members verifying `-1/3` online pair, `-50%` CI, late minutes penalty, reversal, and streak awards; run `summaries/reconcile` (0 drift); deploy via `pnpm deploy`. | Zero calculation discrepancies, p95 `< 250 ms`, SecGen sign-off. |

---

## 10. Open Decisions Requiring SecGen Sign-Off Before Cutover

1. **Default Leaderboard Aggregation Mode**: Confirm whether `lc_config.scoring_aggregation_mode` defaults to **`RAW_ACCUMULATIVE`** (`P1 + P2 + P3 + P4 + P5`) or **`WEIGHTED_PILLAR`** (`30% / 20% / 40% / 5% / 5%`). *(Implemented via Strategy Pattern — toggleable with zero migration.)*
2. **Executive Board (`EB`) Leaderboard Eligibility**: Policy explicitly excludes `TO`, `ALUMNI`, and `SUPCO`. Confirm whether `EB` members default to `scoring_eligible = false` on competitive leaderboards.
3. **Public Leaderboard Total Scope**: Should the member-visible leaderboard total include Pillar 4 & 5 inside the aggregate total (while hiding the P4/P5 breakdown), or display `public_total_x100` (`P1 + P2 + P3` only) publicly while showing the full 5-pillar total privately on `/scoring/me`?
