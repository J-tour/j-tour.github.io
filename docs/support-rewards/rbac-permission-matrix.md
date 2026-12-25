# J-TOUR Support & Rewards — RBAC Permission Matrix

> Draft for Worker-side enforcement. UI visibility is never an authorization boundary.

| Capability | Guest / Supporter | Artist | Operations | Finance Admin | Content Editor | Super Admin |
|---|---|---|---|---|---|---|
| Read published campaigns / currencies | Yes | Yes | Yes | Yes | Yes | Yes |
| Create quote / checkout | Yes | Yes | Yes | Yes | Yes | Yes |
| Read own support order | Scoped token / owner | Own only | No by default | Finance view | No | Finance view |
| Edit artist profile | No | Own only | No | No | No | Any, audited |
| Read/update artist credentials | No | Own only | Assigned scope | No | No | Any, audited |
| Read credential documents | No | Own only | Explicit permission | No | No | Any, audited |
| Manage credential operations queue | No | No | Yes | No | No | Yes |
| Manage reward fulfillment | No | No | Yes | No | No | Yes |
| Read orders/payments/ledger | Own order only | No | No | Yes | No | Yes |
| Approve refunds | No | No | No | Yes, maker/checker | No | Yes, audited |
| Execute refunds | No | No | No | No initially | No | Separate step-up permission |
| Edit campaigns/rewards/translations | No | No | No | No | Yes | Yes |
| Manage users / role grants | No | No | No | No | No | Yes, audited |
| Read audit logs | No | No | Operational subset | Finance subset | No | Yes, redacted | Yes, redacted |
| Payout / artist withdrawal | Disabled | Disabled | Disabled | Disabled | Disabled | Disabled in v1 |

## Enforcement rules
- Deny by default. Unknown roles and permissions are denied.
- Role grants are additive, revocable and auditable. Avoid shared accounts.
- Artist self-service compares the authenticated actor's artist ID with the resource artist ID; never trust an artist ID supplied only by the browser.
- Supporter access uses authenticated ownership or a high-entropy, expiring, hashed checkout token scoped to one order.
- Finance Admin has no credential-document access. Operations has no financial/refund access. Content Editor has no financial or private credential access.
- Refund approval and execution are separate. Production execution requires maker/checker and step-up authentication.
- Super Admin access is audited and should require step-up authentication for sensitive operations.
- The first release has no payout permission, API, scheduled job or artist withdrawal screen.
- Any permission not explicitly listed in the implementation must fail closed.

## Implementation note
The pure policy in src/support-rewards/authorization.js is a shared decision helper, not a substitute for scoped SQL. Each handler must authorize before returning data and include ownership predicates in its D1 query.
