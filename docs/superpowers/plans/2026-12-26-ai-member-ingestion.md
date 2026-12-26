# AI Member Ingestion Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an AI-powered member ingestion engine combining a Smart Ingest Workbench in the Registry tab (stateless Analyze → Triage → Atomic Commit) with a Nour conversational ingestion tool (`prepare_member_ingestion`) that confirms clean small batches in-chat and hands off bulk or ambiguous batches to the Workbench.

**Architecture:** Unidirectional layering (`src/shared` ← `src/server/modules/scoring/ingestion` ← `scoring.routes.ts` & `src/server/modules/assistant`). Clean `.xlsx`/`.csv`/`.tsv` inputs use deterministic Strategy extractors (zero LLM tokens, zero-dep OOXML reader via `DecompressionStream('deflate-raw')`), unstructured WhatsApp/chat text uses a Zod-validated Gemini extractor, reconciliation uses a Chain of Responsibility wrapping the existing 3-layer `MemberResolutionPipeline`, and alias enrichment decorates `IMemberAliasGenerator`. Both REST routes and Nour share the `MemberIngestionService` facade, writing atomically through `registryRepo.upsertMembersAtomic` with zero D1 schema migrations.

**Tech Stack:** TypeScript 5.7, Zod 3.24, Hono 4.7, Drizzle ORM 0.45, Cloudflare Workers + D1, `@ai-sdk/google` + `ai` (`generateObject`), React 19, TanStack Query 5, Tailwind CSS 4, Motion 14, Vitest 3.

**Spec:** [docs/superpowers/specs/2026-12-26-ai-member-ingestion-design.md](../specs/2026-12-26-ai-member-ingestion-design.md)

## Global Constraints

- Zero D1 schema migrations: `scoring_members` keeps `NOT NULL` on `id`, `full_name`, `normalized_name`, `email` (`UNIQUE`), `org_unit_id`, `membership_status`; `assistant_proposals.operation` accepts `'INGEST_MEMBERS'` as `TEXT` and `target_member_id` is nullable.
- Zero new npm dependencies.
- Bundle budget (`scripts/check-bundle-budget.mjs`): entry ≤ 108 kB warn / 115 kB fail gzip; async chunks ≤ 32 kB warn / 40 kB fail gzip; CSS ≤ 12 kB gzip.
- Runtime compatibility: Cloudflare Workers (`compatibility_date: 2025-02-14`, `nodejs_compat`); use built-in `DecompressionStream('deflate-raw')` for `.xlsx` deflate entries.
- Authorization: Workbench endpoints and Nour's `prepare_member_ingestion` tool require `canManageScoringRegistry`. `super_admin` retains mandatory `reason` (≥ 3 chars) on commits.
- Prompt injection & PII: wrap raw unstructured text in `wrapUntrustedData()` before LLM calls; never send existing members' email addresses to any LLM.
- Design hygiene (`@[.agents/skills/refactor]`): small single-responsibility functions (< 50 lines), guard clauses, named constants, strict TypeScript + Zod types (no `any`), unidirectional dependencies.

## Review Focus

1. **Corrupt or zip-bomb `.xlsx` upload** — malformed ZIP header, missing `"Members Directory"` sheet (should fall back to first sheet), or entry/total uncompressed size exceeding 5 MB / 10 MB must fail cleanly with a validation error instead of exhausting Worker memory. *(Pinned in Task 2)*
2. **ID-vs-Email cross-match conflict** — an incoming row whose `id` matches Member A while its `email` matches Member B must land in `NEEDS_DECISION` with both matches attached, never silently overwriting either record. *(Pinned in Task 3)*
3. **Concurrent `NVMSA-2627-NNN` allocation race** — two admins analyzing at the same time receive the same suggested ID; when the second commits, `commit()` must detect the collision against live D1 and auto-advance to the next free sequential ID while still succeeding atomically. *(Pinned in Task 4)*
4. **Unicode / Arabic duplicate emails & alias cap overflow** — existing member with 10 aliases receiving 5 new AI aliases (including Arabic diacritic duplicates of existing ones) must union-merge with existing aliases first, deduplicate diacritics/case, and cap strictly at 12. *(Pinned in Task 1 & Task 4)*
5. **Stale or unauthorized Nour `INGEST_MEMBERS` confirmation** — confirming a proposal after an existing matched member was updated (changing `updatedAt`), or confirming by a non-registry-manager or different actor, must be rejected with `ConflictError` / `ForbiddenError`. *(Pinned in Task 5)*

---

## File Structure

### Shared (`src/shared/`)
- Create: `src/shared/domain/scoring/member-value-objects.ts` — `validateAndSuggestEmail`, `parseMemberIdSequence`, `allocateNextMemberIds`, `mergeSearchAliases`, `hasBilingualAliasCoverage`.
- Create: `src/shared/domain/scoring/member-value-objects.test.ts`
- Modify: `src/shared/domain/scoring/index.ts` — re-export `member-value-objects`.
- Create: `src/shared/schemas/ingestion.schema.ts` — all Zod schemas for analyze, commit, audit-aliases, and handoff payloads.
- Modify: `src/shared/schemas/index.ts` — re-export `ingestion.schema`.
- Modify: `src/shared/schemas/assistant.schema.ts` — add `'INGEST_MEMBERS'` to `AssistantProposalOperationSchema`, `PrepareMemberIngestionToolInputSchema`, `ingestionPreview` on `ProposalPreviewSchema`, and `'ingestion_handoff'` artifact on `AssistantUiArtifactSchema`.
- Modify: `src/shared/types/index.ts` — export inferred TypeScript types from `ingestion.schema.ts` and updated `assistant.schema.ts`.

### Server (`src/server/modules/scoring/ingestion/` + `assistant/`)
- Create: `src/server/modules/scoring/ingestion/extractors/input-extractor.port.ts`
- Create: `src/server/modules/scoring/ingestion/extractors/xlsx-ooxml.extractor.ts`
- Create: `src/server/modules/scoring/ingestion/extractors/xlsx-ooxml.extractor.test.ts`
- Create: `src/server/modules/scoring/ingestion/extractors/delimited-sheet.extractor.ts`
- Create: `src/server/modules/scoring/ingestion/extractors/ai-unstructured.extractor.ts`
- Create: `src/server/modules/scoring/ingestion/extractors/extractor.dispatcher.ts`
- Create: `src/server/modules/scoring/ingestion/reconciliation/reconciliation.port.ts`
- Create: `src/server/modules/scoring/ingestion/reconciliation/exact-id.rule.ts`
- Create: `src/server/modules/scoring/ingestion/reconciliation/exact-email.rule.ts`
- Create: `src/server/modules/scoring/ingestion/reconciliation/bilingual-directory.rule.ts`
- Create: `src/server/modules/scoring/ingestion/reconciliation/intra-batch-duplicate.rule.ts`
- Create: `src/server/modules/scoring/ingestion/reconciliation/reconciliation.chain.ts`
- Create: `src/server/modules/scoring/ingestion/reconciliation/reconciliation.chain.test.ts`
- Create: `src/server/modules/scoring/ingestion/enrichment/hybrid-ai-alias.generator.ts`
- Create: `src/server/modules/scoring/ingestion/member-ingestion.service.ts`
- Create: `src/server/modules/scoring/ingestion/member-ingestion.service.test.ts`
- Create: `src/server/modules/scoring/ingestion/index.ts`
- Modify: `src/server/modules/scoring/index.ts` — export `MemberIngestionService` and ingestion helpers.
- Modify: `src/server/modules/scoring/scoring.routes.ts` — add `POST /admin/registry/ingest/analyze`, `POST /admin/registry/ingest/commit`, `POST /admin/registry/ingest/audit-aliases`.
- Modify: `src/server/modules/assistant/assistant.table.ts` — add `'INGEST_MEMBERS'` to `AssistantProposalOperation`.
- Modify: `src/server/modules/assistant/assistant.policy.ts` — add `'prepare_member_ingestion'` gated by `canManageScoringRegistry`, update `canConfirmProposal` for `'INGEST_MEMBERS'`.
- Create: `src/server/modules/assistant/tools/prepare-member-ingestion.tool.ts`
- Modify: `src/server/modules/assistant/services/proposal-preparation.service.ts` — add `prepareMemberIngestion()`.
- Modify: `src/server/modules/assistant/services/proposal-execution.service.ts` — handle `'INGEST_MEMBERS'` fingerprint check and execution via `MemberIngestionService.commit()`.
- Modify: `src/server/modules/assistant/assistant.routes.ts` — wire `MemberIngestionService` into `createAssistantContainer()` and register `prepare_member_ingestion` tool.
- Create: `src/server/modules/assistant/assistant-ingestion.test.ts`

### Client (`src/client/modules/scoring/` + `assistant/`)
- Create: `src/client/modules/scoring/components/ingestion/handoff-storage.ts` — typed `sessionStorage` helper for Workbench drafts and Nour handoff payloads.
- Create: `src/client/modules/scoring/components/ingestion/AliasChipEditor.tsx`
- Create: `src/client/modules/scoring/components/ingestion/IngestCandidateCard.tsx`
- Create: `src/client/modules/scoring/components/ingestion/IngestInputPanel.tsx`
- Create: `src/client/modules/scoring/components/ingestion/IngestTriageQueue.tsx`
- Create: `src/client/modules/scoring/components/ingestion/SmartIngestWorkbench.tsx`
- Modify: `src/client/modules/scoring/api/scoring.queries.ts` — add `analyzeRegistryIngestion`, `commitRegistryIngestion`, `auditMissingRegistryAliases`.
- Modify: `src/client/modules/scoring/pages/ScoringRegistryView.tsx` — lazy-load `SmartIngestWorkbench` + add `"Audit Missing Aliases"` button.
- Modify: `src/client/modules/assistant/components/ProposalReviewCard.tsx` — render `ingestionPreview` summary.
- Modify: `src/client/modules/assistant/components/NourPanel.tsx` — render `'ingestion_handoff'` artifact with **"Review & Resolve in Smart Ingest"** button calling `handoffStorage.writeHandoff()` and navigating to `/nvmsaOs/scoring?tab=registry`.

---

### Task 1: Shared Domain Value Objects & Schemas

**Files:**
- Create: `src/shared/domain/scoring/member-value-objects.ts`
- Modify: `src/shared/domain/scoring/index.ts`
- Create: `src/shared/schemas/ingestion.schema.ts`
- Modify: `src/shared/schemas/index.ts`
- Modify: `src/shared/schemas/assistant.schema.ts`
- Modify: `src/shared/types/index.ts`
- Test: `src/shared/domain/scoring/member-value-objects.test.ts`

**Interfaces:**
- Consumes: `normalizeArabic`, `hasArabicScript` from `src/shared/domain/scoring/name-aliases.ts`; `MEMBERSHIP_STATUSES` from `src/shared/constants/scoring.ts`.
- Produces:
  - `validateAndSuggestEmail(raw: string): { normalized: string; valid: boolean; suggestion: string | null }`
  - `parseMemberIdSequence(id: string, prefix?: string): number | null`
  - `allocateNextMemberIds(existingIds: Iterable<string>, count: number, prefix?: string): string[]` (default prefix `'NVMSA-2627-'`, 3-digit zero-padded minimum, e.g. `NVMSA-2627-060`)
  - `mergeSearchAliases(existing: readonly string[], incoming: readonly string[], fullName?: string, max?: number): string[]` (default `max = 12`)
  - `hasBilingualAliasCoverage(fullName: string, aliases: readonly string[]): boolean`
  - Zod schemas & TS types: `IngestSourceType`, `IngestTriageBucket`, `IngestAction`, `IngestFieldDiff`, `IngestMemberSnapshot`, `IngestCandidateItem`, `IngestAnalyzeSummary`, `IngestAnalyzeResponse`, `IngestCommitDecision`, `IngestCommitInput`, `IngestCommitResult`, `IngestAnalyzeJsonInput`, `PrepareMemberIngestionToolInput`, `IngestionProposalPreview`.

- [ ] **Step 1: Write failing tests in `src/shared/domain/scoring/member-value-objects.test.ts`**

Test cases to assert:
- `validateAndSuggestEmail('  Sara@GAMIL.COM ')` → `{ normalized: 'sara@gamil.com', valid: true, suggestion: 'sara@gmail.com' }`
- `validateAndSuggestEmail('ali@hotmial.com')` → `suggestion: 'ali@hotmail.com'`; `'bad-email'` → `{ valid: false, suggestion: null }`
- `allocateNextMemberIds(['NVMSA-2627-001', 'NVMSA-2627-059', 'LEGACY-99'], 2)` → `['NVMSA-2627-060', 'NVMSA-2627-061']`
- `allocateNextMemberIds(['NVMSA-2627-999'], 1)` → `['NVMSA-2627-1000']`
- `mergeSearchAliases(['أحمد علي', 'Ahmed Ali'], ['احمد علي', 'Ahmed A.', ...12 more], 'أحمد علي', 12)` → preserves existing first, deduplicates Arabic diacritic/alef variants (`أحمد علي` vs `احمد علي`), omits exact duplicate of `fullName` only if not already in existing, caps length strictly at `12`
- `hasBilingualAliasCoverage('Sara Ahmed', [])` → `false`; `hasBilingualAliasCoverage('Sara Ahmed', ['سارة أحمد'])` → `true`; `hasBilingualAliasCoverage('دينا عبدالله خلف', ['Dina Abdallah'])` → `true`

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/shared/domain/scoring/member-value-objects.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `member-value-objects.ts`, `ingestion.schema.ts`, and update barrel/assistant/type exports**

- Keep `COMMON_EMAIL_DOMAIN_TYPOS` as a named `Readonly<Record<string, string>>` map (`gamil.com`, `gmial.com`, `gmal.com`, `gmail.co`, `hotmial.com`, `hotmal.com`, `outlok.com`, `yaho.com`, `yahoo.co`).
- In `src/shared/schemas/ingestion.schema.ts`, define `IngestCandidateItemSchema` (including `clientKey`, `bucket`, `defaultAction`, `reasons`, `proposed`, `matchedMember`, `candidateMatches`, `fieldDiffs`, `suggestedNewAliases`, `emailSuggestion`, `missingFields`, `rawSnippet`), `IngestAnalyzeResponseSchema`, `IngestCommitInputSchema`, `IngestCommitResultSchema`, `IngestAnalyzeJsonInputSchema` (`rawText` max 250_000, `mode: 'auto' | 'single' | 'bulk'`, optional `defaultOrgUnitId`).
- In `src/shared/schemas/assistant.schema.ts`:
  - Add `'INGEST_MEMBERS'` to `AssistantProposalOperationSchema`.
  - Add `PrepareMemberIngestionToolInputSchema` (`{ rawText, mode?, defaultOrgUnitId?, reason }`).
  - Add optional `ingestionPreview` field to `ProposalPreviewSchema`.
  - Add `z.object({ type: z.literal('ingestion_handoff'), handoff: IngestAnalyzeResponseSchema })` to `AssistantUiArtifactSchema`.
  - Add `'ingestion'` to `AssistantToolCategorySchema` if helpful (or reuse `'members'`).
- Re-export all new schemas and inferred types in `src/shared/schemas/index.ts`, `src/shared/domain/scoring/index.ts`, and `src/shared/types/index.ts`.

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm vitest run src/shared/domain/scoring/member-value-objects.test.ts && pnpm typecheck`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit**

```bash
git add src/shared
git commit -m "feat(shared): add member ingestion value objects and schemas"
```

---

### Task 2: Input Extractors (Strategy Pattern + Zero-Dep OOXML XLSX Reader)

**Files:**
- Create: `src/server/modules/scoring/ingestion/extractors/input-extractor.port.ts`
- Create: `src/server/modules/scoring/ingestion/extractors/xlsx-ooxml.extractor.ts`
- Create: `src/server/modules/scoring/ingestion/extractors/delimited-sheet.extractor.ts`
- Create: `src/server/modules/scoring/ingestion/extractors/ai-unstructured.extractor.ts`
- Create: `src/server/modules/scoring/ingestion/extractors/extractor.dispatcher.ts`
- Test: `src/server/modules/scoring/ingestion/extractors/xlsx-ooxml.extractor.test.ts`

**Interfaces:**
- Consumes: `parseRegistryImportText` (`@shared/domain/scoring`), `wrapUntrustedData` (`@shared/domain/assistant`), `resolveCanonicalOrgUnitId` & `MEMBERSHIP_STATUSES` (`@shared/constants`).
- Produces:
  - `ExtractedCandidate`: `{ id?: string; fullName?: string; email?: string; orgUnitId?: string; membershipStatus?: MembershipStatus; searchAliases?: string[]; rawSnippet: string }`
  - `ExtractionInput`: `{ kind: 'file'; filename: string; bytes: Uint8Array; defaultOrgUnitId?: string } | { kind: 'text'; rawText: string; mode: 'auto' | 'single' | 'bulk'; defaultOrgUnitId?: string }`
  - `ExtractionResult`: `{ source: IngestSourceType; candidates: ExtractedCandidate[]; aiUsed: boolean; aiFallbackReason: string | null }`
  - `IInputExtractorStrategy`: `{ canHandle(input: ExtractionInput): boolean; extract(input: ExtractionInput, signal?: AbortSignal): Promise<ExtractionResult> }`
  - `InputExtractorDispatcher`: `extract(input: ExtractionInput, signal?: AbortSignal): Promise<ExtractionResult>`

- [ ] **Step 1: Write failing tests in `xlsx-ooxml.extractor.test.ts`**

Build minimal real ZIP archives in the test (using `node:zlib.deflateRawSync` + stored entries) to assert:
- Parses `"Members Directory"` sheet even when another sheet appears first (resolving `sharedStrings.xml`, `inlineStr`, and numeric cells).
- Falls back to the first worksheet when no sheet is named `"Members Directory"`.
- Supports both stored (method 0) and deflate (method 8) ZIP entries.
- Rejects malformed non-ZIP buffers with `ValidationError`.
- Rejects ZIP entries claiming uncompressed size > 5 MB (`MAX_ZIP_ENTRY_BYTES`) with `ValidationError`.
- `InputExtractorDispatcher` routes CSV/TSV text containing header or ≥ 3 delimited columns to `DelimitedSheetExtractor` with `aiUsed: false`, and routes unstructured WhatsApp chat text to `AiUnstructuredTextExtractor`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/server/modules/scoring/ingestion/extractors/xlsx-ooxml.extractor.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement the extractor port, 3 strategies, and dispatcher**

- Constants: `MAX_XLSX_UPLOAD_BYTES = 2 * 1024 * 1024`, `MAX_ZIP_ENTRY_BYTES = 5 * 1024 * 1024`, `MAX_ZIP_TOTAL_BYTES = 10 * 1024 * 1024`, `MAX_EXTRACTED_CANDIDATES = 200`.
- `xlsx-ooxml.extractor.ts`: parse ZIP End-of-Central-Directory (`0x06054b50`) and Central Directory (`0x02014b50`), enforce size limits before decompressing, decompress method 8 via `new DecompressionStream('deflate-raw')`, parse XML via lightweight regex/DOM-free helper (handling XML entity unescaping for `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`, and numeric refs), locate `"Members Directory"` (case-insensitive) or first sheet, and map columns using the same header-aware logic as `parseRegistryImportText` (plus optional `alias` / `arabic name` column support).
- `delimited-sheet.extractor.ts`: handles CSV/TSV files and clean delimited pastes (0 LLM tokens); preserves rows even when `email` is missing (unlike the legacy parser that silently dropped them) so missing-email rows surface in `NEEDS_DECISION`.
- `ai-unstructured.extractor.ts`: accepts an optional `IUnstructuredTextLlmClient` port (defaulting to `@ai-sdk/google` `generateObject` with Zod schema, `temperature: 0`, `thinkingConfig: { thinkingBudget: 0 }`, 8 s timeout). Wraps `rawText` with `wrapUntrustedData()`. If no API key is configured, throws `ValidationError('AI extraction is not configured (missing GEMINI_API_KEY). Paste CSV/TSV or upload a spreadsheet instead.')`.
- `extractor.dispatcher.ts`: checks strategies in order (`XlsxOoxmlExtractor` → `DelimitedSheetExtractor` → `AiUnstructuredTextExtractor`).

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm vitest run src/server/modules/scoring/ingestion/extractors/xlsx-ooxml.extractor.test.ts && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/modules/scoring/ingestion/extractors
git commit -m "feat(scoring): add strategy-based member ingestion extractors and zero-dep xlsx reader"
```

---

### Task 3: Reconciliation Chain (Chain of Responsibility) & Hybrid AI Alias Enricher (Decorator)

**Files:**
- Create: `src/server/modules/scoring/ingestion/reconciliation/reconciliation.port.ts`
- Create: `src/server/modules/scoring/ingestion/reconciliation/exact-id.rule.ts`
- Create: `src/server/modules/scoring/ingestion/reconciliation/exact-email.rule.ts`
- Create: `src/server/modules/scoring/ingestion/reconciliation/bilingual-directory.rule.ts`
- Create: `src/server/modules/scoring/ingestion/reconciliation/intra-batch-duplicate.rule.ts`
- Create: `src/server/modules/scoring/ingestion/reconciliation/reconciliation.chain.ts`
- Create: `src/server/modules/scoring/ingestion/enrichment/hybrid-ai-alias.generator.ts`
- Test: `src/server/modules/scoring/ingestion/reconciliation/reconciliation.chain.test.ts`

**Interfaces:**
- Consumes: `MemberResolutionPipeline` (`src/server/modules/assistant/tools/member-resolution`), `IMemberAliasGenerator` & `DeterministicMemberAliasGenerator` (`src/server/modules/scoring/ports/member-alias-generator.port.ts`), `ScoringMemberRow` (`src/server/modules/scoring/scoring.table.ts`).
- Produces:
  - `ReconciliationContext`: `{ membersById: Map<string, ScoringMemberRow>; membersByEmail: Map<string, ScoringMemberRow>; allMembers: readonly ScoringMemberView[]; seenBatchEmails: Map<string, string>; seenBatchIds: Map<string, string>; seenBatchNames: Map<string, string> }`
  - `ReconciliationOutcome`: `{ kind: 'NEW' | 'MATCHED' | 'AMBIGUOUS' | 'CONFLICT' | 'BATCH_DUPLICATE'; matchedMember: ScoringMemberRow | null; candidateMatches: ScoringMemberRow[]; reasons: string[] }`
  - `ReconciliationChain`: `reconcileBatch(candidates: readonly ExtractedCandidate[], directory: readonly ScoringMemberRow[], signal?: AbortSignal): Promise<ReconciliationOutcome[]>`
  - `HybridAiMemberAliasGenerator implements IMemberAliasGenerator`: exposes `generateAliasesBatchWithMeta(items: readonly MemberAliasInput[], signal?: AbortSignal): Promise<{ aliasesById: Map<string, string[]>; aiUsed: boolean; fallbackReason: string | null }>`

- [ ] **Step 1: Write failing tests in `reconciliation.chain.test.ts`**

Assert:
- Exact ID match returns `MATCHED` with that member.
- Exact email match (case-insensitive) returns `MATCHED` with that member.
- Incoming row with `id` matching Member A and `email` matching Member B returns `CONFLICT` with both Member A and Member B in `candidateMatches`.
- Bilingual Arabic ↔ English query matching an existing member (no ID/email supplied) returns `MATCHED` (high confidence) or `AMBIGUOUS` when two candidates share a name/surname.
- Conflicting surname (`محمد أحمد` vs `محمد حسن`) does NOT auto-match as `MATCHED`.
- Two rows in the same batch sharing the same email (not in DB) mark the second row `BATCH_DUPLICATE`.
- `HybridAiMemberAliasGenerator` falls back cleanly to `DeterministicMemberAliasGenerator` with `aiUsed: false` and non-empty `fallbackReason` when the LLM client rejects or times out, and never sends email addresses in the LLM request.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/server/modules/scoring/ingestion/reconciliation/reconciliation.chain.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the 4 reconciliation rules, chain, and `HybridAiMemberAliasGenerator`**

- `ExactIdMatchRule` + `ExactEmailMatchRule` detect cross-match conflict explicitly (`id` hit ≠ `email` hit → `CONFLICT`).
- `BilingualDirectoryMatchRule` wraps `MemberResolutionPipeline.resolveBatch()` so Layer 1+2 deterministic matching runs first and Layer 3 AI fallback only fires for unresolved rows using redacted candidate views (no emails).
- `IntraBatchDuplicateRule` flags repeated emails, IDs, or normalized full names within the same batch.
- `HybridAiMemberAliasGenerator` sends batched chunks (max 40 names per call, `id` + `fullName` + `existingAliases` only — **no emails**), merges deterministic + AI aliases via `mergeSearchAliases`, enforces a 4 s `AbortController` timeout, and returns fallback metadata.

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm vitest run src/server/modules/scoring/ingestion/reconciliation/reconciliation.chain.test.ts && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/modules/scoring/ingestion/reconciliation src/server/modules/scoring/ingestion/enrichment
git commit -m "feat(scoring): add reconciliation chain and hybrid AI alias decorator"
```

---

### Task 4: `MemberIngestionService` Facade & REST Routes

**Files:**
- Create: `src/server/modules/scoring/ingestion/member-ingestion.service.ts`
- Create: `src/server/modules/scoring/ingestion/index.ts`
- Modify: `src/server/modules/scoring/index.ts`
- Modify: `src/server/modules/scoring/scoring.routes.ts`
- Test: `src/server/modules/scoring/ingestion/member-ingestion.service.test.ts`

**Interfaces:**
- Consumes: `InputExtractorDispatcher`, `ReconciliationChain`, `HybridAiMemberAliasGenerator`, `IScoringReadRepository`, `IMemberRegistryRepository`, `IIdempotencyStore` / `IdempotencyService`, `ScoringPolicy`, value objects from Task 1.
- Produces:
  - `MemberIngestionService`:
    - `analyze(input: ExtractionInput, actor: SeatSessionUser | null, signal?: AbortSignal): Promise<IngestAnalyzeResponse>`
    - `commit(input: IngestCommitInput, actor: SeatSessionUser | null, ctx: MutationContext): Promise<IngestCommitResult & { replayed?: boolean }>`
    - `auditMissingAliases(actor: SeatSessionUser | null, signal?: AbortSignal): Promise<IngestAnalyzeResponse>`
  - REST routes on `scoringRoutes` (all gated by `requireCapability('canManageScoringRegistry')`):
    - `POST /admin/registry/ingest/analyze` (accepts `multipart/form-data` with `file` ≤ 2 MB or JSON `IngestAnalyzeJsonInputSchema` ≤ 250 KB)
    - `POST /admin/registry/ingest/commit` (honors `Idempotency-Key` header)
    - `POST /admin/registry/ingest/audit-aliases`

- [ ] **Step 1: Write failing tests in `member-ingestion.service.test.ts`**

Using `InMemoryScoringRepository` + stubbed extractor/alias generator:
- `analyze()` classifies rows into all 4 buckets: missing email → `NEEDS_DECISION` (`missingFields: ['email']`); clean new row → `CREATE_NEW` with auto-assigned `NVMSA-2627-NNN`; matched row with new Arabic alias or committee diff → `ENRICH_EXISTING`; exact match with zero diffs → `NO_CHANGE`.
- `analyze()` rejects unauthenticated (`UnauthorizedError`) and non-manager actors (`ForbiddenError`).
- `commit()` skips `SKIP` rows, creates `CREATE` rows, union-merges `searchAliases` on `UPDATE` rows (existing first, capped at 12, diacritic-deduped), and writes a single `scoring_audit_log` entry with `action: 'AI_INGEST_MEMBERS'`.
- `commit()` auto-advances a colliding sequential `NVMSA-2627-NNN` ID when another member took that ID between `analyze()` and `commit()`.
- `commit()` rejects `CREATE` with missing/invalid email or inactive `orgUnitId`, and returns validation error when `super_admin` omits `reason` (< 3 chars).
- `commit()` replays safely on duplicate `Idempotency-Key` without double-writing.
- `auditMissingAliases()` returns `ENRICH_EXISTING` items for existing members missing opposite-script aliases.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/server/modules/scoring/ingestion/member-ingestion.service.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `MemberIngestionService`, barrel exports, and REST routes**

- Enforce strict `assertManager(actor)` (checks `canManageScoringRegistry`, plus `requiresSuperAdminReason` on `commit()`).
- In `commit()`, check idempotency via `IdempotencyService` before mutating, re-validate live D1 rows, union-merge aliases on `UPDATE`, write via `registryRepo.upsertMembersAtomic`, and record idempotency response.
- In `scoring.routes.ts`, add `createMemberIngestionService(env)` helper reusing `D1ScoringRepository`, `createAiMemberResolverFromEnv(env)`, and `HybridAiMemberAliasGenerator`. Handle `multipart/form-data` (validate extension `.xlsx`/`.csv`/`.tsv` and 2 MB cap) and JSON cleanly on `/admin/registry/ingest/analyze`.

- [ ] **Step 4: Run tests and typecheck**

Run: `pnpm vitest run src/server/modules/scoring/ingestion/member-ingestion.service.test.ts && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/modules/scoring
git commit -m "feat(scoring): add MemberIngestionService facade and registry ingest routes"
```

---

### Task 5: Nour Conversational Ingestion (`prepare_member_ingestion`)

**Files:**
- Modify: `src/server/modules/assistant/assistant.table.ts`
- Modify: `src/server/modules/assistant/assistant.policy.ts`
- Create: `src/server/modules/assistant/tools/prepare-member-ingestion.tool.ts`
- Modify: `src/server/modules/assistant/services/proposal-preparation.service.ts`
- Modify: `src/server/modules/assistant/services/proposal-execution.service.ts`
- Modify: `src/server/modules/assistant/assistant.routes.ts`
- Test: `src/server/modules/assistant/assistant-ingestion.test.ts`

**Interfaces:**
- Consumes: `MemberIngestionService`, `PrepareMemberIngestionToolInput`, `IngestAnalyzeResponse`, `IngestCommitDecision`.
- Produces:
  - `canPrepareMemberIngestion(user)` in `assistant.policy.ts` (`canManageScoringRegistry`)
  - `ProposalPreparationService.prepareMemberIngestion(input, actor)` returning `{ mode: 'proposal'; proposal: AssistantProposalView } | { mode: 'handoff'; analysis: IngestAnalyzeResponse }`
  - `createPrepareMemberIngestionTool(prepService)` emitting either `{ type: 'proposal', proposal }` or `{ type: 'ingestion_handoff', handoff: analysis }`
  - `ProposalExecutionService.confirmProposal()` handling `operation === 'INGEST_MEMBERS'` with fingerprint freshness verification against matched members' `updatedAt` + candidate emails, committing via `MemberIngestionService.commit()`.

- [ ] **Step 1: Write failing tests in `assistant-ingestion.test.ts`**

Assert:
- `canUseTool(memberUser, 'prepare_member_ingestion')` is `false`; `canUseTool(secGenUser, 'prepare_member_ingestion')` is `true`.
- Clean batch of 2 candidates with `needsDecision === 0` produces `mode: 'proposal'`, persists `assistant_proposals` with `operation: 'INGEST_MEMBERS'`, and confirming executes `MemberIngestionService.commit()` creating/updating both members.
- Updating one matched member's `updatedAt` before confirming causes `confirmProposal()` to reject with `ConflictError` (`STALE_PROPOSAL`).
- Confirming another actor's `INGEST_MEMBERS` proposal rejects with `ForbiddenError`.
- Batch with `needsDecision > 0` OR `total > 5` returns `mode: 'handoff'` (no proposal persisted) with structured `modelPayload` summarizing ambiguities/missing fields and `uiArtifacts: [{ type: 'ingestion_handoff', handoff }]`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/server/modules/assistant/assistant-ingestion.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement policy, tool, preparation & execution branches, and route wiring**

- Routing threshold constant: `NOUR_INLINE_INGEST_MAX_ITEMS = 5`.
- Keep `proposal-preparation.service.ts` and `proposal-execution.service.ts` clean by extracting small helper methods (`buildIngestionFingerprint`, `executeMemberIngestionProposal`) rather than bloating `confirmProposal`.
- Note: `ProposalPreparationService` and `ProposalExecutionService` accept `ingestionService?: MemberIngestionService` as an optional trailing constructor dependency so existing callers and tests remain unbroken.
- In `assistant.routes.ts`, instantiate `MemberIngestionService` inside `createAssistantContainer(c.env)` and include `createPrepareMemberIngestionTool(prepService)` in `tools`.

- [ ] **Step 4: Run assistant tests and typecheck**

Run: `pnpm vitest run src/server/modules/assistant/ && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/modules/assistant
git commit -m "feat(assistant): add prepare_member_ingestion tool with smart workbench handoff"
```

---

### Task 6: Client API & Smart Ingest Workbench UI

**Files:**
- Modify: `src/client/modules/scoring/api/scoring.queries.ts`
- Create: `src/client/modules/scoring/components/ingestion/handoff-storage.ts`
- Create: `src/client/modules/scoring/components/ingestion/AliasChipEditor.tsx`
- Create: `src/client/modules/scoring/components/ingestion/IngestCandidateCard.tsx`
- Create: `src/client/modules/scoring/components/ingestion/IngestInputPanel.tsx`
- Create: `src/client/modules/scoring/components/ingestion/IngestTriageQueue.tsx`
- Create: `src/client/modules/scoring/components/ingestion/SmartIngestWorkbench.tsx`
- Modify: `src/client/modules/scoring/pages/ScoringRegistryView.tsx`

**Interfaces:**
- Consumes: `IngestAnalyzeResponse`, `IngestCommitInput`, `IngestCommitResult`, `IngestCandidateItem`, `ORG_UNITS` / `MEMBERSHIP_STATUSES`.
- Produces:
  - `analyzeRegistryIngestionText(input: IngestAnalyzeJsonInput): Promise<IngestAnalyzeResponse>`
  - `analyzeRegistryIngestionFile(file: File, defaultOrgUnitId?: string): Promise<IngestAnalyzeResponse>`
  - `commitRegistryIngestion(input: IngestCommitInput): Promise<IngestCommitResult>`
  - `auditMissingRegistryAliases(): Promise<IngestAnalyzeResponse>`
  - `ingestionDraftStorage` (`saveDraft`, `loadDraft`, `clearDraft`, `saveHandoff`, `consumeHandoff`) using `sessionStorage` with safe `try/catch` guards.
  - Lazy-loaded `SmartIngestWorkbench` inside `ScoringRegistryView.tsx`.

- [ ] **Step 1: Add API helpers in `scoring.queries.ts` and `handoff-storage.ts`**

Use `fetch` with `credentials: 'include'` and `parseApiError` for `multipart/form-data` file upload (do not set manual `Content-Type` header on `FormData`), and include `createIdempotencyKey()` header on `commitRegistryIngestion`.

- [ ] **Step 2: Build focused, accessible Workbench components**

- `AliasChipEditor.tsx`: displays Arabic/English chips with `dir="auto"`, inline add input, remove button, max 12 indicator.
- `IngestCandidateCard.tsx`: action selector (`CREATE` / `UPDATE` / `SKIP`), inline email/committee/status/name editors, 1-click email typo fix pill (`Use sara@gmail.com`), side-by-side field diff list, ambiguous match radio picker (shows matched member ID, name, committee, status), and `AliasChipEditor`.
- `IngestInputPanel.tsx`: 3 mode tabs (**Paste Anything**, **Upload File**, **Quick Add Single**) + optional default committee selector + clear drag-and-drop file zone (`.xlsx`, `.csv`, `.tsv` up to 2 MB).
- `IngestTriageQueue.tsx`: bucket filter pills (`Needs Decision`, `New`, `Enrich`, `No Change`), AI fallback info banner when `aiFallbackReason` is present, sticky commit footer showing exact counts (`Create X · Update Y · Skip Z`), disabled/blocked tooltip if any approved row is missing required email/org unit, and `super_admin` reason input when `user.tier === 'super_admin'`.
- `SmartIngestWorkbench.tsx`: owns draft state synced to `ingestionDraftStorage`, consumes any Nour handoff payload automatically on mount, invalidates `scoringKeys.registry(userId)` on commit success, and exposes a callback so `ScoringRegistryView`'s **"Audit Missing Aliases"** button loads results straight into the triage queue.

- [ ] **Step 3: Wire lazy-loaded `SmartIngestWorkbench` into `ScoringRegistryView.tsx`**

Replace the legacy raw CSV textarea with `React.lazy(() => import('../components/ingestion/SmartIngestWorkbench'))` wrapped in `<Suspense>`, preserving the **Registered Members** list and **Reconcile Summaries** button and adding **"Audit Missing Aliases"**.

- [ ] **Step 4: Verify typecheck, lint, and client build + bundle budget**

Run: `pnpm typecheck && pnpm lint && pnpm build && pnpm check:budgets`
Expected: PASS; every async chunk stays < 40 kB gzip.

- [ ] **Step 5: Commit**

```bash
git add src/client/modules/scoring
git commit -m "feat(client): add Smart Ingest Workbench in scoring registry"
```

---

### Task 7: Nour Client Integration & Full Verification

**Files:**
- Modify: `src/client/modules/assistant/components/ProposalReviewCard.tsx`
- Modify: `src/client/modules/assistant/components/NourPanel.tsx`

**Interfaces:**
- Consumes: `AssistantProposalView` (with optional `preview.ingestionPreview`), `AssistantUiArtifact` (`type: 'ingestion_handoff'`), `ingestionDraftStorage.saveHandoff`.
- Produces:
  - `ProposalReviewCard` renders concise create/update counts, member rows, and added Arabic/English alias chips when `preview.operation === 'INGEST_MEMBERS'`.
  - `NourPanel` renders `'ingestion_handoff'` artifacts as a compact card with summary counts (`Needs Decision`, `New`, `Enrich`) and a **"Review & Resolve in Smart Ingest"** button that saves the handoff via `ingestionDraftStorage.saveHandoff()`, closes the drawer, and navigates to `/nvmsaOs/scoring?tab=registry`.

- [ ] **Step 1: Extend `ProposalReviewCard.tsx` for `INGEST_MEMBERS`**

When `preview.ingestionPreview` is present, render each planned `CREATE` / `UPDATE` item with its ID (or `"New"`), name (`dir="auto"`), committee badge, email, and new alias chips alongside the existing **Confirm** / **Cancel** buttons.

- [ ] **Step 2: Render `ingestion_handoff` artifacts in `NourPanel.tsx`**

Add a compact handoff card below proposal cards inside the assistant message renderer. Clicking **"Review & Resolve in Smart Ingest"** calls `ingestionDraftStorage.saveHandoff(artifact.handoff)`, closes Nour, and navigates via `useNavigate()` to `/nvmsaOs/scoring?tab=registry`.

- [ ] **Step 3: Run full verification suite**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm build && pnpm check:budgets`
Expected: All checks PASS, zero errors, bundle budgets respected.

- [ ] **Step 4: Commit**

```bash
git add src/client/modules/assistant docs/superpowers/specs/2026-12-26-ai-member-ingestion-design.md docs/superpowers/plans/2026-12-26-ai-member-ingestion.md
git commit -m "feat(client): render member ingestion proposals and handoff in Nour"
```
