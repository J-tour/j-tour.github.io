import test from "node:test";
import assert from "node:assert/strict";
import { assertPermission, assertRefundApprovalPermission, canApproveRefund, hasPermission } from "../src/support-rewards/authorization.js";
import { assertBalancedJournal, assertTransition, canTransition } from "../src/support-rewards/state-machines.js";

test("artist access is restricted to the authenticated artist", () => {
  const actor={userId:"u1",artistId:"a1",roles:["artist"]};
  assert.equal(hasPermission(actor,"artist.credentials.read:self",{artistId:"a1"}),true);
  assert.equal(hasPermission(actor,"artist.credentials.read:self",{artistId:"a2"}),false);
  assert.equal(hasPermission(actor,"artist.credentials.document.read:any",{artistId:"a1"}),false);
  assert.equal(hasPermission(actor,"finance.ledger.read"),false);
});
test("finance, operations and content roles are separated", () => {
  const f={roles:["finance_admin"]}, o={roles:["operations"]}, c={roles:["content_editor"]};
  assert.equal(hasPermission(f,"finance.refunds.approve"),true);
  assert.equal(hasPermission(f,"finance.refunds.execute"),false);
  assert.equal(hasPermission(f,"ops.credentials.document.read"),false);
  assert.equal(hasPermission(o,"ops.credentials.document.read"),true);
  assert.equal(hasPermission(o,"finance.ledger.read"),false);
  assert.equal(hasPermission(c,"content.campaigns.update"),true);
  assert.equal(hasPermission(c,"finance.orders.read"),false);
});
test("super admin actions are explicit and payout remains disabled", () => {
  const a={roles:["super_admin"]};
  assert.equal(hasPermission(a,"finance.refunds.execute"),true);
  assert.equal(hasPermission(a,"admin.roles.grant"),true);
  assert.equal(hasPermission(a,"finance.payouts.execute"),false);
});
test("refund approval requires a different authorized reviewer", () => {
  const finance = { userId: "reviewer-1", roles: ["finance_admin"] };
  const refund = { requestedBy: "requester-1" };
  assert.equal(canApproveRefund(finance, refund), true);
  assert.equal(canApproveRefund({ userId: "requester-1", roles: ["finance_admin"] }, refund), false);
  assert.equal(canApproveRefund({ userId: "reviewer-1", roles: ["operations"] }, refund), false);
  assert.throws(() => assertRefundApprovalPermission({ userId: "requester-1", roles: ["finance_admin"] }, refund), { code: "FORBIDDEN", status: 403 });
});

test("supporter order reads require owner identity or scoped order access", () => {
  assert.equal(hasPermission({userId:"u1",roles:[]},"support.orders.read:own",{ownerUserId:"u1"}),true);
  assert.equal(hasPermission({userId:"u1",roles:[]},"support.orders.read:own",{ownerUserId:"u2"}),false);
  assert.equal(hasPermission({userId:"u1",roles:[],orderAccessIds:["ord1"]},"support.orders.read:own",{orderId:"ord1"}),true);
  assert.equal(hasPermission({roles:[],orderAccessIds:["ord1"]},"support.orders.read:own",{orderId:"ord1"}),false);
  assert.equal(hasPermission({userId:"u1",roles:[],orderAccessIds:["ord1"]},"support.orders.read:own",{orderId:"ord2"}),false);
});
test("authorization fails closed", () => {
  assert.equal(hasPermission(null,"finance.orders.read"),false);
  assert.equal(hasPermission({roles:["unknown"]},"finance.orders.read"),false);
  assert.equal(hasPermission({roles:["finance_admin"]},"admin.roles.grant"),false);
  assert.throws(()=>assertPermission({roles:["artist"]},"finance.ledger.read"),{code:"FORBIDDEN",status:403});
});
test("order and payment transitions reject skipped or terminal transitions", () => {
  assert.equal(canTransition("order","pending_payment","paid"),true);
  assert.equal(canTransition("order","draft","paid"),false);
  assert.equal(canTransition("order","refunded","paid"),false);
  assert.throws(()=>assertTransition("payment","created","succeeded"),{code:"INVALID_STATE_TRANSITION",status:409});
});
test("refund processing requires approval and success is terminal", () => {
  assert.equal(canTransition("refund","requested","approved"),true);
  assert.equal(canTransition("refund","requested","processing"),false);
  assert.equal(canTransition("refund","processing","succeeded"),true);
  assert.equal(canTransition("refund","succeeded","processing"),false);
});
test("credential lifecycle enforces application, issue and expiry order", () => {
  assert.equal(canTransition("credential","applying","issued"),true);
  assert.equal(canTransition("credential","applying","expired"),false);
  assert.equal(canTransition("credential","issued","superseded"),true);
  assert.equal(canTransition("credential","superseded","issued"),false);
});
test("reminder and notification delivery allow failed retry but not duplicate send", () => {
  assert.equal(canTransition("reminder","pending","processing"),true);
  assert.equal(canTransition("reminder","processing","failed"),true);
  assert.equal(canTransition("reminder","failed","processing"),true);
  assert.equal(canTransition("notification","sent","processing"),false);
});
test("posted journals can only be reversed", () => {
  assert.equal(canTransition("ledgerJournal","draft","posted"),true);
  assert.equal(canTransition("ledgerJournal","posted","reversed"),true);
  assert.equal(canTransition("ledgerJournal","posted","draft"),false);
  assert.equal(canTransition("ledgerJournal","reversed","posted"),false);
});
test("ledger posting requires balanced positive integer entries in one currency", () => {
  assert.deepEqual(assertBalancedJournal({currency:"TWD",entries:[{side:"debit",amountMinor:100,currency:"TWD"},{side:"credit",amountMinor:100,currency:"TWD"}]}),{currency:"TWD",debitTotalMinor:100,creditTotalMinor:100});
  assert.throws(()=>assertBalancedJournal({currency:"TWD",entries:[{side:"debit",amountMinor:100,currency:"TWD"},{side:"credit",amountMinor:90,currency:"TWD"}]}),{code:"UNBALANCED_JOURNAL",status:422});
  assert.throws(()=>assertBalancedJournal({currency:"TWD",entries:[{side:"debit",amountMinor:100,currency:"TWD"},{side:"credit",amountMinor:100,currency:"USD"}]}),{code:"INVALID_JOURNAL_ENTRY",status:422});
  assert.throws(()=>assertBalancedJournal({currency:"TWD",entries:[{side:"debit",amountMinor:1.5,currency:"TWD"},{side:"credit",amountMinor:1.5,currency:"TWD"}]}),{code:"INVALID_JOURNAL_ENTRY",status:422});
});
