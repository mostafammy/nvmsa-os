# Leaderboard Member Profile Modal — Design

**Date:** 2026-12-25
**Size:** Small change
**Status:** Draft (awaiting approval)

## Intent & Why

Clicking a member row in the **Eligible Leaderboard** (`MemberScorecardView` → `LeaderboardTable`) should open a modal showing that member's scoring info. Today leaderboard rows are static, and the existing member scorecard endpoint (`GET /api/v1/scoring/members/:memberId/scorecard`) is locked to SecGen/Super Admin and the member viewing their own record so private Pillar 4 & 5 details never leak.

## Goals

- Every row in the Eligible Leaderboard is clickable (keyboard-accessible button, pointer cursor, subtle focus/hover state) and opens a responsive `BottomSheet` modal.
- **Full card** for **SecGen / Super Admin** or a **member clicking themselves**: reuses `GET /api/v1/scoring/members/:memberId/scorecard`, showing member ID, email, eligibility/status, rank, active total, all 5 pillars (including Pillar 4 Discipline & Pillar 5 Behaviors), and full ledger history (including private and pending/rejected entries).
- **Public profile** for **everyone else** clicking another member: calls a new read-only endpoint `GET /api/v1/scoring/leaderboard/:memberId/profile` returning only public-safe data:
  - Member name, org unit, membership status, eligibility badge (no email, no internal ID required — we can keep `memberId` only for keying/display if safe, actually omit email and keep `memberId` or omit it; let's include `memberId` as it is already on the leaderboard).
  - Rank, eligible count, aggregation mode, `repPointsX100`, `mgrPointsX100`, `corePointsX100`, `publicTotalX100`, `activeTotalX100`, `approvedEntryCount` (exact same totals already exposed on `LeaderboardEntryView`; `discPointsX100` and `behavPointsX100` strictly omitted).
  - Approved, non-private activity history (`status === 'APPROVED' && !isPrivate`): event title / category, role, level, pillar, entry type, points, created date (strictly omitting `proofUrl` and `notes`).

## Non-Goals & Anti-Goals

- **Non-goal:** Do not relax authorization on `GET /api/v1/scoring/members/:memberId/scorecard` — existing policy and `scoring.service.test.ts` checks stay untouched.
- **Non-goal:** No inline edit, reversal, or discipline actions inside this modal (keep it view-only for now).
- **Anti-goal:** Never expose member emails, Pillar 4/5 breakdowns, private ledger entries, or pending/rejected claims in the public profile endpoint.

## Approaches Considered

1. **Public profile endpoint for others, full scorecard for SecGen/self (Selected):** Dedicated `GET /api/v1/scoring/leaderboard/:memberId/profile` endpoint + shared `MemberProfileModal` using existing `BottomSheet`. Small backend addition, strict privacy by construction, rich profile for every member.
2. **Client-only summary for others, full scorecard for SecGen/self:** Zero backend change, but regular members see no activity history.
3. **Clickable only for SecGen/self:** Simplest, but breaks the user's expectation of clicking any leaderboard profile.

## Design Details (Our Calls)

- **API route:** `GET /api/v1/scoring/leaderboard/:memberId/profile?period=...` (`requireAuthenticated()`, `ScoringPeriodQuerySchema`, `Cache-Control: private, no-store`). Returns `PublicMemberProfileResponse`.
- **Backend service & repo:**
  - Add `PublicMemberProfileResponseSchema` and `PublicProfileLedgerEntryViewSchema` to `src/shared/schemas/scoring.schema.ts` and export their types from `src/shared/types/index.ts`.
  - Add optional `onlyApproved?: boolean` to `listMemberLedger` in `IScoringReadRepository`, `D1ScoringRepository`, and `InMemoryScoringRepository`.
  - Add `ScoringQueryService.getPublicMemberProfile(memberId, period, actor)`:
    - Rejects unauthenticated actors (`UnauthorizedError`).
    - Returns `NotFoundError` if member doesn't exist, is inactive, or isn't `scoringEligible` (so excluded/inactive members aren't browsable via guessed IDs).
    - Queries summary, rank, and `listMemberLedger({ memberId, period, includePrivate: false, onlyApproved: true, limit: 100 })`.
    - Projects via `projectPublicMemberProfile` in `scoring.projectors.ts` (strict allowlist — no email, no `discPointsX100`/`behavPointsX100`, no `proofUrl`/`notes`).
- **Frontend:**
  - Add `fetchPublicMemberProfile` + `scoringKeys.publicProfile` in `src/client/modules/scoring/api/scoring.queries.ts`.
  - Create `src/client/modules/scoring/components/MemberProfileModal.tsx` built on `BottomSheet` (lazy-loaded like `ExternalClaimModal`):
    - Shows instant header preview from the clicked `LeaderboardEntryView` while fetching details (no jarring blank modal).
    - Mode selection: `canViewFull = Boolean(user?.capabilities.canApproveScores && isScoreAuthoritySeat(user)) || selected.memberId === currentMemberId` → fetches `fetchMemberScorecard`; otherwise fetches `fetchPublicMemberProfile`.
    - Wait: keep the client-side check aligned with server (`tier === 'super_admin' || seatCode === 'SECGEN'` or simply `isScoreAuthoritySeat(user) && Boolean(user?.capabilities.canApproveScores)` since `isScoreAuthoritySeat` is in `@shared/constants`).
    - Reuses `PillarBreakdown` with an optional `visiblePillars` prop so public profiles render only the 3 public pillars (`REPRESENTATION`, `MANAGERIAL`, `CORE_WORK`) while full cards render all 5.
    - Handles loading skeletons and error fallback cleanly.
  - Update `LeaderboardTable.tsx` to accept `onSelectMember?: (entry: LeaderboardEntryView) => void` and render rows as accessible `<m.button type="button">` elements when provided.
  - Wire selected entry state and lazy `MemberProfileModal` in `MemberScorecardView.tsx`.
- **Tests:**
  - Add unit tests in `src/server/modules/scoring/scoring.service.test.ts` verifying:
    - Public profile returns public P1–P3 totals and approved non-private history only.
    - Public profile strictly excludes `email`, Pillar 4/5 totals, private entries, pending/rejected entries, `proofUrl`, and `notes`.
    - Public profile throws `NotFoundError` for missing, inactive, or ineligible members.
    - Existing `getMemberScorecard` authorization tests continue passing unchanged.
