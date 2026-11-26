-- PA onboarding: each send of reliance letter + onboarding form (files from brochure_files folder "onboarding").
CREATE TABLE sent_reliance_letter (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lead_id BIGINT NOT NULL,
  subject VARCHAR(500) NOT NULL,
  body TEXT NOT NULL,
  onboarding_form_id BIGINT,
  reliance_letter_id BIGINT,
  mailbox_id INT,
  sent_by_user_id INT,
  sent_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
