#!/usr/bin/env python3
"""Allowlisted WordPress importer. Never executes SQL; dry-run is the default."""
from __future__ import annotations
import argparse, gzip, html, json, re, sqlite3, sys
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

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

def read_dump(path):
    if path.stat().st_size > MAX_SOURCE_BYTES:
        raise SafeImportError("source_file_too_large")
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8", errors="strict") as stream:
        sql = stream.read(MAX_SOURCE_BYTES + 1)
    if len(sql.encode("utf-8")) > MAX_SOURCE_BYTES:
        raise SafeImportError("decompressed_source_too_large")
    return parse_insert_rows(sql, "wp_posts"), parse_insert_rows(sql, "wp_postmeta")

def apply_sqlite(database, records):
    tables = {
        "artists": ("cms_artists", ["source_wp_id", "slug", "name", "name_en", "bio", "bio_en", "focus", "label", "accent", "status", "sort_order"]),
        "events": ("cms_events", ["source_wp_id", "slug", "title", "title_en", "event_date", "event_time", "location", "location_en", "map_url", "description", "description_en", "status", "sort_order"]),
        "partners": ("cms_partners", ["source_wp_id", "slug", "name", "name_en", "description", "description_en", "website", "status", "sort_order"]),
    }
    db = sqlite3.connect(database)
    try:
        for table, _ in tables.values():
            if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone():
                raise SafeImportError("target_schema_missing")
        with db:
            for collection, (table, columns) in tables.items():
                names, marks = ", ".join(columns), ", ".join("?" for _ in columns)
                updates = ", ".join(f"{c}=excluded.{c}" for c in columns if c != "source_wp_id")
                query = f"INSERT INTO {table} ({names}) VALUES ({marks}) ON CONFLICT(source_wp_id) DO UPDATE SET {updates}"
                for record in records[collection]:
                    db.execute(query, [record.get(c, "") for c in columns])
    finally:
        db.close()

def main(argv=None):
    parser = argparse.ArgumentParser(description="Dry-run-first J-TOUR WordPress importer")
    parser.add_argument("source", type=Path, help="WordPress .sql or .sql.gz dump")
    parser.add_argument("--apply", action="store_true", help="write to a local SQLite CMS database")
    parser.add_argument("--sqlite", type=Path, help="local SQLite database initialized with cms/schema.sql")
    parser.add_argument("--report", type=Path, help="write sanitized JSON plan and content records")
    args = parser.parse_args(argv)
    if args.apply and not args.sqlite:
        parser.error("--apply requires --sqlite")
    if args.sqlite and not args.apply:
        parser.error("--sqlite requires --apply")
    try:
        posts, metadata = read_dump(args.source)
        records, report = normalize_records(posts, metadata)
        if args.apply:
            apply_sqlite(args.sqlite, records)
            report["applied_to_local_sqlite"] = True
        else:
            report["dry_run"] = True
        if args.report:
            args.report.write_text(json.dumps({"report": report, "records": records}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0
    except (OSError, UnicodeError, sqlite3.Error, SafeImportError) as error:
        code = str(error) if isinstance(error, SafeImportError) else "import_failed"
        print(json.dumps({"error": code}), file=sys.stderr)
        return 2

if __name__ == "__main__":
    raise SystemExit(main())
