-- PA portal hardening: managed-client email dedupe, CHECK constraints, drop reverse FKs.

-- ---------------------------------------------------------------------------
-- pa_managed_clients.email_normalized + dedupe existing rows
-- ---------------------------------------------------------------------------
ALTER TABLE pa_managed_clients
  ADD COLUMN IF NOT EXISTS email_normalized VARCHAR(255);

UPDATE pa_managed_clients
SET email_normalized = LOWER(TRIM(email))
WHERE email IS NOT NULL
  AND TRIM(email) <> ''
  AND (email_normalized IS NULL OR email_normalized = '');

-- Reassign orders/submissions/requests from duplicate managed clients → canonical (oldest row).
WITH canon AS (
  SELECT DISTINCT ON (pa_client_id, email_normalized)
    id AS keep_id,
    pa_client_id,
    email_normalized
  FROM pa_managed_clients
  WHERE email_normalized IS NOT NULL
    AND email_normalized <> ''
  ORDER BY pa_client_id, email_normalized, created_at ASC, id ASC
),
dupes AS (
  SELECT mc.id AS dupe_id, c.keep_id
  FROM pa_managed_clients mc
  INNER JOIN canon c
    ON mc.pa_client_id = c.pa_client_id
   AND mc.email_normalized = c.email_normalized
  WHERE mc.id <> c.keep_id
)
UPDATE orders o
SET managed_client_id = d.keep_id, updated_at = NOW()
FROM dupes d
WHERE o.managed_client_id = d.dupe_id;

WITH canon AS (
  SELECT DISTINCT ON (pa_client_id, email_normalized)
    id AS keep_id,
    pa_client_id,
    email_normalized
  FROM pa_managed_clients
  WHERE email_normalized IS NOT NULL
    AND email_normalized <> ''
  ORDER BY pa_client_id, email_normalized, created_at ASC, id ASC
),
dupes AS (
  SELECT mc.id AS dupe_id, c.keep_id
  FROM pa_managed_clients mc
  INNER JOIN canon c
    ON mc.pa_client_id = c.pa_client_id
   AND mc.email_normalized = c.email_normalized
  WHERE mc.id <> c.keep_id
)
UPDATE order_form_submissions ofs
SET managed_client_id = d.keep_id
FROM dupes d
WHERE ofs.managed_client_id = d.dupe_id;

WITH canon AS (
  SELECT DISTINCT ON (pa_client_id, email_normalized)
    id AS keep_id,
    pa_client_id,
    email_normalized
  FROM pa_managed_clients
  WHERE email_normalized IS NOT NULL
    AND email_normalized <> ''
  ORDER BY pa_client_id, email_normalized, created_at ASC, id ASC
),
dupes AS (
  SELECT mc.id AS dupe_id, c.keep_id
  FROM pa_managed_clients mc
  INNER JOIN canon c
    ON mc.pa_client_id = c.pa_client_id
   AND mc.email_normalized = c.email_normalized
  WHERE mc.id <> c.keep_id
)
UPDATE order_form_requests ofr
SET managed_client_id = d.keep_id, updated_at = NOW()
FROM dupes d
WHERE ofr.managed_client_id = d.dupe_id;

WITH canon AS (
  SELECT DISTINCT ON (pa_client_id, email_normalized)
    id AS keep_id,
    pa_client_id,
    email_normalized
  FROM pa_managed_clients
  WHERE email_normalized IS NOT NULL
    AND email_normalized <> ''
  ORDER BY pa_client_id, email_normalized, created_at ASC, id ASC
),
dupes AS (
  SELECT mc.id AS dupe_id
  FROM pa_managed_clients mc
  INNER JOIN canon c
    ON mc.pa_client_id = c.pa_client_id
   AND mc.email_normalized = c.email_normalized
  WHERE mc.id <> c.keep_id
)
DELETE FROM pa_managed_clients mc
USING dupes d
WHERE mc.id = d.dupe_id;

CREATE UNIQUE INDEX IF NOT EXISTS uq_pa_managed_clients_pa_email_normalized
  ON pa_managed_clients(pa_client_id, email_normalized)
  WHERE email_normalized IS NOT NULL AND email_normalized <> '';

-- ---------------------------------------------------------------------------
-- CHECK constraints
-- ---------------------------------------------------------------------------
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_ownership_type_check;
ALTER TABLE orders
  ADD CONSTRAINT orders_ownership_type_check
  CHECK (ownership_type IN ('crm', 'pa'));

ALTER TABLE order_form_requests DROP CONSTRAINT IF EXISTS order_form_requests_request_type_check;
ALTER TABLE order_form_requests
  ADD CONSTRAINT order_form_requests_request_type_check
  CHECK (request_type IN ('order_form', 'onboarding_form'));

ALTER TABLE order_form_requests DROP CONSTRAINT IF EXISTS order_form_requests_source_check;
ALTER TABLE order_form_requests
  ADD CONSTRAINT order_form_requests_source_check
  CHECK (source IN ('crm', 'pa_portal'));

-- ---------------------------------------------------------------------------
-- Drop redundant reverse FKs (canonical link: pa_clients.lead_id / client_id)
-- ---------------------------------------------------------------------------
ALTER TABLE leads DROP COLUMN IF EXISTS pa_client_id;
ALTER TABLE clients DROP COLUMN IF EXISTS pa_client_id;

COMMENT ON COLUMN pa_managed_clients.email_normalized IS 'Lowercase trimmed email for dedupe per PA firm (UNIQUE with pa_client_id when set).';
