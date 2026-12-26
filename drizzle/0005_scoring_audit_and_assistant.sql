-- NVMSA OS v1.3 — RFC 003 Phase 1-3: Structured Score Audit Events & Nour AI Assistant Tables
-- Forward-only additive migration preserving 0000–0004 migrations

-- 1. Structured Per-Member Score Change Audit Trail
CREATE TABLE IF NOT EXISTS score_change_events (
  id                TEXT PRIMARY KEY NOT NULL,
  member_id         TEXT NOT NULL REFERENCES scoring_members(id) ON DELETE RESTRICT,
  scoring_period    TEXT NOT NULL,
  event_id          TEXT REFERENCES scoring_events(id) ON DELETE SET NULL,
  ledger_ids_json   TEXT NOT NULL,
  operation         TEXT NOT NULL CHECK (operation IN (
                      'APPROVE_BATCH_ENTRY','LATE_MINUTES_PENALTY','APPROVE_CLAIM',
                      'DIRECT_ENTRY','STREAK_AWARD','REVERSE_ENTRY','REPLACE_ENTRY'
                    )),
  pillar            TEXT NOT NULL CHECK (pillar IN ('REPRESENTATION','MANAGERIAL','CORE_WORK','DISCIPLINE','BEHAVIORS')),
  is_private        INTEGER NOT NULL DEFAULT 0,
  before_total_x100 INTEGER NOT NULL,
  delta_points_x100 INTEGER NOT NULL,
  after_total_x100  INTEGER NOT NULL,
  reason            TEXT,
  source            TEXT NOT NULL CHECK (source IN ('ui','assistant','api')),
  actor_id          TEXT NOT NULL,
  actor_seat        TEXT NOT NULL,
  actor_role        TEXT NOT NULL,
  request_id        TEXT NOT NULL,
  proposal_id       TEXT,
  created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sce_member_time ON score_change_events (member_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_sce_period_time ON score_change_events (scoring_period, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_sce_actor_time  ON score_change_events (actor_id, created_at DESC, id DESC);

-- 2. Short-Lived Single-Claim Assistant Proposals (15-min default TTL)
CREATE TABLE IF NOT EXISTS assistant_proposals (
  id                    TEXT PRIMARY KEY NOT NULL,
  actor_id              TEXT NOT NULL,
  actor_seat            TEXT NOT NULL,
  operation             TEXT NOT NULL CHECK (operation IN (
                          'DIRECT_ENTRY','REVERSE_ENTRY','REPLACE_ENTRY',
                          'APPROVE_EVENT','REJECT_EVENT','REVIEW_CLAIM','AWARD_STREAK'
                        )),
  target_member_id      TEXT REFERENCES scoring_members(id) ON DELETE RESTRICT,
  target_entity_id      TEXT,
  scoring_period        TEXT NOT NULL,
  normalized_input_json TEXT NOT NULL,
  rule_snapshot_json    TEXT NOT NULL,
  state_fingerprint     TEXT NOT NULL,
  preview_json          TEXT NOT NULL,
  reason                TEXT NOT NULL,
  status                TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','CONFIRMED','CANCELLED','EXPIRED','SUPERSEDED')),
  committed_audit_id    TEXT,
  committed_ledger_ids  TEXT,
  last_mutation_id      TEXT NOT NULL,
  expires_at            TEXT NOT NULL,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_proposals_actor_status ON assistant_proposals (actor_id, status, expires_at);

-- 3. Minimal Ephemeral Chat History (30-day retention + user delete)
CREATE TABLE IF NOT EXISTS assistant_threads (
  id         TEXT PRIMARY KEY NOT NULL,
  user_id    TEXT NOT NULL,
  title      TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_threads_user_updated ON assistant_threads (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS assistant_messages (
  id             TEXT PRIMARY KEY NOT NULL,
  thread_id      TEXT NOT NULL REFERENCES assistant_threads(id) ON DELETE CASCADE,
  role           TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content_text   TEXT NOT NULL,
  artifacts_json TEXT,
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_thread_time ON assistant_messages (thread_id, created_at ASC);
