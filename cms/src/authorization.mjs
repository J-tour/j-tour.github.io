export const ROLES = Object.freeze([
  "super_admin",
  "content_admin",
  "editor",
  "reviewer",
  "artist",
  "partner",
]);

const STAFF_ROLES = new Set(["super_admin", "content_admin", "editor", "reviewer"]);
const MANAGER_ROLES = new Set(["super_admin", "content_admin", "editor"]);

export function canReadRecord(user, collection, record) {
  if (!user || !record) return false;
  if (STAFF_ROLES.has(user.role)) return true;
  if (collection === "artists" && user.role === "artist") {
    return String(record.owner_user_id) === String(user.id);
  }
  if (collection === "partners" && user.role === "partner") {
    return String(record.owner_user_id) === String(user.id);
  }
  return false;
}

export function canUpdateRecord(user, collection, record) {
  if (!user || !record) return false;
  if (MANAGER_ROLES.has(user.role)) return true;
  if (collection === "artists" && user.role === "artist") {
    return String(record.owner_user_id) === String(user.id);
  }
  if (collection === "partners" && user.role === "partner") {
    return String(record.owner_user_id) === String(user.id);
  }
  return false;
}

export function allowedUpdateFields(user, collection) {
  if (!user) return [];
  if (MANAGER_ROLES.has(user.role)) {
    if (collection === "artists") return ["name", "name_en", "bio", "bio_en", "focus", "label", "accent", "status"];
    if (collection === "partners") return ["name", "name_en", "description", "description_en", "website", "status"];
  }
  if (collection === "artists" && user.role === "artist") {
    return ["bio", "bio_en", "focus"];
  }
  if (collection === "partners" && user.role === "partner") {
    return ["description", "description_en", "website"];
  }
  return [];
}

export function filterOwnedRecords(user, collection) {
  if (!user) return { allowed: false };
  if (STAFF_ROLES.has(user.role)) return { allowed: true, ownerUserId: null };
  if (collection === "artists" && user.role === "artist") {
    return { allowed: true, ownerUserId: user.id };
  }
  if (collection === "partners" && user.role === "partner") {
    return { allowed: true, ownerUserId: user.id };
  }
  return { allowed: false };
}
