-- Kelp Finance - Cloudflare D1 (SQLite) schema.
-- Create:  npx wrangler d1 execute kelp-finance-db --remote --file=schema.sql
-- Local:   npx wrangler d1 execute kelp-finance-db --local  --file=schema.sql
-- Safe to run more than once (IF NOT EXISTS).

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id              TEXT PRIMARY KEY,
  email           TEXT NOT NULL UNIQUE,
  display_name    TEXT,
  pw_hash         TEXT NOT NULL,
  pw_salt         TEXT NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until    TEXT,
  google_sub      TEXT,                           -- Google account ID (Sign in with Google)
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_idx ON users(google_sub);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);

CREATE TABLE IF NOT EXISTS accounts (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS accounts_user_idx ON accounts(user_id);

-- Money is stored as whole sen (RM 12.50 = 1250) so sums never drift.
CREATE TABLE IF NOT EXISTS entries (
  id         TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('active_income','passive_income','bill','expense','saving')),
  title      TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 100),
  amount_sen INTEGER NOT NULL CHECK (amount_sen >= 0),
  note       TEXT CHECK (note IS NULL OR length(note) <= 500),
  entry_date TEXT NOT NULL,                       -- YYYY-MM-DD
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS entries_account_date_idx ON entries(account_id, entry_date);
CREATE INDEX IF NOT EXISTS entries_user_date_idx ON entries(user_id, entry_date);

CREATE TABLE IF NOT EXISTS ai_insights (
  id         TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period     TEXT NOT NULL,                       -- YYYY-MM
  content    TEXT NOT NULL,                       -- JSON
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ai_insights_account_idx ON ai_insights(account_id, period, created_at DESC);
