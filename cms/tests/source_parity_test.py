import importlib.util
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / "cms" / "tests" / "fixtures" / "wp-source-collections.json"
IMPORTER = ROOT / "cms" / "importer" / "wp_import.py"

spec = importlib.util.spec_from_file_location("wp_import", IMPORTER)
wp_import = importlib.util.module_from_spec(spec)
spec.loader.exec_module(wp_import)


class WordPressSourceParityTests(unittest.TestCase):
    def test_allowlisted_source_snapshot_normalizes_to_expected_cms_records(self):
        fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
        self.assertEqual(
            fixture["source_archive_sha256"],
            "d38debcd19ffac391e0d3d3b41ee9e3e91dbaf1947841db19e19c129c8f9f8a1",
        )
        records, report = wp_import.normalize_records(fixture["posts"], fixture["metadata"])

        self.assertEqual(report["source_posts"], 11)
        self.assertEqual(report["eligible"], {"artists": 6, "events": 4, "partners": 1})
        self.assertEqual(report["eligible_total"], 11)
        self.assertEqual(report["invalid_total"], 0)
        self.assertEqual(report["skipped_total"], 0)

        artists = records["artists"]
        self.assertEqual(
            [(r["source_wp_id"], r["slug"], r["name"], r["sort_order"]) for r in artists],
            [(5, "dipsy", "Dipsy", 1), (7, "家齊", "家齊", 2), (9, "sean", "Sean", 3),
             (11, "昊昊", "昊昊", 4), (13, "kian", "Kian", 5), (15, "忻妍", "忻妍", 6)],
        )
        self.assertEqual(artists[0]["bio"], "絕世美聲，擅長透過溫暖的聲線感動人心，傳遞正念，療癒群眾。")
        self.assertEqual(artists[0]["bio_en"], "A breathtaking voice. His warm tone moves hearts, spreads positivity and heals the crowd.")
        self.assertEqual(artists[3]["bio"], "浪漫知性的全方位音樂人，縝密地計算下個音符的降落點。")
        self.assertEqual(artists[3]["focus"], "45% 6%")
        self.assertEqual(artists[3]["accent"], "#d4caa3")

        events = records["events"]
        self.assertEqual(
            [(r["source_wp_id"], r["event_date"], r["event_time"], r["sort_order"]) for r in events],
            [(17, "2025-03-08", "3/8  15:00~17:00", 1),
             (19, "2025-06-07", "6/7  14:00~16:00", 2),
             (21, "2025-09-06", "9/6 18:00~20:00", 3),
             (53, "2026-09-18", "9/18 18:00~20:00", 0)],
        )
        self.assertEqual(events[0]["title_en"], "Voice of Love Practice I")
        self.assertEqual(events[1]["location_en"], "Big Clock Plaza, Zhongli, Taoyuan")
        self.assertEqual(events[3]["title_en"], "Straight Outta Hsinchu LGBTQ+ Festival Prelude Event")
        self.assertTrue(all(r["map_url"].startswith("https://") for r in events))

        partner = records["partners"][0]
        self.assertEqual(
            (partner["source_wp_id"], partner["slug"], partner["name"], partner["description"],
             partner["description_en"], partner["website"], partner["sort_order"]),
            (25, "風城部屋", "風城部屋", "新竹彩虹文化祭 2024–2026",
             "Hsinchu Rainbow Festival 2024–2026", "https://www.instagram.com/gisneylandhsc/", 1),
        )
        self.assertTrue(all(r["status"] == "draft" for group in records.values() for r in group))

        # The preview snapshot was exported read-only from D1. Compare every mapped
        # field and preserve only explicitly documented target-side enrichments.
        snapshot = fixture["preview_snapshot"]
        enrichments = fixture["allowed_target_enrichments"]
        self.assertEqual(set(snapshot), set(records))
        for collection, source_rows in records.items():
            target_rows = snapshot[collection]
            self.assertEqual(len(target_rows), len(source_rows))
            for source_row, target_row in zip(source_rows, target_rows):
                expected_target = dict(source_row)
                for enrichment in enrichments:
                    if enrichment["collection"] == collection and enrichment["source_wp_id"] == source_row["source_wp_id"]:
                        self.assertEqual(source_row.get(enrichment["field"]), enrichment["source_value"])
                        expected_target[enrichment["field"]] = enrichment["value"]
                self.assertEqual(target_row, expected_target)
        self.assertEqual(
            enrichments,
            [{"collection": "artists", "source_wp_id": 11, "field": "name_en",
              "value": "Haw", "source_value": "",
              "note": "Preview-only enrichment absent from the supplied WordPress SQL; preserve, do not overwrite."}],
        )



if __name__ == "__main__":
    unittest.main()
