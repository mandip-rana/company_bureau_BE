-- Enquiry service mappings: service_category, service_type, sub_service
-- Uses dropdown_options as the master table for values.

CREATE TABLE IF NOT EXISTS enquiry_service_categories (
  id BIGSERIAL PRIMARY KEY,
  enquiry_id BIGINT NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  option_id BIGINT NOT NULL REFERENCES dropdown_options(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (enquiry_id, option_id)
);

CREATE INDEX IF NOT EXISTS idx_enquiry_service_categories_enquiry_id
  ON enquiry_service_categories(enquiry_id);

CREATE INDEX IF NOT EXISTS idx_enquiry_service_categories_option_id
  ON enquiry_service_categories(option_id);


CREATE TABLE IF NOT EXISTS enquiry_service_types (
  id BIGSERIAL PRIMARY KEY,
  enquiry_id BIGINT NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  option_id BIGINT NOT NULL REFERENCES dropdown_options(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (enquiry_id, option_id)
);

CREATE INDEX IF NOT EXISTS idx_enquiry_service_types_enquiry_id
  ON enquiry_service_types(enquiry_id);

CREATE INDEX IF NOT EXISTS idx_enquiry_service_types_option_id
  ON enquiry_service_types(option_id);


CREATE TABLE IF NOT EXISTS enquiry_sub_services (
  id BIGSERIAL PRIMARY KEY,
  enquiry_id BIGINT NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  option_id BIGINT NOT NULL REFERENCES dropdown_options(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (enquiry_id, option_id)
);

CREATE INDEX IF NOT EXISTS idx_enquiry_sub_services_enquiry_id
  ON enquiry_sub_services(enquiry_id);

CREATE INDEX IF NOT EXISTS idx_enquiry_sub_services_option_id
  ON enquiry_sub_services(option_id);

