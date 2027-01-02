CREATE TABLE IF NOT EXISTS cms_user_audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_user_id INTEGER NOT NULL REFERENCES cms_users(id) ON DELETE RESTRICT,
  subject_user_id INTEGER NOT NULL REFERENCES cms_users(id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK (action IN ('provision','update')),
  from_role TEXT,
  to_role TEXT NOT NULL CHECK (to_role IN ('super_admin','content_admin','editor','reviewer','artist','partner')),
  from_active INTEGER CHECK (from_active IN (0,1)),
  to_active INTEGER NOT NULL CHECK (to_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_cms_user_audit_subject ON cms_user_audit_log(subject_user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_cms_user_audit_actor ON cms_user_audit_log(actor_user_id, created_at);
