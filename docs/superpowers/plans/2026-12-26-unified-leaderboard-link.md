# Unified Public Leaderboard Link Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expose the NVMSA Leaderboard at one canonical, publicly viewable URL (`/nvmsaOs/leaderboard`, with `/leaderboard` 301-redirecting to it) while keeping all other scoring endpoints authenticated and redirecting every internal leaderboard entry point to that single route.

**Architecture:** Remove auth guards only from `GET /api/v1/scoring/leaderboard` and `GET /api/v1/scoring/leaderboard/:memberId/profile`, add Worker/Vite/Wrangler 301 redirects for `/leaderboard*`, extract a dedicated public `LeaderboardPage` registered in `OS_MODULES` at `/leaderboard`, and replace the local `subTab === 'leaderboard'` state in `MemberScorecardView` (plus `?tab=leaderboard` in `ScoringShellPage` and Nour's citation link) with navigation to `/leaderboard`.

**Tech Stack:** Cloudflare Workers, Hono, Vite, React 19, React Router DOM 7, TanStack Query 5, Motion (`LazyMotion`), Vitest.

**Spec:** [2026-12-26-unified-leaderboard-link-design.md](file:///Users/mac/Documents/NVMSA%20OS/docs/superpowers/specs/2026-12-26-unified-leaderboard-link-design.md)

## Global Constraints

- Canonical URL: `/nvmsaOs/leaderboard`; `/leaderboard` and `/leaderboard/*` 301-redirect to `/nvmsaOs/leaderboard*` preserving query strings.
- Publicly viewable with **no login** required for both the leaderboard list and member row profile modal.
- Public leaderboard continues to display and rank by `activeTotalX100` (P1–P5 combined; P4/P5 breakdowns hidden).
- Explicit privacy allowlist on public profiles remains unchanged: no `email`, no `discPointsX100`/`behavPointsX100`/`rawTotalX100`/`weightedTotalX100`, no private or non-approved ledger entries, no `proofUrl`, no `notes`.
- Every `/api/v1/scoring/*` endpoint other than `GET /leaderboard` and `GET /leaderboard/:memberId/profile` stays strictly `401`-gated.
- Default OS route and public landing-page buttons stay on `/calendar`.
- Cache header on the two public endpoints is `no-store`.
- Mobile `BottomNav` short label for the leaderboard module is `Ranks` and must accommodate 4 items for admins on 390px viewports without crowding.

## Review Focus

- **Signed-out visitor hitting `/nvmsaOs/scoring?tab=leaderboard`:** Must redirect to `/nvmsaOs/leaderboard` *before* rendering the Google sign-in card in `ScoringShellPage`, rather than trapping the visitor behind a login screen.
- **Query string preservation on `/leaderboard?unit=SCOME` redirect:** The 301 redirect in both Worker (`src/server/index.ts`) and Vite (`vite.config.ts`) must preserve query params, and `LeaderboardPage` should initialize its unit filter from `?unit=`.
- **Unauthenticated `GET /api/v1/scoring/leaderboard/:memberId/profile` privacy & 404 boundaries:** Must return `200` with `Cache-Control: no-store` for eligible active members while strictly omitting email, P4/P5 breakdowns, private entries, pending entries, `proofUrl`, and `notes`; must return `404` for alumni/ineligible, inactive, or nonexistent IDs.
- **Non-leaderboard scoring endpoints stay locked:** Removing `requireAuthenticated()` on the two read routes must not accidentally weaken `/rules`, `/me`, `/members/:id/scorecard`, `/members/search`, `/claims`, `/events/*`, `/audit`, or `/admin/*`.
- **Signed-out `LeaderboardPage` error & motion behavior:** `LeaderboardTable` uses `motion/react` `m.*` components, so `LeaderboardPage` must mount its own `<LazyMotion features={loadDomAnimation} strict>` and `<MotionConfig reducedMotion="user">`, and gracefully surface API errors instead of crashing.

---

### Task 1: Open Public Leaderboard API, Short-Link Redirects & Nour Citation

**Files:**
- Modify: `wrangler.jsonc:16-32`
- Modify: `vite.config.ts:31-55`
- Modify: `src/server/index.ts:66-90`
- Modify: `src/server/modules/scoring/scoring.routes.ts:252-277`
- Modify: `src/server/modules/scoring/services/scoring-query.service.ts:149-215`
- Modify: `src/server/modules/assistant/tools/tool-registry.ts:671-678`
- Test: `src/server/modules/scoring/scoring.routes.test.ts`
- Test: `src/server/modules/scoring/scoring.service.test.ts`

**Interfaces:**
- Consumes: `ScoringQueryService`, `defaultScoringPolicy`, `LeaderboardQuerySchema`, `ScoringPeriodQuerySchema`, `requireAuthenticated`, `resolveRedirectPath`.
- Produces:
  - Public HTTP `GET /api/v1/scoring/leaderboard` (200 unauthenticated, `Cache-Control: no-store`).
  - Public HTTP `GET /api/v1/scoring/leaderboard/:memberId/profile` (200/404 unauthenticated, `Cache-Control: no-store`).
  - HTTP `301` redirect from `/leaderboard` and `/leaderboard/*` to `/nvmsaOs/leaderboard*` (preserving search params).
  - `ScoringQueryService.getLeaderboard(query: LeaderboardQuery, actor: SeatSessionUser | null): Promise<LeaderboardResponse>` accepts `actor === null`.
  - `ScoringQueryService.getPublicMemberProfile(memberId: string, period: string | undefined, actor: SeatSessionUser | null): Promise<PublicMemberProfileResponse>` accepts `actor === null`.
  - Nour `get_leaderboard` citation `href` equals `'/leaderboard'`.

- [ ] **Step 1: Update route and service tests to encode the new public boundary**

In `src/server/modules/scoring/scoring.routes.test.ts`:
- Remove `['/api/v1/scoring/leaderboard', 'GET']`, `['/api/v1/scoring/leaderboard/NVMSA-2627-001/profile', 'GET']`, and `['/api/v1/scoring/leaderboard/%25ZZ/profile', 'GET']` from the 401 array (keeping every other endpoint in the array asserting HTTP `401`).
- Add a test `'redirects /leaderboard and /leaderboard/* to /nvmsaOs/leaderboard* preserving query params'` asserting:
  - `GET https://nvmsa.us/leaderboard` → `301` with `location: 'https://nvmsa.us/nvmsaOs/leaderboard'`
  - `GET https://nvmsa.us/leaderboard?unit=SCOME` → `301` with `location: 'https://nvmsa.us/nvmsaOs/leaderboard?unit=SCOME'`
  - `GET https://nvmsa.us/leaderboard/extra` → `301` with `location: 'https://nvmsa.us/nvmsaOs/leaderboard/extra'`
- Add a test `'does not reject unauthenticated leaderboard routes with 401'` calling `GET /api/v1/scoring/leaderboard` and `GET /api/v1/scoring/leaderboard/NVMSA-2627-001/profile` with `MOCK_ENV` and asserting `res.status !== 401` (using a minimal fake `DB` or verifying status is not `401`). Better: provide a lightweight stub in the test so it asserts HTTP `200`, `res.headers.get('cache-control') === 'no-store'`, and no `email` or `discPointsX100` in the JSON body.

In `src/server/modules/scoring/scoring.service.test.ts`:
- Update the existing unauthenticated assertion around line 822 so `query.getPublicMemberProfile('NVMSA-2627-001', DEFAULT_SCORING_PERIOD, null)` resolves successfully and returns the allowlisted profile (no `email`, `discPointsX100`, `behavPointsX100`, `rawTotalX100`, `weightedTotalX100`, `proofUrl`, `notes`, `isPrivate`, `status`; `activeTotalX100 === 0`; `totals.publicTotalX100 === 600`; `history.length === 1`).
- Add an unauthenticated `query.getLeaderboard({}, null)` assertion inside the leaderboard test confirming `totalEligible === 2`, alumni excluded, and `activeTotalX100` matches the signed-in call while `discPointsX100` / `behavPointsX100` are omitted.
- Confirm alumni, nonexistent, and inactive members still throw `NotFoundError` when `actor === null`.

- [ ] **Step 2: Run targeted tests to verify they fail**

Run: `pnpm vitest run src/server/modules/scoring/scoring.routes.test.ts src/server/modules/scoring/scoring.service.test.ts`
Expected: FAIL because `/leaderboard` returns 404/401, `getLeaderboard` and `getPublicMemberProfile` throw `UnauthorizedError` for `null`.

- [ ] **Step 3: Implement redirects, public read endpoints, and Nour citation update**

- `wrangler.jsonc`: add `"/leaderboard"` and `"/leaderboard/*"` to `assets.run_worker_first`.
- `vite.config.ts`: in `configureServer` middleware, redirect `pathname === '/leaderboard' || pathname.startsWith('/leaderboard/')` to `` `/nvmsaOs${pathname}` `` (preserving `search`).
- `src/server/index.ts`: in `resolveRedirectPath`, return `` `/nvmsaOs${pathname}` `` when `pathname === '/leaderboard' || pathname.startsWith('/leaderboard/')`.
- `src/server/modules/scoring/scoring.routes.ts`: remove `requireAuthenticated()` from `.get('/leaderboard', ...)` and `.get('/leaderboard/:memberId/profile', ...)`; set `c.header('Cache-Control', 'no-store')` on both responses. Do not modify any other route.
- `src/server/modules/scoring/services/scoring-query.service.ts`: remove `if (!actor) throw new UnauthorizedError(...)` from `getLeaderboard` and `getPublicMemberProfile` only.
- `src/server/modules/assistant/tools/tool-registry.ts`: change `get_leaderboard` citation `href` from `'/scoring?tab=scorecard'` to `'/leaderboard'`.

- [ ] **Step 4: Run targeted tests to verify they pass**

Run: `pnpm vitest run src/server/modules/scoring/scoring.routes.test.ts src/server/modules/scoring/scoring.service.test.ts src/server/modules/assistant/assistant.eval.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add wrangler.jsonc vite.config.ts src/server/index.ts src/server/modules/scoring/scoring.routes.ts src/server/modules/scoring/services/scoring-query.service.ts src/server/modules/assistant/tools/tool-registry.ts src/server/modules/scoring/scoring.routes.test.ts src/server/modules/scoring/scoring.service.test.ts
git commit -m "feat(scoring): expose public leaderboard endpoints and /leaderboard redirect"
```

---

### Task 2: Create Public `LeaderboardPage` & Register `/leaderboard` Module

**Files:**
- Create: `src/client/modules/scoring/pages/LeaderboardPage.tsx`
- Modify: `src/client/modules/scoring/index.ts`
- Modify: `src/client/app/modules.registry.ts`
- Modify: `src/client/app/layout/BottomNav.tsx`

**Interfaces:**
- Consumes: `fetchLeaderboard`, `scoringKeys` from `../api/scoring.queries`; `LeaderboardTable` from `../components/LeaderboardTable`; `MemberProfileModal` from `../components/MemberProfileModal`; `useSession` from `../../../core/auth/useSession`; `Button` from `../../../ui/Button`; `loadDomAnimation` from `../../../core/motion/domAnimation`.
- Produces:
  - Exported `LeaderboardPage` component from `src/client/modules/scoring/index.ts`.
  - `OS_MODULES` entry `{ id: 'leaderboard', name: 'Leaderboard', shortLabel: 'Ranks', route: '/leaderboard', icon: Trophy, description: '26–27 Edition · Public rankings', component: LazyLeaderboardPage }` (no `requiredAnyCapabilities`).

- [ ] **Step 1: Create `src/client/modules/scoring/pages/LeaderboardPage.tsx`**

Build a focused, public page (no login wall) matching the existing OS visual design:
- Wraps content in `<LazyMotion features={loadDomAnimation} strict>` and `<MotionConfig reducedMotion="user">`.
- Reads initial `unit` filter from `useSearchParams().get('unit') ?? ''` (uppercased) and updates the `unit` query param on change (`replace: true`, deleting when empty) so filtered leaderboard links are shareable too.
- Queries `fetchLeaderboard({ orgUnitId: unitFilter || undefined })` with `queryKey: scoringKeys.leaderboard(userId, unitFilter || undefined)` (`enabled: true` regardless of auth state).
- Renders header with `Eligible Leaderboard ({totalEligible})`, concise note that private Pillar 4 & 5 breakdowns are excluded from public rankings, a subtle **My Scorecard** `<Link to="/scoring?tab=scorecard">` when signed in or **Sign In** button (`signInWithGoogle`) when signed out, a copy-link button (using `navigator.clipboard.writeText(window.location.href)` with toast feedback), and the unit filter input (`placeholder="Filter unit (e.g. SCOME)"`).
- Handles loading (`skeleton`), error (clear message + retry button), and loaded states using `LeaderboardTable`.
- Passes `currentMemberId={user?.memberId ?? null}` and `onSelectMember` to open `MemberProfileModal` (always mounted lazily once first opened or directly, matching `MemberScorecardView` so exit animation keeps the member name intact).

- [ ] **Step 2: Export `LeaderboardPage` and register `/leaderboard` in `OS_MODULES`**

- In `src/client/modules/scoring/index.ts`: add `export { LeaderboardPage } from './pages/LeaderboardPage';`.
- In `src/client/app/modules.registry.ts`: import `Trophy` from `lucide-react`, add `LazyLeaderboardPage`, and add the `leaderboard` module right after `calendar` (before `scoring` and `admin`) with `shortLabel: 'Ranks'` and no `requiredAnyCapabilities`.
- In `src/client/app/layout/BottomNav.tsx`: when `visibleModules.length >= 4`, widen the pill container from `max-w-xs` to `max-w-[23rem]` and tighten item text/gap (`gap-1.5 text-[12px]`) so all 4 labels fit comfortably on 390px viewports without crowding or truncation.

- [ ] **Step 3: Run typecheck and lint to verify Task 2 compiles cleanly**

Run: `pnpm typecheck && pnpm lint`
Expected: PASS with zero errors.

- [ ] **Step 4: Commit**

```bash
git add src/client/modules/scoring/pages/LeaderboardPage.tsx src/client/modules/scoring/index.ts src/client/app/modules.registry.ts src/client/app/layout/BottomNav.tsx
git commit -m "feat(client): add dedicated public LeaderboardPage at /nvmsaOs/leaderboard"
```

---

### Task 3: Unify Internal Leaderboard Entry Points & Verify End-to-End

**Files:**
- Modify: `src/client/modules/scoring/pages/ScoringShellPage.tsx`
- Modify: `src/client/modules/scoring/pages/MemberScorecardView.tsx`

**Interfaces:**
- Consumes: `/leaderboard` route from Task 2; `Navigate`, `useNavigate` from `react-router-dom`.
- Produces: Single canonical URL (`/nvmsaOs/leaderboard`) across all Scoring navigation and legacy `?tab=leaderboard` deep links.

- [ ] **Step 1: Redirect `?tab=leaderboard` in `ScoringShellPage` before the auth guard**

In `src/client/modules/scoring/pages/ScoringShellPage.tsx`:
- Read `tabParam = searchParams.get('tab')`.
- **Before** `if (isLoading)` / `if (!user)`, if `tabParam === 'leaderboard'`, build target query preserving `unit` or `period` if present and return `<Navigate to={target} replace />` (defaulting to `/leaderboard`).

- [ ] **Step 2: Replace local leaderboard toggle in `MemberScorecardView` with navigation to `/leaderboard`**

In `src/client/modules/scoring/pages/MemberScorecardView.tsx`:
- Remove `subTab` state, `leaderboardQuery`, `selectedMember`, `selectedOrigin`, `profileOpen`, `unitFilter`, `LeaderboardTable`, `MemberProfileModal`, and the `subtab-leaderboard` branch (along with unused `fetchLeaderboard`, `LeaderboardEntryView`, and `AnimatePresence` imports if no longer used).
- Keep the two-pill header (`My Scorecard` active pill + `Leaderboard` button/pill) and wire clicking `Leaderboard` to `navigate('/leaderboard')` so signed-in members can jump directly to the unified public page without maintaining a second leaderboard view.
- Keep `My Scorecard`, `useCountUp`, `PillarBreakdown`, `Ledger History`, and `ExternalClaimModal` unchanged.

- [ ] **Step 3: Run full verification suite**

Run: `pnpm test && pnpm typecheck && pnpm lint && pnpm build && pnpm check:budgets`
Expected: All tests pass, typecheck clean, lint clean, build succeeds, bundle budgets pass.

- [ ] **Step 4: Commit**

```bash
git add src/client/modules/scoring/pages/ScoringShellPage.tsx src/client/modules/scoring/pages/MemberScorecardView.tsx
git commit -m "refactor(scoring): unify internal leaderboard links to /leaderboard"
```
