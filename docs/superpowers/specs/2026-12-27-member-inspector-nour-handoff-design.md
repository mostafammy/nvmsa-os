# Design Spec: Unified Member Inspector & Direct Nour Context Handoff

**Date:** 2026-12-27
**Status:** Approved (Approach A)
**Scope:** Frontend-only refactor and feature build across `src/client/app/`, `src/client/modules/scoring/`, and `src/client/modules/assistant/`

---

## 1. Intent & Why

Clicking a member's name anywhere in NVMSA OS today leads to fragmented, dead-end read-only snapshots:

- **Leaderboard** opens [MemberProfileModal.tsx](../../../src/client/modules/scoring/components/MemberProfileModal.tsx) — read-only, no admin controls.
- **Nour citations** open a duplicated [MemberDetailModal.tsx](../../../src/client/modules/assistant/components/MemberDetailModal.tsx) — also read-only, no admin controls.
- **Registry** opens [MemberRegistryEditSheet.tsx](../../../src/client/modules/scoring/components/registry/MemberRegistryEditSheet.tsx) — profile edit only, no scorecard, no ledger, no Nour access.
- **Nour** (`NourFab`) is currently mounted only inside [ScoringShellPage.tsx](../../../src/client/modules/scoring/pages/ScoringShellPage.tsx), so `/leaderboard`, `/calendar`, and `/admin` cannot invoke Nour at all.

Meanwhile, every required backend capability already exists:
- `PATCH /api/v1/scoring/admin/registry/members/:memberId` (`updateRegistryMember`)
- `POST /api/v1/scoring/admin/ledger/direct` (`logDirectPrivateEntry`, including 409 `DUPLICATE_LEDGER_ENTRY` override via `allowDuplicateOverride: true`)
- `POST /api/v1/scoring/admin/ledger/:id/reverse` (`reverseLedgerEntry`)
- `uiContext.viewingMemberId` prompt injection in [turn-context.ts](../../../src/server/modules/assistant/context/turn-context.ts)

This design unifies member inspection into one capability-aware `MemberInspectorSheet` and elevates `NourControllerProvider` + `NourFab` into `MobileShell.tsx` so SuperAdmin and SecGen can maintain members inline in 1–2 clicks or hand the member's context straight to Nour from any route.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **One Member Inspector everywhere:** Clicking a member name on Leaderboard, Registry, or a Nour citation opens a single global `MemberInspectorSheet` via `useMemberInspector().openMemberInspector(...)`.
- **Capability-gated inline maintenance:**
  - **Overview & Ledger tab:** Live score, pillar breakdown (1–5 for authority/self, 1–3 for public), ledger history, and inline **Reverse** confirmation on reversible approved entries (`status === 'APPROVED'`, `entryType !== 'REVERSAL'`, not already reversed).
  - **Adjust Score tab:** Member pre-locked direct/private score entry form with Pillar 4/5 prioritized (plus optional toggle for all active rules), modifier selector (`SCORE_MODIFIERS` / `MODIFIER_LABELS`), live `calculateLedgerPoints` preview pill, notes, mandatory SuperAdmin audit reason, and graceful 409 `DUPLICATE_LEDGER_ENTRY` override retry.
  - **Edit Profile tab:** Extracted reusable `MemberProfileForm` core (full name, email with typo suggestion, committee/division, membership status with `INELIGIBLE_MEMBERSHIP_STATUSES` auto-toggle, `scoringEligible` switch, bilingual `AliasChipEditor`, mandatory SuperAdmin audit reason).
- **Zero-friction Nour context handoff:** One-click **"Ask Nour"** in the Inspector closes the sheet (no stacked overlays), opens Nour, pins a visible removable **Member Context Chip** (`FullName · ORG_UNIT ×`) above the composer, sends `uiContext.viewingMemberId = pinnedMember.memberId` to the server, and swaps quick prompts to member-scoped prompts.
- **Surgical refactoring (`.agents/skills/refactor`):** Delete duplicated modals (`MemberProfileModal.tsx`, `MemberDetailModal.tsx`, and `MemberRegistryEditSheet.tsx` once Registry routes through the Inspector), extract `MemberProfileForm.tsx`, centralize authorization gating in a pure policy helper, centralize query invalidation in a shared helper, keep functions focused and unidirectional.

### Non-Goals
- No backend route, D1 schema, or server policy changes.
- No stacked `BottomSheet`s.
- No bypassing server RBAC, idempotency keys, or SuperAdmin audit-reason (`>= 3` characters) requirements.
- No redesign of `NourPanel`'s morph geometry or `BottomSheet`'s gesture physics.

### Anti-Goals
- Leaking private Pillar 4/5 totals, private ledger entries, or member email to non-authority, non-self viewers.
- Exposing `adjust` or `edit` tabs to unauthorized users (even if passed programmatically via `initialTab`).
- Leaving stale Leaderboard, Scorecard, Registry, or Audit views after an inline mutation.
- Retaining `pinnedMember` or an open Inspector/Nour session across sign-out or account switch.

---

## 3. Approaches Considered

| Approach | Description | Trade-offs | Decision |
|---|---|---|---|
| **Approach A: Global Shell Controllers + Composable Tabbed Inspector** | Mount `NourControllerProvider` + `NourFab` and `MemberInspectorProvider` + lazy `MemberInspectorSheet` once in `MobileShell.tsx`. Pure policy helper drives capability-gated tabs (`overview`, `adjust`, `edit`) and inline actions. | Slightly broader refactor across `MobileShell`, `assistant`, and `scoring`, **but** eliminates duplicated modals, brings Nour to `/leaderboard`, avoids stacked sheets, and follows SOLID (SRP, OCP, DIP). | **Chosen** |
| **Approach B: Page-Local Modal + Stacked Sheets + URL Bridge to Nour** | Keep `MemberProfileModal` local per page, stack `MemberRegistryEditSheet` / `QuickDisciplineDrawer` on top of it, and navigate to `/scoring?memberId=...&nour=1` to open Nour. | Smaller initial diff, **but** breaks mobile drag-to-dismiss and focus trapping when stacking `BottomSheet`s, forces a route jump off `/leaderboard` to talk to Nour, and leaves `MemberDetailModal` duplicated. | Rejected |

---

## 4. Architecture & SOLID Module Map

Dependencies flow strictly downward/inward:
- `MobileShell` mounts `NourControllerProvider` → wraps `MemberInspectorProvider` → renders `Outlet`, `BottomNav`, `NourFab`, and lazy `MemberInspectorSheet`.
- `MemberInspectorSheet` consumes `useNourController().attachMemberToNour(...)` to hand off to Nour without stacking overlays.
- `NourPanel` consumes `useMemberInspector().openMemberInspector(...)` when clicking a member citation chip.
- Because both contexts live above `Outlet` and above `NourFab` inside `MobileShell`, neither module needs a circular component import (`MemberInspectorSheet` imports the controller hook from `assistant/context/NourControllerContext`, and `NourPanel` imports the inspector hook from `scoring/context/MemberInspectorContext`; neither lazy sheet imports the other sheet).

### Module Responsibilities

| File | Action | Responsibility |
|---|---|---|
| `src/client/modules/scoring/policies/member-inspector.policy.ts` | Create | Pure authorization & ledger-reversibility policy (`resolveMemberInspectorPolicy`, `resolveEffectiveInspectorTab`, `isLedgerEntryReversible`, `getReversedEntryIds`). Zero React imports. |
| `src/client/modules/scoring/api/scoring-cache.ts` | Create | Shared `invalidateMemberScoringQueries(queryClient, userId, memberId)` invalidating `memberScorecard`, `publicProfile`, `leaderboard`, `registry`, and `audit` prefixes. |
| `src/client/modules/assistant/context/NourControllerContext.tsx` | Create | Global Nour open/close/pin state (`NourControllerProvider`, `useNourController`, `PinnedNourMember`) plus pure reducer `nourControllerReducer` for unit testing. Auto-resets on `user?.id` change. |
| `src/client/modules/assistant/utils/nour-prompts.ts` | Modify | Add `getMemberScopedQuickPrompts(member, canPrepareChanges)` returning member-contextual EN/AR prompts when a member is pinned. |
| `src/client/modules/assistant/components/NourFab.tsx` | Modify | Read/write open state via `useNourController()` instead of local `useState`. |
| `src/client/modules/assistant/components/NourPanel.tsx` | Modify | Consume `useNourController()` and `useMemberInspector()`, render removable Pinned Member Context Chip above composer, set `uiContext.viewingMemberId = pinnedMember?.memberId ?? searchParams.get('memberId') ?? undefined`, swap quick prompts when pinned, replace `LazyMemberDetailModal` with `openMemberInspector({ memberId })`. |
| `src/client/modules/scoring/components/registry/MemberProfileForm.tsx` | Create | Extracted reusable form core from `MemberRegistryEditSheet.tsx` (name, email + typo suggestion, unit, status + `INELIGIBLE_MEMBERSHIP_STATUSES` auto-toggle, `scoringEligible` switch, `AliasChipEditor`, SuperAdmin reason, `invalidateMemberScoringQueries`). |
| `src/client/modules/scoring/components/inspector/MemberOverviewTab.tsx` | Create | Score hero, eligibility/unit badges, `PillarBreakdown` (1–5 vs 1–3), ledger list, already-reversed badge detection, and inline Reverse confirmation form (`reversalReason` + mirrored `reason` for SuperAdmin). |
| `src/client/modules/scoring/components/inspector/MemberAdjustScoreTab.tsx` | Create | Member pre-locked direct/private score form (rule selector prioritizing Pillar 4/5 with optional all-rules toggle, `SCORE_MODIFIERS` / `MODIFIER_LABELS`, live `calculateLedgerPoints` preview pill, notes, SuperAdmin reason, 409 `DUPLICATE_LEDGER_ENTRY` override confirmation banner). |
| `src/client/modules/scoring/components/inspector/MemberInspectorSheet.tsx` | Create | Thin orchestrator: `BottomSheet`, header action strip (`Ask Nour`, `Audit Log` link), `useSlidingPill` capability-gated tab bar, query loading (`fetchMemberScorecard` vs `fetchPublicMemberProfile`, plus `fetchScoringRules` when `canLogDirectScore`). |
| `src/client/modules/scoring/context/MemberInspectorContext.tsx` | Create | Global `MemberInspectorProvider` and `useMemberInspector()` exposing `openMemberInspector(options)` and `closeMemberInspector()`. Renders one lazy `MemberInspectorSheet`. Auto-closes on `user?.id` change. |
| `src/client/app/layout/MobileShell.tsx` | Modify | Wrap shell in `NourControllerProvider` + `MemberInspectorProvider`, mount `NourFab` once for all routes. |
| `src/client/modules/scoring/pages/ScoringShellPage.tsx` | Modify | Remove local `LazyNourFab` mount (now provided by `MobileShell`). |
| `src/client/modules/scoring/pages/LeaderboardPage.tsx` | Modify | Replace local `MemberProfileModal` state/render with `useMemberInspector().openMemberInspector(...)`. |
| `src/client/modules/scoring/pages/ScoringRegistryView.tsx` | Modify | Replace local `LazyMemberRegistryEditSheet` state/render with `openMemberInspector({ memberId: member.id, memberSeed: member, initialTab: 'edit', originElement: originEl })`. |
| `src/client/modules/scoring/components/MemberProfileModal.tsx` | Delete | Replaced by `MemberInspectorSheet`. |
| `src/client/modules/assistant/components/MemberDetailModal.tsx` | Delete | Replaced by `MemberInspectorSheet`. |
| `src/client/modules/scoring/components/registry/MemberRegistryEditSheet.tsx` | Delete | Replaced by `MemberProfileForm` inside `MemberInspectorSheet`. |

---

## 5. UX Flow & Visual Sketch

```text
┌──────────────────────────────────────────────────────────┐
│  Ahmed Ali                                         [ × ] │
│  26–27 · SCOME · Rank #4 of 142 · NVMSA-2627-019         │
│  [ ✨ Ask Nour ]   [ ↗ Audit Log ]                       │
├──────────────────────────────────────────────────────────┤
│  ( Overview )   ( Adjust Score )   ( Edit Profile )      │ ← capability-gated
├──────────────────────────────────────────────────────────┤
│  142.50  Weighted pts · 11 approved    [SCOME] [Eligible]│
│  NVMSA-2627-019 · ahmed.ali@gmail.com                    │
│  ── Pillar Breakdown (1–5 for Authority, 1–3 Public) ──  │
│  ── Ledger History (11) ───────────────────────────────  │
│   │ Annual Congress   [OC]  [Private]         +15.00 [↩] │ ← inline Reverse
│   │  └─ (if [↩] clicked: inline reason box + Confirm)    │   for SecGen/SuperAdmin
│   │ Late Submission   [Discipline]             -5.00 [↩] │
└──────────────────────────────────────────────────────────┘

Clicking "✨ Ask Nour" closes the Inspector and opens Nour:
┌──────────────────────────────────────────────────────────┐
│  Nour · NVMSA Assistant                            [ × ] │
│  Context: [ 👤 Ahmed Ali · SCOME  × ]                    │ ← removable chip
│  [ Verify integrity ] [ Summarize ledger ] [ Draft pts ] │ ← member prompts
│  ...chat messages...                                     │
│  [ Ask Nour about Ahmed Ali…                      [↑] ]  │
└──────────────────────────────────────────────────────────┘
```

### Key UX Rules
1. **Single-overlay guarantee:** Clicking **Ask Nour** closes `MemberInspectorSheet` immediately and opens `NourPanel` with `pinnedMember` set. Clicking a member citation inside `NourPanel` closes `NourPanel` and opens `MemberInspectorSheet` (or closes Nour on Audit Log navigation), never stacking two `BottomSheet`s.
2. **Instant seeding:** When opened from Leaderboard (`seed`) or Registry (`memberSeed`), the header and badges render immediately while live scorecard/profile data fetches in the background.
3. **Bilingual & motion safety:** Preserve `dir="auto"` on Arabic/English member names, event titles, notes, and aliases; honor `prefers-reduced-motion` via existing `BottomSheet` and `MotionConfig`.
4. **SuperAdmin audit reason:** Enforced uniformly across all three mutations (Edit Profile, Adjust Score, Reverse Ledger) with client-side minimum length `>= 3` chars before enabling submit or dispatching network calls.

---

## 6. Global Constraints

- TypeScript strictness: `pnpm typecheck` (`tsconfig.app.json` and `tsconfig.worker.json`) passes with zero errors.
- Lint cleanliness: `pnpm lint` passes with zero errors.
- Test coverage: `pnpm test` passes with zero failures, including new unit tests for policy, cache invalidation, `nour-prompts`, `nourControllerReducer`, and `MemberProfileForm` / `MemberOverviewTab` edge cases as feasible in the existing Vitest environment (note: project has no DOM testing library installed—pure logic modules are tested directly in Vitest).
- Bundle budget: `pnpm check:budgets` passes.
- Zero backend changes: no modifications under `src/server/` or `drizzle/`.
- Single overlay rule: never stack `BottomSheet` instances; honor `prefers-reduced-motion`, `dir="auto"`, and SuperAdmin mandatory audit reason (`>= 3` chars) on every mutation.

---

## 7. Verification Criteria

1. `pnpm typecheck` exits 0.
2. `pnpm lint` exits 0.
3. `pnpm test` exits 0 (including all new policy, reducer, cache, and prompt tests).
4. `pnpm check:budgets` exits 0.
5. `grep` confirms zero remaining imports of `MemberProfileModal`, `MemberDetailModal`, or `MemberRegistryEditSheet`.
6. Manual browser check across `/leaderboard`, `/scoring?tab=registry`, and Nour citations for Public Member, SecGen, and SuperAdmin roles on desktop and mobile viewports:
   - Public viewer sees Pillars 1–3 only, no email/ID, no Adjust/Edit tabs, no Reverse action.
   - SecGen sees full Pillars 1–5, Adjust Score (without mandatory SuperAdmin reason field), Edit Profile, inline Reverse, and **Ask Nour** handoff.
   - SuperAdmin sees mandatory Audit Reason (`>= 3` chars) on Edit Profile, Adjust Score, and Reverse Ledger.
   - Clicking **Ask Nour** from `/leaderboard` opens Nour with the removable member chip and member-scoped prompts.
   - Switching accounts or signing out clears `pinnedMember` and closes open overlays.
