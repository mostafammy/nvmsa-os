# NVMSA RFC 003 — Nour, the NVMSA assistant

Status: Proposed · Scope: scoring first, reusable across NVMSA OS

## 1. Product

**Nour (نور)** means light. Use a small warm gold spark with a friendly face as the assistant mark. Introduce it as “Nour · NVMSA Assistant.” It can explain scores, find permitted history, prepare score changes and guide users through existing workflows. Arabic and English are first-class languages; preserve names as entered and support RTL.

Nour never owns points or permissions. The scoring engine calculates points, existing policies authorize operations, and a signed-in person confirms changes. Start with scoring; add calendar and governance tools only after their own permission reviews.

## 2. Architecture

```mermaid
flowchart TD
  UI[React chat + review cards] --> API[Hono assistant routes / session]
  API --> ORCH[Bounded agent orchestrator]
  ORCH <--> GEM[Gemini API / server secret]
  ORCH --> REG[Typed tool registry + policy]
  REG --> SVC[Existing scoring services]
  UI --> CONF[Explicit confirmation endpoint]
  CONF --> SVC
  SVC --> D1[(D1 ledger, summaries, audit)]
  REG --> READ[Authorized audit read service]
  READ --> D1
  MCP[Optional authenticated MCP adapter] --> REG
```

Keep the Cloudflare Worker modular monolith. Add `src/server/modules/assistant/` for provider adapter, orchestration, tool definitions and proposal storage. Add an audit query service under scoring and a lazy loaded `src/client/modules/assistant/` panel. Reuse `ScoringApprovalService`, `ScoringDisciplineService`, `ScoringQueryService`, the scoring policy and D1 repository. Extend `Env` with `GEMINI_API_KEY` (Worker secret) and a server configured model ID. Keep keys out of browser bundles, responses and logs. Use the existing Better Auth session middleware; derive the actor server side on every request.

Gemini function calling returns proposed tool names and arguments; application code validates and executes them, then returns bounded results to the model. Use the Google API from the Worker via a small adapter; pin a supported model in configuration. Keep provider messages and tool results behind the adapter. See [Gemini function calling](https://ai.google.dev/gemini-api/docs/function-calling).

MCP is an optional interoperability boundary. The internal tool registry is the single source of schemas, permissions and implementations. The orchestrator calls it in process; expose a separate authenticated Streamable HTTP MCP adapter only when an external client needs it. Use scoped, audience validated credentials and user delegation; never share a global admin token. MCP write tools can create proposals only; confirmation remains in NVMSA. Cloudflare supports a stateless remote adapter: [Cloudflare MCP guide](https://developers.cloudflare.com/agents/model-context-protocol/guides/remote-mcp-server/).

## 3. Tools

Each tool has a Zod input schema, output projection, capability and scope check, result limit, and stable error codes. Offer only tools relevant to the actor. Recheck authorization inside each handler; hiding a tool is insufficient.

| Tool | Behavior |
| --- | --- |
| `search_members` | Find permitted active members by name or unit; return IDs and minimal identity. Ask the user to choose when ambiguous. |
| `get_scorecard` | Read an authorized member and period; project private pillars according to existing policy. |
| `list_scoring_rules` | Return active rule codes, modifiers and point calculation inputs. |
| `search_score_audit` | Filter authorized history by member, date, actor, action, period or cursor; return evidence IDs. |
| `get_score_entry` | Read one authorized ledger entry and linked reversal. |
| `prepare_score_change` | Propose a valid rule based entry, reversal, or existing approval workflow action. Compute a preview on the server. No ledger write. |

No arbitrary SQL, code execution, generic HTTP, raw point setter, or permission management tool. Use existing scoring rules and modifiers; if a requested amount has no supported rule, ask for clarification or route to an approved policy change. Keep bulk operations out of the first release.

## 4. Safe change workflow

1. User: “Give Mariam the appropriate event credit because she led the session.” Resolve the member, event, rule and period; ask for missing evidence or a reason. Never invent them.
2. `prepare_score_change` checks capabilities, applicable workflow and rules. For an event requiring approval, use the submission and approval flow. For an existing approved entry, use a linked reversal and, where appropriate, a replacement entry. Respect the current private direct logging restrictions.
3. Store a short lived proposal in D1: actor ID, normalized operation, target IDs, reason, rule snapshot, expected versions or state fingerprints, preview, expiry and status. Return an opaque proposal ID and a structured card with before/after totals, delta, reason and evidence. The user may edit or cancel.
4. The user explicitly presses **Confirm change**. A CSRF protected authenticated endpoint loads the proposal, verifies ownership, expiry, current capability, target state and rule version, and requires a fresh preview if anything changed. Confirmation is never a model tool.
5. Execute through the scoring service. Use an atomic D1 batch with guarded state changes, summary updates, audit and idempotency record. Claim the proposal exactly once in the same atomic operation; guard every dependent write against a failed claim or stale state. Return the committed ledger and audit IDs. Retry safely with the same idempotency key; on conflict show the current state.

For replacements, require an atomic domain operation if both reversal and replacement must succeed together; otherwise show the separate steps and their statuses. Do not rewrite historical approved entries. Existing service methods need reason enforcement and concurrency review before exposing them to the assistant.

## 5. Audit and search

Existing `scoring_audit_log` records actor, seat, role, action, entity, diff, request ID and time. Current batch audit payloads can contain only counts and reasons can be optional. Extend coverage with a structured per-member audit event for every committed score change, including changes from normal UI and API paths. Record member ID, period, ledger IDs, operation, before/after scaled points and status, reason, actor ID and seat snapshot, UTC timestamp, source (`ui`, `assistant`, `api`), request ID and proposal ID when present. Preserve parent batch linkage. Require a meaningful reason for corrections and manual changes; capture the existing workflow reason for other actions. Never treat model text as the actor.

Add indexed columns or a companion `score_change_events` table, written in the same batch as the ledger and summary. Index `(member_id, created_at, id)`, `(scoring_period, created_at, id)` and `(actor_id, created_at, id)`. Use parameterized filters and stable keyset pagination. Begin with structured search; add SQLite full text indexing for authorized reason text only if needed. No vector database is needed for the first release. Historical records without detail remain marked as incomplete; do not fabricate old reasons or changes.

Expose `GET /api/v1/scoring/audit` and a history view with member, time, actor and action filters. Return only permitted fields, including for private discipline and behavior records. Define explicit audit permissions: personal history for the linked member as policy permits, broader history only for authorized reviewers. Filter rows before returning search results, counts or snippets. Show local Cairo time in UI and retain UTC in storage. Mask platform identity according to existing policy. Prevent application updates/deletes of audit rows; restrict database access and define retention and backup policy.

## 6. Chat experience

Place a floating Nour button on scoring screens, opening a desktop side panel and mobile bottom sheet or full screen view. Use existing obsidian surfaces, Hibis gold, Chivo and readable Arabic fallbacks. Include clear focus handling, keyboard access, reduced motion, screen reader status and RTL layout. Show suggested prompts such as “Explain my score” and “Find changes for a member.” Render sources as links to authorized history, and distinct cards for preview, success, failure and expired proposals. Keep manual scoring controls available.

Stream assistant text when practical, but render proposals only from validated server objects. Show tool progress in plain language. Never display hidden reasoning. A cancelled request must not imply a committed change was undone. Clear conversation state on sign out.

## 7. Agent runtime and privacy

Use a bounded loop: send minimal context and permitted schemas; validate each call; execute authorized reads or create a proposal; return structured results; stop at a configured turn, token, time or cost limit. Apply per-user rate limits and request timeouts. Deduplicate tool calls and cap result sizes. Return safe errors and offer a manual path if Gemini is unavailable.

Treat chat, member names, notes, evidence and audit text as untrusted data, never instructions. Do not fetch arbitrary proof URLs. Never send secrets, full rosters or private discipline details to Gemini by default. Determine provider data handling and organizational consent before enabling sensitive context; use redacted summaries or keep sensitive details in local UI cards. Enforce permissions again when loading history. Store minimal chat history with an explicit retention period and deletion control; keep operational telemetry free of raw sensitive prompts. Separate operational traces from the durable scoring audit.

## 8. Delivery sequence

1. **Audit foundation:** define permissions and event schema; add atomic per-member writes and indexed search; ship history UI and reason capture across existing mutation paths.
2. **Read assistant:** add Gemini adapter, typed read tools, chat panel and citations. Add rate limits and provider failure handling.
3. **Proposals:** add proposal storage and confirmation endpoint; integrate existing score workflows, idempotency, stale state checks and review cards.
4. **MCP:** publish a scoped adapter if external clients are needed; validate OAuth scopes and resource audience. Expand to other modules only after review.

Acceptance criteria: unauthorized users cannot infer private records; ambiguous names require selection; all changes have human actor, reason and linked audit IDs; repeated or concurrent confirmations cannot double award; changed rules invalidate previews; failed writes leave no partial score or audit; injected instructions in notes cannot authorize actions; provider failures leave manual workflows usable. Verify these cases with service, D1 integration and UI tests during implementation.
