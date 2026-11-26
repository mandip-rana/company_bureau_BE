-- Stores each "Send Order Form" action: subject, body, lead, selected order form IDs, mailbox used.
CREATE TABLE sent_order_forms (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lead_id BIGINT NOT NULL,
  subject VARCHAR(500) NOT NULL,
  body TEXT NOT NULL,
  form_ids BIGINT[] NOT NULL DEFAULT '{}',
  mailbox_id INT NOT NULL,
  sent_by_user_id INT,
  sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
