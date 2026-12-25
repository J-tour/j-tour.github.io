-- Fixed-key pages and typed blocks; raw Elementor HTML/JSON is never stored or rendered.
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
  UNIQUE(page_id, position),
  CHECK (
    (block_type = 'section_heading' AND heading_zh <> '' AND dynamic_type = '' AND text_zh = '' AND text_en = '') OR
    (block_type = 'text' AND dynamic_type = '' AND heading_zh = '' AND heading_en = '') OR
    (block_type = 'dynamic' AND dynamic_type <> '' AND heading_zh = '' AND heading_en = '' AND text_zh = '' AND text_en = '')
  )
);
CREATE INDEX IF NOT EXISTS idx_cms_pages_public ON cms_pages(status, slug);
CREATE INDEX IF NOT EXISTS idx_cms_page_blocks_order ON cms_page_blocks(page_id, position);

INSERT OR IGNORE INTO cms_pages (slug, title, title_en, status) VALUES
  ('home', '首頁', 'Home', 'draft'),
  ('about', '關於我們', 'About', 'draft'),
  ('events', '活動行事曆', 'Events', 'draft'),
  ('booking', '邀演合作', 'Booking', 'draft');
