-- Kelp Finance - Cloudflare D1 (SQLite) schema.
-- This file is the FULL schema for a brand-new database. Safe to run more than once.
--
-- Already created the older tables in the D1 Console? Do NOT re-run this file.
-- Run only the "UPGRADE" statements at the bottom, one at a time.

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
  type       TEXT NOT NULL DEFAULT 'bank',        -- 'cash' (physical cash), 'bank' or 'ewallet'
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS accounts_user_idx ON accounts(user_id);

-- Moving money between two of the user's own accounts (ATM withdrawal, top-up, cash deposit...).
-- It is not income or spending: it only changes the two balances.
CREATE TABLE IF NOT EXISTS transfers (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  from_account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  to_account_id   TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  amount_sen      INTEGER NOT NULL CHECK (amount_sen > 0),
  transfer_date   TEXT NOT NULL,                  -- YYYY-MM-DD
  note            TEXT CHECK (note IS NULL OR length(note) <= 500),
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS transfers_user_date_idx ON transfers(user_id, transfer_date);

-- Money is stored as whole sen (RM 12.50 = 1250) so sums never drift.
--   series_id   groups the same repeating item across months (salary, rent, dividend...)
--   regular_sen the normal price when this entry has a discount / promo
--   promo_until last month (YYYY-MM) the promo price applies; after it the bill switches to regular_sen
--   estimated   1 = amount was guessed from past months (passive income) and not yet confirmed
CREATE TABLE IF NOT EXISTS entries (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('active_income','passive_income','bill','expense','saving')),
  title       TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 100),
  amount_sen  INTEGER NOT NULL CHECK (amount_sen >= 0),
  note        TEXT CHECK (note IS NULL OR length(note) <= 500),
  entry_date  TEXT NOT NULL,                      -- YYYY-MM-DD
  series_id   TEXT,
  regular_sen INTEGER,
  promo_until TEXT,
  estimated   INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS entries_account_date_idx ON entries(account_id, entry_date);
CREATE INDEX IF NOT EXISTS entries_user_date_idx ON entries(user_id, entry_date);
CREATE INDEX IF NOT EXISTS entries_series_idx ON entries(series_id, entry_date);

-- A row here means "this month already received its carried-over items", so deleted items never come back.
CREATE TABLE IF NOT EXISTS month_init (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  period     TEXT NOT NULL,                       -- YYYY-MM
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (account_id, period)
);

CREATE TABLE IF NOT EXISTS ai_insights (
  id         TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period     TEXT NOT NULL,                       -- YYYY-MM
  content    TEXT NOT NULL,                       -- JSON
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ai_insights_account_idx ON ai_insights(account_id, period, created_at DESC);

-- A user's own AI provider key, encrypted by the Worker (AES-GCM) before it is stored.
CREATE TABLE IF NOT EXISTS user_ai (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  provider   TEXT NOT NULL,
  model      TEXT NOT NULL,
  key_enc    TEXT NOT NULL,
  key_iv     TEXT NOT NULL,
  key_hint   TEXT NOT NULL,                       -- last 4 characters, for display only
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

/* ------------------------------------------------------------------
UPGRADE for a database created with the older schema.
Run these one at a time in the D1 Console (skip any that error with "duplicate column"):

ALTER TABLE users ADD COLUMN google_sub TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_idx ON users(google_sub);
ALTER TABLE entries ADD COLUMN series_id TEXT;
ALTER TABLE entries ADD COLUMN regular_sen INTEGER;
ALTER TABLE entries ADD COLUMN promo_until TEXT;
ALTER TABLE entries ADD COLUMN estimated INTEGER NOT NULL DEFAULT 0;
UPDATE entries SET series_id = id WHERE series_id IS NULL;
CREATE INDEX IF NOT EXISTS entries_series_idx ON entries(series_id, entry_date);
CREATE TABLE IF NOT EXISTS month_init (account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, period TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (account_id, period));
CREATE TABLE IF NOT EXISTS user_ai (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, provider TEXT NOT NULL, model TEXT NOT NULL, key_enc TEXT NOT NULL, key_iv TEXT NOT NULL, key_hint TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')));

Added later (cash / bank / e-wallet types and transfers):
ALTER TABLE accounts ADD COLUMN type TEXT NOT NULL DEFAULT 'bank';
CREATE TABLE IF NOT EXISTS transfers (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, from_account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, to_account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, amount_sen INTEGER NOT NULL CHECK (amount_sen > 0), transfer_date TEXT NOT NULL, note TEXT CHECK (note IS NULL OR length(note) <= 500), created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS transfers_user_date_idx ON transfers(user_id, transfer_date);
------------------------------------------------------------------ */
