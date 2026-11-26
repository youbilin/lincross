-- Lincross initial D1 schema

CREATE TABLE IF NOT EXISTS shares (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,                        -- 'files' | 'clipboard'
  title TEXT,
  text_content TEXT,
  text_r2_key TEXT,
  text_format TEXT NOT NULL DEFAULT 'plain', -- 'plain' | 'markdown' | 'code'
  editable INTEGER NOT NULL DEFAULT 0,       -- 0 | 1
  password_hash TEXT,
  max_downloads INTEGER,                     -- NULL = unlimited, 1 = burn after read
  download_count INTEGER NOT NULL DEFAULT 0,
  total_size_bytes INTEGER NOT NULL DEFAULT 0,
  file_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'uploading',  -- 'uploading' | 'active' | 'expired' | 'deleted'
  expires_at INTEGER NOT NULL,               -- Unix epoch ms
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  cleaned_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_shares_active
  ON shares(status, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_shares_cleanup
  ON shares(cleaned_at, status, expires_at);

CREATE TABLE IF NOT EXISTS share_files (
  id TEXT PRIMARY KEY,
  share_id TEXT NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
  r2_key TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  upload_mode TEXT NOT NULL,                       -- 'direct' | 'multipart'
  r2_upload_id TEXT,
  upload_status TEXT NOT NULL DEFAULT 'pending',   -- 'pending' | 'completed' | 'aborted'
  r2_deleted_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_share_files_share_id
  ON share_files(share_id);

CREATE INDEX IF NOT EXISTS idx_share_files_pending
  ON share_files(upload_status, created_at);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_end INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_window
  ON rate_limits(window_end);
