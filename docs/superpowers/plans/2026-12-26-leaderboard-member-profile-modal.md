# Leaderboard Member Profile Modal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every row in the Eligible Leaderboard clickable so it opens a `BottomSheet` modal displaying a public-safe profile for regular members/officers and the full scorecard (including email, Pillar 4 & 5, and full history) for SecGen/Super Admin or a member viewing themselves.

**Architecture:** Add a read-only `GET /api/v1/scoring/leaderboard/:memberId/profile` endpoint backed by an allowlist projector (`projectPublicMemberProfile`) and an `onlyApproved` filter on `listMemberLedger`, leaving `GET /api/v1/scoring/members/:memberId/scorecard` and its authorization tests untouched. On the client, build a lazy-loaded `MemberProfileModal` on top of the existing `BottomSheet` and `PillarBreakdown`, showing an instant preview from the clicked `LeaderboardEntryView` while fetching either the full scorecard or the public profile depending on viewer permissions.

**Tech Stack:** TypeScript, Zod, Hono, Drizzle ORM (D1), TanStack Query, React 19, Motion (`m`), Lucide icons, Vitest.

**Spec:** [2026-12-25-leaderboard-member-profile-modal-design.md](file:///Users/mac/Documents/NVMSA%20OS/docs/superpowers/specs/2026-12-25-leaderboard-member-profile-modal-design.md)

## Global Constraints

- Do not relax authorization on `GET /api/v1/scoring/members/:memberId/scorecard` — existing `scoring.policy.ts` rules and `scoring.service.test.ts` assertions remain unchanged.
- Public profile response must strictly exclude `email`, `discPointsX100`, `behavPointsX100`, private entries (`isPrivate === true`), non-approved entries (`status !== 'APPROVED'`), `proofUrl`, and `notes`.
- Public profile endpoint returns `NotFoundError` (404) for missing, inactive (`!isActive`), or non-eligible (`!scoringEligible`) members.
- Reuse existing UI primitives (`BottomSheet`, `Badge`, `PillarBreakdown`) and lazy-load the modal just like `ExternalClaimModal`.
- Modal is strictly view-only (no edit, reversal, or discipline controls).
- Existing workspace has uncommitted scoring/assistant changes — do not stage or revert unrelated files; only commit if explicitly requested.

## Review Focus

- Unauthenticated `GET /api/v1/scoring/leaderboard/:memberId/profile` returns HTTP `401` (covered in Task 1, `scoring.routes.test.ts`).
- Requesting a public profile for a non-existent, inactive, or ineligible member (e.g., `NVMSA-2627-003` alumni) throws `NotFoundError` (covered in Task 1, `scoring.service.test.ts`).
- Member with approved public entries + pending claim + rejected entry + private Pillar 4 entry exposes only approved non-private entries and omits `email`, `discPointsX100`, `behavPointsX100`, `proofUrl`, `notes` (covered in Task 1, `scoring.service.test.ts`).
- Arabic/RTL member names (`dir="auto"`) and URL-encoded `memberId` params render and resolve cleanly (covered in Task 1 `decodeURIComponent` + Task 2 `dir="auto"`).
- Switching from one clicked member row to another never flashes the previous member's activity history; `MemberProfileModal` displays the clicked entry's header/totals immediately and isolates queries by `memberId` (covered in Task 2/3).

---

### Task 1: Shared Schemas, Repository Filter & Public Profile Endpoint

**Files:**
- Modify: `src/shared/schemas/scoring.schema.ts`
- Modify: `src/shared/types/index.ts`
- Modify: `src/server/modules/scoring/repositories/scoring.repository.types.ts`
- Modify: `src/server/modules/scoring/repositories/d1-scoring.repository.ts:1264-1305`
- Modify: `src/server/modules/scoring/repositories/in-memory-scoring.repository.ts:634-650`
- Modify: `src/server/modules/scoring/scoring.projectors.ts`
- Modify: `src/server/modules/scoring/services/scoring-query.service.ts`
- Modify: `src/server/modules/scoring/scoring.routes.ts`
- Test: `src/server/modules/scoring/scoring.service.test.ts`
- Test: `src/server/modules/scoring/scoring.routes.test.ts`

**Interfaces:**
- Produces (shared schemas in `src/shared/schemas/scoring.schema.ts` and types in `src/shared/types/index.ts`):
  - `PublicProfileLedgerEntryViewSchema` / `PublicProfileLedgerEntryView`:
    `{ id, eventId, eventTitle, memberId, ruleCode, category, roleName, level, pillar, entryType, computedPointsX100, createdAt }` (no `proofUrl`, no `notes`, no `isPrivate`, no `status`)
  - `PublicMemberProfileTotalsViewSchema` / `PublicMemberProfileTotalsView`:
    `{ repPointsX100, mgrPointsX100, corePointsX100, publicTotalX100, approvedEntryCount }` (no `discPointsX100`, no `behavPointsX100`, no `rawTotalX100`, no `weightedTotalX100`)
  - `PublicMemberProfileResponseSchema` / `PublicMemberProfileResponse`:
    `{ period, aggregationMode, member: { id, fullName, orgUnitId, membershipStatus, scoringEligible }, totals: PublicMemberProfileTotalsView, activeTotalX100, rank: number | null, eligibleCount: number, history: PublicProfileLedgerEntryView[] }`
- Produces (server):
  - `IScoringReadRepository.listMemberLedger` gains optional `onlyApproved?: boolean` parameter.
  - `projectPublicMemberProfile(...)` in `scoring.projectors.ts`.
  - `ScoringQueryService.getPublicMemberProfile(memberId: string, period: string | undefined, actor: SeatSessionUser | null): Promise<PublicMemberProfileResponse>`.
  - HTTP route `GET /api/v1/scoring/leaderboard/:memberId/profile` (`requireAuthenticated()`, `zValidator('query', ScoringPeriodQuerySchema)`, `decodeURIComponent(c.req.param('memberId'))`, `Cache-Control: private, no-store`).

- [ ] **Step 1: Write failing unit & HTTP boundary tests**

In `src/server/modules/scoring/scoring.service.test.ts`, import `NotFoundError` and add a test `returns public-safe profile for eligible members and excludes private, pending, rejected, email, proofUrl, and notes`:
- Seed or submit for `NVMSA-2627-001` (Sara):
  1. An approved public event entry (`r-mtg-att`, `notes: 'Internal seating note'`, `proofUrl: 'https://drive.google.com/secret-proof'`).
  2. A pending external claim (`r-camp-onl`, `proofUrl: 'https://drive.google.com/pending-proof'`, `notes: 'Pending claim note'`).
  3. A private Pillar 4 entry (`r-p4-late`, `notes: 'Confidential discipline note'`, `proofUrl: 'https://drive.google.com/disc-proof'`).
  4. A rejected entry (via `rejectEventBatch`).
- Call `query.getPublicMemberProfile('NVMSA-2627-001', DEFAULT_SCORING_PERIOD, lomeActor)` and assert:
  - `profile.member` equals `{ id: 'NVMSA-2627-001', fullName: 'Sara Ahmed', orgUnitId: 'SCOME', membershipStatus: 'ACTIVE', scoringEligible: true }` and `'email' in profile.member` is `false`.
  - `'discPointsX100' in profile.totals` is `false` and `'behavPointsX100' in profile.totals` is `false`.
  - `profile.totals.mgrPointsX100 === 600` and `profile.totals.publicTotalX100 === 600`.
  - `profile.history` has length `1`, matching the approved public entry, and `'proofUrl' in profile.history[0]` is `false`, `'notes' in profile.history[0]` is `false`, `'isPrivate' in profile.history[0]` is `false`.
  - Calling with `null` actor rejects with `UnauthorizedError` (or check unauthenticated in route test + `UnauthorizedError` in service test).
  - Calling with `'NVMSA-2627-003'` (ineligible alumni) rejects with `NotFoundError`.
  - Calling with `'DOES-NOT-EXIST'` rejects with `NotFoundError`.
  - Calling with an inactive member rejects with `NotFoundError`.

In `src/server/modules/scoring/scoring.routes.test.ts`, add `['/api/v1/scoring/leaderboard/NVMSA-2627-001/profile', 'GET']` to the `requests` array asserting HTTP `401`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/server/modules/scoring/scoring.service.test.ts src/server/modules/scoring/scoring.routes.test.ts`
Expected: FAIL because `getPublicMemberProfile` does not exist and `/leaderboard/:memberId/profile` returns 404.

- [ ] **Step 3: Implement shared schemas and exported types**

Add `PublicProfileLedgerEntryViewSchema`, `PublicMemberProfileTotalsViewSchema`, and `PublicMemberProfileResponseSchema` to `src/shared/schemas/scoring.schema.ts`, and export their inferred types (`PublicProfileLedgerEntryView`, `PublicMemberProfileTotalsView`, `PublicMemberProfileResponse`) from `src/shared/types/index.ts`.

- [ ] **Step 4: Add `onlyApproved?: boolean` to `listMemberLedger` across interface and both repositories**

Update `listMemberLedger` signature in `scoring.repository.types.ts`, push `eq(scoreLedger.status, 'APPROVED')` when `params.onlyApproved` is true in `d1-scoring.repository.ts`, and filter `l.status === 'APPROVED'` when `params.onlyApproved` is true in `in-memory-scoring.repository.ts`.

- [ ] **Step 5: Implement `projectPublicMemberProfile`, `ScoringQueryService.getPublicMemberProfile`, and the route**

- In `src/server/modules/scoring/scoring.projectors.ts`, add `projectPublicMemberProfile` using explicit allowlist fields (no spread of `row`, `member`, `summary`, or `ledger` objects so private fields can never leak).
- In `src/server/modules/scoring/services/scoring-query.service.ts`, add `getPublicMemberProfile(memberId, period, actor)`:
  - Throw `UnauthorizedError` if `!actor`.
  - Fetch member with `this.registryRepo.findMemberById(memberId)`. If `!member || !member.isActive || !member.scoringEligible`, throw `NotFoundError('Eligible member profile not found')`.
  - Fetch `lcPolicy`, then in parallel fetch `getMemberSummary`, `listMemberLedger({ memberId, period: activePeriod, includePrivate: false, onlyApproved: true, limit: 100 })`, and `computeEligibleRank`.
  - Return `projectPublicMemberProfile(...)`.
- In `src/server/modules/scoring/scoring.routes.ts`, add `.get('/leaderboard/:memberId/profile', requireAuthenticated(), zValidator('query', ScoringPeriodQuerySchema), ...)` calling `decodeURIComponent(c.req.param('memberId'))` and setting `Cache-Control: private, no-store`.

- [ ] **Step 6: Run scoring backend tests to verify they pass**

Run: `pnpm test src/server/modules/scoring/scoring.service.test.ts src/server/modules/scoring/scoring.routes.test.ts`
Expected: PASS (all existing `getMemberScorecard` tests still passing unchanged).

---

### Task 2: Client API Query, `PillarBreakdown` Subset Support & `MemberProfileModal`

**Files:**
- Modify: `src/client/modules/scoring/api/scoring.queries.ts`
- Modify: `src/client/modules/scoring/components/PillarBreakdown.tsx`
- Create: `src/client/modules/scoring/components/MemberProfileModal.tsx`

**Interfaces:**
- Consumes: `PublicMemberProfileResponse`, `MemberScorecardResponse`, `LeaderboardEntryView` from `@shared/types`; `isScoreAuthoritySeat` from `@shared/constants`; `BottomSheet` from `../../../ui/BottomSheet`; `Badge` from `../../../ui/Badge`; `PillarBreakdown` from `./PillarBreakdown`.
- Produces:
  - `scoringKeys.publicProfile(userId: string, memberId: string, period?: string)` and `fetchPublicMemberProfile(memberId: string, period?: string): Promise<PublicMemberProfileResponse>` in `scoring.queries.ts`.
  - `PillarBreakdown` accepts `{ totals: Pick<PillarTotalsView, 'repPointsX100' | 'mgrPointsX100' | 'corePointsX100'> & Partial<Pick<PillarTotalsView, 'discPointsX100' | 'behavPointsX100'>>; visiblePillars?: readonly ScoringPillar[] }` (defaults to all 5 pillars so existing callers are unchanged).
  - `MemberProfileModal({ entry: LeaderboardEntryView | null; open: boolean; onClose: () => void; currentMemberId?: string | null })` in `MemberProfileModal.tsx`.

- [ ] **Step 1: Add `scoringKeys.publicProfile` and `fetchPublicMemberProfile` in `src/client/modules/scoring/api/scoring.queries.ts`**

Call `apiClient.api.v1.scoring.leaderboard[':memberId'].profile.$get({ param: { memberId }, query: { period } })` and parse errors via `parseApiError(res, 'Failed to load member profile')`.

- [ ] **Step 2: Update `PillarBreakdown` to optionally filter visible pillars**

Allow passing `visiblePillars?: readonly ScoringPillar[]` and partial private pillar totals (`discPointsX100?: number; behavPointsX100?: number`, defaulting to `0` when omitted). Existing call in `MemberScorecardView` continues showing all 5 pillars without modification.

- [ ] **Step 3: Create `src/client/modules/scoring/components/MemberProfileModal.tsx`**

- Compute `canViewFull = Boolean(entry && (entry.memberId === currentMemberId || (isScoreAuthoritySeat(user) && user?.capabilities.canApproveScores)))`.
- Run `useQuery` for `fetchMemberScorecard(entry.memberId)` when `open && Boolean(entry) && canViewFull` (keyed by `scoringKeys.memberScorecard(userId, entry.memberId)`).
- Run `useQuery` for `fetchPublicMemberProfile(entry.memberId)` when `open && Boolean(entry) && !canViewFull` (keyed by `scoringKeys.publicProfile(userId, entry.memberId)`).
- Render inside `BottomSheet` with:
  - `title={entry?.fullName ?? 'Member Profile'}` (note `BottomSheet` already applies `dir="auto"` to the heading).
  - `subtitle`: period (once loaded) · `orgUnitId` · `#rank` (of `eligibleCount` once loaded).
  - Summary header with `activeTotalX100` (from loaded data, falling back immediately to `entry.activeTotalX100`), aggregation label (`Weighted pts` / `Raw pts` once loaded), approved entry count, and eligibility/status `Badge`.
  - When `canViewFull` and loaded: show `member.id · member.email`, all 5 pillars via `<PillarBreakdown totals={fullCard.totals} />`, and full `Ledger History` (including `Private` / non-`APPROVED` badges and `notes`).
  - When `!canViewFull`: show only `['REPRESENTATION', 'MANAGERIAL', 'CORE_WORK']` via `<PillarBreakdown ... visiblePillars={PUBLIC_PILLARS} />` (falling back immediately to `entry` P1–P3 totals while loading) and `Public Activity` list (event title / category, role badge, points; no email, no proof URL, no notes).
  - Loading skeleton for the activity list while fetching; clean error banner if the query fails while still keeping the row summary visible.

- [ ] **Step 4: Run TypeScript typecheck to verify Task 2 compiles cleanly**

Run: `pnpm typecheck`
Expected: PASS (no errors).

---

### Task 3: Wire `LeaderboardTable` & `MemberScorecardView`, Then Run Full Verification

**Files:**
- Modify: `src/client/modules/scoring/components/LeaderboardTable.tsx`
- Modify: `src/client/modules/scoring/pages/MemberScorecardView.tsx`

**Interfaces:**
- Consumes: `MemberProfileModal` (lazy-loaded) from `../components/MemberProfileModal`.
- Produces: `LeaderboardTableProps` gains optional `onSelectMember?: (entry: LeaderboardEntryView) => void`.

- [ ] **Step 1: Make `LeaderboardTable` rows interactive buttons when `onSelectMember` is provided**

In `src/client/modules/scoring/components/LeaderboardTable.tsx`:
- Add `onSelectMember?: (entry: LeaderboardEntryView) => void` to `LeaderboardTableProps`.
- Render each row as `<m.button type="button" onClick={() => onSelectMember(entry)} ...>` (with `w-full cursor-pointer text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-glow/60 hover:bg-white/[0.08]`) when `onSelectMember` is provided, and keep `<m.div>` otherwise.
- Preserve existing layout, `dir="auto"` on `entry.fullName`, animations, and `(You)` highlight styling (`isMe ? 'bg-brand-soft hover:bg-brand-soft/90' : 'bg-elevated hover:bg-white/[0.08]'`).

- [ ] **Step 2: Wire `selectedEntry` state and lazy `MemberProfileModal` into `MemberScorecardView`**

In `src/client/modules/scoring/pages/MemberScorecardView.tsx`:
- Add `const LazyMemberProfileModal = lazy(() => import('../components/MemberProfileModal').then((m) => ({ default: m.MemberProfileModal })));`
- Track `selectedMember: LeaderboardEntryView | null`, `profileOpen: boolean`, and `hasProfileOpened: boolean` (so closing animates out smoothly without wiping the displayed name mid-exit animation, and the chunk stays lazy until first click).
- Pass `onSelectMember={(entry) => { setSelectedMember(entry); setProfileOpen(true); setHasProfileOpened(true); }}` to `<LeaderboardTable />`.
- Render `<Suspense fallback={null}><LazyMemberProfileModal ... /></Suspense>` when `profileOpen || hasProfileOpened`.

- [ ] **Step 3: Run full verification suite**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm build && pnpm check:budgets`
Expected: All commands exit 0 with passing tests, clean lint, clean types, successful build, and within bundle budgets.

- [ ] **Step 4: Manually verify the UI behavior in dev/preview if requested**

Report verification results and summarize changed files.
