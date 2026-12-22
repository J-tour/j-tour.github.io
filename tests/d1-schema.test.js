import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const schemaPath = fileURLToPath(new URL("../migrations/0001_support_rewards_initial.sql", import.meta.url));

test("D1 schema executes as SQLite and enforces money, ownership and ledger constraints", () => {
  const python = [
    "import json, sqlite3, sys",
    "db = sqlite3.connect(':memory:')",
    "db.execute('PRAGMA foreign_keys = ON')",
    "with open(sys.argv[1], encoding='utf-8') as source: db.executescript(source.read())",
    "tables = {row[0] for row in db.execute('SELECT name FROM sqlite_master WHERE type=?', ('table',))}",
    "required = {'users','user_sessions','user_roles','artists','campaigns','rewards','credential_types','support_tiers','support_orders','order_items','payments','payment_events','refunds','ledger_accounts','ledger_journals','ledger_entries','artist_allocations','artist_credentials','credential_reminders','notifications','exchange_rates','translations','idempotency_keys','audit_logs'}",
    "assert required.issubset(tables), f'missing tables: {sorted(required - tables)}'",
    "db.execute('INSERT INTO users(id, email_lookup_hash) VALUES (?, ?)', ('u1', 'email-hash-1'))",
    "db.execute('INSERT INTO artists(id, owner_user_id, slug, display_name) VALUES (?, ?, ?, ?)', ('a1', 'u1', 'artist-one', 'Artist One'))",
    "db.execute('INSERT INTO campaigns(id, target_type, artist_id, slug, title) VALUES (?, ?, ?, ?, ?)', ('c1', 'artist', 'a1', 'campaign-one', 'Campaign One'))",
    "db.execute('INSERT INTO credential_types(code, display_name) VALUES (?, ?)', ('street-artist', 'Street Artist Permit'))",
    "db.execute('INSERT INTO artist_credentials(id, artist_id, credential_type_code, credential_type_label_snapshot) VALUES (?, ?, ?, ?)', ('cred1', 'a1', 'street-artist', 'Street Artist Permit'))",
    "db.execute('INSERT INTO rewards(id, campaign_id, title) VALUES (?, ?, ?)', ('r1', 'c1', 'Digital thank-you'))",
    "db.execute('INSERT INTO support_tiers(id, campaign_id, reward_id, code, title, amount_minor, currency, currency_exponent) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', ('t1', 'c1', 'r1', 'tier-one', 'Tier One', 100, 'TWD', 0))",
    "try:",
    "    db.execute('INSERT INTO support_tiers(id, campaign_id, code, title, amount_minor, currency, currency_exponent) VALUES (?, ?, ?, ?, ?, ?, ?)', ('bad-tier', 'c1', 'bad', 'Bad', 0, 'TWD', 0))",
    "    raise AssertionError('zero-value tier unexpectedly accepted')",
    "except sqlite3.IntegrityError:",
    "    pass",
    "db.execute('INSERT INTO ledger_accounts(id, account_code, account_name, account_type, owner_type, currency) VALUES (?, ?, ?, ?, ?, ?)', ('cash-twd', 'cash', 'Cash', 'asset', 'jtour', 'TWD'))",
    "db.execute('INSERT INTO ledger_journals(id, source_type, source_id, currency, journal_status, debit_total_minor, credit_total_minor) VALUES (?, ?, ?, ?, ?, ?, ?)', ('j1', 'adjustment', 'adjustment-1', 'TWD', 'draft', 100, 100))",
    "db.execute('INSERT INTO ledger_entries(id, journal_id, account_id, currency, entry_side, amount_minor) VALUES (?, ?, ?, ?, ?, ?)', ('e1', 'j1', 'cash-twd', 'TWD', 'debit', 100))",
    "db.execute('UPDATE ledger_journals SET journal_status = ? WHERE id = ?', ('posted', 'j1'))",
    "try:",
    "    db.execute('UPDATE ledger_entries SET amount_minor = 200 WHERE id = ?', ('e1',))",
    "    raise AssertionError('posted ledger entry unexpectedly mutable')",
    "except sqlite3.IntegrityError:",
    "    pass",
    "try:",
    "    db.execute('UPDATE ledger_journals SET debit_total_minor = 200 WHERE id = ?', ('j1',))",
    "    raise AssertionError('posted journal unexpectedly mutable')",
    "except sqlite3.IntegrityError:",
    "    pass",
    "db.execute('INSERT INTO ledger_journals(id, source_type, source_id, currency, journal_status) VALUES (?, ?, ?, ?, ?)', ('j2', 'adjustment', 'adjustment-2', 'USD', 'draft'))",
    "try:",
    "    db.execute('INSERT INTO ledger_entries(id, journal_id, account_id, currency, entry_side, amount_minor) VALUES (?, ?, ?, ?, ?, ?)', ('bad-entry', 'j2', 'cash-twd', 'USD', 'debit', 100))",
    "    raise AssertionError('cross-currency ledger entry unexpectedly accepted')",
    "except sqlite3.IntegrityError:",
    "    pass",
    "columns = {row[1]: row[2] for row in db.execute('PRAGMA table_info(support_orders)')}",
    "assert columns['displayed_amount_minor'] == 'INTEGER'",
    "assert columns['charge_amount_minor'] == 'INTEGER'",
    "print(json.dumps({'tables': len(tables), 'currency_columns': 'INTEGER', 'constraints': 'passed'}))"
  ].join("\n");
  const result = spawnSync("python3", ["-c", python, schemaPath], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const report = JSON.parse(result.stdout.trim());
  assert.ok(report.tables >= 20);
  assert.equal(report.currency_columns, "INTEGER");
  assert.equal(report.constraints, "passed");
});
