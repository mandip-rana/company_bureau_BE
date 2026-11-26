-- Align enquiry service junction tables to UUID enquiry_id / option_id (matches enquiries + dropdown_options).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
DECLARE
  enquiries_id_type text;
  options_id_type text;
BEGIN
  SELECT data_type INTO enquiries_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'enquiries' AND column_name = 'id';

  SELECT data_type INTO options_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'dropdown_options' AND column_name = 'id';

  IF enquiries_id_type IS DISTINCT FROM 'uuid' THEN
    RAISE EXCEPTION 'Migration 170 requires enquiries.id to be UUID (found %)', enquiries_id_type;
  END IF;
  IF options_id_type IS DISTINCT FROM 'uuid' THEN
    RAISE EXCEPTION 'Migration 170 requires dropdown_options.id to be UUID (found %)', options_id_type;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION migrate_enquiry_service_junction_to_uuid(p_table text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  enquiry_col_type text;
  option_col_type text;
BEGIN
  IF p_table NOT IN (
    'enquiry_service_categories',
    'enquiry_service_types',
    'enquiry_sub_services'
  ) THEN
    RAISE EXCEPTION 'Unsupported junction table: %', p_table;
  END IF;

  SELECT data_type INTO enquiry_col_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = p_table AND column_name = 'enquiry_id';

  IF enquiry_col_type IS NULL THEN
    RAISE NOTICE '% not found; skipping', p_table;
    RETURN;
  END IF;

  IF enquiry_col_type = 'uuid' THEN
    SELECT data_type INTO option_col_type
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = p_table AND column_name = 'option_id';
    IF option_col_type = 'uuid' THEN
      RETURN;
    END IF;
  END IF;

  EXECUTE format(
    'ALTER TABLE %I ADD COLUMN IF NOT EXISTS enquiry_id_uuid UUID, ADD COLUMN IF NOT EXISTS option_id_uuid UUID',
    p_table
  );

  EXECUTE format(
    'UPDATE %I j SET enquiry_id_uuid = e.id FROM enquiries e WHERE j.enquiry_id_uuid IS NULL AND e.id::text = j.enquiry_id::text',
    p_table
  );

  EXECUTE format(
    'UPDATE %I j SET option_id_uuid = o.id FROM dropdown_options o WHERE j.option_id_uuid IS NULL AND o.id::text = j.option_id::text',
    p_table
  );

  EXECUTE format('DELETE FROM %I WHERE enquiry_id_uuid IS NULL OR option_id_uuid IS NULL', p_table);

  EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I_enquiry_id_fkey', p_table, p_table);
  EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I_option_id_fkey', p_table, p_table);
  EXECUTE format(
    'ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I_enquiry_id_option_id_key',
    p_table,
    p_table
  );

  EXECUTE format('ALTER TABLE %I DROP COLUMN IF EXISTS enquiry_id', p_table);
  EXECUTE format('ALTER TABLE %I DROP COLUMN IF EXISTS option_id', p_table);

  EXECUTE format('ALTER TABLE %I RENAME COLUMN enquiry_id_uuid TO enquiry_id', p_table);
  EXECUTE format('ALTER TABLE %I RENAME COLUMN option_id_uuid TO option_id', p_table);

  EXECUTE format('ALTER TABLE %I ALTER COLUMN enquiry_id SET NOT NULL', p_table);
  EXECUTE format('ALTER TABLE %I ALTER COLUMN option_id SET NOT NULL', p_table);

  EXECUTE format(
    'ALTER TABLE %I ADD CONSTRAINT %I_enquiry_id_fkey FOREIGN KEY (enquiry_id) REFERENCES enquiries(id) ON DELETE CASCADE',
    p_table,
    p_table
  );
  EXECUTE format(
    'ALTER TABLE %I ADD CONSTRAINT %I_option_id_fkey FOREIGN KEY (option_id) REFERENCES dropdown_options(id) ON DELETE CASCADE',
    p_table,
    p_table
  );
  EXECUTE format(
    'ALTER TABLE %I ADD CONSTRAINT %I_enquiry_id_option_id_key UNIQUE (enquiry_id, option_id)',
    p_table,
    p_table
  );

  EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%s_enquiry_id ON %I (enquiry_id)', p_table, p_table);
  EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%s_option_id ON %I (option_id)', p_table, p_table);
END;
$$;

SELECT migrate_enquiry_service_junction_to_uuid('enquiry_service_categories');
SELECT migrate_enquiry_service_junction_to_uuid('enquiry_service_types');
SELECT migrate_enquiry_service_junction_to_uuid('enquiry_sub_services');

DROP FUNCTION migrate_enquiry_service_junction_to_uuid(text);
