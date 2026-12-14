
-- Temporary storage for large dashboard imports.
CREATE TABLE IF NOT EXISTS data_import_sessions (
  id TEXT PRIMARY KEY,
  dataset_key TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('dashboard', 'github')),
  filename TEXT NOT NULL,
  import_mode TEXT NOT NULL CHECK (import_mode IN ('replace', 'append')),
  headers_json TEXT NOT NULL,
  expected_rows INTEGER NOT NULL,
  uploaded_rows INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_by_username TEXT,
  status TEXT NOT NULL DEFAULT 'uploading'
    CHECK (status IN ('uploading', 'complete', 'failed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS data_import_staging_rows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  import_id TEXT NOT NULL
    REFERENCES data_import_sessions(id) ON DELETE CASCADE,
  row_index INTEGER NOT NULL,
  row_json TEXT NOT NULL,
  UNIQUE(import_id, row_index)
);

CREATE INDEX IF NOT EXISTS idx_import_staging_session
ON data_import_staging_rows(import_id, row_index);

CREATE INDEX IF NOT EXISTS idx_import_sessions_expiry
ON data_import_sessions(status, expires_at);
