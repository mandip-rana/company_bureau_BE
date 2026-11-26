-- Drop value column from dropdown_options and make label the unique key per category.

ALTER TABLE dropdown_options
  DROP CONSTRAINT IF EXISTS unique_option_per_category;

ALTER TABLE dropdown_options
  DROP COLUMN IF EXISTS value;

ALTER TABLE dropdown_options
  ADD CONSTRAINT unique_option_per_category_label
  UNIQUE (category_id, label);

