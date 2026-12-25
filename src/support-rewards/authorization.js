/**
 * Worker-side authorization policy. UI visibility is never an authorization boundary.
 * Handlers must also include ownership predicates in their D1 queries.
 */
const ROLE_PERMISSIONS = Object.freeze({
  artist:["artist.profile.read:self","artist.profile.update:self","artist.credentials.read:self","artist.credentials.create:self","artist.credentials.update:self","artist.credentials.document.upload:self","artist.credentials.document.read:self","support.orders.read:own"],
  operations:["ops.credentials.list","ops.credentials.read","ops.credentials.update","ops.credentials.document.read","ops.notifications.read","ops.rewards.fulfillment.read","ops.rewards.fulfillment.update"],
  finance_admin:["finance.orders.read","finance.payments.read","finance.ledger.read","finance.refunds.read","finance.refunds.approve","finance.reconciliation.read"],
  content_editor:["content.campaigns.read","content.campaigns.create","content.campaigns.update","content.rewards.read","content.rewards.create","content.rewards.update","content.translations.read","content.translations.update"],
  super_admin:["artist.profile.read:any","artist.profile.update:any","artist.credentials.read:any","artist.credentials.update:any","artist.credentials.document.read:any","ops.credentials.list","ops.credentials.read","ops.credentials.update","ops.credentials.document.read","ops.notifications.read","ops.rewards.fulfillment.read","ops.rewards.fulfillment.update","finance.orders.read","finance.payments.read","finance.ledger.read","finance.refunds.read","finance.refunds.approve","finance.refunds.execute","finance.reconciliation.read","content.campaigns.read","content.campaigns.create","content.campaigns.update","content.rewards.read","content.rewards.create","content.rewards.update","content.translations.read","content.translations.update","admin.users.read","admin.roles.grant","admin.audit.read"]
});
const SELF_SCOPED = new Set(["artist.profile.read:self","artist.profile.update:self","artist.credentials.read:self","artist.credentials.create:self","artist.credentials.update:self","artist.credentials.document.upload:self","artist.credentials.document.read:self"]);
export function hasPermission(actor, permission, resource = {}) {
  if (!actor || !permission || !Array.isArray(actor.roles)) return false;
  if (permission === "support.orders.read:own") {
    // orderAccessIds must be populated server-side after authenticating the actor.
    if (typeof actor.userId !== "string" || !actor.userId) return false;
    return resource.ownerUserId === actor.userId || Boolean(resource.orderId && Array.isArray(actor.orderAccessIds) && actor.orderAccessIds.includes(resource.orderId));
  }
  const roles = new Set(actor.roles);
  if (roles.has("super_admin")) return ROLE_PERMISSIONS.super_admin.includes(permission);
  for (const role of roles) {
    if (!(ROLE_PERMISSIONS[role] || []).includes(permission)) continue;
    if (SELF_SCOPED.has(permission)) return Boolean(actor.artistId && resource.artistId && actor.artistId === resource.artistId);
    return true;
  }
  return false;
}
export function canApproveRefund(actor, refund) {
  if (!refund || !refund.requestedBy || !actor?.userId || refund.requestedBy === actor.userId) return false;
  return hasPermission(actor, "finance.refunds.approve", refund);
}
export function assertRefundApprovalPermission(actor, refund) {
  if (!canApproveRefund(actor, refund)) {
    throw Object.assign(new Error("Refund approval requires a different authorized reviewer"), { code:"FORBIDDEN", status:403 });
  }
  return true;
}
export function assertPermission(actor, permission, resource = {}) {
  if (!hasPermission(actor, permission, resource)) throw Object.assign(new Error("Forbidden"), { code:"FORBIDDEN", status:403 });
  return true;
}
export const permissionMatrix = ROLE_PERMISSIONS;
