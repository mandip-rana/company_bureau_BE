CREATE TYPE lead_status_enum AS ENUM (
  'New Lead',
  'Contacted',
  'Order Form Sent',
  'Order Form Received',
  'Payment Received',
  'Converted'
);

CREATE TABLE IF NOT EXISTS teams (
  id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ DEFAULT now()
);

INSERT INTO teams (name) VALUES
  ('Sales(Default)'),
  ('Formation'),
  ('Cosec'),
  ('None')
ON CONFLICT (name) DO NOTHING;

CREATE TABLE enquiries (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

  lead_code VARCHAR(20) UNIQUE,

  company_name VARCHAR(255) DEFAULT 'TBD',
  first_name VARCHAR(100),
  last_name VARCHAR(100),

  email VARCHAR(255),
  phone VARCHAR(50),

  source VARCHAR(100),
  form_source VARCHAR(100),
  service_interested VARCHAR(100),

  type VARCHAR(100) DEFAULT 'Company Formation',

  source_website VARCHAR(255) DEFAULT 'companybureau.in',
  decision_timeframe VARCHAR(50) DEFAULT '1-3 month',
  description TEXT DEFAULT 'New Lead from Website',
  department_id INT REFERENCES teams(id),

  status lead_status_enum DEFAULT 'New Lead',
  status_updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

  assigned_to_user_id INT REFERENCES users(id),
  assigned_by_user_id INT REFERENCES users(id),
  is_auto_assigned BOOLEAN DEFAULT false,

  rating CHAR(1),

  last_contact_at TIMESTAMP,
  followup_date DATE,
  followup_email_sent BOOLEAN DEFAULT false,

  created_via VARCHAR(50), -- email, manual, import
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);