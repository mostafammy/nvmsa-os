-- NVMSA OS v1.1 Hybrid D1 Policy Engine & Expanded Governance Configuration
-- Additive forward-only migration preserving 0000_baseline.sql and 0001_seed_nvmsa.sql

-- Global LC Operational Policy Switchboard (singleton row id='default')
CREATE TABLE IF NOT EXISTS lc_config (
  id                           TEXT PRIMARY KEY NOT NULL,
  officer_booking_enabled      INTEGER NOT NULL DEFAULT 1,
  pnsdd_follows_officer_freeze INTEGER NOT NULL DEFAULT 0,
  booking_freeze_notice        TEXT,
  max_advance_booking_days     INTEGER,
  relocations_enabled          INTEGER NOT NULL DEFAULT 1,
  updated_at                   TEXT NOT NULL
);

INSERT OR IGNORE INTO lc_config (
  id,
  officer_booking_enabled,
  pnsdd_follows_officer_freeze,
  booking_freeze_notice,
  max_advance_booking_days,
  relocations_enabled,
  updated_at
) VALUES (
  'default',
  1,
  0,
  NULL,
  NULL,
  1,
  '2026-01-01T00:00:00.000Z'
);

-- Editable Tier-Level Capability Baselines (5 visible tiers; super_admin stays code-only)
CREATE TABLE IF NOT EXISTS tier_capabilities (
  tier                    TEXT PRIMARY KEY NOT NULL CHECK (tier IN ('eb_president', 'eb', 'officer_sd_ops', 'officer_sc', 'officer_sd')),
  can_book_slots          INTEGER NOT NULL DEFAULT 1,
  can_book_any_unit       INTEGER NOT NULL DEFAULT 0,
  can_mutate_any_slot     INTEGER NOT NULL DEFAULT 0,
  can_backfill_past_dates INTEGER NOT NULL DEFAULT 0,
  can_manage_seats        INTEGER NOT NULL DEFAULT 0,
  can_manage_org_units    INTEGER NOT NULL DEFAULT 0,
  can_manage_config       INTEGER NOT NULL DEFAULT 0,
  updated_at              TEXT NOT NULL
);

INSERT OR IGNORE INTO tier_capabilities (
  tier,
  can_book_slots,
  can_book_any_unit,
  can_mutate_any_slot,
  can_backfill_past_dates,
  can_manage_seats,
  can_manage_org_units,
  can_manage_config,
  updated_at
) VALUES
  ('eb_president',   1, 1, 1, 1, 1, 1, 1, '2026-01-01T00:00:00.000Z'),
  ('eb',             1, 1, 1, 1, 0, 0, 0, '2026-01-01T00:00:00.000Z'),
  ('officer_sd_ops', 1, 1, 1, 1, 0, 0, 0, '2026-01-01T00:00:00.000Z'),
  ('officer_sc',     1, 0, 0, 0, 0, 0, 0, '2026-01-01T00:00:00.000Z'),
  ('officer_sd',     1, 0, 0, 0, 0, 0, 0, '2026-01-01T00:00:00.000Z');

-- Sparse Per-Seat Capability Overrides (NULL = inherit from tier / LC freeze guard)
CREATE TABLE IF NOT EXISTS seat_capability_overrides (
  seat_code               TEXT PRIMARY KEY NOT NULL REFERENCES office_seats(seat_code) ON DELETE CASCADE,
  can_book_slots          INTEGER,
  can_book_any_unit       INTEGER,
  can_mutate_any_slot     INTEGER,
  can_backfill_past_dates INTEGER,
  can_manage_seats        INTEGER,
  can_manage_org_units    INTEGER,
  can_manage_config       INTEGER,
  updated_at              TEXT NOT NULL
);

-- Rebuild seat_audit_log to expand target_type CHECK constraint safely while preserving history
CREATE TABLE seat_audit_log_new (
  id          TEXT PRIMARY KEY NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('SEAT', 'SEAT_SCOPE', 'SEAT_OVERRIDE', 'TIER_POLICY', 'ORG_UNIT', 'LC_CONFIG')),
  target_id   TEXT NOT NULL,
  actor_id    TEXT NOT NULL,
  actor_role  TEXT NOT NULL,
  action      TEXT NOT NULL,
  diff_json   TEXT NOT NULL,
  request_id  TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

INSERT INTO seat_audit_log_new (
  id, target_type, target_id, actor_id, actor_role, action, diff_json, request_id, created_at
)
SELECT id, target_type, target_id, actor_id, actor_role, action, diff_json, request_id, created_at
FROM seat_audit_log;

DROP TABLE seat_audit_log;
ALTER TABLE seat_audit_log_new RENAME TO seat_audit_log;

CREATE INDEX idx_seat_audit_target ON seat_audit_log(target_type, target_id, created_at DESC);
