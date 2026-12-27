# Design: Multi-Format Scoring, Leaderboard & Migration Export

**Date:** 2026-12-27  
**Status:** Approved

## 1. Intent & Why
NVMSA needs a reliable, self-service way to export the full leaderboard, member directory, and scoring history in multiple formats (`.xlsx`, `.csv`/`.zip`, `.json`) so leadership can run spreadsheet analyses and migrate all scoring data to another platform or backup at any time without developer intervention.

## 2. Goals, Non-Goals & Anti-Goals
- **Goals:**
  - Two-tier export scopes: **Standard Export** (Leaderboard + Member Directory) and **Full Migration Package** (all members, all 5 pillars, ledger, events, rules, org units, metadata).
  - Three formats: **Excel (`.xlsx`)**, **CSV (`.csv` / `.zip` bundle)**, and **JSON (`.json`)**.
  - Full Arabic/English UTF-8 fidelity across Excel, Google Sheets, and programmatic tools.
  - Strict server-side enforcement of Pillar 4/5 privacy and CWE-1236 spreadsheet formula-injection safety.
  - Zero new npm dependencies and zero impact on the 40 KB gzipped frontend chunk budget.
  - Audit logging (`EXPORT_SCORING_DATA` in `scoring_audit_log`) for every export.
- **Non-Goals:**
  - Building a re-import / restore wizard for JSON migration snapshots (future phase; the JSON schema is versioned and lossless so a future importer can consume it directly).
  - Scheduled / automated cloud backups to external storage (e.g., Google Drive / R2).
  - Excel charts, pivot tables, or complex conditional formatting.
- **Anti-Goals:**
  - Leaking Pillar 4 (Discipline) or Pillar 5 (Behaviors) data to non-Score-Authority roles (such as `eb_president`).
  - Truncating exports silently at 1,000 rows or corrupting Arabic names when opened in Excel.

## 3. Approaches Considered
- **Approach A (Selected) — Server-side zero-dependency export engine on Cloudflare Workers:**
  - Centralizes privacy enforcement, CWE-1236 sanitization, and audit logging on the Worker.
  - Mirrors the existing zero-dependency OOXML architecture in `src/server/modules/scoring/ingestion/extractors/xlsx-ooxml.extractor.ts`.
  - Adds 0 KB of export libraries to the React client bundle and enables round-trip testing against `xlsx-ooxml.extractor.ts`.
- **Approach B (Rejected) — Third-party Excel library (`exceljs` / `xlsx`):**
  - Node-heavy libraries inflate Worker bundle size/CPU or carry npm maintenance/licensing caveats.
- **Approach C (Rejected) — Server returns JSON snapshot; browser converts formats:**
  - Struggles with the 40 KB async chunk limit in `scripts/check-bundle-budget.mjs` and loses direct server-generated file downloads.

## 4. Scopes, Permissions & Privacy

| Scope | Required Permission | Who Can Access | Included Data | Explicitly Excluded |
| :--- | :--- | :--- | :--- | :--- |
| **`standard`** | `canManageScoringRegistry` | President, SecGen, Super Admin | Ranked eligible leaderboard (P1–P3 + active total + rank) + full member directory (`id`, `fullName`, `email`, `orgUnitId`, `membershipStatus`, `scoringEligible`, `isActive`, `searchAliases`, `createdAt`, `updatedAt`) + export metadata. Supports optional `orgUnitId` filter. | Pillar 4 (Discipline), Pillar 5 (Behaviors), raw vs. weighted split, private/individual ledger rows. |
| **`full`** | `canManageScoringRegistry` **AND** `canLogPrivateScores` (Score Authority seat) | SecGen, Super Admin | Lossless migration snapshot: all members (active + inactive, eligible + ineligible), all 5 pillars (P1–P5), `rawTotal`, `weightedTotal`, `publicTotal`, `activeTotal`, full `score_ledger` (all statuses & private entries), `scoring_events`, `scoring_rules` (active + inactive), `org_units`, and `metadata`. Supports single period or `period=ALL`. | None (complete scoring dataset). |

> **Security fix:** Legacy `?type=ledger` maps to `scope=full&format=csv&table=ledger` and enforces Score Authority (`canLogPrivateScores`) so private P4/P5 rows cannot be downloaded by non-Score-Authority seats.

## 5. Export Formats & File Layouts

### A. Excel (`.xlsx`)
Built via a zero-dependency OOXML writer (`xl/worksheets/sheetN.xml`, `xl/styles.xml`, PKZIP via CRC-32 + `CompressionStream('deflate-raw')` with `STORE` fallback):
- Real numeric cells (`pointsX100 / 100` with `0.00` format; integers with `0` format) so Excel formulas and sorting work immediately.
- Bold frozen header row (`ySplit="1"`), auto-filter enabled, auto-calculated column widths, full UTF-8 Arabic/English support, and CWE-1236 formula neutralization on string cells only (preserving negative numeric values like `-5.00`).
- **Standard Workbook (`nvmsa-leaderboard-<period>[-<unit>].xlsx`):**
  1. `Leaderboard` — Rank, Member ID, Full Name, Email, Org Unit, Membership Status, Scoring Eligible, Active, Rep (P1), Mgr (P2), Core (P3), Public Total, Active Total, Approved Entries
  2. `Members` — Member ID, Full Name, Email, Org Unit, Membership Status, Scoring Eligible, Active, Search Aliases, Created At, Updated At
  3. `Metadata` — Schema Version, Scope, Period, Aggregation Mode, Org Unit Filter, Exported At, Exported By Seat, Row Counts
- **Full Migration Workbook (`nvmsa-scoring-migration-<period>.xlsx`):**
  1. `Leaderboard` — All members (ranked eligible first, then unranked/ineligible/inactive) with Member Profile + P1–P5 + Public Total + Raw Total + Weighted Total + Active Total + Approved Entries
  2. `Members` — Full registry (active & inactive)
  3. `Score Ledger` — All ledger entries (full columns including event/rule/member/status/privacy/proof/notes/reversal/streak/actors/timestamps)
  4. `Events` — All scoring events
  5. `Rules` — Full scoring rules catalog (active & inactive)
  6. `Org Units` — Reference table of committees/divisions
  7. `Metadata` — Snapshot metadata & row counts

### B. CSV (`.csv` / `.zip`)
- Prepends UTF-8 BOM (`\uFEFF`) so Excel on Windows/macOS opens Arabic text cleanly, with RFC-4180 quoting and CWE-1236 neutralization.
- **Standard (`scope=standard&format=csv`):** Single `.csv` (`nvmsa-leaderboard-<period>[-<unit>].csv` or `table=members` → `nvmsa-members-<period>[-<unit>].csv`).
- **Full Migration (`scope=full&format=csv`):**
  - `table=ledger` → single `.csv` (`nvmsa-score-ledger-<period>.csv`).
  - Default → `.zip` bundle (`nvmsa-scoring-migration-<period>-csv.zip`) containing `leaderboard.csv`, `members.csv`, `score-ledger.csv`, `events.csv`, `rules.csv`, `org-units.csv`, and `metadata.json`.

### C. JSON (`.json`)
- Versioned, lossless snapshot (`schemaVersion: "1.0"`, `pointsScale: 100`) storing exact `*X100` integer values alongside metadata so any future system or re-importer can ingest it with zero rounding loss.
- Filename: `nvmsa-leaderboard-<period>[-<unit>].json` (Standard) or `nvmsa-scoring-migration-<period>.json` (Full Migration).

## 6. API Contract
1. **`GET /api/v1/scoring/admin/export`**
   - Query params (`ScoringExportQuerySchema`): `scope`, `format`, `table`, `period`, `orgUnitId`, legacy `type`.
   - Headers: `Content-Type`, `Content-Disposition: attachment; filename="..."`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`.
2. **`GET /api/v1/scoring/admin/export/periods`** (`requireCapability('canManageScoringRegistry')`)
   - Returns `{ activePeriod, periods: string[] }` with `Cache-Control: private, no-store`.

## 7. UI Placement & Modal Flow
A single lazy-loaded `ScoringExportModal` (built on `BottomSheet`) triggered by an **Export** button in:
1. `LeaderboardPage.tsx` header (visible only if `canManageScoringRegistry`)
2. `ScoringRegistryView.tsx` header
3. `SecGenQueueView.tsx` header (replaces the two old CSV buttons)

Downloads use `fetch()` with `credentials: 'include'` so errors surface as in-app toasts, then trigger a Blob download using the server's filename.

## 8. Verification Plan
- Unit tests for `zip-writer` and `xlsx-writer`, including a round-trip test feeding generated `.xlsx` bytes directly into `XlsxOoxmlExtractor` with Arabic/English data.
- CWE-1236 formula-injection tests on CSV and XLSX string cells (plus verifying negative numeric scores remain numeric).
- Serializer tests for UTF-8 BOM, JSON `schemaVersion: '1.0'`, Standard privacy exclusion, and Full `.zip` contents.
- Service & HTTP route permission tests (`401`, `403` for `eb_president` on `scope=full` and legacy `type=ledger`, `200` for `SecGen`/`super_admin`, `EXPORT_SCORING_DATA` audit log assertion).
- Full checks: `pnpm typecheck`, `pnpm test`, `pnpm lint`, `pnpm build && pnpm check:budgets`.
