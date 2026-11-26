-- Add owner_role to isolate cloud history & delete permissions per password space

ALTER TABLE shares ADD COLUMN owner_role TEXT NOT NULL DEFAULT 'admin';

CREATE INDEX IF NOT EXISTS idx_shares_owner_active
  ON shares(owner_role, status, expires_at DESC);
