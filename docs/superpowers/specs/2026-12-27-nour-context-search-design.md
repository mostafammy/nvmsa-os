# Design Spec: Nour Multi-Entity Context Search & Autocomplete

**Date:** 2026-12-27
**Status:** Approved (Approach A)
**Scope:** Full-stack (`src/shared/`, `src/server/modules/assistant/`, `src/client/modules/assistant/`) — zero D1 migrations

---

## 1. Intent & Why

Users can now open **Member Inspector** and click **Ask Nour** to pin a member beside Nour side-by-side. The reverse workflow inside **Nour Chat** is still missing: typing in Nour gives users no way to search for and attach members (by Arabic/English name, alias, ID, or email) or other NVMSA entities (Scoring Rules, Committees/Org Units) as live conversation context.

Existing pieces we should reuse rather than duplicate:
- [deterministic-matcher.ts](../../../src/server/modules/assistant/tools/member-resolution/deterministic-matcher.ts) already provides sub-20ms bilingual Arabic/English phonetic, alias, and `ORG_UNIT_ALIASES` matching (`buildMemberDirectoryIndex`, `scoreMemberAgainstQuery`, `ORG_UNIT_ALIASES`).
- `scoring_rules` and `CANONICAL_ORG_UNITS` already power scoring calculations (`calculateLedgerPoints`, `formatPoints`) and committee colors (`getOrgUnitBadgeClass`).
- [PromptInput.tsx](../../../src/client/modules/assistant/components/PromptInput.tsx) already hosts an animated bottom toolbar dock (`toolbarDockRef`) and popovers.
- `scoring_members` in [scoring.table.ts](../../../src/server/modules/scoring/scoring.table.ts) currently has **no `phone` column** in D1. v1 supports multi-field autocomplete across Arabic/English names, aliases, IDs, and (for authorized roles only) emails, structured so a future `phone` column plugs in as one additional field scorer without changing contracts or UI.

Meanwhile, `GET /api/v1/scoring/members/search` is gated to batch/registry seats, returns raw emails, and does not use the bilingual matcher — so we need a proper polymorphic, RBAC-safe **Context Search Service** and a polished, Apple-grade frosted-glass autocomplete UI.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Polymorphic Backend Search Service (SOLID / OCP / DIP):** Define an `IContextSearchProvider` port with 3 v1 providers (`MemberContextSearchProvider`, `ScoringRuleContextSearchProvider`, `OrgUnitContextSearchProvider`) orchestrated by a `ContextSearchService` Facade at `GET /api/v1/assistant/context/search`.
- **Multi-Attach Context (`attachedContexts`, max 5):** Evolve `NourControllerContext` from single `pinnedMember` to deduplicated multi-kind attachments (`member | rule | unit`), keeping `pinnedMember` and `attachMemberToNour(...)` backwards-compatible with `MemberInspectorSheet`.
- **Dual-Trigger Frosted-Glass Autocomplete (`ui-ux-pro-max` + `.taste-skill`):**
  - Inline **`@query`** trigger inside `PromptInput` (supporting Arabic/English multi-word names like `@أحمد علي` or `@ahmed ali`, IDs, and email fragments for authorized roles — while never triggering mid-email like `ahmed@gmail.com`).
  - Toolbar **`+ Context`** button opening the exact same combobox with a dedicated search input and `All / Members / Rules / Units` filter pills.
  - Distinct vector icon & semantic badge per kind (`User` + committee badge for `member`, `Scale` + points badge for `rule`, `Building2` + official IFMSA committee color badge for `unit`).
  - Clicking an attached `member` chip opens the side-by-side `MemberInspectorSheet` on desktop (and closes Nour first on `< 1024px`).
- **Keyboard & Accessibility Excellence:** Full WCAG `combobox`/`listbox` semantics (`role="dialog"`, `role="listbox"`, `aria-activedescendant`, `↑`/`↓`/`Enter`/`Tab`/`Esc`), visible focus indicators, `dir="auto"` for Arabic/English names, `prefers-reduced-motion` honored.
- **Surgical Refactoring (`.agents/skills/refactor`):** Zero duplication of `deterministic-matcher.ts`, `ORG_UNIT_ALIASES`, or `calculateLedgerPoints`; small focused modules with strict unidirectional dependencies.

### Non-Goals
- No D1 schema migrations (no `phone` column added in v1).
- No full-directory client downloads or duplicating phonetic matchers in client JS.
- No new Tailwind CSS utility classes added (reuse existing utilities + inline styles to keep `index-*.css` strictly unchanged at 0 added bytes).
- No changes to Nour's LLM tool-calling execution or proposal confirmation flow.

### Anti-Goals
- Leaking member emails or allowing email-substring enumeration by non-authority / non-directory roles.
- Firing spurious `@` autocomplete popups inside normal email addresses (e.g. `ahmed@gmail.com`).
- Allowing stale HTTP search responses to overwrite newer keystrokes (must debounce + abort).
- Allowing attached contexts to leak across sign-out or account switch (synchronous zero-frame masking).
- Letting 12 Member matches starve matching Rules and Units when searching `All`.

---

## 3. Approaches Considered

| Approach | Description | Trade-offs | Decision |
|---|---|---|---|
| **Approach A: Polymorphic Backend Search Registry + Dual-Trigger Glass Combobox** | `IContextSearchProvider` port + 3 server providers (`Member`, `Rule`, `Unit`) behind `ContextSearchService` at `GET /api/v1/assistant/context/search`, consumed via debounced/abortable `useContextSearch` by a frosted-glass `@` / `+ Context` combobox. | Adds one clean authenticated endpoint and focused files, **but** reuses server bilingual matching (zero client bloat), enforces strict email PII redaction, and makes adding future entity types (`event`, `audit`, `booking`) a single provider class. | **Chosen** |
| **Approach B: Client-Side Filtering Over Existing Endpoints** | Fetch full member registry, rules, and org units to the browser and run autocomplete locally. | No new endpoint, **but** `fetchRegistryMembers` is admin-only (breaks search for regular members), leaks emails to client, duplicates phonetic matcher into JS bundle, and does not scale. | Rejected |

---

## 4. Visual & Interaction Design (`ui-ux-pro-max` + `.taste-skill`)

```text
┌─────────────────────────────────────────────────────────────┐
│  Search context…                                     [ ✕ ]  │ ← shown when opened via `+ Context`
│  ( All )  ( Members )  ( Rules )  ( Units )                 │ ← filter pills
├─────────────────────────────────────────────────────────────┤
│  ▸ [ 👤 ]  Ahmed Ali · أحمد علي          [ SCOME ]   Name   │ ← User icon (amber soft ring)
│            NVMSA-2627-019 · ahmed.ali@gmail.com             │   (email only if authorized)
│    [ ⚖️ ]  Local OC Member                [ +15.00 ]  Rule   │ ← Scale icon (brand gold pill)
│            CORE_WORK · Local · CORE_OC_LOCAL                │
│    [ 🏛️ ]  SCOME                          [ SCOME ]   Unit   │ ← Building2 icon (IFMSA color)
│            Standing Committee on Medical Education          │
├─────────────────────────────────────────────────────────────┤
│  ↑↓ Navigate   ↵ Attach   Esc Close                         │
└─────────────────────────────────────────────────────────────┘

Attached chips above PromptInput composer (up to 5, multi-kind):
┌─────────────────────────────────────────────────────────────┐
│ [ 👤 Ahmed Ali · SCOME × ] [ ⚖️ Local OC (+15) × ] [ 🏛️ SCOME × ]
│  └─ clicking a Member chip opens MemberInspectorSheet side-by-side!
├─────────────────────────────────────────────────────────────┤
│  Ask Nour about @أحمد…                                      │
│  [ ✦ Gemini 2.5 ▾ ] [ + Context ] [ ⚡ Prompts ]    [🎙][↑]  │
└─────────────────────────────────────────────────────────────┘
```

### Surface & Motion Craft
- **Glassmorphism:** Popover surface uses `backgroundColor: 'rgb(20 16 12 / 0.88)'`, `backdropFilter: 'blur(18px) saturate(150%)'`, specular border `rgb(255 241 214 / 0.18)`, and soft ambient shadow — preserving ≥ 4.5:1 text contrast on warm obsidian.
- **Transitions:** Compositor-only `opacity + y + scale` (`duration: 0.16`, `ease: [0.2, 0.8, 0.2, 1]`), matching existing `PromptInput` popovers and honoring `prefers-reduced-motion`.
- **Distinct Entity Identity:**
  - `member`: `User` icon + `bg-brand-soft border-brand-glow/30 text-brand-text` icon well + committee badge (`getOrgUnitBadgeClass`).
  - `rule`: `Scale` icon + `bg-elevated border-line-strong text-brand-text` icon well + points pill (`+15.00` gold / `-5.00` red).
  - `unit`: `Building2` icon + official IFMSA badge (`getOrgUnitBadgeClass`).
- **Match Highlighting:** Pure segment splitter wraps matched substrings in `<mark>` styled inline (`backgroundColor: 'rgb(229 162 36 / 0.24)'`, `color: '#faf6ee'`, `borderRadius: '3px'`, no new Tailwind utility class).

---

## 5. Shared Wire Contract

In [assistant.schema.ts](../../../src/shared/schemas/assistant.schema.ts) and [src/shared/types/index.ts](../../../src/shared/types/index.ts):

- `MAX_ATTACHED_CONTEXTS = 5`
- `AssistantContextKindSchema = z.enum(['member', 'rule', 'unit'])`
- `AssistantContextMatchFieldSchema = z.enum(['id', 'email', 'name', 'alias', 'code', 'category', 'pillar', 'unit'])`
- `AssistantContextItemMetaSchema`:
  ```ts
  z.object({
    orgUnitId: z.string().trim().max(32).optional(),
    ruleCode: z.string().trim().max(80).optional(),
    pillar: z.enum(SCORING_PILLARS).optional(),
    pointsX100: z.number().int().optional(),
    membershipStatus: z.string().trim().max(32).optional(),
  }).optional()
  ```
- `AssistantContextItemSchema`:
  ```ts
  z.object({
    kind: AssistantContextKindSchema,
    id: z.string().trim().min(1).max(128),
    label: z.string().trim().min(1).max(160),
    subtitle: z.string().trim().max(200).optional(),
    badge: z.string().trim().max(40).optional(),
    meta: AssistantContextItemMetaSchema,
  })
  ```
- `AssistantContextSearchHitSchema`:
  `z.object({ item: AssistantContextItemSchema, score: z.number().min(0).max(1), matchedField: AssistantContextMatchFieldSchema })`
- `AssistantContextSearchQuerySchema`:
  - `q`: `z.string().trim().max(80).default('')`
  - `kinds`: optional comma-separated string validated/split into deduplicated `AssistantContextKind[]`
  - `limit`: `z.coerce.number().int().min(1).max(20).default(12)`
- `AssistantContextSearchResponseSchema`:
  `z.object({ query: z.string(), items: z.array(AssistantContextSearchHitSchema), countsByKind: z.object({ member: z.number().int().nonnegative(), rule: z.number().int().nonnegative(), unit: z.number().int().nonnegative() }) })`
- `AssistantUiContextSchema`: adds `attachedContexts: z.array(AssistantContextItemSchema).max(5).optional()` while keeping `activeRoute` and `viewingMemberId` intact.

---

## 6. Architecture & SOLID Module Map

### Backend (`src/server/modules/assistant/context-search/`)

| File | Pattern / Responsibility |
|---|---|
| `context-search.port.ts` | Port (DIP / ISP): `IContextSearchProvider` (`readonly kind`, `canSearch(actor)`, `search(query, actor, limit)`), `ContextSearchHit`, `canViewMemberEmails(actor)` (`canSubmitScoringBatch || canManageScoringRegistry || (isScoreAuthoritySeat(actor) && canApproveScores)`). |
| `member-context.provider.ts` | Strategy (SRP): Loads active members via `IMemberRegistryRepository.listMembers({ includeInactive: false, limit: 500 })`. Empty query returns top active members sorted by `fullName`. Non-empty query ranks: exact/prefix `id` (`1.0`/`0.97`) → prefix/substring `email` (`0.95`/`0.90`, **strictly gated by `canViewMemberEmails(actor)`**) → normalized Arabic/English prefix on `fullName` (`0.94`) or `searchAliases` (`0.92`) → bilingual phonetic/fuzzy fallback via `buildMemberDirectoryIndex` + `scoreMemberAgainstQuery` from `deterministic-matcher.ts`. Projects redacted `subtitle` (`id · email` only when `canViewMemberEmails(actor)`, else `id · membershipStatus`). Ready to add `phone` scoring when a D1 column lands. |
| `rule-context.provider.ts` | Strategy (SRP): Loads active rules via `IScoringRuleRepository.listActiveRules()`. Ranks matches across `ruleCode`, `roleName`, `category`, `pillar`, and `level`. Computes `pointsX100 = calculateLedgerPoints(rule, 'NONE')` and `badge = formatPoints(pointsX100)`. |
| `unit-context.provider.ts` | Strategy (SRP): Searches `CANONICAL_ORG_UNITS` + `ORG_UNIT_ALIASES` (e.g. `RSD` → `RSDD`) by code, alias, name, and branch. |
| `context-search.service.ts` | Facade + Registry (OCP): Filters registered providers by `kinds` and `canSearch(actor)`, fans out via `Promise.all`, computes `countsByKind` across returned hits, applies balanced per-kind cap when searching multiple kinds (`All`) so one kind cannot crowd out others, merges and sorts descending by `score` then `item.label`, caps at `limit`. |
| `index.ts` | Barrel exporting port, providers, service, and factory helper. |
| `src/server/modules/assistant/assistant.routes.ts` | Wires `contextSearchService` in `createAssistantContainer` and exposes `GET /context/search` (`requireAuthenticated()`, `zValidator('query', AssistantContextSearchQuerySchema)`, `Cache-Control: private, no-store`). |
| `src/server/modules/assistant/context/turn-context.ts` | Extends `AssistantUiContextHint` with `attachedContexts` and emits `attachedContexts` inside `wrapUntrustedData('ui_hint', ...)` whenever any context field is present. |

### Frontend (`src/client/modules/assistant/`)

| File | Responsibility |
|---|---|
| `utils/mention-trigger.ts` | Pure parser `detectInlineMention(text, cursorPos)` (triggers only when `@` is at index 0 or preceded by whitespace; captures up to cursor, max 40 chars, max 2 spaces so multi-word names like `@أحمد علي` work while mid-email `ahmed@gmail.com` is ignored) and `removeInlineMention(text, match)`. |
| `context/NourControllerContext.tsx` | Evolves state to `attachedContexts: readonly AssistantContextItem[]` (`MAX_ATTACHED_CONTEXTS = 5`), adds `attachContext`, `removeContext`, `clearContexts` actions, derives `pinnedMember` from the first attached `member` item, and keeps `attachMemberToNour(member, opts?)` backwards-compatible. Zero-frame user-switch masking clears all attachments synchronously on user change. |
| `api/assistant.api.ts` | Adds `searchAssistantContext({ q, kinds, limit, signal })` hitting `GET /api/v1/assistant/context/search`. |
| `hooks/useContextSearch.ts` | `180ms` debounced, abort-safe TanStack Query hook (`placeholderData: keepPreviousData`, `staleTime: 30_000`) keyed by `[userId, kindsKey, debouncedQ]`. |
| `components/AttachedContextBar.tsx` | Renders attached multi-kind chips above the composer with distinct icons (`User` / `Scale` / `Building2`), committee/points badges, `dir="auto"`, `×` remove buttons, and click-to-inspect on `member` chips. |
| `components/ContextPickerPopover.tsx` | Frosted-glass accessible combobox (`role="dialog"`, `role="listbox"`, `aria-activedescendant`, `↑`/`↓`/`Enter`/`Tab`/`Esc`), filter pills (`All`, `Members`, `Rules`, `Units`), distinct icon + badge per kind, attached checkmark indicator, max-5 hint, loading/empty/error states, inline match highlighting, `dir="auto"`. |
| `components/PromptInput.tsx` | Integrates `+ Context` dock button + inline `@` detection + keyboard interception while combobox is open; accepts context picker props cleanly without inflating complexity. |
| `components/NourPanel.tsx` | Connects `attachedContexts` to `AttachedContextBar` (clicking member chip calls `handleInspectMember` side-by-side on desktop) and sends `uiContext.attachedContexts` + `viewingMemberId` (first attached member) to `useNourChat`. |

---

## 7. Global Constraints

- Zero D1 migrations; no modifications under `drizzle/`.
- Strict TypeScript: `pnpm typecheck` (`tsconfig.app.json` and `tsconfig.worker.json`) exits 0.
- ESLint clean: `pnpm lint` exits 0.
- Full Vitest suite green: `pnpm test` exits 0 (pure logic tested directly in node Vitest — no jsdom/RTL).
- Build clean: `pnpm build` exits 0; zero new Tailwind CSS utility classes added (`index-*.css` hash stays unchanged at 0 added bytes).
- Strict RBAC & PII safety: regular members cannot match against or view other members' emails.
- Prompt injection safety: `attachedContexts` strictly passed through `wrapUntrustedData('ui_hint', ...)`.
- Accessibility & i18n: `dir="auto"` on Arabic/English names/labels/subtitles, visible focus rings, keyboard-only operability, `prefers-reduced-motion` honored.

---

## 8. Verification Criteria

1. `pnpm typecheck && pnpm lint && pnpm test && pnpm build` exit 0.
2. `index-CRTyGS9F.css` size unchanged (0 new CSS bytes added).
3. Automated unit & route tests pass for:
   - Shared schemas (`assistant.schema.test.ts`).
   - All 3 backend providers including bilingual Arabic/English matching, alias matching, email redaction (`context-providers.test.ts`).
   - `ContextSearchService` parallel fan-out, kind filtering, balanced multi-kind allocation (`context-search.service.test.ts`).
   - `GET /api/v1/assistant/context/search` auth/redaction & `turn-context.ts` injection safety (`context-search.route.test.ts`).
   - `mention-trigger.ts` edge cases (`mention-trigger.test.ts`).
   - `NourControllerContext` multi-attach/dedup/max-5/user-switch reset (`nour-controller.test.ts`).
4. Manual verification in local dev server:
   - Type `@أحمد`, `@ahmed`, `@scome`, `@OC`, and `@gmail` (as SecGen/SuperAdmin vs regular member).
   - Verify typing `ahmed@gmail.com` does NOT open autocomplete.
   - Click `+ Context`, filter across `All / Members / Rules / Units`, attach up to 5 mixed chips, verify distinct icons and badges, and click an attached Member chip to open `MemberInspectorSheet` side-by-side.
