-- Add department, profile image, and phone to users for user management.
ALTER TABLE users ADD COLUMN IF NOT EXISTS department_id INT REFERENCES departments(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_image_url VARCHAR(512);
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_country_code VARCHAR(10);
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_number VARCHAR(50);

CREATE INDEX IF NOT EXISTS idx_users_department_id ON users(department_id);
COMMENT ON COLUMN users.profile_image_url IS 'URL to user profile image (e.g. S3/Spaces)';
