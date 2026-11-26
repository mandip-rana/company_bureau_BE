-- Align enquiries.rating check with CRM API (lead.validation ALLOWED_RATINGS: A, B, C, D).

ALTER TABLE enquiries DROP CONSTRAINT IF EXISTS enquiries_rating_check;

ALTER TABLE enquiries
  ADD CONSTRAINT enquiries_rating_check
  CHECK (rating IS NULL OR rating IN ('A', 'B', 'C', 'D'));

COMMENT ON COLUMN enquiries.rating IS 'Lead quality rating: A (best) through D. NULL = unrated.';
