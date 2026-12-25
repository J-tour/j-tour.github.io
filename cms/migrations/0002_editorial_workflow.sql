PRAGMA foreign_keys = ON;

-- Additive migration only. This file has not been applied to any hosted database.
CREATE TABLE IF NOT EXISTS cms_audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_user_id INTEGER NOT NULL REFERENCES cms_users(id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK (action IN ('submit','approve','reject','publish','archive')),
  collection TEXT NOT NULL CHECK (collection IN ('artists','partners','events')),
  record_id INTEGER NOT NULL,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_cms_audit_record ON cms_audit_log(collection, record_id, created_at);
CREATE INDEX IF NOT EXISTS idx_cms_audit_actor ON cms_audit_log(actor_user_id, created_at);
