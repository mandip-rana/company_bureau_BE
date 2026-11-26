# Seeders

Run migrations first, then seed (e.g. admin user for local dev). Example:

```sql
-- Example: insert admin (password must be hashed with bcrypt, saltRounds 12)
-- Use your app or a script to generate hash, then:
-- INSERT INTO users (email, password_hash, role, full_name) VALUES (...);
```

Use a small script or the auth service to create the first admin.
