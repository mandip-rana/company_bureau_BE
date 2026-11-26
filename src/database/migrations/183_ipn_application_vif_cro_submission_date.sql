-- IPN Application AOS: VIF submission date to CRO (snapshot only; no portfolio).

ALTER TABLE additional_one_off_service_snapshots
  ADD COLUMN IF NOT EXISTS vif_cro_submission_date DATE;

COMMENT ON COLUMN additional_one_off_service_snapshots.vif_cro_submission_date IS
  'IPN Application AOS: date the VIF was submitted to the CRO.';
