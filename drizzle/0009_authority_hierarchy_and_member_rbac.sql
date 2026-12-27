-- NVMSA OS v1.3 — Authority Hierarchy, Governance RBAC & Member Role Tiers
-- Additive, zero-data-loss, forward-only migration preserving 0000..0008.

-- 1. Stage FK child tables before rebuilding office_seats (prevents ON DELETE CASCADE data loss)
CREATE TABLE _mig_seat_allowed_units AS
SELECT seat_code, org_unit_id
FROM seat_allowed_units;

CREATE TABLE _mig_seat_capability_overrides AS
SELECT
  seat_code,
  can_book_slots,
  can_book_any_unit,
  can_mutate_any_slot,
  can_backfill_past_dates,
  can_manage_seats,
  can_manage_org_units,
  can_manage_config,
  can_submit_scoring_batch,
  can_approve_scores,
  can_log_private_scores,
  can_manage_scoring_registry,
  updated_at
FROM seat_capability_overrides;

DROP TABLE seat_capability_overrides;
DROP TABLE seat_allowed_units;

-- 2. Rebuild office_seats with rank-split EB tiers (VP -> eb_vp, SecGen -> eb_secgen, TREAS -> eb_treasurer)
CREATE TABLE office_seats_new (
  seat_code      TEXT PRIMARY KEY NOT NULL,
  branch         TEXT NOT NULL CHECK (branch IN ('EXECUTIVE_BOARD', 'STANDING_COMMITTEE', 'SUPPORT_DIVISION')),
  title          TEXT NOT NULL,
  tier           TEXT NOT NULL CHECK (tier IN ('eb_president', 'eb_vp', 'eb_secgen', 'eb_treasurer', 'officer_sd_ops', 'officer_sc', 'officer_sd')),
  assigned_email TEXT NOT NULL UNIQUE,
  is_active      INTEGER NOT NULL DEFAULT 1,
  updated_at     TEXT NOT NULL
);

INSERT INTO office_seats_new (
  seat_code, branch, title, tier, assigned_email, is_active, updated_at
)
SELECT
  seat_code,
  branch,
  title,
  CASE
    WHEN seat_code = 'VP' THEN 'eb_vp'
    WHEN seat_code = 'SecGen' THEN 'eb_secgen'
    WHEN seat_code = 'TREAS' THEN 'eb_treasurer'
    WHEN tier = 'eb' THEN 'eb_vp'
    ELSE tier
  END,
  assigned_email,
  is_active,
  updated_at
FROM office_seats;

DROP TABLE office_seats;
ALTER TABLE office_seats_new RENAME TO office_seats;

-- 3. Rebuild tier_capabilities with all 10 visible tiers + can_manage_permissions
CREATE TABLE tier_capabilities_new (
  tier                        TEXT PRIMARY KEY NOT NULL CHECK (tier IN (
    'eb_president',
    'eb_vp',
    'eb_secgen',
    'eb_treasurer',
    'officer_sd_ops',
    'officer_sc',
    'officer_sd',
    'general_assistant',
    'coordinator',
    'member'
  )),
  can_book_slots              INTEGER NOT NULL DEFAULT 1,
  can_book_any_unit           INTEGER NOT NULL DEFAULT 0,
  can_mutate_any_slot         INTEGER NOT NULL DEFAULT 0,
  can_backfill_past_dates     INTEGER NOT NULL DEFAULT 0,
  can_manage_permissions      INTEGER NOT NULL DEFAULT 0,
  can_manage_seats            INTEGER NOT NULL DEFAULT 0,
  can_manage_org_units        INTEGER NOT NULL DEFAULT 0,
  can_manage_config           INTEGER NOT NULL DEFAULT 0,
  can_submit_scoring_batch    INTEGER NOT NULL DEFAULT 0,
  can_approve_scores          INTEGER NOT NULL DEFAULT 0,
  can_log_private_scores      INTEGER NOT NULL DEFAULT 0,
  can_manage_scoring_registry INTEGER NOT NULL DEFAULT 0,
  updated_at                  TEXT NOT NULL
);

-- Preserve existing custom values for unchanged tiers
INSERT INTO tier_capabilities_new (
  tier,
  can_book_slots,
  can_book_any_unit,
  can_mutate_any_slot,
  can_backfill_past_dates,
  can_manage_permissions,
  can_manage_seats,
  can_manage_org_units,
  can_manage_config,
  can_submit_scoring_batch,
  can_approve_scores,
  can_log_private_scores,
  can_manage_scoring_registry,
  updated_at
)
SELECT
  tier,
  can_book_slots,
  can_book_any_unit,
  can_mutate_any_slot,
  can_backfill_past_dates,
  CASE WHEN tier = 'eb_president' THEN 1 ELSE 0 END,
  can_manage_seats,
  can_manage_org_units,
  can_manage_config,
  can_submit_scoring_batch,
  can_approve_scores,
  can_log_private_scores,
  can_manage_scoring_registry,
  updated_at
FROM tier_capabilities
WHERE tier IN ('eb_president', 'officer_sd_ops', 'officer_sc', 'officer_sd');

-- Seed defaults for newly split EB tiers, local/core team, members, and any missing tiers
INSERT OR IGNORE INTO tier_capabilities_new (
  tier,
  can_book_slots,
  can_book_any_unit,
  can_mutate_any_slot,
  can_backfill_past_dates,
  can_manage_permissions,
  can_manage_seats,
  can_manage_org_units,
  can_manage_config,
  can_submit_scoring_batch,
  can_approve_scores,
  can_log_private_scores,
  can_manage_scoring_registry,
  updated_at
) VALUES
  ('eb_president',      1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, '2026-12-27T00:00:00.000Z'),
  ('eb_vp',             1, 1, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, '2026-12-27T00:00:00.000Z'),
  ('eb_secgen',         1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, '2026-12-27T00:00:00.000Z'),
  ('eb_treasurer',      1, 1, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, '2026-12-27T00:00:00.000Z'),
  ('officer_sd_ops',    1, 1, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, '2026-12-27T00:00:00.000Z'),
  ('officer_sc',        1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, '2026-12-27T00:00:00.000Z'),
  ('officer_sd',        1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, '2026-12-27T00:00:00.000Z'),
  ('general_assistant', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, '2026-12-27T00:00:00.000Z'),
  ('coordinator',       0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, '2026-12-27T00:00:00.000Z'),
  ('member',            0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, '2026-12-27T00:00:00.000Z');

DROP TABLE tier_capabilities;
ALTER TABLE tier_capabilities_new RENAME TO tier_capabilities;

-- 4. Restore seat_allowed_units and seat_capability_overrides (adding nullable can_manage_permissions)
CREATE TABLE seat_allowed_units (
  seat_code   TEXT NOT NULL REFERENCES office_seats(seat_code) ON DELETE CASCADE,
  org_unit_id TEXT NOT NULL REFERENCES org_units(id) ON DELETE RESTRICT,
  PRIMARY KEY (seat_code, org_unit_id)
);

INSERT INTO seat_allowed_units (seat_code, org_unit_id)
SELECT seat_code, org_unit_id
FROM _mig_seat_allowed_units;

CREATE TABLE seat_capability_overrides (
  seat_code                   TEXT PRIMARY KEY NOT NULL REFERENCES office_seats(seat_code) ON DELETE CASCADE,
  can_book_slots              INTEGER,
  can_book_any_unit           INTEGER,
  can_mutate_any_slot         INTEGER,
  can_backfill_past_dates     INTEGER,
  can_manage_permissions      INTEGER,
  can_manage_seats            INTEGER,
  can_manage_org_units        INTEGER,
  can_manage_config           INTEGER,
  can_submit_scoring_batch    INTEGER,
  can_approve_scores          INTEGER,
  can_log_private_scores      INTEGER,
  can_manage_scoring_registry INTEGER,
  updated_at                  TEXT NOT NULL
);

INSERT INTO seat_capability_overrides (
  seat_code,
  can_book_slots,
  can_book_any_unit,
  can_mutate_any_slot,
  can_backfill_past_dates,
  can_manage_permissions,
  can_manage_seats,
  can_manage_org_units,
  can_manage_config,
  can_submit_scoring_batch,
  can_approve_scores,
  can_log_private_scores,
  can_manage_scoring_registry,
  updated_at
)
SELECT
  seat_code,
  can_book_slots,
  can_book_any_unit,
  can_mutate_any_slot,
  can_backfill_past_dates,
  NULL,
  can_manage_seats,
  can_manage_org_units,
  can_manage_config,
  can_submit_scoring_batch,
  can_approve_scores,
  can_log_private_scores,
  can_manage_scoring_registry,
  updated_at
FROM _mig_seat_capability_overrides;

DROP TABLE _mig_seat_allowed_units;
DROP TABLE _mig_seat_capability_overrides;

-- 5. Add role_tier to scoring_members
ALTER TABLE scoring_members ADD COLUMN role_tier TEXT NOT NULL DEFAULT 'member' CHECK (role_tier IN ('general_assistant', 'coordinator', 'member'));
CREATE INDEX IF NOT EXISTS idx_scoring_members_role_tier ON scoring_members (role_tier, is_active);

-- 6. Create per-member capability overrides table
CREATE TABLE IF NOT EXISTS member_capability_overrides (
  member_id                   TEXT PRIMARY KEY NOT NULL REFERENCES scoring_members(id) ON DELETE CASCADE,
  can_book_slots              INTEGER,
  can_book_any_unit           INTEGER,
  can_mutate_any_slot         INTEGER,
  can_backfill_past_dates     INTEGER,
  can_manage_permissions      INTEGER,
  can_manage_seats            INTEGER,
  can_manage_org_units        INTEGER,
  can_manage_config           INTEGER,
  can_submit_scoring_batch    INTEGER,
  can_approve_scores          INTEGER,
  can_log_private_scores      INTEGER,
  can_manage_scoring_registry INTEGER,
  updated_at                  TEXT NOT NULL
);

-- 7. Expand seat_audit_log.target_type CHECK constraint with MEMBER_ROLE and MEMBER_OVERRIDE
CREATE TABLE seat_audit_log_new (
  id          TEXT PRIMARY KEY NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('SEAT', 'SEAT_SCOPE', 'SEAT_OVERRIDE', 'TIER_POLICY', 'ORG_UNIT', 'LC_CONFIG', 'MEMBER_ROLE', 'MEMBER_OVERRIDE')),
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
