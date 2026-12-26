-- NVMSA OS v1.2 — Module 2: NVMSA Members' Scoring Engine (26-27 Edition)
-- Additive forward-only migration preserving 0000_baseline.sql, 0001_seed_nvmsa.sql, and 0002_lc_policy_engine.sql

-- 1. Extend global LC config with Scoring Engine operational controls
ALTER TABLE lc_config ADD COLUMN scoring_aggregation_mode TEXT NOT NULL DEFAULT 'RAW_ACCUMULATIVE' CHECK (scoring_aggregation_mode IN ('RAW_ACCUMULATIVE', 'WEIGHTED_PILLAR'));
ALTER TABLE lc_config ADD COLUMN active_scoring_period TEXT NOT NULL DEFAULT 'TERM-26-27';
ALTER TABLE lc_config ADD COLUMN scoring_submissions_enabled INTEGER NOT NULL DEFAULT 1;

-- 2. Extend tier_capabilities with 4 scoring capabilities
ALTER TABLE tier_capabilities ADD COLUMN can_submit_scoring_batch INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tier_capabilities ADD COLUMN can_approve_scores INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tier_capabilities ADD COLUMN can_log_private_scores INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tier_capabilities ADD COLUMN can_manage_scoring_registry INTEGER NOT NULL DEFAULT 0;

UPDATE tier_capabilities SET can_submit_scoring_batch = 1;
UPDATE tier_capabilities SET can_manage_scoring_registry = 1 WHERE tier = 'eb_president';

-- 3. Extend seat_capability_overrides with 4 nullable scoring capabilities
ALTER TABLE seat_capability_overrides ADD COLUMN can_submit_scoring_batch INTEGER;
ALTER TABLE seat_capability_overrides ADD COLUMN can_approve_scores INTEGER;
ALTER TABLE seat_capability_overrides ADD COLUMN can_log_private_scores INTEGER;
ALTER TABLE seat_capability_overrides ADD COLUMN can_manage_scoring_registry INTEGER;

-- Grant SecGen exclusive scoring approval, private pillar logging, and registry management
INSERT INTO seat_capability_overrides (
  seat_code,
  can_approve_scores,
  can_log_private_scores,
  can_manage_scoring_registry,
  updated_at
) VALUES (
  'SecGen',
  1,
  1,
  1,
  '2026-01-01T00:00:00.000Z'
) ON CONFLICT(seat_code) DO UPDATE SET
  can_approve_scores = 1,
  can_log_private_scores = 1,
  can_manage_scoring_registry = 1,
  updated_at = '2026-01-01T00:00:00.000Z';

-- 4. Synced 26-27 Membership Registry
CREATE TABLE IF NOT EXISTS scoring_members (
  id                TEXT PRIMARY KEY NOT NULL,
  full_name         TEXT NOT NULL,
  normalized_name   TEXT NOT NULL,
  email             TEXT NOT NULL UNIQUE,
  org_unit_id       TEXT NOT NULL REFERENCES org_units(id) ON DELETE RESTRICT,
  membership_status TEXT NOT NULL CHECK (membership_status IN ('ACTIVE', 'EB', 'TO', 'ALUMNI', 'SUPCO')),
  scoring_eligible  INTEGER NOT NULL DEFAULT 1,
  is_active         INTEGER NOT NULL DEFAULT 1,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_scoring_members_unit_eligible ON scoring_members (org_unit_id, scoring_eligible, is_active);
CREATE INDEX IF NOT EXISTS idx_scoring_members_norm_name ON scoring_members (normalized_name);

-- 5. Flattened 26-27 Policy Rubric (fixed-point x100 integers)
CREATE TABLE IF NOT EXISTS scoring_rules (
  id                    TEXT PRIMARY KEY NOT NULL,
  rule_code             TEXT NOT NULL UNIQUE,
  pillar                TEXT NOT NULL CHECK (pillar IN ('REPRESENTATION','MANAGERIAL','CORE_WORK','DISCIPLINE','BEHAVIORS')),
  category              TEXT NOT NULL,
  level                 TEXT NOT NULL CHECK (level IN ('LOCAL','NATIONAL','INTERNATIONAL','GLOBAL')),
  role_name             TEXT NOT NULL,
  level_multiplier_x100 INTEGER NOT NULL,
  role_multiplier_x100  INTEGER NOT NULL,
  base_unit_points_x100 INTEGER NOT NULL DEFAULT 600,
  is_flat_points        INTEGER NOT NULL DEFAULT 0,
  flat_points_x100      INTEGER,
  is_private_default    INTEGER NOT NULL DEFAULT 0,
  is_active             INTEGER NOT NULL DEFAULT 1,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  UNIQUE (pillar, category, level, role_name)
);
CREATE INDEX IF NOT EXISTS idx_scoring_rules_lookup ON scoring_rules (is_active, pillar, category, level);

-- 6. Batch Event Container with OCC version + last_mutation_id guard
CREATE TABLE IF NOT EXISTS scoring_events (
  id                TEXT PRIMARY KEY NOT NULL,
  title             TEXT NOT NULL,
  org_unit_id       TEXT NOT NULL REFERENCES org_units(id) ON DELETE RESTRICT,
  event_date        TEXT NOT NULL,
  scoring_period    TEXT NOT NULL,
  category          TEXT NOT NULL,
  level             TEXT NOT NULL CHECK (level IN ('LOCAL','NATIONAL','INTERNATIONAL','GLOBAL')),
  has_physical_pair INTEGER NOT NULL DEFAULT 0,
  proof_url         TEXT NOT NULL,
  submitted_by_id   TEXT NOT NULL,
  submitted_by_seat TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  reviewed_by_id    TEXT,
  reviewed_at       TEXT,
  rejection_reason  TEXT,
  version           INTEGER NOT NULL DEFAULT 1,
  last_mutation_id  TEXT NOT NULL,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_scoring_events_status_created ON scoring_events (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_scoring_events_submitter ON scoring_events (submitted_by_seat, created_at DESC);

-- 7. Append-Only Score Ledger (Single Source of Truth)
CREATE TABLE IF NOT EXISTS score_ledger (
  id                   TEXT PRIMARY KEY NOT NULL,
  event_id             TEXT REFERENCES scoring_events(id) ON DELETE CASCADE,
  member_id            TEXT NOT NULL REFERENCES scoring_members(id) ON DELETE RESTRICT,
  rule_id              TEXT NOT NULL REFERENCES scoring_rules(id) ON DELETE RESTRICT,
  scoring_period       TEXT NOT NULL,
  pillar               TEXT NOT NULL CHECK (pillar IN ('REPRESENTATION','MANAGERIAL','CORE_WORK','DISCIPLINE','BEHAVIORS')),
  entry_type           TEXT NOT NULL DEFAULT 'STANDARD' CHECK (entry_type IN ('STANDARD','CLAIM','DIRECT','STREAK','REVERSAL')),
  modifier             TEXT NOT NULL DEFAULT 'NONE' CHECK (modifier IN ('NONE','ONLINE_PAIR_MINUS_THIRD','CI_VIOLATION_MINUS_50','ACTIVE_BONUS_PLUS_2','FAIR_WIN_DOUBLE_BONUS')),
  computed_points_x100 INTEGER NOT NULL,
  status               TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  is_private           INTEGER NOT NULL DEFAULT 0,
  proof_url            TEXT,
  notes                TEXT,
  reversed_entry_id    TEXT REFERENCES score_ledger(id) ON DELETE RESTRICT,
  streak_milestone_key TEXT,
  submitted_by_id      TEXT NOT NULL,
  reviewed_by_id       TEXT,
  reviewed_at          TEXT,
  created_at           TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_event_member_rule
  ON score_ledger (event_id, member_id, rule_id)
  WHERE event_id IS NOT NULL AND entry_type = 'STANDARD';
CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_streak_milestone
  ON score_ledger (member_id, streak_milestone_key)
  WHERE streak_milestone_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_single_reversal
  ON score_ledger (reversed_entry_id)
  WHERE reversed_entry_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ledger_member_period_approved
  ON score_ledger (member_id, scoring_period, created_at DESC)
  WHERE status = 'APPROVED';
CREATE INDEX IF NOT EXISTS idx_ledger_pending_queue
  ON score_ledger (status, entry_type, created_at DESC)
  WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS idx_ledger_event_id ON score_ledger (event_id);

-- 8. CQRS-Lite Read Projection (Updated transactionally in d1.batch())
CREATE TABLE IF NOT EXISTS member_score_summaries (
  member_id            TEXT NOT NULL REFERENCES scoring_members(id) ON DELETE CASCADE,
  scoring_period       TEXT NOT NULL,
  rep_points_x100      INTEGER NOT NULL DEFAULT 0,
  mgr_points_x100      INTEGER NOT NULL DEFAULT 0,
  core_points_x100     INTEGER NOT NULL DEFAULT 0,
  disc_points_x100     INTEGER NOT NULL DEFAULT 0,
  behav_points_x100    INTEGER NOT NULL DEFAULT 0,
  raw_total_x100       INTEGER NOT NULL DEFAULT 0,
  weighted_total_x100  INTEGER NOT NULL DEFAULT 0,
  public_total_x100    INTEGER NOT NULL DEFAULT 0,
  approved_entry_count INTEGER NOT NULL DEFAULT 0,
  updated_at           TEXT NOT NULL,
  PRIMARY KEY (member_id, scoring_period)
);
CREATE INDEX IF NOT EXISTS idx_summaries_period_raw ON member_score_summaries (scoring_period, raw_total_x100 DESC);
CREATE INDEX IF NOT EXISTS idx_summaries_period_weighted ON member_score_summaries (scoring_period, weighted_total_x100 DESC);

-- 9. Immutable Scoring Audit Log
CREATE TABLE IF NOT EXISTS scoring_audit_log (
  id          TEXT PRIMARY KEY NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('EVENT','LEDGER','MEMBER','RULE','SUMMARY')),
  entity_id   TEXT NOT NULL,
  actor_id    TEXT NOT NULL,
  actor_seat  TEXT NOT NULL,
  actor_role  TEXT NOT NULL,
  action      TEXT NOT NULL,
  diff_json   TEXT NOT NULL,
  request_id  TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_scoring_audit_entity ON scoring_audit_log (entity_type, entity_id, created_at DESC);
