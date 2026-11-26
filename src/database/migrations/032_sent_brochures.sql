-- Stores each "Send Brochure" action: subject, body, lead, selected brochure doc IDs, optional order form ID, mailbox used.
CREATE TABLE sent_brochures (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lead_id BIGINT NOT NULL,
  subject VARCHAR(500) NOT NULL,
  body TEXT NOT NULL,
  brochure_ids BIGINT[] NOT NULL DEFAULT '{}',
  order_form_id BIGINT,
  mailbox_id INT,
  sent_by_user_id INT,
  sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Optional FK to leads; keep flexible for reporting
-- ALTER TABLE sent_brochures ADD CONSTRAINT fk_sent_brochures_lead FOREIGN KEY (lead_id) REFERENCES leads(id);
