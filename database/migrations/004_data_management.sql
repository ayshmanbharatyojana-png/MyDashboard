
-- Additive migration: does not alter users, sessions, or audit tables.
CREATE TABLE IF NOT EXISTS data_versions (
  id TEXT PRIMARY KEY,
  dataset_key TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('dashboard','github')),
  filename TEXT NOT NULL,
  import_mode TEXT NOT NULL CHECK (import_mode IN ('replace','append')),
  status TEXT NOT NULL DEFAULT 'complete' CHECK (status IN ('complete','failed')),
  headers_json TEXT NOT NULL,
  row_count INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_by_username TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  is_current INTEGER NOT NULL DEFAULT 0 CHECK (is_current IN (0,1))
);

CREATE INDEX IF NOT EXISTS idx_data_versions_dataset_current
ON data_versions(dataset_key,is_current,created_at);

CREATE TABLE IF NOT EXISTS data_rows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version_id TEXT NOT NULL REFERENCES data_versions(id) ON DELETE CASCADE,
  row_index INTEGER NOT NULL,
  row_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_data_rows_version
ON data_rows(version_id,row_index);
