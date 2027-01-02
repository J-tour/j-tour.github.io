CREATE TABLE IF NOT EXISTS cms_page_audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_user_id INTEGER NOT NULL REFERENCES cms_users(id) ON DELETE RESTRICT,
  page_id INTEGER NOT NULL REFERENCES cms_pages(id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK (action IN ('update','submit','approve','reject','publish','archive')),
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_cms_page_audit_page ON cms_page_audit_log(page_id, created_at);
CREATE INDEX IF NOT EXISTS idx_cms_page_audit_actor ON cms_page_audit_log(actor_user_id, created_at);
