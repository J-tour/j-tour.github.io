#!/usr/bin/env python3
"""Allowlisted WordPress importer. Never executes SQL; dry-run is the default."""
from __future__ import annotations
import argparse, gzip, html, json, re, sqlite3, sys
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit
import uuid

TICK = chr(96)
TABLE_COLUMNS = {
    "wp_posts": {"ID", "post_author", "post_date", "post_date_gmt", "post_content", "post_title", "post_excerpt", "post_status", "comment_status", "ping_status", "post_password", "post_name", "to_ping", "pinged", "post_modified", "post_modified_gmt", "post_content_filtered", "post_parent", "guid", "menu_order", "post_type", "post_mime_type", "comment_count"},
    "wp_postmeta": {"meta_id", "post_id", "meta_key", "meta_value"},
}
COLLECTIONS = {"jt_member": "artists", "jt_event": "events", "jt_partner": "partners"}
META_KEYS = {
    "jt_member": {"jt_bio", "jt_bio_en", "jt_focus", "jt_label", "jt_accent"},
    "jt_event": {"jt_title_en", "jt_event_date", "jt_date", "jt_location", "jt_location_en", "jt_map", "jt_note", "jt_note_en"},
    "jt_partner": {"jt_url", "jt_caption", "jt_caption_en"},
}
MAX_SOURCE_BYTES = 32 * 1024 * 1024

class SafeImportError(Exception):
    pass

def mysql_value(raw):
    raw = raw.strip()
    if raw.upper() == "NULL":
        return None
    if raw.startswith("'") and raw.endswith("'"):
        value = raw[1:-1].replace("''", "'")
        for old, new in ((r"\0", "\0"), (r"\b", "\b"), (r"\n", "\n"), (r"\r", "\r"), (r"\t", "\t"), (r"\Z", "\x1a"), (r"\\", "\\"), (r"\'", "'"), (r'\"', '"')):
            value = value.replace(old, new)
        return value
    return raw

def parse_insert_rows(sql, table):
    """Parse tuples from one exact allowlisted INSERT; source SQL is data only."""
    if table not in TABLE_COLUMNS:
        raise SafeImportError("table_not_allowlisted")
    pattern = re.compile(r"INSERT\s+INTO\s+" + re.escape(TICK + table + TICK) + r"\s*\((.*?)\)\s*VALUES", re.I | re.S)
    match = pattern.search(sql)
    if not match:
        return []
    columns = re.findall(re.escape(TICK) + r"([^" + re.escape(TICK) + r"]+)" + re.escape(TICK), match.group(1))
    if not columns or len(columns) != len(set(columns)) or not set(columns).issubset(TABLE_COLUMNS[table]):
        raise SafeImportError("invalid_insert_columns")
    i, rows = match.end(), []
    while i < len(sql):
        while i < len(sql) and (sql[i].isspace() or sql[i] == ","):
            i += 1
        if i >= len(sql) or sql[i] == ";":
            break
        if sql[i] != "(":
            raise SafeImportError("invalid_insert_values")
        i += 1
        values, token, quoted, escaped = [], [], False, False
        while i < len(sql):
            char = sql[i]
            if quoted:
                token.append(char)
                if escaped:
                    escaped = False
                elif char == "\\":
                    escaped = True
                elif char == "'":
                    if i + 1 < len(sql) and sql[i + 1] == "'":
                        i += 1
                        token.append("'")
                    else:
                        quoted = False
            else:
                if char == "'":
                    quoted = True
                    token.append(char)
                elif char == ",":
                    values.append(mysql_value("".join(token)))
                    token = []
                elif char == ")":
                    values.append(mysql_value("".join(token)))
                    break
                else:
                    token.append(char)
            i += 1
        if quoted or i >= len(sql) or sql[i] != ")":
            raise SafeImportError("unterminated_insert_row")
        if len(values) != len(columns):
            raise SafeImportError("insert_column_value_mismatch")
        rows.append(dict(zip(columns, values)))
        if len(rows) > 100000:
            raise SafeImportError("source_row_limit_exceeded")
        i += 1
    return rows

class TextOnly(HTMLParser):
    BLOCKS = {"p", "div", "br", "li", "h1", "h2", "h3", "h4", "blockquote"}
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts, self.skip_depth = [], 0
    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style", "iframe", "object", "svg"}:
            self.skip_depth += 1
        elif not self.skip_depth and tag in self.BLOCKS:
            self.parts.append("\n")
    def handle_endtag(self, tag):
        if tag in {"script", "style", "iframe", "object", "svg"} and self.skip_depth:
            self.skip_depth -= 1
        elif not self.skip_depth and tag in self.BLOCKS:
            self.parts.append("\n")
    def handle_data(self, data):
        if not self.skip_depth:
            self.parts.append(data)


class ElementorStructureParser(HTMLParser):
    """Extract semantic headings and text without retaining executable markup."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks = []
        self.current_tag = None
        self.current_parts = []
        self.skip_depth = 0

    def _flush(self):
        if not self.current_tag:
            return
        text = re.sub(r"\s+", " ", "".join(self.current_parts)).strip()
        if text:
            if self.current_tag.startswith("h"):
                self.blocks.append({
                    "type": "heading",
                    "level": 2 if self.current_tag in {"h1", "h2"} else 3,
                    "text": text[:5000],
                })
            else:
                self.blocks.append({"type": "text", "text": text[:5000]})
        self.current_tag, self.current_parts = None, []

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style", "iframe", "object", "svg"}:
            self.skip_depth += 1
            return
        if self.skip_depth:
            return
        if tag in {"h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "blockquote"}:
            self._flush()
            self.current_tag, self.current_parts = tag, []
        elif tag == "br" and self.current_tag:
            self.current_parts.append(" ")

    def handle_endtag(self, tag):
        if tag in {"script", "style", "iframe", "object", "svg"} and self.skip_depth:
            self.skip_depth -= 1
            return
        if not self.skip_depth and tag == self.current_tag:
            self._flush()

    def handle_data(self, data):
        if self.current_tag and not self.skip_depth:
            self.current_parts.append(data)


def normalize_elementor_json(value):
    """Normalize the WordPress export's backslash + physical newline defect."""
    if not isinstance(value, str) or not value.strip():
        raise SafeImportError("invalid_elementor_json")
    normalized = value.replace("\\\r\n", "\\n").replace("\\\n", "\\n")
    try:
        payload = json.loads(normalized)
    except (TypeError, ValueError):
        raise SafeImportError("invalid_elementor_json") from None
    if not isinstance(payload, list):
        raise SafeImportError("invalid_elementor_json")
    return payload


def extract_elementor_text_structure(value):
    """Return report-only text/heading structure; never returns raw HTML."""
    parser = ElementorStructureParser()
    parser.feed(str(value or ""))
    parser.close()
    parser._flush()
    return parser.blocks


def inspect_elementor_page(value):
    """Inventory supported Elementor widgets for a fixed-key page, report only."""
    tree = normalize_elementor_json(value)
    report = {
        "text_editors": [],
        "section_headings": [],
        "dynamic_blocks": [],
        "unsupported_widgets": [],
    }
    allowed_dynamic = {
        "members", "calendar", "events_upcoming", "events_past",
        "booking_contact", "events_recent", "calendar_compact",
    }

    def visit(item):
        if isinstance(item, dict):
            widget_type = item.get("widgetType")
            settings = item.get("settings")
            if widget_type == "text-editor" and isinstance(settings, dict):
                classes = str(settings.get("_css_classes") or "").split()
                locale = "en" if "jt-en" in classes else "zh" if "jt-zh" in classes else "unknown"
                report["text_editors"].append({
                    "locale": locale,
                    "blocks": extract_elementor_text_structure(settings.get("editor", "")),
                })
            elif widget_type == "jtour-section-head" and isinstance(settings, dict):
                zh = clean_text(settings.get("zh"), 500)
                en = clean_text(settings.get("en"), 500)
                if zh or en:
                    report["section_headings"].append({
                        "heading_zh": zh,
                        "heading_en": en,
                        "alignment": str(settings.get("align") or "left"),
                    })
            elif widget_type == "jtour-block":
                dynamic_type = settings.get("type") if isinstance(settings, dict) else ""
                if dynamic_type in allowed_dynamic:
                    report["dynamic_blocks"].append(dynamic_type)
                elif not settings and not item.get("elements"):
                    report["unsupported_widgets"].append("empty_custom_widget")
                else:
                    report["unsupported_widgets"].append("unmapped_custom_widget")
            for child in item.values():
                visit(child)
        elif isinstance(item, list):
            for child in item:
                visit(child)

    visit(tree)
    return report

def clean_text(value, limit=5000):
    if value is None:
        return ""
    parser = TextOnly()
    parser.feed(str(value))
    parser.close()
    text = "".join(parser.parts)
    return re.sub(r"\n{2,}", "\n", re.sub(r"[ \t]+\n", "\n", text)).strip()[:limit]

def safe_https(value):
    value = clean_text(value, 2048).strip()
    if not value:
        return ""
    try:
        parsed = urlsplit(value)
        host = (parsed.hostname or "").lower()
        if parsed.scheme != "https" or not host or parsed.username or parsed.password:
            return ""
        if host in {"localhost", "127.0.0.1", "::1"} or host.endswith(".local"):
            return ""
        return value
    except ValueError:
        return ""

def slug_value(value, source_id):
    slug = unquote(str(value or "")).strip().strip("/")
    slug = re.sub(r"[^A-Za-z0-9_\-\u0080-\uffff]+", "-", slug).strip("-").lower()
    return (slug or f"wp-{source_id}")[:180]

def as_int(value, default=0):
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        return default

def normalize_records(posts, metadata):
    allowed_meta = set().union(*META_KEYS.values())
    meta_by_post = {}
    for row in metadata:
        post_id, key = str(row.get("post_id") or "").strip(), str(row.get("meta_key") or "").strip()
        if key in allowed_meta:
            meta_by_post.setdefault(post_id, {})[key] = str(row.get("meta_value") or "")
    records = {"artists": [], "events": [], "partners": []}
    report = {"source_posts": len(posts), "eligible": {k: 0 for k in records}, "skipped": {}, "invalid": {}}
    for post in posts:
        post_type, status = str(post.get("post_type") or "").strip(), str(post.get("post_status") or "").strip()
        collection = COLLECTIONS.get(post_type)
        if not collection or status != "publish":
            report["skipped"]["unsupported_type_or_status"] = report["skipped"].get("unsupported_type_or_status", 0) + 1
            continue
        source_id, title = as_int(post.get("ID"), -1), clean_text(post.get("post_title"), 300)
        if source_id <= 0 or not title:
            report["invalid"]["missing_id_or_title"] = report["invalid"].get("missing_id_or_title", 0) + 1
            continue
        meta = meta_by_post.get(str(source_id), {})
        base = {"source_wp_id": source_id, "slug": slug_value(post.get("post_name"), source_id), "status": "draft", "sort_order": as_int(post.get("menu_order"))}
        content = clean_text(post.get("post_content") or post.get("post_excerpt"))
        if collection == "artists":
            record = {**base, "name": title, "name_en": "", "bio": clean_text(meta.get("jt_bio")) or content, "bio_en": clean_text(meta.get("jt_bio_en")), "focus": clean_text(meta.get("jt_focus"), 120), "label": clean_text(meta.get("jt_label"), 120), "accent": clean_text(meta.get("jt_accent"), 32)}
        elif collection == "events":
            date = clean_text(meta.get("jt_event_date"), 32).strip()
            try:
                datetime.strptime(date, "%Y-%m-%d")
            except ValueError:
                report["invalid"]["invalid_event_date"] = report["invalid"].get("invalid_event_date", 0) + 1
                continue
            record = {**base, "title": title, "title_en": clean_text(meta.get("jt_title_en"), 300), "event_date": date, "event_time": clean_text(meta.get("jt_date"), 120), "location": clean_text(meta.get("jt_location"), 500), "location_en": clean_text(meta.get("jt_location_en"), 500), "map_url": safe_https(meta.get("jt_map")), "description": clean_text(meta.get("jt_note")) or content, "description_en": clean_text(meta.get("jt_note_en"))}
        else:
            record = {**base, "name": title, "name_en": "", "description": clean_text(meta.get("jt_caption")) or content, "description_en": clean_text(meta.get("jt_caption_en")), "website": safe_https(meta.get("jt_url"))}
        records[collection].append(record)
        report["eligible"][collection] += 1
    report["eligible_total"] = sum(report["eligible"].values())
    report["skipped_total"] = sum(report["skipped"].values())
    report["invalid_total"] = sum(report["invalid"].values())
    return records, report


def convert_elementor_page(value):
    """Create a sanitized, review-only typed block plan from one Elementor page."""
    tree = normalize_elementor_json(value)
    widgets = []

    def collect(item):
        if isinstance(item, dict):
            if item.get("elType") == "widget":
                widgets.append(item)
            for child in item.values():
                collect(child)
        elif isinstance(item, list):
            for child in item:
                collect(child)

    collect(tree)
    blocks, skipped, warnings = [], [], []
    pending_zh = None

    def localized(block, locale):
        if block["type"] == "text":
            return {
                "block_type": "text",
                "text_zh": block["text"] if locale == "zh" else "",
                "text_en": block["text"] if locale == "en" else "",
            }
        if locale == "zh":
            return {
                "block_type": "section_heading",
                "heading_zh": block["text"],
                "heading_en": "",
                "heading_level": block["level"],
                "alignment": "left",
            }
        warnings.append("english_heading_without_chinese_pair")
        return {"block_type": "text", "text_zh": "", "text_en": block["text"]}

    def append_pair(zh_blocks, en_blocks):
        count = max(len(zh_blocks), len(en_blocks))
        for index in range(count):
            zh = zh_blocks[index] if index < len(zh_blocks) else None
            en = en_blocks[index] if index < len(en_blocks) else None
            if zh and en and zh["type"] == en["type"]:
                if zh["type"] == "heading":
                    blocks.append({
                        "block_type": "section_heading",
                        "heading_zh": zh["text"],
                        "heading_en": en["text"],
                        "heading_level": zh["level"],
                        "alignment": "left",
                    })
                else:
                    blocks.append({
                        "block_type": "text",
                        "text_zh": zh["text"],
                        "text_en": en["text"],
                    })
            else:
                if zh:
                    blocks.append(localized(zh, "zh"))
                if en:
                    blocks.append(localized(en, "en"))
                if zh or en:
                    warnings.append("bilingual_block_structure_mismatch")

    def flush_pending():
        nonlocal pending_zh
        if pending_zh is not None:
            append_pair(pending_zh, [])
            pending_zh = None

    for widget in widgets:
        widget_type = widget.get("widgetType")
        settings = widget.get("settings")
        if widget_type == "text-editor" and isinstance(settings, dict):
            classes = str(settings.get("_css_classes") or "").split()
            locale = "en" if "jt-en" in classes else "zh" if "jt-zh" in classes else "unknown"
            parsed = extract_elementor_text_structure(settings.get("editor", ""))
            if locale == "zh":
                flush_pending()
                pending_zh = parsed
            elif locale == "en":
                if pending_zh is None:
                    append_pair([], parsed)
                else:
                    append_pair(pending_zh, parsed)
                    pending_zh = None
            else:
                flush_pending()
                if parsed:
                    skipped.append("text_editor_without_language_class")
        elif widget_type == "jtour-section-head" and isinstance(settings, dict):
            flush_pending()
            zh = clean_text(settings.get("zh"), 500)
            en = clean_text(settings.get("en"), 500)
            if zh:
                alignment = settings.get("align") if settings.get("align") in {"left", "center", "right"} else "left"
                blocks.append({
                    "block_type": "section_heading",
                    "heading_zh": zh,
                    "heading_en": en,
                    "heading_level": 2,
                    "alignment": alignment,
                })
            elif en:
                warnings.append("section_heading_missing_chinese")
        elif widget_type == "jtour-block":
            flush_pending()
            dynamic_type = settings.get("type") if isinstance(settings, dict) else ""
            if dynamic_type in {"members", "calendar", "events_upcoming", "events_past", "booking_contact", "events_recent", "calendar_compact"}:
                blocks.append({"block_type": "dynamic", "dynamic_type": dynamic_type})
            elif not settings and not widget.get("elements"):
                skipped.append("empty_custom_widget")
            else:
                skipped.append("unmapped_custom_widget")
        elif widget_type in {"image", "gallery", "image-carousel", "slides"}:
            flush_pending()
            skipped.append("image_or_gallery_widget")
        elif widget_type:
            flush_pending()
            skipped.append("unsupported_widget:" + str(widget_type)[:80])

    flush_pending()
    if len(blocks) > 40:
        warnings.append("page_block_limit_exceeded")
    return {
        "blocks": blocks[:40],
        "skipped": skipped,
        "warnings": warnings,
        "valid": len(blocks) <= 40 and not any("missing_chinese" in item for item in warnings),
    }


def build_page_dry_run(posts, metadata):
    """Build a report-only plan for the four allowlisted published WordPress pages."""
    page_slugs = {"home", "about", "events", "booking"}
    meta_by_post = {}
    for row in metadata:
        if row.get("meta_key") == "_elementor_data":
            meta_by_post.setdefault(str(row.get("post_id") or ""), row.get("meta_value") or "")
    pages, skipped = [], []
    for post in posts:
        if post.get("post_type") != "page" or post.get("post_status") != "publish":
            continue
        slug = str(post.get("post_name") or "").strip()
        if slug not in page_slugs:
            skipped.append({"source_wp_id": as_int(post.get("ID"), -1), "reason": "page_slug_not_allowlisted"})
            continue
        source_id = as_int(post.get("ID"), -1)
        raw = meta_by_post.get(str(source_id))
        if source_id <= 0 or not raw:
            skipped.append({"source_wp_id": source_id, "reason": "elementor_data_missing"})
            continue
        plan = convert_elementor_page(raw)
        pages.append({
            "source_wp_id": source_id,
            "slug": slug,
            "title": clean_text(post.get("post_title"), 300),
            "title_en": "",
            "status": "draft",
            **plan,
        })
    return {
        "dry_run": True,
        "eligible_pages": len(pages),
        "skipped_pages": skipped,
        "pages": pages,
        "applied": False,
    }

def read_dump(path):
    if path.stat().st_size > MAX_SOURCE_BYTES:
        raise SafeImportError("source_file_too_large")
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8", errors="strict") as stream:
        sql = stream.read(MAX_SOURCE_BYTES + 1)
    if len(sql.encode("utf-8")) > MAX_SOURCE_BYTES:
        raise SafeImportError("decompressed_source_too_large")
    return parse_insert_rows(sql, "wp_posts"), parse_insert_rows(sql, "wp_postmeta")

def _target_tables():
    return {
        "artists": ("cms_artists", ["source_wp_id", "slug", "name", "name_en", "bio", "bio_en", "focus", "label", "accent", "status", "sort_order"], ["id", "owner_user_id", "updated_at"]),
        "events": ("cms_events", ["source_wp_id", "slug", "title", "title_en", "event_date", "event_time", "location", "location_en", "map_url", "description", "description_en", "status", "sort_order"], ["id", "updated_at"]),
        "partners": ("cms_partners", ["source_wp_id", "slug", "name", "name_en", "description", "description_en", "website", "status", "sort_order"], ["id", "owner_user_id", "updated_at"]),
    }


def _require_import_schema(db):
    for table, _, _ in _target_tables().values():
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone():
            raise SafeImportError("target_schema_missing")
    for table in ("cms_import_batches", "cms_import_batch_records"):
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone():
            raise SafeImportError("import_batch_schema_missing")


def apply_sqlite(database, records, source_name):
    """Apply one local SQLite batch and retain before/after snapshots for rollback."""
    db = sqlite3.connect(database)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    batch_id = uuid.uuid4().hex
    counts = {"inserted": 0, "updated": 0}
    try:
        _require_import_schema(db)
        with db:
            db.execute(
                "INSERT INTO cms_import_batches (id, source_name, status) VALUES (?, ?, 'applied')",
                (batch_id, str(source_name)[:255]),
            )
            for collection, (table, columns, guards) in _target_tables().items():
                snapshot_columns = list(dict.fromkeys([*guards, *columns]))
                names = ", ".join(columns)
                marks = ", ".join("?" for _ in columns)
                updates = ", ".join(f"{column}=excluded.{column}" for column in columns if column != "source_wp_id")
                query = f"INSERT INTO {table} ({names}) VALUES ({marks}) ON CONFLICT(source_wp_id) DO UPDATE SET {updates}"
                snapshot_names = ", ".join(snapshot_columns)
                snapshot_select = f"SELECT {snapshot_names} FROM {table} WHERE source_wp_id = ?"
                for record in records[collection]:
                    before_row = db.execute(snapshot_select, (record["source_wp_id"],)).fetchone()
                    before = dict(before_row) if before_row else None
                    write_record = dict(record)
                    if before is not None:
                        content_fields = [column for column in columns if column not in {"source_wp_id", "status"}]
                        changed_content = any(before.get(column) != write_record.get(column, "") for column in content_fields)
                        write_record["status"] = "draft" if changed_content else before["status"]
                    db.execute(query, [write_record.get(column, "") for column in columns])
                    after = dict(db.execute(snapshot_select, (record["source_wp_id"],)).fetchone())
                    operation = "updated" if before is not None else "inserted"
                    counts[operation] += 1
                    db.execute(
                        """INSERT INTO cms_import_batch_records
                        (batch_id, collection, source_wp_id, operation, before_json, after_json)
                        VALUES (?, ?, ?, ?, ?, ?)""",
                        (
                            batch_id, collection, record["source_wp_id"], operation,
                            json.dumps(before, ensure_ascii=False) if before is not None else None,
                            json.dumps(after, ensure_ascii=False),
                        ),
                    )
        return {"batch_id": batch_id, **counts}
    finally:
        db.close()


def rollback_sqlite(database, batch_id):
    """Rollback a local import batch only if none of its rows changed afterwards."""
    db = sqlite3.connect(database)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    rolled_back = 0
    try:
        _require_import_schema(db)
        batch = db.execute("SELECT id, status FROM cms_import_batches WHERE id = ?", (batch_id,)).fetchone()
        if not batch:
            raise SafeImportError("import_batch_not_found")
        if batch["status"] != "applied":
            raise SafeImportError("import_batch_not_applied")
        entries = db.execute(
            "SELECT collection, source_wp_id, before_json, after_json FROM cms_import_batch_records WHERE batch_id = ? ORDER BY collection, source_wp_id",
            (batch_id,),
        ).fetchall()
        with db:
            for entry in entries:
                table, columns, guards = _target_tables()[entry["collection"]]
                snapshot_columns = list(dict.fromkeys([*guards, *columns]))
                names = ", ".join(snapshot_columns)
                current_row = db.execute(
                    f"SELECT {names} FROM {table} WHERE source_wp_id = ?",
                    (entry["source_wp_id"],),
                ).fetchone()
                after = json.loads(entry["after_json"])
                if current_row is None or dict(current_row) != after:
                    raise SafeImportError("rollback_conflict")
                if entry["before_json"] is None:
                    result = db.execute(
                        f"DELETE FROM {table} WHERE source_wp_id = ?",
                        (entry["source_wp_id"],),
                    )
                else:
                    before = json.loads(entry["before_json"])
                    assignments = ", ".join(f"{column} = ?" for column in columns if column != "source_wp_id")
                    values = [before[column] for column in columns if column != "source_wp_id"]
                    result = db.execute(
                        f"UPDATE {table} SET {assignments} WHERE source_wp_id = ?",
                        (*values, entry["source_wp_id"]),
                    )
                if result.rowcount != 1:
                    raise SafeImportError("rollback_conflict")
                rolled_back += 1
            status_update = db.execute(
                "UPDATE cms_import_batches SET status = 'rolled_back', rolled_back_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'applied'",
                (batch_id,),
            )
            if status_update.rowcount != 1:
                raise SafeImportError("import_batch_not_applied")
        return {"batch_id": batch_id, "rolled_back_records": rolled_back}
    finally:
        db.close()


def main(argv=None):
    parser = argparse.ArgumentParser(description="Dry-run-first J-TOUR WordPress importer")
    parser.add_argument("source", type=Path, nargs="?", help="WordPress .sql or .sql.gz dump")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--apply", action="store_true", help="write to a local SQLite CMS database")
    mode.add_argument("--rollback-batch", help="roll back a previously applied local SQLite batch")
    parser.add_argument("--sqlite", type=Path, help="local SQLite database initialized with cms/schema.sql")
    parser.add_argument("--report", type=Path, help="write sanitized JSON plan or operation report")
    args = parser.parse_args(argv)
    if (args.apply or args.rollback_batch) and not args.sqlite:
        parser.error("--apply/--rollback-batch requires --sqlite")
    if args.sqlite and not (args.apply or args.rollback_batch):
        parser.error("--sqlite requires --apply or --rollback-batch")
    if args.rollback_batch and args.source:
        parser.error("source must be omitted with --rollback-batch")
    if not args.rollback_batch and not args.source:
        parser.error("source is required for dry-run or --apply")
    try:
        if args.rollback_batch:
            report = {"rollback": rollback_sqlite(args.sqlite, args.rollback_batch)}
            output = {"report": report}
        else:
            posts, metadata = read_dump(args.source)
            records, report = normalize_records(posts, metadata)
            page_dry_run = build_page_dry_run(posts, metadata)
            if args.apply:
                applied = apply_sqlite(args.sqlite, records, args.source.name)
                report.update({"applied_to_local_sqlite": True, **applied})
            else:
                report["dry_run"] = True
            output = {"report": report, "records": records, "page_dry_run": page_dry_run}
        if args.report:
            args.report.write_text(json.dumps(output, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0
    except (OSError, UnicodeError, sqlite3.Error, ValueError, SafeImportError) as error:
        code = str(error) if isinstance(error, SafeImportError) else "import_failed"
        print(json.dumps({"error": code}), file=sys.stderr)
        return 2

if __name__ == "__main__":
    raise SystemExit(main())
