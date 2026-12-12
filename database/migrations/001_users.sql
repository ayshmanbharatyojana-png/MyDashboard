CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'Viewer',
  unit TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','disabled')),
  created_at TEXT NOT NULL DEFAULT(datetime('now'))
);

CREATE TABLE IF NOT EXISTS roles (
  name TEXT PRIMARY KEY,
  description TEXT NOT NULL
);

INSERT OR IGNORE INTO roles (name, description) VALUES
  ('Super Admin', 'Full portal access'),
  ('District Admin', 'District administration'),
  ('Unit Admin', 'Unit-level administration'),
  ('Operator', 'Data entry and imports'),
  ('Viewer', 'Read-only access');
