-- Section 137 Bond AOS order-form intake (additional_one_off_service_snapshots).

ALTER TABLE additional_one_off_service_snapshots
  ADD COLUMN IF NOT EXISTS bond_director_name VARCHAR(255);

COMMENT ON COLUMN additional_one_off_service_snapshots.bond_director_name IS
  'Section 137 Bond AOS: director name the bond is for (order form director_name).';

CREATE INDEX IF NOT EXISTS idx_additional_one_off_snapshots_section_137_bond_service_key
  ON additional_one_off_service_snapshots(service_key)
  WHERE service_key = 'section_137_bond_aos';

UPDATE additional_one_off_service_snapshots s
SET
  bond_director_name = NULLIF(TRIM(s.meta_json ->> 'director_name'), ''),
  special_instructions = CASE
    WHEN LOWER(TRIM(COALESCE(s.meta_json ->> 'special_instructions', ''))) IN (
      '', 'na', 'n/a', 'n.a.', 'none', 'nil', '-', 'not available'
    ) THEN NULL
    ELSE COALESCE(s.special_instructions, NULLIF(TRIM(s.meta_json ->> 'special_instructions'), ''))
  END
WHERE s.service_key = 'section_137_bond_aos';
