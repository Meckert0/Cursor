-- Reviewed contact list for the main VPC catalog. Requires 035_contact_code.sql.
-- Run as a single statement. Only the three explicitly retired parts are removed.
DO $catalog$
DECLARE
  actor CONSTANT text := 'contact-code-catalog';
  retired CONSTANT text[] := ARRAY['610103140','610103184','610104142'];
  split CONSTANT text[] := ARRAY['610115131','610115132','610116127'];
BEGIN
  SET LOCAL lock_timeout = '5s';
  CREATE TEMP TABLE reviewed_contacts (
    pn text PRIMARY KEY, awg text NOT NULL, gender text NOT NULL,
    code text UNIQUE NOT NULL CHECK (code ~ '^[0-9]{3}$')
  ) ON COMMIT DROP;

  INSERT INTO reviewed_contacts VALUES
    ('610102109', 'SF142B, RG142', 'RECEIVER', '384'),
    ('610102110', 'SF142B, RG142', 'ITA', '383'),
    ('610102132', 'sm59/U, Belden 1855A', 'ITA', '411'),
    ('610102133', 'sm59/U, Belden 1855A', 'RECEIVER', '412'),
    ('610149101', '2', 'RECEIVER', '221'),
    ('610150101', '2', 'ITA', '222'),
    ('610140101', 'RG316', 'RECEIVER', '362'),
    ('610140102', 'RG178', 'RECEIVER', '364'),
    ('610140103', 'RG179', 'RECEIVER', '366'),
    ('610140104', 'RG316 DS', 'RECEIVER', '368'),
    ('610140108', 'FLEX405', 'RECEIVER', '371'),
    ('610141101', 'RG316', 'ITA', '361'),
    ('610141102', 'RG178', 'ITA', '363'),
    ('610141103', 'RG179', 'ITA', '365'),
    ('610141104', 'RG316 DS', 'ITA', '367'),
    ('610141108', 'FLEX405', 'ITA', '372'),
    ('610142101', '12, 14', 'RECEIVER', '252'),
    ('610143101', '12, 14', 'ITA', '251'),
    ('610103115', 'RG316', 'ITA', '331'),
    ('610103130', 'RG178', 'ITA', '333'),
    ('610103136', '24 T/P', 'ITA', '335'),
    ('610103152', 'RG316 DS', 'ITA', '351'),
    ('610103157', 'RG178', 'ITA', '340'),
    ('610103161', '24 T/P, 26 T/P', 'ITA', '337'),
    ('610103166', '24', 'ITA', '342'),
    ('610103172', '22', 'ITA', '341'),
    ('610104114', 'RG316', 'RECEIVER', '332'),
    ('610104141', 'RG178', 'RECEIVER', '334'),
    ('610104149', 'RG316 DS', 'RECEIVER', '352'),
    ('610115124', '8, 12, 14, 16', 'ITA', '235'),
    ('610115125', '8, 12, 14, 16', 'ITA', '231'),
    ('610115127', '8', 'ITA', '239'),
    ('610115128', '8', 'ITA', '233'),
    ('610115129', '12, 14', 'ITA', '237'),
    ('610115130', '12, 14', 'ITA', '241'),
    ('610115131', '16, 18', 'ITA', '243'),
    ('610115131CMA', '20, 22, 24', 'ITA', '238'),
    ('610115132', '16, 18', 'ITA', '244'),
    ('610115132CMA', '20, 22, 24', 'ITA', '240'),
    ('610116112', '8, 12, 14, 16', 'RECEIVER', '234'),
    ('610116124', '8', 'RECEIVER', '236'),
    ('610116125', '12, 14', 'RECEIVER', '232'),
    ('610116127', '16, 18', 'RECEIVER', '242'),
    ('610116127CMA', '20, 22, 24', 'RECEIVER', '245'),
    ('610138109', '22, 24', 'ITA', '121'),
    ('610138112', '26, 28, 30', 'ITA', '123'),
    ('610138116', '22, 24, 26, 28', 'RECEIVER', '122'),
    ('610138216', '22, 24, 26, 28', 'RECEIVER', '124'),
    ('610110101', '20, 22, 24', 'RECEIVER', '104'),
    ('610110108', '20, 22, 24', 'ITA', '103'),
    ('610110128', '14, 16, 18', 'RECEIVER', '102'),
    ('610110129', '14, 16, 18', 'ITA', '101'),
    ('610110167', '26, 28', 'RECEIVER', '106'),
    ('610110169', '26, 28', 'ITA', '105'),
    ('610110172', '14, 16, 18', 'ITA', '109'),
    ('610110177', '14, 16, 18', 'RECEIVER', '111'),
    ('610113144', '22, 24', 'RECEIVER', '402'),
    ('610113145', '22 ST/P, 24 ST/P', 'ITA', '401');

  IF (SELECT count(*) FROM reviewed_contacts) <> 58 OR
     (SELECT count(*) FROM reviewed_contacts r JOIN parts p ON p.part_number = r.pn
      JOIN contacts c ON c.part_id = p.id
      WHERE r.pn NOT LIKE '%CMA' AND p.category = 'contact' AND p.is_active
        AND p.is_reviewed AND NOT p.is_archived AND p.id = 'prt-contact-' || r.pn) <> 55 THEN
    RAISE EXCEPTION 'Expected the 55 retained VPC contacts';
  END IF;
  IF EXISTS (SELECT 1 FROM design_revisions WHERE snapshot::text ~ '610103140|610103184|610104142') THEN
    RAISE EXCEPTION 'A saved design references a retired contact';
  END IF;

  -- Preserve existing identities and keep the CMA variants separate.
  INSERT INTO parts (id, category, part_number, family, description, part_type, side,
    is_active, is_reviewed, reviewed_by_user_id, reviewed_at, stock_status,
    created_by_user_id, created_at, last_edited_by_user_id, last_edited_at, updated_at)
  SELECT base.id || 'cma', 'contact', r.pn, base.family, base.description || ', CMA',
    'CONTACT', r.gender, true, true, actor, now(), 'unknown', actor, now(), actor, now(), now()
  FROM parts base JOIN reviewed_contacts r ON r.pn = base.part_number || 'CMA'
  WHERE base.category = 'contact' AND base.part_number = ANY(split)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO contacts (part_id, contact_code, gender, awg, accepted_gauges_json,
    accepted_awg_min, accepted_awg_max)
  SELECT 'prt-contact-' || lower(pn), code, gender, awg, to_jsonb(string_to_array(awg, ', ')),
    CASE WHEN awg ~ '^[0-9, ]+$' THEN split_part(awg, ', ', 1)::int END,
    CASE WHEN awg ~ '^[0-9, ]+$' THEN split_part(awg, ', ', -1)::int END
  FROM reviewed_contacts
  ON CONFLICT (part_id) DO UPDATE SET
    contact_code = EXCLUDED.contact_code, gender = EXCLUDED.gender, awg = EXCLUDED.awg,
    accepted_gauges_json = EXCLUDED.accepted_gauges_json,
    accepted_awg_min = EXCLUDED.accepted_awg_min, accepted_awg_max = EXCLUDED.accepted_awg_max;

  UPDATE parts p SET side = r.gender, last_edited_by_user_id = actor, last_edited_at = now(), updated_at = now(),
    notes = CASE WHEN p.part_number = ANY(split) AND p.notes = 'Active in provided contact sheet; PP/CMA variants shown.'
      THEN NULL ELSE p.notes END
  FROM reviewed_contacts r WHERE p.category = 'contact' AND p.part_number = r.pn AND p.id = 'prt-contact-' || lower(r.pn);

  INSERT INTO part_aliases (part_id, code_system, code)
  SELECT 'prt-contact-' || lower(pn), 'contact_3digit', code FROM reviewed_contacts
  ON CONFLICT (code_system, code) DO NOTHING;

  -- Split the legacy gauge profiles and their canonical equivalents.
  INSERT INTO compatibility_groups (id, parent_part_id, relationship_type, position_type,
    parent_positions_json, status, source, source_status, extra_json)
  SELECT g.id || '-cma', p.id || 'cma', g.relationship_type, g.position_type,
    g.parent_positions_json, g.status, actor, g.source_status, jsonb_build_object('gauges', c.accepted_gauges_json)
  FROM parts p JOIN compatibility_groups g ON g.parent_part_id = p.id
    JOIN contacts c ON c.part_id = p.id || 'cma'
  WHERE p.category = 'contact' AND p.part_number = ANY(split) AND g.relationship_type = 'WIRE_COMPATIBILITY'
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO part_relationships (id, parent_part_id, relationship_type, position_type,
    parent_positions_json, status, source_status, extra_json)
  SELECT id, parent_part_id, relationship_type, position_type, parent_positions_json, status, source_status, extra_json
  FROM compatibility_groups WHERE source = actor AND relationship_type = 'WIRE_COMPATIBILITY'
  ON CONFLICT (id) DO NOTHING;

  UPDATE compatibility_groups g SET extra_json = g.extra_json || jsonb_build_object('gauges', c.accepted_gauges_json),
    updated_at = now()
  FROM contacts c JOIN parts p ON p.id = c.part_id
  WHERE p.part_number = ANY(split) AND g.parent_part_id = p.id AND g.relationship_type = 'WIRE_COMPATIBILITY';
  UPDATE part_relationships rel SET extra_json = g.extra_json
  FROM compatibility_groups g JOIN parts p ON p.id = g.parent_part_id
  WHERE p.part_number = ANY(split) AND g.relationship_type = 'WIRE_COMPATIBILITY' AND rel.id = g.id;

  -- Carry the same allowed module positions across the gauge split.
  INSERT INTO compatibility_targets (group_id, target_part_id)
  SELECT t.group_id, p.id || 'cma' FROM compatibility_targets t
    JOIN parts p ON p.id = t.target_part_id JOIN compatibility_groups g ON g.id = t.group_id
  WHERE p.category = 'contact' AND p.part_number = ANY(split)
    AND g.relationship_type = 'CONTACT_ALLOWED' AND g.status = 'allowed'
  ON CONFLICT DO NOTHING;
  INSERT INTO module_contact_compat (module_part_id, contact_part_id, status, source, notes)
  SELECT m.module_part_id, p.id || 'cma', m.status, m.source, m.notes
  FROM module_contact_compat m JOIN parts p ON p.id = m.contact_part_id
  WHERE p.part_number = ANY(split)
  ON CONFLICT DO NOTHING;

  DELETE FROM compatibility_targets t USING parts p, compatibility_groups g
  WHERE t.target_part_id = p.id AND g.id = t.group_id AND g.relationship_type = 'CONTACT_ALLOWED'
    AND p.category = 'contact' AND p.part_number = ANY(retired) AND p.id = 'prt-contact-' || p.part_number;
  DELETE FROM parts WHERE category = 'contact' AND part_number = ANY(retired)
    AND id = 'prt-contact-' || part_number AND family = 'Mini Coax';

  -- Keep the pre-032 compatibility lists in sync for the affected modules.
  UPDATE part_relationships rel SET compatible_parts = x.numbers
  FROM (
    SELECT t.group_id, string_agg(p.part_number, ',' ORDER BY p.part_number) AS numbers
    FROM compatibility_targets t JOIN parts p ON p.id = t.target_part_id
    GROUP BY t.group_id HAVING bool_or(p.part_number = ANY(split))
  ) x WHERE rel.id = x.group_id AND rel.relationship_type = 'CONTACT_ALLOWED';

  IF (SELECT count(*) FROM reviewed_contacts r JOIN parts p ON p.part_number = r.pn
    JOIN contacts c ON c.part_id = p.id
    JOIN part_aliases a ON a.part_id = p.id AND a.code_system = 'contact_3digit' AND a.code = r.code
    WHERE p.category = 'contact' AND p.is_reviewed AND p.is_active AND NOT p.is_archived
      AND c.contact_code = r.code AND c.awg = r.awg AND p.side = r.gender AND c.gender = r.gender
      AND c.accepted_gauges_json = to_jsonb(string_to_array(r.awg, ', '))) <> 58
    OR EXISTS (SELECT 1 FROM parts WHERE category = 'contact' AND part_number = ANY(retired))
    OR EXISTS (SELECT 1 FROM part_relationships WHERE compatible_parts ~ '610103140|610103184|610104142')
    OR (SELECT count(*) FROM compatibility_targets t JOIN parts p ON p.id = t.target_part_id
      WHERE p.category = 'contact' AND p.part_number IN ('610115131CMA','610115132CMA','610116127CMA')) <> 9 THEN
    RAISE EXCEPTION 'Contact catalog or compatibility verification failed';
  END IF;
END
$catalog$;
