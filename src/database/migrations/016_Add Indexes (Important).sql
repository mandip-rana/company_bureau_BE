CREATE INDEX idx_enquiry_status ON enquiries(status);
CREATE INDEX idx_enquiry_email ON enquiries(email);
CREATE INDEX idx_enquiry_assigned_to ON enquiries(assigned_to_user_id);
CREATE INDEX idx_enquiry_created_at ON enquiries(created_at);