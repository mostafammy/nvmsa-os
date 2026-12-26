# AI Member Ingestion Engine — Design Spec

**Date:** 2026-12-26  
**Size:** Project (zero D1 schema migrations required)  
**Status:** Approved  

---

## 1. Intent, Goals, Non-Goals & Anti-Goals

### Intent & Why
Decrease friction for SecGen and registry admins when onboarding or updating NVMSA members from messy, real-world sources (unorganized WhatsApp chats, single pasted messages, Google Sheets copy-pastes, or `.xlsx`/`.csv`/`.tsv` files). Every candidate is normalized by deterministic parsers or AI, compared against the live `scoring_members` directory, enriched with bilingual Arabic ↔ English search aliases (`search_aliases_json`) so **Nour** can find any member instantly in either script, and presented for explicit human decision before anything writes to D1.

### Approaches Considered
1. **Approach 1: Dedicated Smart Ingest Workbench in Registry — Stateless Analyze → Triage → Atomic Commit** *(Selected — combined with Approach 3)*  
   Upgrades `ScoringRegistryView` with 3 input modes (Paste Anything, Upload `.xlsx`/`.csv`/`.tsv`, Quick Add Single) and a 4-bucket triage queue backed by stateless analysis and atomic D1 commits. Zero new D1 tables and lean client chunks well under the 40 kB gzip budget. Trade-off: draft state lives in `sessionStorage` rather than syncing across devices.
2. **Approach 2: Server-Persisted Ingestion Sessions (D1 Staging Tables) + Registry Workbench** *(Rejected)*  
   Adds `member_ingestion_batches` and `member_ingestion_items` tables with TTL and optimistic locking for cross-device resume. Rejected because it requires a new D1 migration and extra CRUD lifecycle for what is typically a fast single-admin workflow.
3. **Approach 3: Nour-First Conversational Ingestion (Chat Tool + Proposal Card)** *(Selected — combined with Approach 1)*  
   Lets admins paste a short WhatsApp snippet directly into Nour (`NourPanel`), invoke `prepare_member_ingestion`, and confirm via `ProposalReviewCard` — while handing off bulk (> 5 rows), ambiguous, or incomplete batches directly to the Smart Ingest Workbench.

### Goals
- **One-by-One or Bulk, Any Format:** Accept raw pasted text (WhatsApp chat, bullet lists, Sheets TSV/CSV), uploaded `.xlsx` / `.csv` / `.tsv` files, quick single-member entry, or a direct message pasted into **Nour**.
- **Deterministic + AI Normalization:** Extract name, email, committee/org unit (mapping aliases like `CBSD → CBSDD`, `RSD → RSDD`), and membership status (`ACTIVE | EB | TO | ALUMNI | SUPCO`) while flagging email typos (e.g. `@gamil.com`) and missing required fields.
- **Smart Directory Comparison:** Compare every candidate against live `scoring_members` (active and inactive) using Exact ID → Exact Email → existing 3-layer `MemberResolutionPipeline` (Arabic/English/Franco + phonetic + Gemini Flash-Lite fallback) → Intra-batch duplicate detection.
- **Bilingual Alias Enrichment:** Propose missing Arabic ↔ English counterpart names and Egyptian spelling variants in `search_aliases_json` (union-merged on existing members, never destructively overwriting existing aliases).
- **Human-in-the-Loop Control:** Zero auto-writes. Auto-assign sequential `NVMSA-2627-NNN` IDs for new members, require valid `email` + `orgUnitId` before committing (avoiding a D1 table rebuild), and surface every ambiguity or missing field for explicit admin decision (**Create New**, **Merge & Enrich**, or **Skip**).
- **Seamless Nour + Workbench Synergy:** Clean small batches (1–5 candidates, zero `NEEDS_DECISION` blockers) produce an in-chat `ProposalReviewCard` with 1-click Confirm; bulk (> 5) or blocked batches summarize the confusion in chat and attach a **"Review & Resolve in Smart Ingest"** handoff button that preloads the analyzed batch into the Workbench.
- **Existing Registry Hygiene:** Provide an **"Audit Missing Aliases"** action to enrich existing members who lack bilingual search aliases using the same `ENRICH_EXISTING` triage UI.

### Non-Goals & Anti-Goals
- **Non-goal:** No destructive D1 table rebuild to make `scoring_members.email` nullable — keeps Google Sign-In allowlisting (`seat-resolver.ts`) intact and ensures every committed member can sign in immediately.
- **Non-goal:** No client-side `.xlsx` parsing libraries (e.g. SheetJS) that would violate the 40 kB gzip async chunk budget in `scripts/check-bundle-budget.mjs`.
- **Anti-goal:** Never silently merge a fuzzy match, never overwrite a member's existing aliases destructively, and never send existing members' private emails to the LLM.

---

## 2. Constraints

- **Database:** Existing `scoring_members` table has `NOT NULL` on `id`, `full_name`, `normalized_name`, `email` (`UNIQUE`), `org_unit_id`, `membership_status`. `assistant_proposals.operation` is `TEXT` and `target_member_id` is nullable, so `'INGEST_MEMBERS'` requires **zero D1 migrations**.
- **Bundle Budget:** Entry ≤ 108 kB warn / 115 kB fail gzip; async chunks ≤ 32 kB warn / 40 kB fail gzip; CSS ≤ 12 kB gzip. Zero new npm dependencies.
- **Runtime:** Cloudflare Workers (`compatibility_date: 2025-02-14`, `nodejs_compat`) — built-in `DecompressionStream('deflate-raw')` handles `.xlsx` ZIP deflate entries cleanly without third-party packages.
- **Authorization:** Both Workbench endpoints and Nour's `prepare_member_ingestion` tool require `canManageScoringRegistry`. `super_admin` retains its mandatory `reason` (≥ 3 chars) policy on commits.
- **Architecture:** Strict unidirectional dependency flow: `src/shared` ← `src/server/modules/scoring/ingestion` ← (`scoring.routes.ts` & `src/server/modules/assistant`).

---

## 3. System Architecture & Module Boundaries

```mermaid
flowchart LR
    subgraph Client ["Client (Under 40 kB Async Chunk Budget)"]
        WB["Smart Ingest Workbench\n(ScoringRegistryView)"]
        NOUR_UI["Nour Chat Drawer\n(ProposalReviewCard + Handoff)"]
    end

    subgraph Routes ["API & Assistant Entrypoints"]
        R1["POST /scoring/admin/registry/ingest/analyze"]
        R2["POST /scoring/admin/registry/ingest/commit"]
        R3["POST /scoring/admin/registry/ingest/audit-aliases"]
        NT["Nour Tool: prepare_member_ingestion"]
    end

    subgraph Engine ["SOLID Ingestion Engine (scoring/ingestion)"]
        EXT["Extractor Dispatcher\n(Strategy: XLSX / CSV-TSV / AI WhatsApp)"]
        REC["Reconciliation Chain\n(ID -> Email -> 3-Layer Resolver -> Batch Dedupe)"]
        ENR["HybridAiMemberAliasGenerator\n(Decorator over IMemberAliasGenerator)"]
        IDGEN["SequentialIdAllocator\n(NVMSA-2627-NNN)"]
        COMMIT["MemberIngestionService\n(Facade: analyze, commit, auditMissingAliases)"]
    end

    subgraph Storage ["Existing D1 Tables (Zero Migrations)"]
        D1_M[("scoring_members\n+ search_aliases_json")]
        D1_A[("scoring_audit_log\n+ idempotency_keys")]
        D1_P[("assistant_proposals\n(op: INGEST_MEMBERS)")]
    end

    WB --> R1
    WB --> R2
    WB --> R3
    NOUR_UI --> NT
    NOUR_UI -. "Handoff via sessionStorage" .-> WB

    R1 --> COMMIT
    R2 --> COMMIT
    R3 --> COMMIT
    NT --> COMMIT
    NT --> D1_P

    COMMIT --> EXT --> REC --> ENR --> IDGEN
    COMMIT --> D1_M
    COMMIT --> D1_A
```

---

## 4. SOLID Principles & Design Patterns

Following `@[.agents/skills/refactor]` — small single-responsibility functions (< 50 lines), guard clauses, named constants, strict TypeScript + Zod types (no `any`), zero God classes:

| Pattern / Principle | Concrete Implementation | Responsibility |
| :--- | :--- | :--- |
| **Strategy Pattern** *(OCP, SRP)* | `IInputExtractorStrategy` with `XlsxOoxmlExtractor`, `DelimitedSheetExtractor` (reuses `parseRegistryImportText`), and `AiUnstructuredTextExtractor` (Gemini `generateObject` + Zod). `InputExtractorDispatcher` selects the strategy automatically. | Clean spreadsheets burn **0 LLM tokens**; adding new formats never modifies existing extractors. |
| **Chain of Responsibility** *(SRP, OCP)* | `IMemberReconciliationRule` chain: `ExactIdMatchRule` → `ExactEmailMatchRule` → `BilingualDirectoryMatchRule` (wraps `MemberResolutionPipeline`) → `IntraBatchDuplicateRule`. | Replaces nested conditionals with composable, independently testable matching rules. |
| **Decorator Pattern** *(DIP, LSP)* | `HybridAiMemberAliasGenerator` implements `IMemberAliasGenerator`, wrapping `DeterministicMemberAliasGenerator` with batched Gemini Flash-Lite enrichment (`thinkingBudget: 0`, 4 s timeout) and automatic deterministic fallback. | Preserves existing port contract; drops cleanly into `MemberIngestionService` and `ScoringRegistryService`. |
| **Domain Value Objects** *(Anti-Primitive Obsession)* | `member-value-objects.ts`: `validateAndSuggestEmail` (normalizes + detects `@gamil.com`, `@hotmial.com`, `@yaho.com`, etc.), `allocateNextMemberIds` (`NVMSA-2627-NNN` parser/formatter), `mergeSearchAliases` (diacritic-insensitive union merge, max 12 aliases). | Centralizes domain hygiene rules in one shared module. |
| **Facade Pattern** *(Clean Orchestration)* | `MemberIngestionService` exposes `analyze()`, `commit()`, and `auditMissingAliases()`. Both REST routes and Nour's `prepare_member_ingestion` tool delegate to this facade. | Eliminates duplicated logic between Approach 1 and Approach 3. |
| **Atomic Unit of Work + Idempotency** | `commit()` re-validates live D1 state, auto-advances sequential IDs on concurrent collisions, union-merges aliases on `UPDATE`, persists via `registryRepo.upsertMembersAtomic` + `scoring_audit_log`, and deduplicates retries via `IdempotencyService`. | Safe against double-clicks, network retries, and concurrent admin edits. |

---

## 5. Detailed Design

### 5.1 Analyze Contract (`POST /api/v1/scoring/admin/registry/ingest/analyze`)
- Accepts either:
  - `multipart/form-data` with field `file` (`.xlsx`, `.csv`, `.tsv`, max 2 MB) and optional `defaultOrgUnitId`, OR
  - `application/json` `{ rawText, mode?: 'auto' | 'single' | 'bulk', defaultOrgUnitId? }` (max 250 KB, up to 200 extracted candidates).
- Returns `IngestAnalyzeResponse`:
  - `source`: `'xlsx' | 'csv' | 'tsv' | 'unstructured_text' | 'alias_audit'`
  - `aiUsed`: `boolean`
  - `aiFallbackReason`: `string | null`
  - `summary`: `{ total, needsDecision, createNew, enrichExisting, noChange }`
  - `items`: `IngestCandidateItem[]`, each containing:
    - `clientKey` (stable row ID for UI editing and commit mapping)
    - `bucket`: `'NEEDS_DECISION' | 'CREATE_NEW' | 'ENRICH_EXISTING' | 'NO_CHANGE'`
    - `defaultAction`: `'CREATE' | 'UPDATE' | 'SKIP'`
    - `reasons`: `string[]` (human-readable explanations such as `"Missing email"`, `"Possible typo: @gamil.com → @gmail.com"`, `"Matched existing member by Arabic/English name"`, `"Duplicate email within batch"`)
    - `proposed`: `{ id, fullName, email, orgUnitId, membershipStatus, scoringEligible, searchAliases }`
    - `matchedMember`: redacted snapshot of primary existing match (or `null`)
    - `candidateMatches`: up to 3 redacted existing matches for ambiguous disambiguation
    - `fieldDiffs`: `{ field, before, after }[]`
    - `suggestedNewAliases`: `string[]` (new aliases not already on the matched member)
    - `emailSuggestion`: `string | null`
    - `missingFields`: `('email' | 'orgUnitId' | 'fullName')[]`
    - `rawSnippet`: short excerpt from the source row/chat line for traceability

### 5.2 Triage Bucket Classification Rules
1. **`NEEDS_DECISION`**: Any missing required field (`fullName`, `email`, or valid `orgUnitId`), invalid email format, ambiguous match from `MemberResolutionPipeline`, conflicting ID vs email match pointing to two different members, or intra-batch duplicate.
2. **`CREATE_NEW`**: Complete, valid candidate with zero match in directory and zero intra-batch duplicate. Pre-populated with next sequential `NVMSA-2627-NNN` ID and enriched Arabic/English `searchAliases`.
3. **`ENRICH_EXISTING`**: Unambiguous match (`EXACT_ID`, `EXACT_EMAIL`, or high-confidence `MemberResolutionPipeline` match) with ≥ 1 field diff or ≥ 1 new bilingual alias to add.
4. **`NO_CHANGE`**: Unambiguous match with zero field diffs and zero new aliases.

### 5.3 Commit Contract (`POST /api/v1/scoring/admin/registry/ingest/commit`)
- Accepts `IngestCommitInput`: `{ source, decisions: IngestCommitDecision[], reason? }` (1–200 decisions; each has `clientKey`, `action: 'CREATE' | 'UPDATE' | 'SKIP'`, `targetMemberId?`, `id?`, `fullName`, `email`, `orgUnitId`, `membershipStatus`, `scoringEligible?`, `searchAliases`).
- Honors `Idempotency-Key` header via existing `IIdempotencyStore` / `IdempotencyService`.
- Server re-validates every `CREATE` / `UPDATE` row:
  - Normalizes `email`, validates format, resolves canonical `orgUnitId`, verifies org unit is active.
  - Rejects duplicate emails across approved rows or conflicting with another existing member ID.
  - For `CREATE`: verifies `id` doesn't collide; if a supplied sequential ID was just taken concurrently, auto-advances to the next free `NVMSA-2627-NNN`.
  - For `UPDATE`: loads existing row, union-merges `searchAliases` (existing first, capped at 12), preserves `createdAt`, updates `updatedAt`.
- Writes all creates + updates + single `scoring_audit_log` entry (`action: 'AI_INGEST_MEMBERS'`, recording `source`, `createdIds`, `updatedIds`, `skippedCount`, `reason`) atomically via `registryRepo.upsertMembersAtomic`.
- Returns `IngestCommitResult` (`created`, `updated`, `skipped`, `createdIds`, `updatedIds`, `errors`, `replayed?`).

### 5.4 Audit Missing Aliases (`POST /api/v1/scoring/admin/registry/ingest/audit-aliases`)
- Scans existing `scoring_members` whose `search_aliases_json` is empty, lacks an Arabic script alias when `full_name` is Latin, or lacks a Latin script alias when `full_name` is Arabic (up to 100 members per pass).
- Runs `HybridAiMemberAliasGenerator` and returns an `IngestAnalyzeResponse` containing `ENRICH_EXISTING` and `NO_CHANGE` items so the admin can review and commit via the exact same Workbench triage flow.

### 5.5 Nour Conversational Tool (`prepare_member_ingestion`)
- Registered in `assistant.policy.ts` and gated by `canManageScoringRegistry`.
- Input schema: `{ rawText, mode?: 'auto' | 'single' | 'bulk', defaultOrgUnitId?, reason }`.
- Calls `MemberIngestionService.analyze()`.
- **Routing rule:**
  - If `summary.total <= 5 && summary.needsDecision === 0 && (summary.createNew + summary.enrichExisting) > 0`:
    - Persists an `assistant_proposals` row with `operation: 'INGEST_MEMBERS'`, `targetMemberId: null`, `normalizedInputJson` containing the exact commit decisions, `stateFingerprint` hashing matched members' `updatedAt` + candidate emails, and `previewJson.ingestionPreview`.
    - Returns `uiArtifacts: [{ type: 'proposal', proposal }]` so `ProposalReviewCard` renders 1-click **Confirm & Save** / **Cancel**.
    - Confirming calls `ProposalExecutionService` → `MemberIngestionService.commit()` (with atomic proposal claim + fingerprint freshness check).
  - Otherwise (`summary.total > 5` OR `summary.needsDecision > 0` OR `summary.createNew + summary.enrichExisting === 0`):
    - Does **not** persist an unconfirmable proposal.
    - Returns structured `modelPayload` describing exact ambiguities, missing fields, and proposed matches so Nour asks the user clearly in chat.
    - Emits a handoff UI artifact (`type: 'ingestion_handoff'`) with the `IngestAnalyzeResponse` summary + payload so the client shows **"Open in Smart Ingest"** (`sessionStorage` preload → `/nvmsaOs/scoring?tab=registry`).

### 5.6 Smart Ingest Workbench UI
- Lazy-loaded inside `ScoringRegistryView.tsx` under `src/client/modules/scoring/components/ingestion/`:
  - `SmartIngestWorkbench.tsx` — orchestrates Analyze / Triage / Commit lifecycle and `sessionStorage` draft persistence + handoff consumption.
  - `IngestInputPanel.tsx` — 3 mode tabs (**Paste Anything**, **Upload File**, **Quick Add Single**) + optional default committee picker.
  - `IngestTriageQueue.tsx` — filter pills (`Needs Decision`, `New`, `Enrich`, `No Change`) with sticky commit bar showing exact counts (`Create X · Update Y · Skip Z`) and blocker warning if `Needs Decision` items remain unaddressed.
  - `IngestCandidateCard.tsx` — compact card per row with inline email/committee/status editors, typo 1-click fix pill, side-by-side field diffs, ambiguous match radio picker, and `AliasChipEditor`.
  - `AliasChipEditor.tsx` — add/remove Arabic & English search alias chips (capped at 12).
- `ScoringRegistryView.tsx` keeps the live **Registered Members** list + **Reconcile Summaries** button and gains an **"Audit Missing Aliases"** button feeding the Workbench.

---

## 6. Security, Performance & Failure Modes

- **Prompt Injection Defense:** Raw unstructured text passed to Gemini is wrapped in `wrapUntrustedData()`; LLM outputs are strictly parsed with Zod schemas and always re-validated by server domain rules before commit.
- **Zero Email PII to LLM:** `MemberResolutionPipeline` Layer 3 fallback and `HybridAiMemberAliasGenerator` receive only redacted name/ID/orgUnitId metadata — never member email addresses.
- **OOXML Zip Safety:** `XlsxOoxmlExtractor` enforces strict uncompressed size caps (5 MB per entry, 10 MB total) to defend against zip-bomb uploads, and supports both `stored` (method 0) and `deflate` (method 8 via `DecompressionStream('deflate-raw')`) entries plus `sharedStrings`, `inlineStr`, and numeric/formula result values.
- **Graceful AI Degradation:** When `GEMINI_API_KEY` is absent, rate-limited, or times out:
  - `.xlsx`/`.csv`/`.tsv` extraction still succeeds deterministically.
  - Alias enrichment falls back to `DeterministicMemberAliasGenerator` and sets `aiFallbackReason` for a non-blocking UI notice.
  - Unstructured text returns a clear actionable error when no AI key is configured instead of crashing.
- **Bundle Budget:** Zero new npm dependencies; all Workbench components are lazy-loaded so every chunk remains < 40 kB gzip.

---

## 7. Verification Strategy

- **Unit tests (Vitest):**
  - `src/shared/domain/scoring/member-value-objects.test.ts` — sequential `NVMSA-2627-NNN` allocation, email typo detection, alias union-merge & 12-cap.
  - `src/server/modules/scoring/ingestion/extractors/xlsx-ooxml.extractor.test.ts` — real `.xlsx` zip buffers (`stored` & `deflate`, `sharedStrings`, `inlineStr`, multi-sheet `"Members Directory"` lookup, zip-bomb cap).
  - `src/server/modules/scoring/ingestion/reconciliation/reconciliation.chain.test.ts` — exact ID, exact email, ID-vs-email conflict, bilingual Arabic ↔ English match, conflicting surname guard, intra-batch duplicates.
  - `src/server/modules/scoring/ingestion/member-ingestion.service.test.ts` — full `analyze()`, `commit()`, `auditMissingAliases()`, idempotency replay, concurrent ID collision advance, missing email block, alias union-merge, `super_admin` reason enforcement, audit log assertion.
  - `src/server/modules/assistant/assistant-ingestion.test.ts` — `prepare_member_ingestion` RBAC (`canManageScoringRegistry`), clean 1-click `INGEST_MEMBERS` proposal confirm, stale fingerprint rejection, and bulk/ambiguous handoff artifact.
- **Quality gates:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build && pnpm check:budgets`.
