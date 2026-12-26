# Unified Public Leaderboard Link — Design

**Date:** 2026-12-26
**Size:** Small change
**Status:** Draft (pending approval)

## Intent & Why

Most NVMSA members visit the **Leaderboard** more than any other page, but today it has no URL of its own—it sits behind local React state (`subTab === 'leaderboard'`) inside `/nvmsaOs/scoring` (`MemberScorecardView.tsx`) and behind a Google sign-in wall. Giving it one clean, publicly viewable link lets members open and share rankings in one tap (e.g., via WhatsApp or Instagram).

## Goals

- Provide one canonical URL for the Leaderboard: `/nvmsaOs/leaderboard` (with `/leaderboard` and `/leaderboard/*` 301-redirecting to it, matching `/calendar`, `/scoring`, and `/admin`).
- Allow anyone with the link to view the Leaderboard and open a member's public-safe profile modal without signing in.
- Keep ranks and totals identical to **My Scorecard** by continuing to display and rank by `activeTotalX100` (P1–P5 combined; P4/P5 breakdowns hidden).
- Route every internal leaderboard entry point (the toggle inside `MemberScorecardView`, `/nvmsaOs/scoring?tab=leaderboard`, and Nour's `get_leaderboard` citation) to `/nvmsaOs/leaderboard`.

## Non-Goals

- Changing the scoring calculation, aggregation mode, or eligibility rules.
- Exposing emails, Pillar 4/5 breakdowns, private/pending ledger entries, proof URLs, or notes to signed-out or non-authority viewers.
- Redesigning the Scoring Engine tabs, Calendar, or Admin modules.

## Anti-Goals

- Maintaining two separate leaderboard views or two URLs that can drift out of sync.
- Accidentally opening any other `/api/v1/scoring/*` endpoint to unauthenticated access.

## Constraints

- Static landing pages live at `/` and `/ar/`; the OS SPA lives under `/nvmsaOs/*` (`BrowserRouter basename="/nvmsaOs"`).
- Worker redirects run via `run_worker_first` in `wrangler.jsonc`, `resolveRedirectPath` in `src/server/index.ts`, and dev middleware in `vite.config.ts`.
- Existing unit and route tests enforce auth boundaries on `/api/v1/scoring/*` (`scoring.routes.test.ts` and `scoring.service.test.ts`).

## Approaches Considered

| Approach | Summary | Trade-off | Choice |
| --- | --- | --- | --- |
| **A. Dedicated `/nvmsaOs/leaderboard` route + `/leaderboard` 301** | Register `/leaderboard` as a first-class OS route, extract a public `LeaderboardPage`, point internal leaderboard links to it, and open only the 2 read endpoints. | Touches `modules.registry.ts` and mobile `BottomNav` width slightly for admins (4 items). Cleanest URL and focused member experience. | **Selected** |
| B. Keep inside `/nvmsaOs/scoring?tab=leaderboard` + `/leaderboard` 301 | Sync `subTab` to query param and bypass sign-in screen only on that tab. | Smaller diff, but canonical URL carries a query string inside the multi-tab Scoring shell. | Rejected |
| C. Standalone static HTML entry at `nvmsa.us/leaderboard/` | Add a new Vite HTML page outside `/nvmsaOs`. | No redirect on short URL, but duplicates shell/auth/modal plumbing outside the OS router. | Rejected |

## Decided Design

- **Access:** Publicly viewable with no login required.
- **Totals & ranking:** Keep `activeTotalX100` (P1–P5 combined, P4/P5 breakdown hidden) so public rank and total match **My Scorecard**. *Accepted trade-off:* net P4/P5 sum is mathematically inferable by subtracting `Rep + Mgr + Core`.
- **Row clicks:** Keep `MemberProfileModal` interactive for all viewers. Signed-out visitors and non-authority members fetch the existing allowlisted public profile; signed-in owners, SecGen, and Super Admin still fetch the full scorecard.
- **Unified routing:**
  - `wrangler.jsonc`: add `"/leaderboard"` and `"/leaderboard/*"` to `assets.run_worker_first`.
  - `src/server/index.ts` and `vite.config.ts`: 301-redirect `/leaderboard` and `/leaderboard/*` to `/nvmsaOs/leaderboard*`.
  - `src/client/app/modules.registry.ts`: register a dedicated `leaderboard` module at `/leaderboard` (public, no required capabilities).
  - `src/client/modules/scoring`: extract a standalone `LeaderboardPage` reusing `LeaderboardTable`, unit filter, and `MemberProfileModal` (no login wall); update `MemberScorecardView` so its **Leaderboard** button navigates to `/leaderboard` instead of switching local state; redirect `/nvmsaOs/scoring?tab=leaderboard` to `/nvmsaOs/leaderboard` in `ScoringShellPage`.
  - `src/server/modules/assistant/tools/tool-registry.ts`: update `get_leaderboard` citation `href` from `'/scoring?tab=scorecard'` to `'/leaderboard'`.
- **API auth boundary:**
  - Remove `requireAuthenticated()` only from `GET /api/v1/scoring/leaderboard` and `GET /api/v1/scoring/leaderboard/:memberId/profile` in `src/server/modules/scoring/scoring.routes.ts`.
  - Remove the `!actor` throw only from `getLeaderboard` and `getPublicMemberProfile` in `src/server/modules/scoring/services/scoring-query.service.ts`.
  - Keep every other scoring route strictly 401-gated, and update `scoring.routes.test.ts` and `scoring.service.test.ts` accordingly (verifying public `GET` succeeds without auth and all other endpoints still return `401`).

## Calls Made (Confirm or Override)

- **Default OS route & landing-page buttons stay on `/calendar`** (we did not switch `/nvmsaOs` default or landing CTAs in `src/landing/render.ts` to `/leaderboard`). Say the word if you'd like those switched too.
- **Keep `Cache-Control: private, no-store`? Actually `no-store`** on the two public endpoints so newly approved score batches appear immediately without stale CDN caches.
- **Keep `MemberScorecardView`'s `Leaderboard` toggle as a `<Link>` / `navigate('/leaderboard')`** so signed-in members can still jump to the leaderboard from inside Scoring without losing a familiar button.
- **Label & mobile nav sizing:** Short label `Ranks` (or `Leaderboard` if it fits cleanly) in `BottomNav`, adjusting `max-w-xs` to accommodate 4 items for admins on 390px viewports without crowding.

## Left to the Builder

- Exact header copy/subtitle, unit filter state (e.g., optional `?unit=` query sync), and whether to include a subtle copy-link button on `LeaderboardPage`.
- Exact `BottomNav` spacing/padding and `LeaderboardPage` loading/error states matching existing OS styling.
- Test fixtures verifying unauthenticated `GET /api/v1/scoring/leaderboard` and `.../profile` strip email, P4/P5 breakdowns, private entries, pending entries, proof URLs, and notes.
