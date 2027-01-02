import test from "node:test";
import assert from "node:assert/strict";
import {
  allowedUpdateFields,
  canReadRecord,
  canUpdateRecord,
  filterOwnedRecords,
} from "../src/authorization.mjs";

const artistRecord = { id: 10, owner_user_id: 7 };
const partnerRecord = { id: 20, owner_user_id: 8 };

test("artist can read and update only their own artist record", () => {
  const owner = { id: 7, role: "artist" };
  const other = { id: 9, role: "artist" };
  assert.equal(canReadRecord(owner, "artists", artistRecord), true);
  assert.equal(canUpdateRecord(owner, "artists", artistRecord), true);
  assert.equal(canReadRecord(other, "artists", artistRecord), false);
  assert.equal(canUpdateRecord(other, "artists", artistRecord), false);
});

test("partner cannot cross-read or cross-update partner records", () => {
  const owner = { id: 8, role: "partner" };
  const other = { id: 7, role: "partner" };
  assert.equal(canReadRecord(owner, "partners", partnerRecord), true);
  assert.equal(canUpdateRecord(owner, "partners", partnerRecord), true);
  assert.equal(canReadRecord(other, "partners", partnerRecord), false);
  assert.equal(canUpdateRecord(other, "partners", partnerRecord), false);
});

test("external roles cannot access another collection", () => {
  assert.equal(canReadRecord({ id: 7, role: "artist" }, "partners", partnerRecord), false);
  assert.equal(canReadRecord({ id: 8, role: "partner" }, "artists", artistRecord), false);
});

test("staff can read all records, but reviewer cannot mutate content", () => {
  const reviewer = { id: 1, role: "reviewer" };
  assert.equal(canReadRecord(reviewer, "artists", artistRecord), true);
  assert.equal(canUpdateRecord(reviewer, "artists", artistRecord), false);
});

test("owner update fields exclude status, owner id, and privileged metadata", () => {
  assert.deepEqual(allowedUpdateFields({ id: 7, role: "artist" }, "artists"), ["bio", "bio_en", "focus"]);
  assert.deepEqual(allowedUpdateFields({ id: 8, role: "partner" }, "partners"), ["description", "description_en", "website"]);
});

test("collection filters are server-derived from the authenticated account", () => {
  assert.deepEqual(filterOwnedRecords({ id: 7, role: "artist" }, "artists"), { allowed: true, ownerUserId: 7 });
  assert.deepEqual(filterOwnedRecords({ id: 7, role: "artist" }, "partners"), { allowed: false });
  assert.deepEqual(filterOwnedRecords({ id: 1, role: "content_admin" }, "artists"), { allowed: true, ownerUserId: null });
});

test("missing identity fails closed", () => {
  assert.equal(canReadRecord(null, "artists", artistRecord), false);
  assert.deepEqual(filterOwnedRecords(null, "artists"), { allowed: false });
});
