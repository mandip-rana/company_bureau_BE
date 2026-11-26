-- Snapshot of order header total invoice at each order-form revision (CRM save).

ALTER TABLE order_form_revision_history
  ADD COLUMN IF NOT EXISTS total_invoice_snapshot NUMERIC(14, 2) NULL;
