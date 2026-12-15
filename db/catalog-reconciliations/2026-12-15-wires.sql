-- Reviewed wire catalog for main. One atomic, repeatable data change on schema 032.
-- wire_3digit is the existing unique (code_system, code) lookup used by CPQ.
DO $catalog$
DECLARE
  actor CONSTANT text := 'wire-diameter-catalog';
BEGIN
  SET LOCAL lock_timeout = '5s';
  CREATE TEMP TABLE reviewed_wires (
    pn text PRIMARY KEY CHECK (pn ~ '^[0-9]{6}$'),
    awg text,
    dia double precision NOT NULL CHECK (dia > 0),
    color text NOT NULL,
    patchcord_code text UNIQUE NOT NULL CHECK (patchcord_code ~ '^[0-9]{3}$'),
    wire_type text NOT NULL,
    construction text NOT NULL,
    family text NOT NULL
  ) ON COMMIT DROP;

  INSERT INTO reviewed_wires VALUES
    ('888527', '2', 0.486, 'Black', '001', 'single', 'single', 'Single'),
    ('845729', '2', 0.486, 'White', '902', 'single', 'single', 'Single'),
    ('270763', '8', 0.26, 'Black', '008', 'single', 'single', 'Teflon'),
    ('270733', '8', 0.26, 'White', '908', 'single', 'single', 'Teflon'),
    ('269247', '10', 0.194, 'Black', '010', 'single', 'single', 'Teflon'),
    ('019920', '10', 0.194, 'White', '910', 'single', 'single', 'Teflon'),
    ('019810', '12', 0.159, 'Black', '012', 'single', 'single', 'Teflon'),
    ('019910', '12', 0.159, 'White', '912', 'single', 'single', 'Teflon'),
    ('270408', '14', 0.141, 'Black', '014', 'single', 'single', 'Teflon'),
    ('260848', '14', 0.141, 'White', '914', 'single', 'single', 'Teflon'),
    ('019601', '16', 0.087, 'Black', '016', 'single', 'single', 'Teflon'),
    ('019600', '16', 0.087, 'White', '916', 'single', 'single', 'Teflon'),
    ('951260', '18', 0.074, 'Black', '018', 'single', 'single', 'Teflon'),
    ('019605', '18', 0.074, 'White', '918', 'single', 'single', 'Teflon'),
    ('021311', '20', 0.062, 'Black', '020', 'single', 'single', 'Teflon'),
    ('021310', '20', 0.062, 'White', '920', 'single', 'single', 'Teflon'),
    ('038037', '22', 0.056, 'Black', '022', 'single', 'single', 'Teflon'),
    ('038033', '22', 0.056, 'White', '922', 'single', 'single', 'Teflon'),
    ('019100', '24', 0.049, 'Black', '024', 'single', 'single', 'Teflon'),
    ('021800', '24', 0.049, 'White', '924', 'single', 'single', 'Teflon'),
    ('024425', '26', 0.044, 'Black', '026', 'single', 'single', 'Teflon'),
    ('019210', '26', 0.044, 'White', '926', 'single', 'single', 'Teflon'),
    ('019211', '28', 0.049, 'Black', '028', 'single', 'single', 'Teflon'),
    ('261108', '28', 0.049, 'White', '928', 'single', 'single', 'Teflon'),
    ('224304', '30', 0.037, 'Black', '030', 'single', 'single', 'Teflon'),
    ('224303', '30', 0.037, 'White', '930', 'single', 'single', 'Teflon'),
    ('444071', '8', 0.52, 'White/Black', '450', 'T/P', 'twisted_pair', 'Twisted pair'),
    ('224101', '10', 0.388, 'White/Black', '454', 'T/P', 'twisted_pair', 'Twisted pair'),
    ('224122', '12', 0.318, 'White/Black', '457', 'T/P', 'twisted_pair', 'Twisted pair'),
    ('613144', '14', 0.204, 'White/Black', '459', 'T/P', 'twisted_pair', 'Twisted pair'),
    ('224161', '16', 0.174, 'White/Black', '461', 'T/P', 'twisted_pair', 'Twisted pair'),
    ('224183', '18', 0.148, 'White/Black', '463', 'T/P', 'twisted_pair', 'Twisted pair'),
    ('224201', '20', 0.128, 'White/Black', '464', 'T/P', 'twisted_pair', 'Twisted pair'),
    ('133025', '22', 0.112, 'White/Black', '489', 'T/P', 'twisted_pair', 'Twisted pair'),
    ('224241', '24', 0.098, 'White/Black', '465', 'T/P', 'twisted_pair', 'Twisted pair'),
    ('224261', '26', 0.088, 'White/Black', '466', 'T/P', 'twisted_pair', 'Twisted pair'),
    ('224283', '28', 0.08, 'White/Black', '468', 'T/P', 'twisted_pair', 'Twisted pair'),
    ('224305', '30', 0.074, 'White/Black', '471', 'T/P', 'twisted_pair', 'Twisted pair'),
    ('224142', '14', 0.222, 'White/White-Blue', '458', 'ST/P', 'shielded_twisted_pair', 'Shielded twisted pair'),
    ('260859', '16', 0.187, 'White/Black', '417', 'ST/P', 'shielded_twisted_pair', 'Shielded twisted pair'),
    ('224182', '18', 0.171, 'White/White-Blue', '462', 'ST/P', 'shielded_twisted_pair', 'Shielded twisted pair'),
    ('260857', '20', 0.15, 'White/Black', '421', 'ST/P', 'shielded_twisted_pair', 'Shielded twisted pair'),
    ('888177', '22', 0.134, 'White/White-Blue', '492', 'ST/P', 'shielded_twisted_pair', 'Shielded twisted pair'),
    ('259074', '24', 0.12, 'White/White-Blue', '425', 'ST/P', 'shielded_twisted_pair', 'Shielded twisted pair'),
    ('267334', '26', 0.108, 'White/White-Blue', '449', 'ST/P', 'shielded_twisted_pair', 'Shielded twisted pair'),
    ('013450', NULL, 0.075, 'Tan', '178', 'RG-178', 'coax', 'Coax'),
    ('036700', NULL, 0.105, 'Tan', '179', 'RG-179', 'coax', 'Coax'),
    ('036600', NULL, 0.103, 'Tan', '116', 'RG-316', 'coax', 'Coax');

  -- Never repurpose a user part, a draft edited by a person, or an archived identity.
  IF EXISTS (
    SELECT 1 FROM reviewed_wires r
    JOIN parts p ON p.id = 'prt-wire-' || r.pn OR (p.category = 'wire' AND btrim(p.part_number) = r.pn)
    WHERE p.id <> 'prt-wire-' || r.pn OR p.category <> 'wire' OR p.part_number <> r.pn
       OR p.is_archived OR NOT p.is_active OR p.created_by_user_id <> actor OR p.last_edited_by_user_id <> actor
  ) THEN
    RAISE EXCEPTION 'Wire identity or ownership changed. Recheck the catalog before applying.';
  END IF;

  INSERT INTO parts (id, category, part_number, part_type, family, description,
                     is_active, is_reviewed, reviewed_by_user_id, reviewed_at, stock_status,
                     created_by_user_id, created_at, last_edited_by_user_id, last_edited_at, updated_at)
  SELECT 'prt-wire-' || pn, 'wire', pn, 'WIRE', family,
         CASE WHEN construction = 'coax' THEN wire_type
              WHEN construction = 'single' THEN awg || ' AWG ' || color ||
                   CASE WHEN family = 'Teflon' THEN ' (Teflon)' ELSE '' END
              ELSE awg || ' AWG ' || wire_type END,
         true, true, actor, now(), 'unknown', actor, now(), actor, now(), now()
  FROM reviewed_wires
  ON CONFLICT (id) DO NOTHING;

  UPDATE parts p SET part_type = 'WIRE', is_reviewed = true,
    reviewed_by_user_id = coalesce(p.reviewed_by_user_id, actor), reviewed_at = coalesce(p.reviewed_at, now()),
    last_edited_by_user_id = actor, last_edited_at = now(), updated_at = now()
  FROM reviewed_wires r
  WHERE p.id = 'prt-wire-' || r.pn AND (p.part_type IS NULL OR NOT p.is_reviewed);

  INSERT INTO wires (part_id, awg, cable_designation, overall_dia, color, wire_type, construction,
                     insulation_material, number_of_conductors)
  SELECT 'prt-wire-' || pn, awg, CASE WHEN construction = 'coax' THEN wire_type END,
         dia, color, wire_type, construction, CASE WHEN family = 'Teflon' THEN family END,
         CASE WHEN wire_type IN ('T/P', 'ST/P') THEN 2 ELSE 1 END
  FROM reviewed_wires
  ON CONFLICT (part_id) DO UPDATE SET construction = EXCLUDED.construction
    WHERE wires.construction IS NULL;

  INSERT INTO part_aliases (part_id, code_system, code)
  SELECT 'prt-wire-' || pn, 'wire_3digit', patchcord_code FROM reviewed_wires
  ON CONFLICT (code_system, code) DO NOTHING;

  -- An unexpected existing value or an alias owned by another part rolls back the entire update.
  IF (SELECT count(*) FROM reviewed_wires r
      JOIN parts p ON p.id = 'prt-wire-' || r.pn AND p.part_number = r.pn
      JOIN wires w ON w.part_id = p.id
      JOIN part_aliases a ON a.part_id = p.id AND a.code_system = 'wire_3digit' AND a.code = r.patchcord_code
      WHERE p.category = 'wire' AND p.part_type = 'WIRE' AND p.is_active AND p.is_reviewed AND NOT p.is_archived
        AND w.awg IS NOT DISTINCT FROM r.awg AND w.color = r.color AND w.overall_dia = r.dia
        AND w.cable_designation IS NOT DISTINCT FROM CASE WHEN r.construction = 'coax' THEN r.wire_type END
        AND w.wire_type = r.wire_type AND w.construction = r.construction
        AND w.number_of_conductors = CASE WHEN r.wire_type IN ('T/P', 'ST/P') THEN 2 ELSE 1 END
  ) <> 48 THEN
    RAISE EXCEPTION 'Expected 48 exact wire and patchcord code matches. No changes applied.';
  END IF;

  -- Keep old IDs for historical references and older API instances that still seed by part number.
  -- The single 2 AWG reference never distinguished the two colors.
  UPDATE parts p SET is_active = false, last_edited_by_user_id = actor, last_edited_at = now(), updated_at = now()
  FROM wires w
  WHERE p.id = w.part_id AND p.category = 'wire' AND p.part_type = 'WIRE_REFERENCE'
    AND p.id = 'prt-wire-' || lower(p.part_number) AND p.is_active AND NOT p.is_archived
    AND p.created_by_user_id = actor AND p.last_edited_by_user_id = actor AND w.color = 'TBD'
    AND p.part_number IN (
      SELECT CASE WHEN construction = 'coax' THEN 'TBD-' || wire_type
                  WHEN wire_type IN ('T/P', 'ST/P') THEN 'TBD-' || awg || '-AWG-' || replace(wire_type, '/', '')
                  WHEN awg = '2' THEN 'TBD-2-AWG' END
      FROM reviewed_wires
    );
END
$catalog$;
