PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS cms_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  role TEXT NOT NULL CHECK (role IN ('super_admin','content_admin','editor','reviewer','artist','partner')),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cms_artists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_wp_id INTEGER UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  name_en TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  bio_en TEXT NOT NULL DEFAULT '',
  focus TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL DEFAULT '',
  accent TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved','rejected','published','archived')),
  owner_user_id INTEGER REFERENCES cms_users(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cms_partners (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_wp_id INTEGER UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  name_en TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  description_en TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved','rejected','published','archived')),
  owner_user_id INTEGER REFERENCES cms_users(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cms_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_wp_id INTEGER UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  title_en TEXT NOT NULL DEFAULT '',
  event_date TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  location_en TEXT NOT NULL DEFAULT '',
  map_url TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  description_en TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved','rejected','published','archived')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  event_time TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_cms_artists_owner ON cms_artists(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_cms_partners_owner ON cms_partners(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_cms_artists_public ON cms_artists(status, sort_order);
CREATE INDEX IF NOT EXISTS idx_cms_partners_public ON cms_partners(status, sort_order);
CREATE INDEX IF NOT EXISTS idx_cms_events_public ON cms_events(status, event_date);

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

CREATE TABLE IF NOT EXISTS cms_import_batches (
  id TEXT PRIMARY KEY,
  source_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'applied' CHECK (status IN ('applied','rolled_back')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  rolled_back_at TEXT
);

CREATE TABLE IF NOT EXISTS cms_import_batch_records (
  batch_id TEXT NOT NULL REFERENCES cms_import_batches(id) ON DELETE CASCADE,
  collection TEXT NOT NULL CHECK (collection IN ('artists','partners','events')),
  source_wp_id INTEGER NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('inserted','updated')),
  before_json TEXT,
  after_json TEXT NOT NULL,
  PRIMARY KEY (batch_id, collection, source_wp_id)
);
CREATE INDEX IF NOT EXISTS idx_cms_import_batch_records_source
  ON cms_import_batch_records(collection, source_wp_id);

CREATE TABLE IF NOT EXISTS cms_pages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_wp_id INTEGER UNIQUE,
  slug TEXT NOT NULL UNIQUE CHECK (slug IN ('home','about','events','booking')),
  title TEXT NOT NULL,
  title_en TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved','rejected','published','archived')),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0)
);

CREATE TABLE IF NOT EXISTS cms_page_blocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page_id INTEGER NOT NULL REFERENCES cms_pages(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK (position >= 0),
  block_type TEXT NOT NULL CHECK (block_type IN ('section_heading','text','dynamic')),
  heading_zh TEXT NOT NULL DEFAULT '',
  heading_en TEXT NOT NULL DEFAULT '',
  alignment TEXT NOT NULL DEFAULT 'left' CHECK (alignment IN ('left','center','right')),
  text_zh TEXT NOT NULL DEFAULT '',
  text_en TEXT NOT NULL DEFAULT '',
  dynamic_type TEXT NOT NULL DEFAULT '' CHECK (dynamic_type IN ('','members','calendar','events_upcoming','events_past','booking_contact','events_recent','calendar_compact')),
  heading_level INTEGER NOT NULL DEFAULT 2 CHECK (heading_level IN (2,3)),
  UNIQUE(page_id, position),
  CHECK (
    (block_type = 'section_heading' AND heading_zh <> '' AND dynamic_type = '' AND text_zh = '' AND text_en = '') OR
    (block_type = 'text' AND dynamic_type = '' AND heading_zh = '' AND heading_en = '') OR
    (block_type = 'dynamic' AND dynamic_type <> '' AND heading_zh = '' AND heading_en = '' AND text_zh = '' AND text_en = '')
  )
);
CREATE INDEX IF NOT EXISTS idx_cms_pages_public ON cms_pages(status, slug);
CREATE INDEX IF NOT EXISTS idx_cms_page_blocks_order ON cms_page_blocks(page_id, position);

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

INSERT OR IGNORE INTO cms_pages (slug, title, title_en, status) VALUES
  ('home', '首頁', 'Home', 'draft'),
  ('about', '關於我們', 'About', 'draft'),
  ('events', '活動行事曆', 'Events', 'draft'),
  ('booking', '邀演合作', 'Booking', 'draft');
