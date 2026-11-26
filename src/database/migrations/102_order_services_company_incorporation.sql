-- Optional CRO / incorporation metadata on order service line items.
ALTER TABLE order_services
  ADD COLUMN IF NOT EXISTS company_no VARCHAR(64) NULL,
  ADD COLUMN IF NOT EXISTS date_of_incorporation DATE NULL;
