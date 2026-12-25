-- J-TOUR Support & Rewards — D1 schema draft (SQLite)
-- Design artifact only. Do not apply to a production database without review.
-- Amounts are integer minor units. Never use REAL for currency.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email_ciphertext TEXT,
  email_lookup_hash TEXT UNIQUE,
  account_status TEXT NOT NULL DEFAULT 'active'
    CHECK (account_status IN ('active', 'suspended', 'closed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE user_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_user_sessions_user_expiry ON user_sessions(user_id, expires_at);

CREATE TABLE user_roles (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN (
    'super_admin', 'finance_admin', 'content_editor', 'operations', 'artist'
  )),
  granted_by TEXT REFERENCES users(id),
  granted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at TEXT,
  PRIMARY KEY (user_id, role)
);
CREATE INDEX idx_user_roles_role_active ON user_roles(role, revoked_at);

CREATE TABLE artists (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
  slug TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  profile_status TEXT NOT NULL DEFAULT 'draft'
    CHECK (profile_status IN ('draft', 'published', 'suspended', 'archived')),
  public_profile_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE campaigns (
  id TEXT PRIMARY KEY,
  target_type TEXT NOT NULL CHECK (target_type IN ('jtour', 'artist', 'event', 'project')),
  artist_id TEXT REFERENCES artists(id),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  campaign_status TEXT NOT NULL DEFAULT 'draft'
    CHECK (campaign_status IN ('draft', 'scheduled', 'active', 'paused', 'closed', 'archived')),
  starts_at TEXT,
  ends_at TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((target_type = 'artist' AND artist_id IS NOT NULL) OR
         (target_type <> 'artist' AND artist_id IS NULL))
);
CREATE INDEX idx_campaigns_status_window ON campaigns(campaign_status, starts_at, ends_at);

CREATE TABLE rewards (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  fulfillment_type TEXT NOT NULL DEFAULT 'none'
    CHECK (fulfillment_type IN ('none', 'digital', 'physical')),
  inventory_limit INTEGER CHECK (inventory_limit IS NULL OR inventory_limit >= 0),
  reserved_quantity INTEGER NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0),
  reward_status TEXT NOT NULL DEFAULT 'active'
    CHECK (reward_status IN ('draft', 'active', 'paused', 'retired')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_rewards_campaign_status ON rewards(campaign_id, reward_status);

CREATE TABLE support_tiers (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  reward_id TEXT REFERENCES rewards(id),
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  currency_exponent INTEGER NOT NULL CHECK (currency_exponent BETWEEN 0 AND 3),
  quantity_limit INTEGER CHECK (quantity_limit IS NULL OR quantity_limit >= 0),
  tier_status TEXT NOT NULL DEFAULT 'active'
    CHECK (tier_status IN ('draft', 'active', 'paused', 'retired')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (campaign_id, code)
);
CREATE INDEX idx_support_tiers_campaign_status ON support_tiers(campaign_id, tier_status);

CREATE TABLE support_orders (
  id TEXT PRIMARY KEY,
  public_reference TEXT NOT NULL UNIQUE,
  supporter_user_id TEXT REFERENCES users(id),
  supporter_email_ciphertext TEXT,
  supporter_email_lookup_hash TEXT,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  target_type TEXT NOT NULL CHECK (target_type IN ('jtour', 'artist', 'event', 'project')),
  target_id TEXT NOT NULL,
  order_status TEXT NOT NULL DEFAULT 'pending_payment'
    CHECK (order_status IN (
      'draft', 'pending_payment', 'paid', 'payment_failed',
      'cancelled', 'partially_refunded', 'refunded'
    )),
  displayed_currency TEXT NOT NULL CHECK (length(displayed_currency) = 3),
  charge_currency TEXT NOT NULL CHECK (length(charge_currency) = 3),
  settlement_currency TEXT NOT NULL CHECK (length(settlement_currency) = 3),
  displayed_amount_minor INTEGER NOT NULL CHECK (displayed_amount_minor >= 0),
  charge_amount_minor INTEGER NOT NULL CHECK (charge_amount_minor >= 0),
  settlement_amount_minor INTEGER CHECK (settlement_amount_minor IS NULL OR settlement_amount_minor >= 0),
  exchange_rate_snapshot TEXT,
  exchange_rate_source TEXT,
  exchange_rate_observed_at TEXT,
  quote_expires_at TEXT,
  accepted_terms_version TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_support_orders_supporter_created ON support_orders(supporter_user_id, created_at);
CREATE INDEX idx_support_orders_campaign_status ON support_orders(campaign_id, order_status, created_at);

CREATE TABLE order_items (
  id TEXT PRIMARY KEY,
  support_order_id TEXT NOT NULL REFERENCES support_orders(id) ON DELETE CASCADE,
  support_tier_id TEXT REFERENCES support_tiers(id),
  reward_id TEXT REFERENCES rewards(id),
  item_snapshot_json TEXT NOT NULL,
  reward_snapshot_json TEXT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_amount_minor INTEGER NOT NULL CHECK (unit_amount_minor >= 0),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  currency_exponent INTEGER NOT NULL CHECK (currency_exponent BETWEEN 0 AND 3),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_order_items_order ON order_items(support_order_id);

CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  support_order_id TEXT NOT NULL REFERENCES support_orders(id),
  provider TEXT NOT NULL,
  provider_payment_id TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  payment_status TEXT NOT NULL DEFAULT 'created'
    CHECK (payment_status IN ('created', 'pending', 'succeeded', 'failed', 'cancelled', 'partially_refunded', 'refunded')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  provider_reference_redacted TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (provider, provider_payment_id)
);
CREATE INDEX idx_payments_order_status ON payments(support_order_id, payment_status);

CREATE TABLE payment_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  payment_id TEXT REFERENCES payments(id),
  event_type TEXT NOT NULL,
  signature_verified INTEGER NOT NULL CHECK (signature_verified IN (0, 1)),
  processing_status TEXT NOT NULL DEFAULT 'received'
    CHECK (processing_status IN ('received', 'processing', 'processed', 'ignored', 'failed')),
  redacted_payload_json TEXT NOT NULL DEFAULT '{}',
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  processed_at TEXT,
  error_code TEXT,
  UNIQUE (provider, provider_event_id)
);
CREATE INDEX idx_payment_events_status_received ON payment_events(processing_status, received_at);

CREATE TABLE refunds (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES payments(id),
  support_order_id TEXT NOT NULL REFERENCES support_orders(id),
  provider_refund_id TEXT,
  refund_status TEXT NOT NULL DEFAULT 'requested'
    CHECK (refund_status IN ('requested', 'approved', 'processing', 'succeeded', 'failed', 'rejected')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  reason TEXT NOT NULL,
  requested_by TEXT REFERENCES users(id),
  approved_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (payment_id, provider_refund_id)
);
CREATE INDEX idx_refunds_order_status ON refunds(support_order_id, refund_status);

CREATE TABLE ledger_accounts (
  id TEXT PRIMARY KEY,
  account_code TEXT NOT NULL,
  account_name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('asset', 'liability', 'income', 'expense', 'equity')),
  owner_type TEXT NOT NULL CHECK (owner_type IN ('jtour', 'artist', 'provider', 'system')),
  owner_id TEXT,
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (account_code, currency),
  UNIQUE (id, currency)
);

CREATE TABLE ledger_journals (
  id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL CHECK (source_type IN ('payment', 'refund', 'adjustment')),
  source_id TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  journal_status TEXT NOT NULL DEFAULT 'draft'
    CHECK (journal_status IN ('draft', 'posted', 'reversed')),
  debit_total_minor INTEGER NOT NULL DEFAULT 0 CHECK (debit_total_minor >= 0),
  credit_total_minor INTEGER NOT NULL DEFAULT 0 CHECK (credit_total_minor >= 0),
  created_by TEXT REFERENCES users(id),
  posted_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (source_type, source_id),
  UNIQUE (id, currency),
  CHECK (journal_status <> 'posted' OR
         (debit_total_minor > 0 AND debit_total_minor = credit_total_minor))
);

CREATE TABLE ledger_entries (
  id TEXT PRIMARY KEY,
  journal_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  entry_side TEXT NOT NULL CHECK (entry_side IN ('debit', 'credit')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  memo TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (journal_id, currency) REFERENCES ledger_journals(id, currency),
  FOREIGN KEY (account_id, currency) REFERENCES ledger_accounts(id, currency)
);
CREATE INDEX idx_ledger_entries_journal ON ledger_entries(journal_id);
CREATE INDEX idx_ledger_entries_account_currency ON ledger_entries(account_id, currency, created_at);

-- Informational only in v1; no withdrawal or payout capability.
CREATE TABLE artist_allocations (
  id TEXT PRIMARY KEY,
  support_order_id TEXT NOT NULL REFERENCES support_orders(id),
  artist_id TEXT NOT NULL REFERENCES artists(id),
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  allocation_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (allocation_status IN ('pending', 'reviewed', 'reversed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (support_order_id, artist_id)
);

CREATE TABLE credential_types (
  code TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  jurisdiction_code TEXT,
  description TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

CREATE TABLE artist_credentials (
  id TEXT PRIMARY KEY,
  artist_id TEXT NOT NULL REFERENCES artists(id),
  credential_type_code TEXT NOT NULL REFERENCES credential_types(code),
  credential_type_label_snapshot TEXT NOT NULL,
  issuing_authority TEXT NOT NULL DEFAULT '',
  credential_number_ciphertext TEXT,
  jurisdiction_code TEXT,
  issue_date TEXT,
  expiry_date TEXT,
  application_deadline TEXT,
  credential_status TEXT NOT NULL DEFAULT 'applying'
    CHECK (credential_status IN ('applying', 'needs_more_information', 'issued', 'expired', 'rejected', 'superseded')),
  private_r2_object_key TEXT,
  notes TEXT NOT NULL DEFAULT '',
  superseded_by_credential_id TEXT REFERENCES artist_credentials(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (expiry_date IS NULL OR length(expiry_date) = 10),
  CHECK (issue_date IS NULL OR length(issue_date) = 10),
  CHECK (application_deadline IS NULL OR length(application_deadline) = 10)
);
CREATE INDEX idx_artist_credentials_artist_status ON artist_credentials(artist_id, credential_status);
CREATE INDEX idx_artist_credentials_expiry ON artist_credentials(credential_status, expiry_date);

CREATE TABLE credential_reminders (
  id TEXT PRIMARY KEY,
  credential_id TEXT NOT NULL REFERENCES artist_credentials(id),
  milestone TEXT NOT NULL CHECK (milestone IN ('90', '60', '30', '14', '7', 'overdue')),
  recipient_type TEXT NOT NULL CHECK (recipient_type IN ('artist', 'jtour_operations')),
  recipient_id TEXT,
  channel TEXT NOT NULL CHECK (channel IN ('in_app', 'email')),
  due_on TEXT NOT NULL,
  delivery_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (delivery_status IN ('pending', 'processing', 'sent', 'failed', 'cancelled')),
  dedupe_key TEXT NOT NULL UNIQUE,
  sent_at TEXT,
  provider_reference TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_credential_reminders_due ON credential_reminders(delivery_status, due_on);

CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  recipient_user_id TEXT REFERENCES users(id),
  recipient_email_ciphertext TEXT,
  channel TEXT NOT NULL CHECK (channel IN ('in_app', 'email')),
  template_key TEXT NOT NULL,
  locale TEXT NOT NULL DEFAULT 'zh-TW',
  notification_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (notification_status IN ('pending', 'processing', 'sent', 'failed', 'cancelled')),
  dedupe_key TEXT NOT NULL UNIQUE,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  provider_reference TEXT,
  last_error_code TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sent_at TEXT
);
CREATE INDEX idx_notifications_status_created ON notifications(notification_status, created_at);

CREATE TABLE exchange_rates (
  id TEXT PRIMARY KEY,
  base_currency TEXT NOT NULL CHECK (length(base_currency) = 3),
  quote_currency TEXT NOT NULL CHECK (length(quote_currency) = 3),
  rate_decimal_text TEXT NOT NULL,
  source TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  expires_at TEXT,
  UNIQUE (base_currency, quote_currency, source, observed_at)
);

CREATE TABLE translations (
  id TEXT PRIMARY KEY,
  locale TEXT NOT NULL,
  resource_key TEXT NOT NULL,
  translated_text TEXT NOT NULL,
  review_status TEXT NOT NULL DEFAULT 'draft'
    CHECK (review_status IN ('draft', 'in_review', 'approved', 'rejected')),
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (locale, resource_key)
);

CREATE TABLE idempotency_keys (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_status INTEGER,
  response_body_json TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (scope, idempotency_key)
);
CREATE INDEX idx_idempotency_expiry ON idempotency_keys(expires_at);

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES users(id),
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  request_id TEXT,
  redacted_details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_audit_logs_target ON audit_logs(target_type, target_id, created_at);
CREATE INDEX idx_audit_logs_actor ON audit_logs(actor_user_id, created_at);

-- Posted journals and their entries are immutable. Corrections must use a new
-- reversing/adjustment journal; never rewrite historical financial records.
CREATE TRIGGER prevent_posted_journal_update
BEFORE UPDATE ON ledger_journals
WHEN OLD.journal_status = 'posted'
BEGIN
  SELECT RAISE(ABORT, 'posted ledger journals are immutable');
END;

CREATE TRIGGER prevent_posted_journal_delete
BEFORE DELETE ON ledger_journals
WHEN OLD.journal_status = 'posted'
BEGIN
  SELECT RAISE(ABORT, 'posted ledger journals cannot be deleted');
END;

CREATE TRIGGER prevent_entry_insert_into_non_draft_journal
BEFORE INSERT ON ledger_entries
WHEN (SELECT journal_status FROM ledger_journals WHERE id = NEW.journal_id) <> 'draft'
BEGIN
  SELECT RAISE(ABORT, 'ledger entries can only be added to draft journals');
END;

CREATE TRIGGER prevent_posted_entry_update
BEFORE UPDATE ON ledger_entries
WHEN (SELECT journal_status FROM ledger_journals WHERE id = OLD.journal_id) = 'posted'
BEGIN
  SELECT RAISE(ABORT, 'posted ledger entries are immutable');
END;

CREATE TRIGGER prevent_posted_entry_delete
BEFORE DELETE ON ledger_entries
WHEN (SELECT journal_status FROM ledger_journals WHERE id = OLD.journal_id) = 'posted'
BEGIN
  SELECT RAISE(ABORT, 'posted ledger entries cannot be deleted');
END;
