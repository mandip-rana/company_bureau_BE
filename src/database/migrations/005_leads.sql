CREATE TABLE leads (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  enquiry_id BIGINT REFERENCES enquiries(id),
  lead_stage VARCHAR(50) DEFAULT 'New Inquiry', 
  lost_reason TEXT,
  is_duplicate BOOLEAN DEFAULT false,
  converted_to_client BOOLEAN DEFAULT false,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);