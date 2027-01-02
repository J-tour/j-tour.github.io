import json
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "cms" / "importer"))
import wp_import


class WordPressImporterTests(unittest.TestCase):
    def test_parser_handles_escaped_delimiters_and_semicolons_in_strings(self):
        tick = wp_import.TICK
        sql = (
            "INSERT INTO " + tick + "wp_posts" + tick + " (" +
            tick + "ID" + tick + "," + tick + "post_title" + tick + "," +
            tick + "post_type" + tick + "," + tick + "post_status" + tick + ") VALUES\n"
            "(1,'A, title (with); punctuation','jt_member','publish'),\n"
            "(2,'Escaped \\'quote\\'','page','draft');"
        )
        rows = wp_import.parse_insert_rows(sql, "wp_posts")
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["post_title"], "A, title (with); punctuation")
        self.assertEqual(rows[1]["post_title"], "Escaped 'quote'")

    def test_full_wordpress_rows_parse_without_exporting_private_columns(self):
        tick = wp_import.TICK
        sql = (
            "INSERT INTO " + tick + "wp_posts" + tick + " (" +
            tick + "ID" + tick + "," + tick + "post_author" + tick + "," +
            tick + "post_password" + tick + "," + tick + "post_title" + tick + "," +
            tick + "post_status" + tick + "," + tick + "post_name" + tick + "," +
            tick + "post_type" + tick + ") VALUES (21,7,'private-hash','Artist','publish','artist','jt_member');"
        )
        rows = wp_import.parse_insert_rows(sql, "wp_posts")
        records, report = wp_import.normalize_records(rows, [])
        self.assertEqual(report["eligible_total"], 1)
        self.assertEqual(records["artists"][0]["name"], "Artist")
        self.assertNotIn("post_password", records["artists"][0])
        meta_sql = (
            "INSERT INTO " + tick + "wp_postmeta" + tick + " (" +
            tick + "meta_id" + tick + "," + tick + "post_id" + tick + "," +
            tick + "meta_key" + tick + "," + tick + "meta_value" + tick +
            ") VALUES (1,21,'jt_bio','Public bio');"
        )
        meta_rows = wp_import.parse_insert_rows(meta_sql, "wp_postmeta")
        self.assertEqual(meta_rows[0]["meta_key"], "jt_bio")

    def test_only_allowlisted_source_tables_are_accepted(self):
        with self.assertRaises(wp_import.SafeImportError):
            wp_import.parse_insert_rows("SELECT * FROM wp_users", "wp_users")

    def test_normalization_maps_custom_types_and_keeps_imports_as_drafts(self):
        posts = [
            {"ID": "11", "post_type": "jt_member", "post_status": "publish", "post_title": "<b>Artist</b>", "post_name": "artist", "post_content": "<p>Bio</p><script>secret()</script>", "menu_order": "2"},
            {"ID": "12", "post_type": "jt_event", "post_status": "publish", "post_title": "Event", "post_name": "event", "post_content": "", "menu_order": "0"},
            {"ID": "13", "post_type": "jt_partner", "post_status": "publish", "post_title": "Partner", "post_name": "partner", "post_content": "Partner details", "menu_order": "1"},
            {"ID": "14", "post_type": "jt_event", "post_status": "publish", "post_title": "Bad date", "post_name": "bad-date", "post_content": "", "menu_order": "0"},
            {"ID": "15", "post_type": "page", "post_status": "publish", "post_title": "Page", "post_name": "page", "post_content": "", "menu_order": "0"},
        ]
        metadata = [
            {"post_id": "11", "meta_key": "jt_bio", "meta_value": "<p>Artist bio</p>"},
            {"post_id": "12", "meta_key": "jt_event_date", "meta_value": "2026-12-25"},
            {"post_id": "12", "meta_key": "jt_date", "meta_value": "18:00–20:00"},
            {"post_id": "12", "meta_key": "jt_map", "meta_value": "javascript:alert(1)"},
            {"post_id": "13", "meta_key": "jt_url", "meta_value": "https://example.test"},
            {"post_id": "14", "meta_key": "jt_event_date", "meta_value": "tomorrow"},
            {"post_id": "11", "meta_key": "_elementor_data", "meta_value": "must not be used"},
        ]
        records, report = wp_import.normalize_records(posts, metadata)
        self.assertEqual(report["eligible"], {"artists": 1, "events": 1, "partners": 1})
        self.assertEqual(report["invalid_total"], 1)
        self.assertEqual(report["skipped_total"], 1)
        self.assertEqual(records["artists"][0]["bio"], "Artist bio")
        self.assertEqual(records["artists"][0]["sort_order"], 2)
        self.assertEqual(records["events"][0]["sort_order"], 0)
        self.assertEqual(records["partners"][0]["sort_order"], 1)
        self.assertEqual(records["artists"][0]["status"], "draft")
        self.assertEqual(records["events"][0]["map_url"], "")
        self.assertEqual(records["events"][0]["event_time"], "18:00–20:00")
        self.assertEqual(records["partners"][0]["website"], "https://example.test")

    def test_sqlite_apply_is_idempotent_and_batch_rollback_restores_state(self):
        records = {
            "artists": [{"source_wp_id": 101, "slug": "artist", "name": "Artist", "name_en": "", "bio": "Bio", "bio_en": "", "focus": "", "label": "", "accent": "", "status": "draft", "sort_order": 0}],
            "events": [],
            "partners": [],
        }
        with tempfile.TemporaryDirectory() as directory:
            database = Path(directory) / "cms.sqlite"
            db = sqlite3.connect(database)
            db.executescript((ROOT / "cms" / "schema.sql").read_text(encoding="utf-8"))
            db.close()
            first = wp_import.apply_sqlite(database, records, "fixture.sql.gz")
            second = wp_import.apply_sqlite(database, records, "fixture.sql.gz")
            self.assertEqual((first["inserted"], first["updated"]), (1, 0))
            self.assertEqual((second["inserted"], second["updated"]), (0, 1))
            self.assertEqual(wp_import.rollback_sqlite(database, second["batch_id"])["rolled_back_records"], 1)
            db = sqlite3.connect(database)
            row = db.execute("SELECT source_wp_id, status, name FROM cms_artists").fetchone()
            db.close()
            self.assertEqual(row, (101, "draft", "Artist"))
            self.assertEqual(wp_import.rollback_sqlite(database, first["batch_id"])["rolled_back_records"], 1)
            db = sqlite3.connect(database)
            count = db.execute("SELECT COUNT(*) FROM cms_artists").fetchone()[0]
            states = db.execute("SELECT status FROM cms_import_batches ORDER BY created_at, id").fetchall()
            db.close()
        self.assertEqual(count, 0)
        self.assertEqual(states, [("rolled_back",), ("rolled_back",)])

    def test_batch_rollback_refuses_to_overwrite_later_manual_changes(self):
        records = {
            "artists": [{"source_wp_id": 102, "slug": "artist-two", "name": "Artist", "name_en": "", "bio": "Bio", "bio_en": "", "focus": "", "label": "", "accent": "", "status": "draft", "sort_order": 0}],
            "events": [],
            "partners": [],
        }
        with tempfile.TemporaryDirectory() as directory:
            database = Path(directory) / "cms.sqlite"
            db = sqlite3.connect(database)
            db.executescript((ROOT / "cms" / "schema.sql").read_text(encoding="utf-8"))
            db.close()
            batch = wp_import.apply_sqlite(database, records, "fixture.sql.gz")
            db = sqlite3.connect(database)
            db.execute("UPDATE cms_artists SET name = 'Manual edit' WHERE source_wp_id = 102")
            db.commit()
            db.close()
            with self.assertRaises(wp_import.SafeImportError) as error:
                wp_import.rollback_sqlite(database, batch["batch_id"])
            self.assertEqual(str(error.exception), "rollback_conflict")
            db = sqlite3.connect(database)
            row = db.execute("SELECT name FROM cms_artists WHERE source_wp_id = 102").fetchone()
            state = db.execute("SELECT status FROM cms_import_batches WHERE id = ?", (batch["batch_id"],)).fetchone()
            db.close()
        self.assertEqual(row, ("Manual edit",))
        self.assertEqual(state, ("applied",))

    def test_reimport_preserves_published_state_until_content_changes(self):
        records = {
            "artists": [{"source_wp_id": 104, "slug": "artist-four", "name": "Artist", "name_en": "", "bio": "Bio", "bio_en": "", "focus": "", "label": "", "accent": "", "status": "draft", "sort_order": 0}],
            "events": [],
            "partners": [],
        }
        with tempfile.TemporaryDirectory() as directory:
            database = Path(directory) / "cms.sqlite"
            db = sqlite3.connect(database)
            db.executescript((ROOT / "cms" / "schema.sql").read_text(encoding="utf-8"))
            db.close()
            wp_import.apply_sqlite(database, records, "fixture.sql.gz")
            db = sqlite3.connect(database)
            db.execute("UPDATE cms_artists SET status = 'published' WHERE source_wp_id = 104")
            db.commit()
            db.close()
            wp_import.apply_sqlite(database, records, "fixture.sql.gz")
            db = sqlite3.connect(database)
            unchanged_status = db.execute("SELECT status FROM cms_artists WHERE source_wp_id = 104").fetchone()[0]
            db.close()
            changed = {"artists": [{**records["artists"][0], "bio": "Changed bio"}], "events": [], "partners": []}
            wp_import.apply_sqlite(database, changed, "fixture.sql.gz")
            db = sqlite3.connect(database)
            changed_status = db.execute("SELECT status FROM cms_artists WHERE source_wp_id = 104").fetchone()[0]
            db.close()
        self.assertEqual(unchanged_status, "published")
        self.assertEqual(changed_status, "draft")

    def test_batch_rollback_detects_later_owner_assignment(self):
        records = {
            "artists": [{"source_wp_id": 103, "slug": "artist-three", "name": "Artist", "name_en": "", "bio": "Bio", "bio_en": "", "focus": "", "label": "", "accent": "", "status": "draft", "sort_order": 0}],
            "events": [],
            "partners": [],
        }
        with tempfile.TemporaryDirectory() as directory:
            database = Path(directory) / "cms.sqlite"
            db = sqlite3.connect(database)
            db.executescript((ROOT / "cms" / "schema.sql").read_text(encoding="utf-8"))
            db.execute("INSERT INTO cms_users(email, role) VALUES ('artist@example.test', 'artist')")
            db.commit()
            db.close()
            batch = wp_import.apply_sqlite(database, records, "fixture.sql.gz")
            db = sqlite3.connect(database)
            db.execute("UPDATE cms_artists SET owner_user_id = 1 WHERE source_wp_id = 103")
            db.commit()
            db.close()
            with self.assertRaises(wp_import.SafeImportError) as error:
                wp_import.rollback_sqlite(database, batch["batch_id"])
            self.assertEqual(str(error.exception), "rollback_conflict")
            db = sqlite3.connect(database)
            owner = db.execute("SELECT owner_user_id FROM cms_artists WHERE source_wp_id = 103").fetchone()
            db.close()
        self.assertEqual(owner, (1,))


    def test_elementor_json_normalizes_backslash_physical_newlines(self):
        payload = '[{"widgetType":"text-editor","settings":{"editor":"<h2>Story</h2>\\\n\\\n<p>Text</p>"}}]'
        parsed = wp_import.normalize_elementor_json(payload)
        self.assertEqual(parsed[0]["settings"]["editor"], "<h2>Story</h2>\n\n<p>Text</p>")

    def test_elementor_text_structure_preserves_heading_depth_without_html(self):
        blocks = wp_import.extract_elementor_text_structure(
            "<h2>品牌故事</h2><p>第一段 <strong>重要</strong> 文字</p>"
            "<h3>經營理念</h3><p>保留<script>secret()</script>安全文字</p><p>第二段</p>"
        )
        self.assertEqual(blocks, [
            {"type": "heading", "level": 2, "text": "品牌故事"},
            {"type": "text", "text": "第一段 重要 文字"},
            {"type": "heading", "level": 3, "text": "經營理念"},
            {"type": "text", "text": "保留安全文字"},
            {"type": "text", "text": "第二段"},
        ])

    def test_elementor_inventory_classifies_empty_home_custom_widget(self):
        payload = json.dumps([
            {"elType": "widget", "widgetType": "jtour-block", "settings": [], "elements": []},
            {"elType": "widget", "widgetType": "jtour-block", "settings": {"type": "events_recent"}, "elements": []},
            {"elType": "widget", "widgetType": "text-editor", "settings": {"_css_classes": "jt-zh", "editor": "<h2>首頁</h2>"}},
        ])
        report = wp_import.inspect_elementor_page(payload)
        self.assertEqual(report["unsupported_widgets"], ["empty_custom_widget"])
        self.assertEqual(report["dynamic_blocks"], ["events_recent"])
        self.assertEqual(report["text_editors"][0]["blocks"][0]["level"], 2)


    def test_elementor_page_dry_run_pairs_bilingual_text_and_preserves_headings(self):
        tree = [
            {"elType": "widget", "widgetType": "jtour-section-head",
             "settings": {"zh": "品牌故事", "en": "Our story", "align": "center"}},
            {"elType": "widget", "widgetType": "text-editor",
             "settings": {"_css_classes": "jt-zh", "editor": "<h2>經營理念</h2><p>中文內容</p>"}},
            {"elType": "widget", "widgetType": "text-editor",
             "settings": {"_css_classes": "jt-en", "editor": "<h2>What we believe</h2><p>English copy</p>"}},
            {"elType": "widget", "widgetType": "jtour-block", "settings": [], "elements": []},
        ]
        posts = [{"ID": "22", "post_type": "page", "post_status": "publish", "post_name": "about", "post_title": "關於我們"}]
        metadata = [{"post_id": "22", "meta_key": "_elementor_data", "meta_value": json.dumps(tree)}]
        result = wp_import.build_page_dry_run(posts, metadata)
        self.assertTrue(result["dry_run"])
        self.assertFalse(result["applied"])
        self.assertEqual(result["eligible_pages"], 1)
        page = result["pages"][0]
        self.assertEqual(page["blocks"][0]["heading_zh"], "品牌故事")
        self.assertEqual(page["blocks"][1]["heading_level"], 2)
        self.assertEqual(page["blocks"][1]["heading_en"], "What we believe")
        self.assertEqual(page["blocks"][2]["text_en"], "English copy")
        self.assertEqual(page["skipped"], ["empty_custom_widget"])

    def test_elementor_page_dry_run_excludes_non_allowlisted_pages(self):
        result = wp_import.build_page_dry_run(
            [{"ID": "2", "post_type": "page", "post_status": "publish", "post_name": "sample-page", "post_title": "Sample"}],
            [],
        )
        self.assertEqual(result["eligible_pages"], 0)
        self.assertEqual(result["skipped_pages"][0]["reason"], "page_slug_not_allowlisted")

    def test_elementor_json_rejects_malformed_payload(self):
        with self.assertRaises(wp_import.SafeImportError) as error:
            wp_import.normalize_elementor_json("[not-json]")
        self.assertEqual(str(error.exception), "invalid_elementor_json")

    def test_html_content_is_text_only(self):
        self.assertEqual(wp_import.clean_text("<p>Hello</p><script>bad()</script><p>World</p>"), "Hello\nWorld")


if __name__ == "__main__":
    unittest.main()
