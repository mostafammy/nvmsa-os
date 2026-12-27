-- Align standing committee accent_token values with official IFMSA Brand Manual colors
-- (Dark-OS WCAG AA mappings: SCOME Black -> slate, SCORP Green -> green, SCORA Red -> red,
--  SCOPH Orange -> orange, SCOPE Cyan/Blue -> sky, SCORE Dark/Royal Blue -> blue)
UPDATE org_units SET accent_token = 'orange', updated_at = '2026-12-27T00:00:00.000Z' WHERE id = 'SCOPH';
UPDATE org_units SET accent_token = 'green',  updated_at = '2026-12-27T00:00:00.000Z' WHERE id = 'SCORP';
UPDATE org_units SET accent_token = 'slate',  updated_at = '2026-12-27T00:00:00.000Z' WHERE id = 'SCOME';
UPDATE org_units SET accent_token = 'red',    updated_at = '2026-12-27T00:00:00.000Z' WHERE id = 'SCORA';
UPDATE org_units SET accent_token = 'sky',    updated_at = '2026-12-27T00:00:00.000Z' WHERE id = 'SCOPE';
UPDATE org_units SET accent_token = 'blue',   updated_at = '2026-12-27T00:00:00.000Z' WHERE id = 'SCORE';
