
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
