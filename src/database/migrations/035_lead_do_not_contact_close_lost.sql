-- Do not contact, Close Lead (Archived), Lead Lost: enquiries columns + lead_status_events audit table.

-- Enquiries: soft delete (Close Lead / Archived)
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS deleted_on TIMESTAMPTZ;
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS deleted_by_user_id INT REFERENCES users(id);

-- Enquiries: Do not contact
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS do_not_contact BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS do_not_contact_reason TEXT;
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS do_not_contact_at TIMESTAMPTZ;
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS do_not_contact_by_user_id INT REFERENCES users(id);

-- Enquiries: Lead Lost
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS lead_lost BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS lead_lost_reason VARCHAR(150);
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS lead_lost_note TEXT;
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS lead_lost_at TIMESTAMPTZ;
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS lead_lost_by_user_id INT REFERENCES users(id);

-- Audit/history for Do not contact & Lead Lost (per lead)
CREATE TABLE IF NOT EXISTS lead_status_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lead_id BIGINT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  event_type VARCHAR(20) NOT NULL,
  reason TEXT,
  note TEXT,
  lost_reason VARCHAR(150),
  do_not_contact BOOLEAN DEFAULT false,
  created_by_user_id INT REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_lead_status_events_lead_id ON lead_status_events(lead_id);
CREATE INDEX IF NOT EXISTS idx_lead_status_events_event_type ON lead_status_events(event_type);
