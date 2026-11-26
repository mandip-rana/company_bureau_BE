CREATE TABLE invoices (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id BIGINT REFERENCES orders(id),
  xero_invoice_id VARCHAR(255),
  invoice_date DATE,
  due_date DATE,
  amount NUMERIC(12,2),
  status VARCHAR(50), 
  -- draft, sent, paid, overdue
  is_debtor BOOLEAN DEFAULT false,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);