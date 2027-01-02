#!/usr/bin/env python3
"""Local SQLite upgrade tests for the D1 migration chain.

Uses only synthetic fixture records. Never opens or imports the supplied WordPress dump.
Run from the repository root: python3 -m unittest cms.tests.migrations_test
"""
from pathlib import Path
import sqlite3
import unittest

ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = ROOT / "cms" / "migrations"


def database():
    connection = sqlite3.connect(":memory:")
    connection.execute("PRAGMA foreign_keys = ON")
    connection.executescript((MIGRATIONS / "0001_init.sql").read_text(encoding="utf-8"))
    return connection


class EditorialMigrationTests(unittest.TestCase):
    def test_upgrade_preserves_existing_rows_and_constraints(self):
        db = database()
        db.execute("INSERT INTO cms_users(email, role) VALUES (?, ?)", ("artist@example.test", "artist"))
        db.execute(
            """INSERT INTO cms_artists
            (source_wp_id, slug, name, name_en, bio, bio_en, focus, label, accent, status, owner_user_id, sort_order)
            VALUES (101, 'synthetic-artist', 'Synthetic Artist', 'Artist EN', 'Bio', 'Bio EN', 'Jazz', 'Label', 'green', 'draft', 1, 4)"""
        )
        db.execute(
            """INSERT INTO cms_partners
            (source_wp_id, slug, name, name_en, description, description_en, website, status, owner_user_id, sort_order)
            VALUES (201, 'synthetic-partner', 'Synthetic Partner', 'Partner EN', 'Description', 'Description EN', 'https://example.test', 'submitted', 1, 5)"""
        )
        db.execute(
            """INSERT INTO cms_events
            (source_wp_id, slug, title, title_en, event_date, location, location_en, map_url, description, description_en, status, sort_order)
            VALUES (301, 'synthetic-event', 'Synthetic Event', 'Event EN', '2026-12-25', 'Hsinchu', 'Hsinchu EN', 'https://maps.example.test', 'Details', 'Details EN', 'published', 6)"""
        )
        db.commit()

        migration = (MIGRATIONS / "0002_editorial_workflow.sql").read_text(encoding="utf-8")
        db.executescript("BEGIN IMMEDIATE;\n" + migration + "\nCOMMIT;")
        user_migration = (MIGRATIONS / "0003_user_management_audit.sql").read_text(encoding="utf-8")
        db.executescript("BEGIN IMMEDIATE;\n" + user_migration + "\nCOMMIT;")
        event_migration = (MIGRATIONS / "0004_event_time.sql").read_text(encoding="utf-8")
        db.executescript("BEGIN IMMEDIATE;\n" + event_migration + "\nCOMMIT;")
        import_migration = (MIGRATIONS / "0005_import_batches.sql").read_text(encoding="utf-8")
        db.executescript("BEGIN IMMEDIATE;\n" + import_migration + "\nCOMMIT;")
        pages_migration = (MIGRATIONS / "0006_pages_and_typed_blocks.sql").read_text(encoding="utf-8")
        db.executescript("BEGIN IMMEDIATE;\n" + pages_migration + "\nCOMMIT;")
        page_audit_migration = (MIGRATIONS / "0007_page_audit.sql").read_text(encoding="utf-8")
        db.executescript("BEGIN IMMEDIATE;\n" + page_audit_migration + "\nCOMMIT;")
        heading_migration = (MIGRATIONS / "0008_page_heading_level.sql").read_text(encoding="utf-8")
        db.executescript("BEGIN IMMEDIATE;\n" + heading_migration + "\nCOMMIT;")

        artist = db.execute(
            "SELECT source_wp_id, slug, name, name_en, bio, bio_en, focus, label, accent, status, owner_user_id, sort_order FROM cms_artists"
        ).fetchone()
        self.assertEqual(artist, (101, "synthetic-artist", "Synthetic Artist", "Artist EN", "Bio", "Bio EN", "Jazz", "Label", "green", "draft", 1, 4))
        partner = db.execute("SELECT source_wp_id, slug, website, status, owner_user_id, sort_order FROM cms_partners").fetchone()
        self.assertEqual(partner, (201, "synthetic-partner", "https://example.test", "submitted", 1, 5))
        event = db.execute("SELECT source_wp_id, slug, title, event_date, event_time, location, status, sort_order FROM cms_events").fetchone()
        self.assertEqual(event, (301, "synthetic-event", "Synthetic Event", "2026-12-25", "", "Hsinchu", "published", 6))
        self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])
        db.execute("UPDATE cms_pages SET status = 'published' WHERE slug = 'about'")
        page_id = db.execute("SELECT id FROM cms_pages WHERE slug = 'about'").fetchone()[0]
        db.execute("INSERT INTO cms_page_audit_log(actor_user_id, page_id, action, from_status, to_status) VALUES (1, ?, 'submit', 'draft', 'submitted')", (page_id,))
        with self.assertRaises(sqlite3.IntegrityError):
            db.execute("INSERT INTO cms_page_audit_log(actor_user_id, page_id, action, from_status, to_status) VALUES (1, ?, 'invalid_action', 'draft', 'submitted')", (page_id,))
        db.execute("INSERT INTO cms_page_blocks(page_id, position, block_type, heading_zh, heading_en, heading_level) VALUES (?, 0, 'section_heading', '關於我們', 'About us', 2)", (page_id,))
        self.assertEqual(db.execute("SELECT heading_level FROM cms_page_blocks WHERE page_id = ?", (page_id,)).fetchone(), (2,))
        with self.assertRaises(sqlite3.IntegrityError):
            db.execute("UPDATE cms_page_blocks SET heading_level = 4 WHERE page_id = ?", (page_id,))
        db.execute("INSERT INTO cms_page_blocks(page_id, position, block_type, dynamic_type) VALUES (?, 1, 'dynamic', 'members')", (page_id,))
        with self.assertRaises(sqlite3.IntegrityError):
            db.execute("INSERT INTO cms_pages(slug, title, status) VALUES ('sample-page', 'Sample', 'published')")
        with self.assertRaises(sqlite3.IntegrityError):
            db.execute("INSERT INTO cms_page_blocks(page_id, position, block_type, dynamic_type) VALUES (?, 2, 'dynamic', 'unknown_widget')", (page_id,))
        with self.assertRaises(sqlite3.IntegrityError):
            db.execute("INSERT INTO cms_page_blocks(page_id, position, block_type, heading_zh, dynamic_type) VALUES (?, 3, 'section_heading', '', 'members')", (page_id,))

        expected_indexes = {
            "idx_cms_artists_owner", "idx_cms_partners_owner",
            "idx_cms_artists_public", "idx_cms_partners_public",
            "idx_cms_events_public", "idx_cms_audit_record", "idx_cms_audit_actor",
            "idx_cms_pages_public", "idx_cms_page_blocks_order", "idx_cms_page_audit_page", "idx_cms_page_audit_actor",
        }
        actual_indexes = {
            row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='index'")
        }
        self.assertTrue(expected_indexes.issubset(actual_indexes))

        with self.assertRaises(sqlite3.IntegrityError):
            db.execute("INSERT INTO cms_artists(slug, name, status) VALUES ('invalid', 'Invalid', 'not-a-state')")
        with self.assertRaises(sqlite3.IntegrityError):
            db.execute(
                "INSERT INTO cms_audit_log(actor_user_id, action, collection, record_id, from_status, to_status) VALUES (999, 'approve', 'artists', 1, 'submitted', 'approved')"
            )

    def test_failed_upgrade_rolls_back_all_ddl_and_data_changes(self):
        db = database()
        db.execute("PRAGMA foreign_keys = OFF")
        db.execute("INSERT INTO cms_users(email, role) VALUES ('artist@example.test', 'artist')")
        db.execute("INSERT INTO cms_artists(slug, name, status, owner_user_id) VALUES ('keep-me', 'Keep Me', 'draft', 999)")
        db.commit()
        db.execute("PRAGMA foreign_keys = ON")

        migration = (MIGRATIONS / "0002_editorial_workflow.sql").read_text(encoding="utf-8")
        try:
            db.executescript("BEGIN IMMEDIATE;\n" + migration + "\nCOMMIT;")
        except sqlite3.IntegrityError:
            db.rollback()
        else:
            self.fail("the invalid owner reference should make the migration fail")

        self.assertEqual(db.execute("SELECT slug, status, owner_user_id FROM cms_artists").fetchone(), ("keep-me", "draft", 999))
        columns = {row[1] for row in db.execute("PRAGMA table_info(cms_artists)")}
        self.assertIn("owner_user_id", columns)
        self.assertNotIn("cms_artists_new", {
            row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")
        })
        original_sql = db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='cms_artists'").fetchone()[0]
        self.assertNotIn("approved", original_sql)
        self.assertEqual(len(db.execute("PRAGMA foreign_key_check").fetchall()), 1)

    def test_fresh_schema_matches_migrated_status_and_audit_contract(self):
        db = database()
        migration = (MIGRATIONS / "0002_editorial_workflow.sql").read_text(encoding="utf-8")
        db.executescript("BEGIN IMMEDIATE;\n" + migration + "\nCOMMIT;")
        user_migration = (MIGRATIONS / "0003_user_management_audit.sql").read_text(encoding="utf-8")
        db.executescript("BEGIN IMMEDIATE;\n" + user_migration + "\nCOMMIT;")
        event_migration = (MIGRATIONS / "0004_event_time.sql").read_text(encoding="utf-8")
        db.executescript("BEGIN IMMEDIATE;\n" + event_migration + "\nCOMMIT;")
        import_migration = (MIGRATIONS / "0005_import_batches.sql").read_text(encoding="utf-8")
        db.executescript("BEGIN IMMEDIATE;\n" + import_migration + "\nCOMMIT;")
        pages_migration = (MIGRATIONS / "0006_pages_and_typed_blocks.sql").read_text(encoding="utf-8")
        db.executescript("BEGIN IMMEDIATE;\n" + pages_migration + "\nCOMMIT;")
        page_audit_migration = (MIGRATIONS / "0007_page_audit.sql").read_text(encoding="utf-8")
        db.executescript("BEGIN IMMEDIATE;\n" + page_audit_migration + "\nCOMMIT;")
        heading_migration = (MIGRATIONS / "0008_page_heading_level.sql").read_text(encoding="utf-8")
        db.executescript("BEGIN IMMEDIATE;\n" + heading_migration + "\nCOMMIT;")
        user_audit_columns = {row[1] for row in db.execute("PRAGMA table_info(cms_user_audit_log)")}
        self.assertTrue({"actor_user_id", "subject_user_id", "action", "from_role", "to_role", "from_active", "to_active"}.issubset(user_audit_columns))

        schema = (ROOT / "cms" / "schema.sql").read_text(encoding="utf-8")
        fresh = sqlite3.connect(":memory:")
        fresh.execute("PRAGMA foreign_keys = ON")
        fresh.executescript(schema)
        migrated_tables = {
            row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'cms_%'")
        }
        fresh_tables = {
            row[0] for row in fresh.execute("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'cms_%'")
        }
        migrated_tables.add("cms_user_audit_log")
        self.assertEqual(migrated_tables, fresh_tables)
        for table in ("cms_artists", "cms_partners", "cms_events"):
            migrated_columns = [(row[1], row[2], row[3], row[4], row[5]) for row in db.execute(f"PRAGMA table_info({table})")]
            fresh_columns = [(row[1], row[2], row[3], row[4], row[5]) for row in fresh.execute(f"PRAGMA table_info({table})")]
            self.assertEqual(migrated_columns, fresh_columns)
            migrated_sql = db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone()[0]
            fresh_sql = fresh.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone()[0]
            for state in ("approved", "rejected"):
                self.assertIn(state, migrated_sql)
                self.assertIn(state, fresh_sql)
        for table in ("cms_pages", "cms_page_blocks", "cms_page_audit_log"):
            migrated_columns = [(row[1], row[2], row[3], row[4], row[5]) for row in db.execute(f"PRAGMA table_info({table})")]
            fresh_columns = [(row[1], row[2], row[3], row[4], row[5]) for row in fresh.execute(f"PRAGMA table_info({table})")]
            self.assertEqual(migrated_columns, fresh_columns)
        migrated_indexes = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_cms_%'")}
        fresh_indexes = {row[0] for row in fresh.execute("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_cms_%'")}
        self.assertEqual(migrated_indexes, fresh_indexes)


if __name__ == "__main__":
    unittest.main()
