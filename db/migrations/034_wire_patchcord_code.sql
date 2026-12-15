-- A patchcord code is an identifier. Keep leading zeros and allow other wires to have no code.
ALTER TABLE wires ADD COLUMN IF NOT EXISTS patchcord_code TEXT
  CHECK (patchcord_code ~ '^[0-9]{3}$');

-- Only the reviewed wire catalog assigned these aliases as patchcord codes.
-- An imported part can have several legacy codes, so never guess its primary code.
UPDATE wires w
SET patchcord_code = reviewed.code
FROM (
  SELECT a.part_id, min(a.code) AS code
  FROM part_aliases a
  JOIN parts p ON p.id = a.part_id
  WHERE p.category = 'wire' AND p.created_by_user_id = 'wire-diameter-catalog'
    AND p.part_type = 'WIRE' AND p.is_active AND p.is_reviewed AND NOT p.is_archived
    AND a.code_system = 'wire_3digit' AND a.code ~ '^[0-9]{3}$'
  GROUP BY a.part_id
  HAVING count(*) = 1
) reviewed
WHERE w.part_id = reviewed.part_id AND w.patchcord_code IS NULL;
