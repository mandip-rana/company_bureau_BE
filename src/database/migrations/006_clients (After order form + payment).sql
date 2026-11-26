CREATE TABLE clients (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

  client_code VARCHAR(20) UNIQUE,

  enquiry_id BIGINT REFERENCES enquiries(id),

  company_name VARCHAR(255),
  primary_contact_name VARCHAR(200),
  email VARCHAR(255),
  phone VARCHAR(50),

  converted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

  aml_status VARCHAR(50) DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);