# Unified Member Inspector & Direct Nour Context Handoff Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the duplicated read-only member modals with one global, capability-aware `MemberInspectorSheet` (inline Overview/Reverse, Adjust Score, Edit Profile) and elevate `NourFab` + `NourControllerProvider` to `MobileShell` with one-click pinned member context handoff to Nour.

**Architecture:** Two thin shell providers mounted in `MobileShell.tsx` (`NourControllerProvider` wrapping `MemberInspectorProvider`) decouple overlays across `scoring` and `assistant` with zero circular imports and zero stacked `BottomSheet`s. A pure policy module (`member-inspector.policy.ts`) drives all RBAC gating and ledger-reversibility rules, a shared cache helper (`scoring-cache.ts`) keeps every view live after mutations, and `MemberProfileForm` is extracted from `MemberRegistryEditSheet.tsx` before deleting all three legacy modal files.

**Tech Stack:** React 19, TypeScript 5.7, TanStack Query v5, React Router v7, Motion 14, Tailwind CSS v4, Lucide React, Vitest 3.

**Spec:** [2026-12-27-member-inspector-nour-handoff-design.md](../specs/2026-12-27-member-inspector-nour-handoff-design.md)

## Global Constraints

- Zero backend changes: no modifications under `src/server/` or `drizzle/`.
- TypeScript strictness: `pnpm typecheck` (`tsconfig.app.json` and `tsconfig.worker.json`) passes with zero errors.
- Lint cleanliness: `pnpm lint` passes with zero errors.
- Test suite: `pnpm test` passes with zero failures (this repo uses Vitest without jsdom/RTL, so keep all authorization, tab-clamping, reversibility, cache-invalidation, duplicate-error, and state-transition logic in pure testable functions).
- Bundle budget: `pnpm check:budgets` passes.
- Single-overlay rule: never stack `BottomSheet` instances (`Ask Nour` closes Inspector before opening Nour; member citation click inside Nour closes Nour before opening Inspector).
- Accessibility & i18n: preserve `dir="auto"` on Arabic/English names/titles/notes/aliases and honor `prefers-reduced-motion`.
- Audit compliance: SuperAdmin (`user.tier === 'super_admin'`) must supply an audit reason of `>= 3` trimmed characters on every mutation (Edit Profile, Adjust Score, Reverse Ledger).

## Review Focus

1. **Account switch / sign-out leaks previous member context:** Changing `user.id` or signing out (`null`) must immediately clear `pinnedMember`, clear `initialDraft`, and close both `NourPanel` and `MemberInspectorSheet` — pinned by tests in Task 2 (`nour-controller.test.ts`) and Task 6 (`member-inspector-state.test.ts`).
2. **Public / non-authority viewer privilege leak:** A non-authority user viewing another member must never receive `canViewFull`, `canLogDirectScore`, `canReverseLedger`, `canEditProfile`, or `adjust`/`edit` tabs — even if `initialTab: 'edit'` or `'adjust'` is passed programmatically — pinned by tests in Task 1 (`member-inspector.policy.test.ts`).
3. **Double-reversing an already-reversed or reversal entry:** Ledger entries where `status !== 'APPROVED'`, `entryType === 'REVERSAL'`, or another row's `reversedEntryId` matches `entry.id` must never be marked reversible — pinned by tests in Task 1 (`member-inspector.policy.test.ts`).
4. **SuperAdmin missing audit reason:** SuperAdmin submitting Edit Profile, Adjust Score, or Reverse Ledger with a blank or `< 3` char trimmed reason must fail client-side validation before calling the API — pinned by tests in Task 1 (`member-inspector.policy.test.ts` for `canSubmitWithAuditReason`).
5. **409 `DUPLICATE_LEDGER_ENTRY` dead-end on Adjust Score:** When `logDirectPrivateEntry` rejects with `ApiRequestError` status `409` whose message includes `DUPLICATE_LEDGER_ENTRY`, the form must detect it cleanly, preserve user input, and offer an explicit override retry (`allowDuplicateOverride: true`) — pinned by tests in Task 5 (`adjust-score.helpers.test.ts`).

---

### Task 1: Member Inspector Policy, Helpers & Cache Invalidation

**Files:**
- Create: `src/client/modules/scoring/policies/member-inspector.policy.ts`
- Create: `src/client/modules/scoring/policies/member-inspector.policy.test.ts`
- Create: `src/client/modules/scoring/api/scoring-cache.ts`
- Create: `src/client/modules/scoring/api/scoring-cache.test.ts`

**Interfaces:**
- Consumes: `isScoreAuthoritySeat`, `type SeatSessionUser`, `type PublicLedgerEntryView` from `@shared/constants` / `@shared/types`; `scoringKeys` from `./scoring.queries`; `type QueryClient` from `@tanstack/react-query`.
- Produces:
  - `export type MemberInspectorTabId = 'overview' | 'adjust' | 'edit';`
  - `export interface MemberInspectorPolicy { canViewFull: boolean; canLogDirectScore: boolean; canReverseLedger: boolean; canEditProfile: boolean; canViewAudit: boolean; canUseNour: boolean; requiresSuperAdminReason: boolean; availableTabs: readonly MemberInspectorTabId[]; }`
  - `export function resolveMemberInspectorPolicy(user: SeatSessionUser | null | undefined, targetMemberId: string): MemberInspectorPolicy`
  - `export function resolveEffectiveInspectorTab(policy: MemberInspectorPolicy, requestedTab?: MemberInspectorTabId): MemberInspectorTabId`
  - `export function getReversedEntryIds(history: ReadonlyArray<Pick<PublicLedgerEntryView, 'reversedEntryId'>>): Set<string>`
  - `export function isLedgerEntryReversible(entry: Pick<PublicLedgerEntryView, 'id' | 'status' | 'entryType'>, reversedIds: ReadonlySet<string>, canReverseLedger: boolean): boolean`
  - `export function canSubmitWithAuditReason(requiresSuperAdminReason: boolean, reason: string): boolean`
  - `export function invalidateMemberScoringQueries(queryClient: QueryClient, userId: string, memberId: string): Promise<void>`

- [ ] **Step 1: Write failing unit tests in `member-inspector.policy.test.ts` and `scoring-cache.test.ts`**

Test cases in `member-inspector.policy.test.ts`:
- `anon` (`null`) viewing `'NVMSA-2627-001'`: all booleans `false`, `availableTabs` is `['overview']`.
- Regular `'member'` viewing another member: `canViewFull: false`, `canLogDirectScore: false`, `canReverseLedger: false`, `canEditProfile: false`, `canViewAudit: false`, `canUseNour: true`, `availableTabs: ['overview']`.
- Regular `'member'` viewing own `memberId`: `canViewFull: true`, `canViewAudit: false`, `canLogDirectScore: false`, `canReverseLedger: false`, `canEditProfile: false`, `availableTabs: ['overview']`.
- `SecGen` (`tier: 'eb'`, `seatCode: 'SecGen'`, `canApproveScores: true`, `canLogPrivateScores: true`, `canManageScoringRegistry: true`): all flags `true`, `requiresSuperAdminReason: false`, `availableTabs: ['overview', 'adjust', 'edit']`.
- `SuperAdmin` (`tier: 'super_admin'`, all capabilities `true`): all flags `true`, `requiresSuperAdminReason: true`, `availableTabs: ['overview', 'adjust', 'edit']`.
- `resolveEffectiveInspectorTab`: requesting `'edit'` or `'adjust'` with `availableTabs: ['overview']` returns `'overview'`; requesting `'edit'` when authorized returns `'edit'`; `undefined` returns `'overview'`.
- `isLedgerEntryReversible`: returns `true` only when `canReverseLedger === true`, `status === 'APPROVED'`, `entryType !== 'REVERSAL'`, and `!reversedIds.has(entry.id)`.
- `canSubmitWithAuditReason`: returns `true` when `requiresSuperAdminReason === false` regardless of reason; when `true`, requires `reason.trim().length >= 3`.
- Also verify `officer_sc` with `canManageScoringRegistry: true` only gets `['overview', 'edit']` (no `'adjust'`, no `canViewFull`).
- Also verify `eb_president` without `isScoreAuthoritySeat` cannot get `canReverseLedger` or `canLogDirectScore` even if capability flag is misconfigured `true`.

Test cases in `scoring-cache.test.ts`:
- Mock `QueryClient` with `vi.fn()` `invalidateQueries`; assert `invalidateMemberScoringQueries(qc, 'u1', 'M1')` invalidates `memberScorecard`, `publicProfile`, `['scoring', 'u1', 'leaderboard']`, `registry`, `['scoring', 'u1', 'audit']`, and `['scoring', 'u1', 'queue']` and awaits all calls.

- [ ] **Step 2: Run tests to verify failure**

Run: `pnpm test -- src/client/modules/scoring/policies/member-inspector.policy.test.ts src/client/modules/scoring/api/scoring-cache.test.ts`
Expected: FAIL (modules not found).

- [ ] **Step 3: Implement `member-inspector.policy.ts` and `scoring-cache.ts`**

- Keep every function pure, small (`< 40` lines), and strictly typed.
- `canViewFull`: `Boolean(user && (targetMemberId === user.memberId || (isScoreAuthoritySeat(user) && user.capabilities.canApproveScores)))`.
- `canLogDirectScore`: `Boolean(isScoreAuthoritySeat(user) && user?.capabilities.canLogPrivateScores)`.
- `canReverseLedger`: `Boolean(isScoreAuthoritySeat(user) && user?.capabilities.canApproveScores)`.
- `canEditProfile`: `Boolean(user?.capabilities.canManageScoringRegistry)`.
- `canViewAudit`: `Boolean(isScoreAuthoritySeat(user) && (user?.capabilities.canApproveScores || user?.capabilities.canLogPrivateScores))`.
- `canUseNour`: `Boolean(user)`.
- `requiresSuperAdminReason`: `user?.tier === 'super_admin'`.
- `availableTabs`: always starts with `'overview'`; appends `'adjust'` when `canLogDirectScore`; appends `'edit'` when `canEditProfile`.
- `invalidateMemberScoringQueries`: uses `Promise.all` over `queryClient.invalidateQueries({ queryKey: ... })` for the 6 keys above.

- [ ] **Step 4: Run tests and verify pass**

Run: `pnpm test -- src/client/modules/scoring/policies/member-inspector.policy.test.ts src/client/modules/scoring/api/scoring-cache.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/client/modules/scoring/policies/ src/client/modules/scoring/api/scoring-cache.ts src/client/modules/scoring/api/scoring-cache.test.ts
git commit -m "feat(scoring): add pure member inspector policy and cache invalidator"
```

---

### Task 2: Member-Scoped Nour Prompts & `NourControllerContext`

**Files:**
- Modify: `src/client/modules/assistant/utils/nour-prompts.ts`
- Modify: `src/client/modules/assistant/utils/nour-prompts.test.ts`
- Create: `src/client/modules/assistant/context/NourControllerContext.tsx`
- Create: `src/client/modules/assistant/context/nour-controller.test.ts`

**Interfaces:**
- Consumes: `useSession` from `../../../core/auth/useSession`; `type MorphRect` from `../utils/nour-morph`.
- Produces:
  - `export interface PinnedNourMember { memberId: string; fullName: string; orgUnitId?: string; }`
  - `export function getMemberScopedQuickPrompts(member: PinnedNourMember, canPrepareChanges: boolean): readonly NourQuickPrompt[]`
  - `export interface NourControllerState { isOpen: boolean; hasOpened: boolean; pinnedMember: PinnedNourMember | null; initialDraft: string | null; originRect: MorphRect | null; closeReason: 'drag' | 'default'; }`
  - `export type NourControllerAction = ...` + `export const INITIAL_NOUR_CONTROLLER_STATE: NourControllerState` + `export function nourControllerReducer(state: NourControllerState, action: NourControllerAction): NourControllerState`
  - `export function NourControllerProvider({ children }: { children: ReactNode }): JSX.Element`
  - `export function useNourController(): { isOpen: boolean; hasOpened: boolean; pinnedMember: PinnedNourMember | null; initialDraft: string | null; originRect: MorphRect | null; closeReason: 'drag' | 'default'; openNour: (originRect?: MorphRect | null) => void; toggleNour: (originRect?: MorphRect | null) => void; closeNour: (reason?: 'drag' | 'default') => void; attachMemberToNour: (member: PinnedNourMember, options?: { prompt?: string; originRect?: MorphRect | null }) => void; clearPinnedMember: () => void; consumeInitialDraft: () => void; }`

- [ ] **Step 1: Write failing tests in `nour-prompts.test.ts` and `nour-controller.test.ts`**

In `nour-prompts.test.ts`:
- `getMemberScopedQuickPrompts({ memberId: 'NVMSA-2627-019', fullName: 'Ahmed Ali', orgUnitId: 'SCOME' }, false)` returns read-only member-scoped prompts (e.g. `member-summary`, `member-ledger`, `member-summary-ar`) whose `.prompt` references `NVMSA-2627-019` and does NOT include `member-prepare-change` or `member-verify-integrity`.
- With `canPrepareChanges = true`, includes `member-verify-integrity` and `member-prepare-change` targeting `NVMSA-2627-019`.

In `nour-controller.test.ts` (testing `nourControllerReducer`):
- `OPEN` sets `isOpen: true`, `hasOpened: true`, stores `originRect`, resets `closeReason: 'default'`.
- `ATTACH_MEMBER` sets `isOpen: true`, `hasOpened: true`, `pinnedMember`, optional `initialDraft` (when `prompt` provided), and `originRect`.
- `CLEAR_PINNED_MEMBER` clears `pinnedMember` without closing `isOpen`.
- `CONSUME_INITIAL_DRAFT` sets `initialDraft: null`.
- `CLOSE` sets `isOpen: false` and stores `closeReason` (`'drag' | 'default'`).
- `RESET_FOR_USER_CHANGE` resets to `INITIAL_NOUR_CONTROLLER_STATE` (`isOpen: false`, `pinnedMember: null`, `initialDraft: null`, `originRect: null`, `hasOpened: false`).
- `TOGGLE` flips `isOpen` and sets `hasOpened: true` when opening.

- [ ] **Step 2: Run tests to verify failure**

Run: `pnpm test -- src/client/modules/assistant/utils/nour-prompts.test.ts src/client/modules/assistant/context/nour-controller.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `getMemberScopedQuickPrompts` and `NourControllerContext.tsx`**

- In `nour-prompts.ts`: add `PinnedNourMember` interface (or re-export from a single place so no cycle — define `PinnedNourMember` in `nour-prompts.ts` and re-export from `NourControllerContext.tsx`). Keep `BASE_QUICK_PROMPTS`, `AUTHORITY_QUICK_PROMPTS`, and `getNourQuickPrompts` unchanged.
- In `NourControllerContext.tsx`: implement `nourControllerReducer`, `NourControllerProvider` (tracking `user?.id ?? null` via `useRef` and dispatching `RESET_FOR_USER_CHANGE` inside `useEffect` whenever `userId` changes), and `useNourController()` (throws clear error if used outside provider).

- [ ] **Step 4: Run tests to verify pass**

Run: `pnpm test -- src/client/modules/assistant/utils/nour-prompts.test.ts src/client/modules/assistant/context/nour-controller.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/client/modules/assistant/utils/nour-prompts.ts src/client/modules/assistant/utils/nour-prompts.test.ts src/client/modules/assistant/context/
git commit -m "feat(assistant): add NourControllerContext and member-scoped quick prompts"
```

---

### Task 3: Elevate `NourFab` to `MobileShell` & Wire Pinned Member Chip in `NourPanel`

**Files:**
- Modify: `src/client/modules/assistant/components/NourFab.tsx`
- Modify: `src/client/modules/assistant/components/NourPanel.tsx`
- Modify: `src/client/modules/assistant/index.ts`
- Modify: `src/client/app/layout/MobileShell.tsx`
- Modify: `src/client/modules/scoring/pages/ScoringShellPage.tsx`

**Interfaces:**
- Consumes: `NourControllerProvider`, `useNourController`, `getMemberScopedQuickPrompts` from Task 2.
- Produces: `NourFab` mounted globally in `MobileShell.tsx` (available on `/leaderboard`, `/scoring`, `/calendar`, `/admin`); `NourPanel` renders the removable Pinned Member Context Chip above the composer and injects `uiContext.viewingMemberId = pinnedMember?.memberId ?? searchParams.get('memberId') ?? undefined`.

- [ ] **Step 1: Export `NourControllerProvider`, `useNourController`, and `type PinnedNourMember` from `src/client/modules/assistant/index.ts`**

Check existing exports first and preserve `NourFab`.

- [ ] **Step 2: Refactor `NourFab.tsx` to use `useNourController()`**

- Remove local `open`, `hasOpened`, `originRect`, and `closeReasonRef` state duplicated in `NourFab`.
- Wire `handleOpen` → `openNour(captureOriginRect())`, `handleClose` → `closeNour(reason)`, `⌘J` → `toggleNour(captureOriginRect())`.
- Trigger the existing mid-air catch & gravity drop settle animation when `isOpen` transitions from `true` → `false` and `closeReason !== 'drag'`.
- Render `<LazyNourPanel open={isOpen} originRect={originRect} onClose={closeNour} />` when `hasOpened`.

- [ ] **Step 3: Wire Pinned Member Context Chip & member-scoped prompts in `NourPanel.tsx`**

- Read `{ pinnedMember, initialDraft, clearPinnedMember, consumeInitialDraft }` from `useNourController()`.
- Update `uiContext`:
  ```ts
  const uiContext = useMemo(
    () => ({
      activeRoute: location.pathname,
      viewingMemberId: pinnedMember?.memberId ?? searchParams.get('memberId') ?? undefined,
    }),
    [location.pathname, pinnedMember?.memberId, searchParams],
  );
  ```
- Update `quickPrompts`:
  ```ts
  const quickPrompts = useMemo(
    () =>
      pinnedMember
        ? getMemberScopedQuickPrompts(pinnedMember, hasScoreAuthority)
        : getNourQuickPrompts(hasScoreAuthority),
    [hasScoreAuthority, pinnedMember],
  );
  ```
- When `open && initialDraft`, seed `draft` with `initialDraft` and call `consumeInitialDraft()`.
- Above `<PromptInput ... />` inside `<footer>`, when `pinnedMember` is set, render a compact removable chip (`Context: [User icon] {fullName} · {orgUnitId} [×]`, `dir="auto"`, `aria-label="Remove pinned member context"` calling `clearPinnedMember`).
- Note: Keep `LazyMemberDetailModal` temporarily until Task 7 wires `useMemberInspector()`.

- [ ] **Step 4: Mount `NourControllerProvider` + `NourFab` in `MobileShell.tsx` and remove `LazyNourFab` from `ScoringShellPage.tsx`**

- In `MobileShell.tsx`: wrap content with `<NourControllerProvider>` and mount `<Suspense fallback={null}><LazyNourFab /></Suspense>` once at shell level.
- In `ScoringShellPage.tsx`: remove `LazyNourFab` import and JSX mount.

- [ ] **Step 5: Run typecheck, lint, and tests**

Run: `pnpm typecheck && pnpm lint && pnpm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/client/modules/assistant/ src/client/app/layout/MobileShell.tsx src/client/modules/scoring/pages/ScoringShellPage.tsx
git commit -m "feat(assistant): elevate Nour to MobileShell with pinned member context chip"
```

---

### Task 4: Surgical Refactor — Extract `MemberProfileForm` Core

**Files:**
- Create: `src/client/modules/scoring/components/registry/MemberProfileForm.tsx`
- Modify: `src/client/modules/scoring/components/registry/MemberRegistryEditSheet.tsx`

**Interfaces:**
- Consumes: `CANONICAL_ORG_UNITS`, `getOrgUnitBadgeClass`, `INELIGIBLE_MEMBERSHIP_STATUSES`, `MEMBERSHIP_STATUSES`, `validateAndSuggestEmail`, `AliasChipEditor`, `updateRegistryMember`, `canSubmitWithAuditReason` (Task 1), `invalidateMemberScoringQueries` (Task 1).
- Produces:
  - `export interface MemberProfileFormProps { member: ScoringMemberView; idPrefix?: string; onSaved?: (updated: ScoringMemberView) => void; onCancel?: () => void; }`
  - `export function MemberProfileForm(props: MemberProfileFormProps): JSX.Element`

- [ ] **Step 1: Create `MemberProfileForm.tsx` by extracting the form body and mutation logic from `MemberRegistryEditSheet.tsx`**

- Preserve all existing behavior identically:
  - Initializes form fields whenever `member.id` or `member.updatedAt` changes.
  - Validates email via `validateAndSuggestEmail` and displays one-click suggestion chip.
  - Auto-toggles `scoringEligible` when `membershipStatus` changes across `INELIGIBLE_MEMBERSHIP_STATUSES`.
  - Renders `AliasChipEditor` with `${idPrefix}-alias` input ID so multiple instances never collide.
  - Enforces SuperAdmin audit reason using `canSubmitWithAuditReason(requiresReason, reason)`.
  - On success, awaits `invalidateMemberScoringQueries(queryClient, userId, res.member.id)`, calls `pushToast`, and invokes `onSaved?.(res.member)`.

- [ ] **Step 2: Simplify `MemberRegistryEditSheet.tsx` to a thin `BottomSheet` wrapper rendering `<MemberProfileForm />`**

(Behavior-preserving refactor checkpoint before switching callers in Task 7.)

- [ ] **Step 3: Run typecheck, lint, and tests**

Run: `pnpm typecheck && pnpm lint && pnpm test`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/client/modules/scoring/components/registry/MemberProfileForm.tsx src/client/modules/scoring/components/registry/MemberRegistryEditSheet.tsx
git commit -m "refactor(scoring): extract reusable MemberProfileForm from registry edit sheet"
```

---

### Task 5: Build Inspector Tabs (`MemberOverviewTab` & `MemberAdjustScoreTab`)

**Files:**
- Create: `src/client/modules/scoring/components/inspector/adjust-score.helpers.ts`
- Create: `src/client/modules/scoring/components/inspector/adjust-score.helpers.test.ts`
- Create: `src/client/modules/scoring/components/inspector/MemberOverviewTab.tsx`
- Create: `src/client/modules/scoring/components/inspector/MemberAdjustScoreTab.tsx`

**Interfaces:**
- Consumes: `MemberInspectorPolicy`, `getReversedEntryIds`, `isLedgerEntryReversible`, `canSubmitWithAuditReason` (Task 1); `invalidateMemberScoringQueries` (Task 1); `reverseLedgerEntry`, `logDirectPrivateEntry` from `../../api/scoring.queries`; `PillarBreakdown` from `../PillarBreakdown`; `ApiRequestError` from `../../../../core/api/client`; `SCORE_MODIFIERS`, `MODIFIER_LABELS`, `calculateLedgerPoints`, `formatPoints`, `isPrivatePillar`.
- Produces:
  - `export function isDuplicateLedgerConflict(error: unknown): boolean`
  - `export function filterAdjustRules(rules: readonly ScoringRuleView[], showAllRules: boolean): readonly ScoringRuleView[]`
  - `export function MemberOverviewTab(props: MemberOverviewTabProps): JSX.Element`
  - `export function MemberAdjustScoreTab(props: MemberAdjustScoreTabProps): JSX.Element`

- [ ] **Step 1: Write failing tests in `adjust-score.helpers.test.ts`**

Test cases:
- `isDuplicateLedgerConflict(new ApiRequestError('DUPLICATE_LEDGER_ENTRY: ...', 409, 'CONFLICT'))` → `true`.
- `isDuplicateLedgerConflict(new ApiRequestError('Other conflict', 409, 'CONFLICT'))` → `false`.
- `isDuplicateLedgerConflict(new ApiRequestError('DUPLICATE_LEDGER_ENTRY: ...', 400, 'VALIDATION'))` → `false`.
- `isDuplicateLedgerConflict(new Error('network'))` → `false`.
- `filterAdjustRules(rules, false)` returns only rules where `isPrivateDefault || isPrivatePillar(pillar)`; `filterAdjustRules(rules, true)` returns all active rules.

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm test -- src/client/modules/scoring/components/inspector/adjust-score.helpers.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `adjust-score.helpers.ts`**

Keep both helpers pure and concise.

- [ ] **Step 4: Run test to verify pass**

Run: `pnpm test -- src/client/modules/scoring/components/inspector/adjust-score.helpers.test.ts`
Expected: PASS.

- [ ] **Step 5: Implement `MemberOverviewTab.tsx`**

- Renders score hero (`formatPoints(activeTotalX100)`), aggregation label, approved count, org unit badge, eligibility badge.
- Renders `memberId · email` box when `policy.canViewFull && fullCard?.member`.
- Renders `PillarBreakdown` (all 5 pillars for `canViewFull`, `PUBLIC_PILLARS` for public viewers with existing privacy note).
- Computes `reversedIds = useMemo(() => getReversedEntryIds(fullCard?.history ?? []), [fullCard?.history])`.
- For each ledger row:
  - Shows `Reversed` badge if `reversedIds.has(item.id)`.
  - Shows compact **Reverse** button when `isLedgerEntryReversible(item, reversedIds, policy.canReverseLedger)`.
  - Clicking **Reverse** toggles an inline confirmation panel inside that row (no nested modal) with:
    - `reversalReason` input (`>= 3` chars required),
    - optional/mirrored `reason` field (for SuperAdmin, mirrors `reversalReason` into `reason` or validates via `canSubmitWithAuditReason`),
    - Confirm / Cancel buttons calling `reverseLedgerEntry(item.id, { reversalReason, ...(requiresSuperAdminReason ? { reason: reversalReason } : {}) })`.
  - On success: invalidates via `invalidateMemberScoringQueries`, clears inline panel, shows toast.

- [ ] **Step 6: Implement `MemberAdjustScoreTab.tsx`**

- Member pre-locked summary pill (`fullName · memberId · orgUnitId`).
- Toggle switch/button: `Pillar 4 / 5 Only` (default) vs `All Active Rules` (uses `filterAdjustRules`).
- Rule selector + Modifier selector (`SCORE_MODIFIERS` with `MODIFIER_LABELS`) + animated live points preview pill (`calculateLedgerPoints(selectedRule, modifier)`).
- Notes textarea (`dir="auto"`).
- SuperAdmin Audit Reason input when `policy.requiresSuperAdminReason` (validated via `canSubmitWithAuditReason`).
- Submit calls `logDirectPrivateEntry({ memberId, ruleId, modifier, notes, reason, allowDuplicateOverride })`.
- If mutation fails and `isDuplicateLedgerConflict(error)` is true, preserve form values and render an inline amber warning banner showing the server message with an explicit **"Log anyway (Override duplicate)"** button that retries with `allowDuplicateOverride: true`.
- On success: awaits `invalidateMemberScoringQueries`, resets `notes`, `reason`, and duplicate banner, shows success toast, calls optional `onEntryLogged?.()`.

- [ ] **Step 7: Run typecheck, lint, and tests**

Run: `pnpm typecheck && pnpm lint && pnpm test`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add src/client/modules/scoring/components/inspector/
git commit -m "feat(scoring): add MemberOverviewTab with inline reverse and MemberAdjustScoreTab"
```

---

### Task 6: Build Unified `MemberInspectorSheet` & `MemberInspectorContext`

**Files:**
- Create: `src/client/modules/scoring/context/member-inspector.state.ts`
- Create: `src/client/modules/scoring/context/member-inspector.state.test.ts`
- Create: `src/client/modules/scoring/context/MemberInspectorContext.tsx`
- Create: `src/client/modules/scoring/components/inspector/MemberInspectorSheet.tsx`
- Modify: `src/client/app/layout/MobileShell.tsx`

**Interfaces:**
- Consumes: `resolveMemberInspectorPolicy`, `resolveEffectiveInspectorTab`, `type MemberInspectorTabId` (Task 1); `useNourController` (Task 2); `MemberOverviewTab`, `MemberAdjustScoreTab` (Task 5); `MemberProfileForm` (Task 4); `BottomSheet`, `useSlidingPill`, `useSession`, `useNavigate`.
- Produces:
  - `export interface MemberInspectorSeed { fullName: string; orgUnitId: string; rank?: number | null; activeTotalX100?: number; approvedEntryCount?: number; repPointsX100?: number; mgrPointsX100?: number; corePointsX100?: number; }`
  - `export interface OpenMemberInspectorOptions { memberId: string; seed?: MemberInspectorSeed; memberSeed?: ScoringMemberView; period?: string; initialTab?: MemberInspectorTabId; originElement?: HTMLElement | null; }`
  - `export function MemberInspectorProvider({ children }: { children: ReactNode }): JSX.Element`
  - `export function useMemberInspector(): { openMemberInspector: (options: OpenMemberInspectorOptions) => void; closeMemberInspector: () => void; }`

- [ ] **Step 1: Write failing tests in `member-inspector.state.test.ts`**

Test `memberInspectorReducer`:
- `OPEN` sets `open: true`, `hasOpened: true`, `request: action.options`.
- `CLOSE` sets `open: false` (retaining `request` briefly for close morph animation).
- `RESET_FOR_USER_CHANGE` resets to `{ open: false, hasOpened: false, request: null }`.

- [ ] **Step 2: Run test to verify failure**

Run: `pnpm test -- src/client/modules/scoring/context/member-inspector.state.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `member-inspector.state.ts`, `MemberInspectorContext.tsx`, and `MemberInspectorSheet.tsx`**

- `MemberInspectorSheet.tsx`:
  - Computes `policy = resolveMemberInspectorPolicy(user, memberId)` and clamps `activeTab` using `resolveEffectiveInspectorTab(policy, activeTab)`.
  - Queries `fetchMemberScorecard(memberId, requestedPeriod)` when `open && memberId && policy.canViewFull`; else `fetchPublicMemberProfile(memberId, requestedPeriod)`.
  - Queries `fetchScoringRules` when `open && policy.canLogDirectScore` (reuses the 5-min `staleTime` cache).
  - Queries `fetchRegistryMembers` lazily only when `open && activeTab === 'edit' && !request.memberSeed && !fullCard?.member` so the Edit tab always has a full `ScoringMemberView` even when opened from a Nour citation!
  - Header action strip:
    - **"Ask Nour"** button (when `policy.canUseNour`): calls `onClose()`, then `attachMemberToNour({ memberId, fullName, orgUnitId })` (no stacked sheets).
    - **"Audit Log"** button (when `policy.canViewAudit`): calls `onClose()`, then `navigate('/scoring?tab=history&memberId=' + encodeURIComponent(memberId))`.
  - Renders `useSlidingPill` tab bar only when `policy.availableTabs.length > 1`.
  - Renders `MemberOverviewTab`, `MemberAdjustScoreTab`, or `MemberProfileForm` for the active tab.
- `MemberInspectorContext.tsx`:
  - Resets via `RESET_FOR_USER_CHANGE` whenever `user?.id ?? null` changes.
  - Lazily renders `<LazyMemberInspectorSheet />` once `hasOpened` is true.

- [ ] **Step 4: Mount `MemberInspectorProvider` inside `NourControllerProvider` in `MobileShell.tsx`**

Ensure nesting order:
```tsx
<NourControllerProvider>
  <MemberInspectorProvider>
    ...shell layout...
    <Suspense fallback={null}>
      <LazyNourFab />
    </Suspense>
  </MemberInspectorProvider>
</NourControllerProvider>
```

- [ ] **Step 5: Run tests, typecheck, and lint**

Run: `pnpm test && pnpm typecheck && pnpm lint`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/client/modules/scoring/context/ src/client/modules/scoring/components/inspector/MemberInspectorSheet.tsx src/client/app/layout/MobileShell.tsx
git commit -m "feat(scoring): add global MemberInspectorProvider and tabbed MemberInspectorSheet"
```

---

### Task 7: Wire All Entry Points & Delete Duplicated Legacy Modals

**Files:**
- Modify: `src/client/modules/scoring/pages/LeaderboardPage.tsx`
- Modify: `src/client/modules/scoring/pages/ScoringRegistryView.tsx`
- Modify: `src/client/modules/assistant/components/NourPanel.tsx`
- Delete: `src/client/modules/scoring/components/MemberProfileModal.tsx`
- Delete: `src/client/modules/assistant/components/MemberDetailModal.tsx`
- Delete: `src/client/modules/scoring/components/registry/MemberRegistryEditSheet.tsx`

**Interfaces:**
- Consumes: `useMemberInspector` (Task 6), `useNourController` (Task 2).
- Produces: Zero duplicated member modals anywhere in the repo.

- [ ] **Step 1: Update `LeaderboardPage.tsx`**

- Remove `selectedMember`, `selectedOrigin`, `profileOpen` state and `MemberProfileModal` import/JSX.
- On `LeaderboardTable`'s `onSelectMember(entry, originElement)`:
  call `openMemberInspector({ memberId: entry.memberId, period: periodParam, originElement, seed: { fullName: entry.fullName, orgUnitId: entry.orgUnitId, rank: entry.rank, activeTotalX100: entry.activeTotalX100, approvedEntryCount: entry.approvedEntryCount, repPointsX100: entry.repPointsX100, mgrPointsX100: entry.mgrPointsX100, corePointsX100: entry.corePointsX100 } })`.

- [ ] **Step 2: Update `ScoringRegistryView.tsx`**

- Remove `editingMember`, `editOriginEl`, `hasEditOpened` state and `LazyMemberRegistryEditSheet`.
- On `RegisteredMembersPanel`'s `onSelectMember(member, originEl)`:
  call `openMemberInspector({ memberId: member.id, memberSeed: member, initialTab: 'edit', originElement: originEl, seed: { fullName: member.fullName, orgUnitId: member.orgUnitId } })`.

- [ ] **Step 3: Update `NourPanel.tsx`**

- Remove `inspectMemberId`, `hasMemberModalOpened` state and `LazyMemberDetailModal` import/JSX.
- On member citation chip click: call `onClose('default')` then `openMemberInspector({ memberId: citation.id })` so Nour closes cleanly before the Inspector opens (single-overlay guarantee).

- [ ] **Step 4: Delete duplicated legacy files**

Remove:
- `src/client/modules/scoring/components/MemberProfileModal.tsx`
- `src/client/modules/assistant/components/MemberDetailModal.tsx`
- `src/client/modules/scoring/components/registry/MemberRegistryEditSheet.tsx`

- [ ] **Step 5: Verify zero dangling references and run full CI checks**

Run:
```bash
! grep -rn "MemberProfileModal\|MemberDetailModal\|MemberRegistryEditSheet" src/ && pnpm typecheck && pnpm lint && pnpm test && pnpm check:budgets
```
Expected: Zero grep matches, all four checks exit 0.

- [ ] **Step 6: Commit**

```bash
git add -A src/client/
git commit -m "refactor: unify member inspection entry points and remove legacy modals"
```

---

## Self-Review Checklist (Completed)

- **Spec coverage:** Every file, policy rule, mutation flow, Nour handoff flow, deletion, and verification criterion from `2026-12-27-member-inspector-nour-handoff-design.md` maps directly to Tasks 1–7.
- **Type consistency:** `PinnedNourMember`, `MemberInspectorTabId`, `MemberInspectorPolicy`, `MemberInspectorSeed`, `OpenMemberInspectorOptions`, `invalidateMemberScoringQueries`, `canSubmitWithAuditReason`, and `useNourController` / `useMemberInspector` signatures match across all tasks.
- **No circular dependencies:** `MemberInspectorSheet` → `useNourController` (context hook); `NourPanel` → `useMemberInspector` (context hook); no lazy sheet imports another sheet.
- **Review Focus:** All 5 failure modes are explicitly pinned by unit tests in Tasks 1, 2, 5, and 6.
