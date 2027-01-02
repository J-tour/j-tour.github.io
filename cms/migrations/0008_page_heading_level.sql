ALTER TABLE cms_page_blocks
  ADD COLUMN heading_level INTEGER NOT NULL DEFAULT 2 CHECK (heading_level IN (2,3));
