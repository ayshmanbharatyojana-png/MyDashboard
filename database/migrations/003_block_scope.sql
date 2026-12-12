-- Add a dedicated block assignment while preserving existing unit values.
ALTER TABLE users ADD COLUMN block TEXT;

CREATE INDEX IF NOT EXISTS idx_users_block_role_status
ON users(block, role, status);

INSERT OR IGNORE INTO roles (name, description) VALUES
  ('Block Admin', 'Administration restricted to one assigned block');
