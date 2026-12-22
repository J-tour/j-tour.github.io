# J-TOUR Support & Rewards — API Contract Draft

> Design contract only. No Worker routes are deployed. Base path: /v1.
> Timestamps use RFC 3339 UTC; calendar-only dates use YYYY-MM-DD.

## Common rules
- Every response includes requestId and X-Request-Id.
- Every mutation requires Idempotency-Key, scoped to principal + method + normalized route. Reusing a key with a different request hash returns 409.
- Cookie-authenticated mutations require CSRF validation. CORS is an explicit allowlist.
- The server recalculates prices, currencies, inventory and permissions. Client-supplied role, amount, payment status, balance and artist owner IDs are never authoritative.
- Money is integer minor units with ISO 4217 currency and exponent. Never use floating-point money.
- Errors must not expose stack traces, SQL, provider secrets or personal data.

## Error envelope
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request could not be accepted.",
    "details": [{"field": "currency", "reason": "unsupported"}]
  },
  "requestId": "req_..."
}
```

| HTTP | Code | Meaning |
|---|---|---|
| 400 | BAD_REQUEST | Invalid JSON or malformed request |
| 401 | UNAUTHENTICATED | Missing or invalid authentication |
| 403 | FORBIDDEN | Missing permission or ownership |
| 404 | NOT_FOUND | Absent resource or concealed resource |
| 409 | CONFLICT | State conflict or idempotency payload mismatch |
| 410 | QUOTE_EXPIRED | Quote is no longer valid |
| 422 | VALIDATION_ERROR | Invalid domain input |
| 429 | RATE_LIMITED | Retry after server-provided interval |
| 502 | PAYMENT_PROVIDER_ERROR | Provider unavailable or unusable response |
| 501 | NOT_IMPLEMENTED | Contracted route not implemented in the current scaffold |
| 503 | SERVICE_UNAVAILABLE | Temporary service failure |

## Endpoint contract

Paths are relative to /v1.

| Method and path | Auth | Permission / scope | Idempotency |
|---|---|---|---|
| GET /public/campaigns | Public | Published campaigns only | No |
| GET /public/campaigns/:id | Public | Published campaign only | No |
| GET /public/currencies | Public | Enabled currency metadata | No |
| POST /support/quotes | Guest or signed-in | Validate campaign, tier, inventory and currency server-side | Yes |
| POST /support/orders | Guest or signed-in | Requires unexpired server-issued quote | Yes |
| POST /support/orders/:id/payment-intent | Signed-in or scoped checkout | Order owner only | Yes |
| GET /support/orders/:id | Signed-in or scoped checkout | Order owner only | No |
| GET /artist/me | Artist | Own artist profile | No |
| PATCH /artist/me | Artist | Own artist profile | Yes |
| GET /artist/me/credentials | Artist | Own credentials only | No |
| POST /artist/me/credentials | Artist | Create for authenticated artist only | Yes |
| PATCH /artist/me/credentials/:id | Artist | Own credential only | Yes |
| POST /artist/me/credentials/:id/document-upload-intent | Artist | Own credential; private R2 only | Yes |
| GET /artist/me/credentials/:id/document | Artist | Own credential; short-lived download grant | No |
| GET /ops/credentials/due | Operations / Super Admin | Operations queue | No |
| GET /ops/credentials/:id | Operations / Super Admin | Operational fields; document permission separate | No |
| POST /ops/credentials/:id/notes | Operations / Super Admin | Append note and audit event | Yes |
| GET /finance/orders | Finance / Super Admin | Financial fields; credential data redacted | No |
| GET /finance/ledger | Finance / Super Admin | Read-only ledger | No |
| POST /finance/refunds/:id/approve | Finance / Super Admin | Approval permission; maker/checker applies | Yes |
| POST /finance/refunds/:id/execute | Super Admin initially | Separate permission and step-up authentication | Yes |
| GET /admin/audit-logs | Super Admin | Redacted audit records | No |
| POST /webhooks/:provider | Provider signature | Raw-body signature, replay window and event ID | Provider event ID |

Refund execution is a future contract only and disabled in v1.

## Standard success shapes

### Quote
```json
{
  "data": {
    "quoteId": "quote_...",
    "expiresAt": "2026-12-22T12:00:00Z",
    "display": {"currency": "JPY", "amountMinor": 1500, "exponent": 0},
    "charge": {"currency": "TWD", "amountMinor": 320, "exponent": 0},
    "rate": {"value": "0.2133", "source": "provider", "observedAt": "2026-12-22T11:55:00Z"}
  },
  "requestId": "req_..."
}
```

The values are schema examples only, not live rates or provider commitments.

## Security invariants
1. Authenticate and authorize before loading sensitive resource details; use 404 when existence itself is sensitive.
2. Artist-scoped SQL must include the authenticated artist ID in its predicate.
3. Guest order reads require a high-entropy, expiring, hashed access token scoped to one order; an order ID is not authorization.
4. Verify provider signatures over the raw body and enforce replay protection before state transitions.
5. Unique provider event IDs and idempotency records prevent duplicate payment, refund and ledger effects.
6. Before posting a journal, the Worker recomputes debit/credit sums from entries in one currency inside the transaction.
7. Refund approval and execution are separate permissions; production requires maker/checker separation.
8. Credential document access is private, short-lived, ownership-checked and audited without logging document content.
9. Every state change records actor/system identity, prior/new state, request ID and timestamp in a redacted audit event.
10. No payout, artist withdrawal or automatic split-settlement endpoint exists in v1.
