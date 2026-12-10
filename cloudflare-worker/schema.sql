CREATE TABLE IF NOT EXISTS notices (
  id TEXT PRIMARY KEY,
  permit_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'valid',
  token TEXT NOT NULL,
  share_url TEXT NOT NULL DEFAULT '',
  form_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notices_token ON notices(token);
CREATE INDEX IF NOT EXISTS idx_notices_updated_at ON notices(updated_at);
