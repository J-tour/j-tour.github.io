PRAGMA foreign_keys = OFF;

-- Rebuild the three content tables so the CHECK constraint accepts review states.
-- This is a forward migration for databases that already ran 0001_init.sql.
CREATE TABLE cms_artists_new (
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
INSERT INTO cms_artists_new SELECT id, source_wp_id, slug, name, name_en, bio, bio_en, focus, label, accent, status, owner_user_id, sort_order, updated_at FROM cms_artists;
DROP TABLE cms_artists;
ALTER TABLE cms_artists_new RENAME TO cms_artists;

CREATE TABLE cms_partners_new (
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
INSERT INTO cms_partners_new SELECT id, source_wp_id, slug, name, name_en, description, description_en, website, status, owner_user_id, sort_order, updated_at FROM cms_partners;
DROP TABLE cms_partners;
ALTER TABLE cms_partners_new RENAME TO cms_partners;

CREATE TABLE cms_events_new (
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
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO cms_events_new SELECT id, source_wp_id, slug, title, title_en, event_date, location, location_en, map_url, description, description_en, status, sort_order, updated_at FROM cms_events;
DROP TABLE cms_events;
ALTER TABLE cms_events_new RENAME TO cms_events;

CREATE INDEX idx_cms_artists_owner ON cms_artists(owner_user_id);
CREATE INDEX idx_cms_partners_owner ON cms_partners(owner_user_id);
CREATE INDEX idx_cms_artists_public ON cms_artists(status, sort_order);
CREATE INDEX idx_cms_partners_public ON cms_partners(status, sort_order);
CREATE INDEX idx_cms_events_public ON cms_events(status, event_date);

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

PRAGMA foreign_keys = ON;
