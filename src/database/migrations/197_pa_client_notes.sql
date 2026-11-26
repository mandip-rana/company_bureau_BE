-- PA Client Portal notes (separate from CRM client_notes / order_notes).

CREATE TABLE IF NOT EXISTS pa_client_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pa_client_id UUID NOT NULL REFERENCES pa_clients(id) ON DELETE CASCADE,
  note TEXT NOT NULL,
  created_by_pa_client_id UUID REFERENCES pa_clients(id) ON DELETE SET NULL,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  is_system_generated BOOLEAN NOT NULL DEFAULT false,
  managed_client_id UUID REFERENCES pa_managed_clients(id) ON DELETE SET NULL,
  order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  service_id UUID REFERENCES order_services(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pa_client_notes_pa_client_id ON pa_client_notes(pa_client_id);
CREATE INDEX IF NOT EXISTS idx_pa_client_notes_created_at ON pa_client_notes(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pa_client_notes_order_id ON pa_client_notes(order_id);
