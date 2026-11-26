-- Dynamic master dropdown system for CRM (INT version)

CREATE TABLE dropdown_categories (
  id BIGSERIAL PRIMARY KEY,
  key VARCHAR(100) UNIQUE NOT NULL,
  label VARCHAR(100) NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP DEFAULT now(),
  updated_at TIMESTAMP DEFAULT now()
);

CREATE TABLE dropdown_options (
  id BIGSERIAL PRIMARY KEY,
  category_id BIGINT NOT NULL REFERENCES dropdown_categories(id) ON DELETE CASCADE,
  label VARCHAR(255) NOT NULL,
  value VARCHAR(255) NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_default BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  metadata JSONB,
  created_at TIMESTAMP DEFAULT now(),
  updated_at TIMESTAMP DEFAULT now(),

  CONSTRAINT unique_option_per_category
  UNIQUE (category_id, value)
);

CREATE INDEX idx_dropdown_options_category_id 
ON dropdown_options(category_id);

CREATE INDEX idx_dropdown_options_sort_order 
ON dropdown_options(sort_order);















-- 1️⃣ Insert category

INSERT INTO dropdown_categories (key, label, description)
VALUES ('priority', 'Priority', 'Task priority level');

-- 2️⃣ Insert options using the generated INT id

INSERT INTO dropdown_options 
(category_id, label, sort_order)
VALUES
((SELECT id FROM dropdown_categories WHERE key = 'priority'), 'Low', 1),
((SELECT id FROM dropdown_categories WHERE key = 'priority'), 'Medium', 2),
((SELECT id FROM dropdown_categories WHERE key = 'priority'), 'High', 3),
((SELECT id FROM dropdown_categories WHERE key = 'priority'), 'Critical', 4);