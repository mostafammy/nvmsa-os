-- NVMSA OS v1.3 — Layer 1: Write-time bilingual search aliases for scoring_members
-- Additive forward-only migration. Preserves all prior migrations and data.

ALTER TABLE scoring_members ADD COLUMN search_aliases_json TEXT NOT NULL DEFAULT '[]';
