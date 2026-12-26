# NVMSA-RFC-003-ARCH: Nour AI Assistant — Technical Architecture Specification & Implementation Plan

| Field | Details |
| :--- | :--- |
| **Document ID** | `NVMSA-RFC-003-ARCH` (extends [NVMSA_RFC_003_NOUR_AI_SCORING_ASSISTANT.md](./NVMSA_RFC_003_NOUR_AI_SCORING_ASSISTANT.md)) |
| **Status** | `APPROVED FOR IMPLEMENTATION (PHASES 1–3)` |
| **Author** | Principal Full-Stack Software Engineer |
| **Target Platform** | NVMSA OS Modular Monolith (**Cloudflare Workers · Hono RPC · Cloudflare D1 (SQLite) · Drizzle ORM · Better Auth · React 19 + Vite · Tailwind CSS v4 · TanStack Query**) |
| **Model Provider** | Google Gemini via `ai` (Vercel AI SDK) + `@ai-sdk/google` + Cloudflare AI Gateway (prompt/payload logging OFF) |

---

## 1. Principal Review & Stack Verdict Matrix

The proposed architecture keeps domain tools thin around existing scoring services, adopts `ai` + `@ai-sdk/google` for bounded tool loops, enforces server-side D1 proposals + dedicated CSRF-protected `POST /confirm` (never client-driven chat approval mutations), routes Gemini through Cloudflare AI Gateway, and skips LangChain/Mastra/CopilotKit/Vector DBs.

Five codebase-grounded adjustments applied in this spec:

| Layer | Proposed Package(s) | Verdict | Rationale (NVMSA OS Ground Truth) |
| :--- | :--- | :--- | :--- |
| **Agent Orchestrator & Gemini Adapter** | `ai` + `@ai-sdk/google` | **ACCEPT (Behind Port)** | Native Cloudflare Workers `ReadableStream` support, bounded `stopWhen: stepCountIs(N)` loops, Zod tool validation, provider-swappable behind `ILlmRunner`. |
| **Chat UI & Proposal Cards** | `@assistant-ui/react` + `@assistant-ui/react-ai-sdk` | **REJECT — REPLACE** | `scripts/check-bundle-budget.mjs` caps async chunks at **40 kB gzip** (warn `32 kB`) and CSS at **12.00 kB gzip** (currently **`11.99 kB`**). `@assistant-ui/react` would blow both caps. Build a bespoke **`< 18 kB` gzip** Nour drawer reusing `BottomSheet`, `Button`, `Badge`, and existing CSS tokens + a lightweight `useNourChat` SSE hook. |
| **Stateless MCP Server + OAuth** | `agents` + `@modelcontextprotocol/server` + `@cloudflare/workers-oauth-provider` | **DEFER TO PHASE 4** | Stateless `createMcpHandler` is the right API (avoiding deprecated `McpAgent`), but the Worker bundle is already `2.14 MB` uncompressed. Install and mount `/mcp` only when an external client needs it. |
| **Edge Guardrails & Telemetry** | Cloudflare AI Gateway + Workers Rate Limiting | **ACCEPT (Privacy-Locked)** | **Mandatory:** disable payload/prompt logging in AI Gateway to enforce RFC 003 §7. |
| **Schema Single Source of Truth** | `zod` (`3.25.x` installed) | **ACCEPT** | Define tool schemas once in `src/shared/schemas/assistant.schema.ts` and share across Hono routes, AI SDK tools, and future Phase 4 MCP handlers. |

### Key Security & Reliability Upgrades
1. **Dual-Channel Privacy Redaction:** Every tool returns `{ modelPayload, uiArtifacts }`. `modelPayload` strips student emails, phones, and raw Pillar 4/5 discipline prose and is capped at `<= 4 KB`; rich authorized cards go solely to the React UI via `uiArtifacts`.
2. **State Fingerprint Validation:** Proposals snapshot a SHA-256 `state_fingerprint` (target entity version + rule snapshot + current member totals). Confirm rejects with `409 STALE_PROPOSAL` if anything drifted since preview.
3. **Atomic Reversal + Replacement:** Add `replaceLedgerEntryAtomic()` executing `REVERSAL` + replacement `DIRECT` entry + net summary delta + `score_change_events` inside one `d1.batch()`.
4. **Strict CSRF on Confirmation:** `requireSameOrigin()` fails closed (`403`) if neither a same-origin `Origin` header nor `Sec-Fetch-Site: same-origin` is present on cookie-authenticated mutations.
5. **CSS Budget Discipline:** Reuse existing NVMSA OS utility tokens and inline styles so `index-*.css` stays `<= 12.00 kB` gzipped.

---

## 2. Hexagonal Architecture & Topology

```mermaid
flowchart LR
  subgraph Client["src/client/modules/assistant/ (Lazy < 18 kB gzip)"]
    Fab["NourFab (Gold Spark)"] --> Panel["NourPanel (Side Panel / BottomSheet)"]
    Panel --> Stream["useNourChat (ReadableStream SSE + Abort)"]
    Panel --> Cards["ProposalReviewCard · Citations · Status"]
    Cards -- "POST /proposals/:id/confirm\n+ Idempotency-Key + Origin" --> ConfirmEP
  end

  subgraph Shared["src/shared/ (Pure TS — Zero Runtime Deps)"]
    Schemas["assistant.schema.ts · scoring.schema.ts"]
    Redactor["data-redaction.ts · proposal-fingerprint.ts"]
  end

  subgraph Server["src/server/modules/assistant/"]
    ChatEP["POST /api/v1/assistant/chat"] --> Orch["NourOrchestratorService"]
    ConfirmEP["POST /api/v1/assistant/proposals/:id/confirm"] --> PropSvc["ProposalExecutionService"]
    Orch --> Port["ILlmRunner (VercelAiGeminiAdapter)"]
    Orch --> Reg["ToolRegistry (Decorator Guardrail Pipeline)"]
    Reg --> Scoring["Scoring Services + ScoringAuditService"]
    PropSvc --> Scoring
    PropSvc --> PropRepo["D1ProposalRepository (Single-Claim d1.batch)"]
  end

  subgraph Phase4["Phase 4 Optional"]
    MCP["/mcp (createMcpHandler + OAuthResourceServer)"] --> Reg
  end
```

---

## 3. SOLID Principles & Design Patterns Matrix

| Principle / Pattern | Concrete Design | Benefit |
| :--- | :--- | :--- |
| **SRP** | Focused services (`ScoringAuditService`, `NourOrchestratorService`, `ProposalPreparationService`, `ProposalExecutionService`), each `< 220` lines. | Independent tests; zero God-service growth. |
| **OCP — Strategy & Registry** | `ToolRegistry` registers declarative `AssistantToolDefinition` entries; `ProposalExecutionService` dispatches via a strategy map keyed by `operation`. | Add Calendar/Governance tools or operations without modifying orchestrator logic. |
| **LSP — Contract Ports** | `IAssistantProposalRepository` and `IScoringAuditRepository` have `D1` and `InMemory` implementations with identical single-claim, expiry, and privacy semantics. | Fast deterministic Vitest unit tests. |
| **ISP — Segregated Surfaces** | Actor capability filter strips unauthorized tool schemas before calling Gemini *and* re-checks policy inside handlers. `modelPayload` and `uiArtifacts` are distinct types. | Private Pillar 4/5 notes cannot enter model context by construction. |
| **DIP — Hexagonal Adapter** | `NourOrchestratorService` depends only on `ILlmRunner`. Production injects `VercelAiGeminiRunner`; tests inject `ScriptedLlmRunner`. | Swap models/providers or simulate outages with zero domain changes. |
| **Decorator — Guardrail Pipeline** | `AuthzGuard -> ZodGuard -> PerTurnDedupe -> OutputSizeCap(4096) -> DualChannelSplit`. | Uniform security and error codes across in-process chat and future MCP. |
| **State Machine + Memento** | `PENDING -> CONFIRMED \| CANCELLED \| EXPIRED \| SUPERSEDED` with immutable `rule_snapshot_json`, `preview_json`, and `state_fingerprint`. | At-most-once atomic execution under concurrent double-clicks. |

---

## 4. D1 Schema (`drizzle/0005_scoring_audit_and_assistant.sql`)

- **`score_change_events`**: per-member immutable audit rows written atomically in the same `d1.batch()` as every UI, API, or assistant score mutation. Indexed on `(member_id, created_at DESC, id DESC)`, `(scoring_period, created_at DESC, id DESC)`, and `(actor_id, created_at DESC, id DESC)`.
- **`assistant_proposals`**: short-lived (`15 min` TTL) single-claim proposals storing `actor_id`, `operation`, `normalized_input_json`, `rule_snapshot_json`, `state_fingerprint`, `preview_json`, `reason`, `status`, and `last_mutation_id`.
- **`assistant_threads` / `assistant_messages`**: minimal ephemeral chat history (`30-day` retention + user delete; zero raw private discipline text).

---

## 5. Dual-Channel Privacy, Prompt-Injection & Runtime Guardrails

- **Untrusted Data Delimiters:** Names, notes, evidence, and audit text are wrapped in `<untrusted_data>` tags and treated strictly as data.
- **No Arbitrary Fetching:** Proof URLs are never fetched by the model or tool layer (prevents SSRF and indirect prompt injection).
- **No Commit Tool:** Nour has only `prepare_score_change`. Commits happen solely via CSRF-protected, idempotent `POST /api/v1/assistant/proposals/:id/confirm` with ownership, expiry, capability, and `state_fingerprint` re-verification.
- **Bounded Execution:** `maxSteps = 5`, `maxOutputTokens = 1024`, `AbortSignal.timeout(20_000)`, per-turn tool deduplication, per-user rate limit (`20 req / 10 min`), and graceful degradation when Gemini is unavailable.
- **Session Hygiene:** `signOut()` wipes client Nour thread state and `['assistant', userId, ...]` query caches.

---

## 6. Phased Delivery Plan

| Phase | Scope | Verification Gate |
| :--- | :--- | :--- |
| **Phase 1: Audit Foundation** | `0005_scoring_audit_and_assistant.sql`, atomic `score_change_events` on all mutations, `replaceLedgerEntryAtomic()`, `GET /api/v1/scoring/audit` (keyset + privacy), `requireSameOrigin()`. | Migration check, lint, typecheck, audit/privacy/replacement tests green. |
| **Phase 2: Read-Only Nour** | `ai` + `@ai-sdk/google`, `Env` secrets, `ILlmRunner` + `VercelAiGeminiRunner`, `ToolRegistry` + 5 read tools, dual-channel redaction, rate limiter, `POST /api/v1/assistant/chat` SSE endpoint. | Scripted LLM tests: disambiguation, redaction, prompt injection, outage fallback. |
| **Phase 3: Proposals & Nour UI** | `prepare_score_change`, `ProposalPreparationService`, `ProposalExecutionService`, `/proposals/:id/confirm` & `/cancel`, lazy-loaded `NourFab`, `NourPanel`, `ProposalReviewCard`, bilingual Arabic RTL. | Concurrent double-confirm, stale fingerprint `409`, expiry, non-owner `403`, bundle & CSS budget green. |
| **Phase 4: Stateless Remote MCP** | Mount `/mcp` via `createMcpHandler` (`agents/mcp/server`) + `@modelcontextprotocol/server` + `OAuthResourceServer` (`@cloudflare/workers-oauth-provider`). Proposals only. | OAuth scope/audience tests; human confirmation remains UI-only. |
