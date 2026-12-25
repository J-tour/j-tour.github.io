# J-TOUR Support & Rewards — Backend Architecture Draft

> Status: design draft for review, not an implementation or compliance approval.
> Runtime direction: Cloudflare Workers + D1 + R2. The existing Vercel website remains untouched.
> Scope: first release records support intent, payment state, rewards and artist credential operations. No automatic artist payout.

## 1. Non-negotiable product and operating boundaries

- Use the product language **支持、回饋品、支持清單、支持並取得回饋**. Avoid conventional storefront wording in supporter-facing UI.
- J-TOUR is the unified collection entity. Support may target J-TOUR, an artist, an event or a creative campaign.
- Separate no-reward support from support that provides a reward. Do not assume the label “Donate” changes the legal, tax, invoicing, consumer-protection or payment classification.
- A payment provider must explicitly confirm in writing that it supports the proposed merchant entity, unified collection, multi-currency behavior and the intended artist allocation records before production activation.
- First release creates an auditable **待分配台帳** only. No artist self-withdrawal, automatic split settlement or automatic payout.
- Do not promise tax deductibility. Refund and cancellation rules must be reviewed against the transaction type and applicable Taiwan requirements.
- Credentials and identity-related documents are private personal data. Public object URLs are prohibited.

## 2. Runtime and trust boundaries

| Layer | Responsibility | Must not do |
|---|---|---|
| Static web client | Render pages, collect validated input, call API | Connect directly to D1; decide payment success; calculate authoritative totals |
| Cloudflare Worker API | Authentication, authorization, validation, pricing snapshots, order/payment state machine, webhooks, audit | Trust client-supplied price, role, payment status or artist balance |
| D1 | Orders, payments, ledger, credentials, notification state, audit | Store binary documents or use floating-point currency |
| R2 private bucket | Credential scans and approved private attachments | Public bucket access or permanent public URLs |
| KV | Exchange-rate and non-sensitive reference cache | Be the source of truth for orders, payments, balances or credentials |
| Workers Cron | Find due reminders and enqueue/send idempotently | Send duplicate reminders when a run retries |
| Payment adapter | Provider-specific create/query/refund/webhook mapping | Let provider-specific fields leak into the domain model |

Use Workers Secrets for provider credentials and signing keys. Never ship secrets to browser code or commit them to Git.

## 3. Core domain model

Recommended D1 tables (names are provisional):

- `users`: stable user ID, verified email/phone references, account state, created/updated timestamps.
- `user_sessions`: hashed opaque session token, user ID, expiry, revocation timestamp, device metadata with retention limits.
- `roles`, `user_roles`: Super Admin, Finance Admin, Content Editor, Operations, Artist; role grants and revocations must be auditable.
- `artists`: artist profile, public profile state, owner user ID, content fields.
- `campaigns`: campaign owner/type, publication state, start/end window, target entity.
- `support_tiers`: campaign, amount, currency, reward eligibility, active window, quantity limits and version.
- `rewards`: reward description, fulfillment requirements, inventory and version.
- `support_orders`: supporter, target entity, order status, displayed currency, charge currency, settlement currency, amount snapshots, exchange-rate snapshot, accepted terms version.
- `order_items`: immutable tier/reward/price/quantity snapshots. Later edits to a tier must not rewrite historical orders.
- `payments`: provider, provider payment ID, charge amount/currency, payment state, idempotency key, provider response reference (redacted).
- `payment_events`: append-only normalized webhook/event log with provider event ID unique per provider.
- `refunds`: requested/approved/processing/succeeded/failed state, amount/currency, reason, provider refund ID and actor.
- `ledger_accounts`, `ledger_entries`: append-only double-entry accounting records; each posted journal must balance in one currency.
- `artist_balances`: optional read model derived from posted ledger entries; never the authoritative accounting source.
- `payouts`: reserved for a later, separately approved release. Disabled in v1.
- `exchange_rates`: source, base/quote currency, rate representation, observed time, fetched time and validity metadata.
- `translations`: locale, resource key, reviewed text, status and reviewer; critical payment/legal text requires human review.
- `artist_credentials`: artist, credential type, issuing authority, credential number, issue/expiry/application dates, jurisdiction, status, private R2 object key and notes.
- `credential_reminders`: credential ID, reminder milestone, due date, delivery status, sent time, unique deduplication key.
- `credential_audit_logs`: actor, credential, action, changed-field summary, timestamp.
- `notifications`: recipient, channel, template/version, delivery state, retry count and provider reference.
- `audit_logs`: actor, action, target, request/correlation ID, timestamp and redacted before/after summary.

### Currency and amount rules

- Store money as an integer in the currency's smallest unit, never IEEE floating point.
- Store ISO 4217 currency code and exponent with each relevant amount snapshot.
- Persist displayed currency, actual charge currency, settlement currency, quoted rate, rate source and timestamp independently.
- Use decimal-string or rational numerator/denominator arithmetic in server code; round only at an explicitly defined boundary.
- The client may display an indicative conversion, but the server must recalculate and return the final charge amount/currency before confirmation.
- The currently shown prototype exchange rates are illustrative only and must never be reused for real orders.

## 4. API surface (proposed)

All write endpoints require authentication where appropriate, schema validation, CSRF protection for cookie sessions, request-size limits, rate limits and an idempotency policy.

### Public/supporter
- `GET /v1/public/campaigns`
- `GET /v1/public/campaigns/:campaignId`
- `GET /v1/public/currencies`
- `POST /v1/support/quotes` — server validates tiers, currency availability, inventory and quote expiry.
- `POST /v1/support/orders` — creates a pending order from a valid quote; requires an idempotency key.
- `POST /v1/support/orders/:orderId/payment-intent` — creates provider checkout/payment session after server-side validation.
- `GET /v1/support/orders/:orderId` — supporter can read only their own order.

### Artist
- `GET /v1/artist/me`
- `PATCH /v1/artist/me`
- `GET /v1/artist/me/credentials`
- `POST /v1/artist/me/credentials`
- `PATCH /v1/artist/me/credentials/:credentialId`
- `POST /v1/artist/me/credentials/:credentialId/document-upload-intent` — short-lived, size/type-limited upload authorization to a private R2 object key.
- `GET /v1/artist/me/credentials/:credentialId/document` — authorize ownership before issuing a short-lived download URL.

### Operations / Finance / Super Admin
- `GET /v1/ops/credentials/due`
- `GET /v1/ops/credentials/:credentialId`
- `POST /v1/ops/credentials/:credentialId/notes`
- `GET /v1/finance/orders`
- `GET /v1/finance/ledger`
- `POST /v1/finance/refunds/:refundId/approve` — separate approval and execution permissions.
- `GET /v1/admin/audit-logs`

### Provider callbacks
- `POST /v1/webhooks/:provider` — verify signature against the raw request body, validate timestamp/replay window, persist provider event ID before state transition, and process idempotently.
- Never accept a browser redirect or client callback as proof of successful payment.

## 5. Authorization model

Enforce authorization in the Worker for every request; hiding a UI control is not security.

- **Artist**: only their own profile and credentials; cannot read other artists' records, finance data, or ledger entries.
- **Operations**: credential and fulfillment operations; private credential documents only when the assigned permission requires it; no refund approval or payout capability by default.
- **Finance Admin**: payment, refund and ledger access; no unrestricted credential-document access.
- **Content Editor**: approved public content and translations; no financial or credential-document access.
- **Super Admin**: elevated administrative access with explicit audit logging and preferably step-up authentication for sensitive actions.
- Every artist-scoped query must include the authenticated artist ownership predicate in the database query, not just a client-provided artist ID.
- Deny by default. Avoid shared admin accounts. Review role grants periodically.

## 6. Order, payment and ledger state

Suggested order states: `draft → pending_payment → paid → partially_refunded/refunded`, with explicit `cancelled` and `payment_failed` outcomes.

- A quote is short-lived and records the exact tier/reward and currency snapshot.
- Create the order and payment attempt with a unique idempotency key.
- Verify payment status server-to-server or through a verified webhook.
- Persist the webhook event and update payment/order/ledger records atomically using D1 transactional batch semantics.
- Repeated webhooks with the same provider event ID must not create duplicate ledger entries.
- A payment success must create a balanced journal. A refund creates a reversing/new journal entry; never mutate or delete a posted ledger entry.
- Distinguish platform funds, amounts pending allocation, provider fees, refunds and any legally/contractually permitted artist payable amount.
- In v1, artist allocations are informational pending-allocation records. No withdrawal endpoint or payout job is exposed.

## 7. Credential lifecycle and reminders

Credential states: `applying`, `needs_more_information`, `issued`, `expired`, `rejected`, `superseded`.

- Store local jurisdiction, credential type, issuing authority, issue date, expiry date and application deadline separately. Do not assume a universal validity period.
- Reminder milestones: 90, 60, 30, 14 and 7 days before expiry, plus an overdue notification.
- Each due reminder has a unique key such as `credentialId:expiryDate:milestone:recipient:channel`.
- Cron selects due records, claims them with a conditional update/unique insert, sends to the artist and J-TOUR operations, and records provider result. Retries must not duplicate a successful delivery.
- When a renewed credential supersedes an old one, stop future reminders for the old expiry and schedule the new credential independently.
- Initial channels: in-app notification center and email. LINE is a later adapter, not a hard-coded dependency.

## 8. Private document handling

- R2 bucket must be private. Persist only opaque object keys in D1.
- Validate extension, MIME signature, size and malware-scanning status; do not trust the browser's Content-Type.
- Generate unpredictable object keys; never use user-supplied filenames as object keys.
- Upload and download authorizations must be short-lived and scoped to one object and one operation.
- Record uploader, owner, object checksum, size, media type, retention policy and access audit.
- Define deletion/retention and legal-hold policy before production; backups and logs must not accidentally expose documents.

## 9. Security, reliability and observability checklist

- Session cookies: Secure, HttpOnly, SameSite; rotate session IDs after authentication/privilege changes; support revocation.
- Protect cookie-authenticated mutations against CSRF; use strict CORS allowlists and security headers.
- Validate all inputs with explicit schemas and bounds; encode output; avoid unsafe HTML.
- Use per-user/IP rate limits for login, quote, order, upload-intent and webhook endpoints.
- Use request IDs and structured logs; redact email, phone, credential numbers, document keys, payment tokens and provider payload secrets.
- Use D1 foreign keys, unique constraints, check constraints and indexes for owner/status/due-date queries.
- Use D1 batch for atomic multi-statement state transitions; design retries around idempotency rather than blind re-execution.
- Define backup/restore, incident response, key rotation, monitoring and alert thresholds.
- Keep KV cache entries disposable and versioned. A cache miss must not affect correctness.

## 10. Decisions required before implementation/production

1. Written acceptance from the selected payment provider for J-TOUR's unified collection and allocation ledger model.
2. Merchant/legal entity details, settlement account ownership, invoice/tax treatment and refund policy reviewed by qualified Taiwan professionals.
3. Authentication/email provider selection and account recovery policy.
4. Final list of countries/currencies and which charge currencies each provider actually supports.
5. Translation reviewer and approval workflow for critical user-facing text.
6. R2 retention/deletion policy and credential-document access matrix.
7. Operations staffing and escalation process for overdue credentials and failed notifications.

## 11. Implementation sequence after design approval

1. D1 migrations, indexes, constraints and seed data for non-sensitive reference data.
2. Worker API skeleton, request validation, error format, request IDs and role middleware.
3. Authentication/session lifecycle and authorization tests.
4. Artist profile and private credential CRUD/document access.
5. Reminder scheduler, notification outbox and idempotent email delivery.
6. Support quote/order model and balanced ledger without a live payment provider.
7. Payment adapter only after written provider acceptance and legal/accounting review.
8. Refund operations, reconciliation, monitoring and security review.
9. End-to-end staging tests using provider sandbox; production launch remains a separately approved action.

---
This document is an engineering proposal. It is not legal, tax, accounting, or payment-provider approval.
