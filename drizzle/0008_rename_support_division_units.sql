-- Rename Support Division org_units IDs to separate division units (CBSD, PSD, PNSD, RSD)
-- from Support Division Director seat codes (CBSDD, PSDD, PNSDD, RSDD).
-- Uses FK-safe Insert-New -> Repoint-Children -> Delete-Old ordering.

INSERT OR IGNORE INTO org_units (id, code, name, kind, accent_token, is_active, created_at, updated_at)
SELECT 'CBSD', 'CBSD', name, kind, accent_token, is_active, created_at, '2026-12-27T00:00:00.000Z'
FROM org_units WHERE id = 'CBSDD';

INSERT OR IGNORE INTO org_units (id, code, name, kind, accent_token, is_active, created_at, updated_at)
SELECT 'PSD', 'PSD', name, kind, accent_token, is_active, created_at, '2026-12-27T00:00:00.000Z'
FROM org_units WHERE id = 'PSDD';

INSERT OR IGNORE INTO org_units (id, code, name, kind, accent_token, is_active, created_at, updated_at)
SELECT 'PNSD', 'PNSD', name, kind, accent_token, is_active, created_at, '2026-12-27T00:00:00.000Z'
FROM org_units WHERE id = 'PNSDD';

INSERT OR IGNORE INTO org_units (id, code, name, kind, accent_token, is_active, created_at, updated_at)
SELECT 'RSD', 'RSD', name, kind, accent_token, is_active, created_at, '2026-12-27T00:00:00.000Z'
FROM org_units WHERE id = 'RSDD';

-- Repoint seat_allowed_units without composite-PK collisions
INSERT OR IGNORE INTO seat_allowed_units (seat_code, org_unit_id)
SELECT seat_code, CASE org_unit_id
  WHEN 'CBSDD' THEN 'CBSD'
  WHEN 'PSDD'  THEN 'PSD'
  WHEN 'PNSDD' THEN 'PNSD'
  WHEN 'RSDD'  THEN 'RSD'
END
FROM seat_allowed_units
WHERE org_unit_id IN ('CBSDD', 'PSDD', 'PNSDD', 'RSDD');

DELETE FROM seat_allowed_units
WHERE org_unit_id IN ('CBSDD', 'PSDD', 'PNSDD', 'RSDD');

-- Repoint calendar slots and scoring records
UPDATE post_slots
SET org_unit_id = CASE org_unit_id
  WHEN 'CBSDD' THEN 'CBSD'
  WHEN 'PSDD'  THEN 'PSD'
  WHEN 'PNSDD' THEN 'PNSD'
  WHEN 'RSDD'  THEN 'RSD'
END
WHERE org_unit_id IN ('CBSDD', 'PSDD', 'PNSDD', 'RSDD');

UPDATE scoring_members
SET org_unit_id = CASE org_unit_id
  WHEN 'CBSDD' THEN 'CBSD'
  WHEN 'PSDD'  THEN 'PSD'
  WHEN 'PNSDD' THEN 'PNSD'
  WHEN 'RSDD'  THEN 'RSD'
END
WHERE org_unit_id IN ('CBSDD', 'PSDD', 'PNSDD', 'RSDD');

UPDATE scoring_events
SET org_unit_id = CASE org_unit_id
  WHEN 'CBSDD' THEN 'CBSD'
  WHEN 'PSDD'  THEN 'PSD'
  WHEN 'PNSDD' THEN 'PNSD'
  WHEN 'RSDD'  THEN 'RSD'
END
WHERE org_unit_id IN ('CBSDD', 'PSDD', 'PNSDD', 'RSDD');

-- Remove legacy Director-suffixed org_units rows
DELETE FROM org_units WHERE id IN ('CBSDD', 'PSDD', 'PNSDD', 'RSDD');
