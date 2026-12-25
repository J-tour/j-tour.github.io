import test from "node:test";
import assert from "node:assert/strict";
import { workflowTransition } from "../src/authorization.mjs";

const ownArtist = { id: 12, owner_user_id: 7, status: "draft" };

test("artist may submit only their own draft or rejected artist record", () => {
  assert.equal(workflowTransition({ id: 7, role: "artist" }, "artists", ownArtist, "submit"), "submitted");
  assert.equal(workflowTransition({ id: 8, role: "artist" }, "artists", ownArtist, "submit"), null);
  assert.equal(workflowTransition({ id: 7, role: "artist" }, "artists", { ...ownArtist, status: "published" }, "submit"), null);
});

test("partner may submit own partner record but not an artist record", () => {
  assert.equal(workflowTransition({ id: 7, role: "partner" }, "partners", { ...ownArtist, owner_user_id: 7 }, "submit"), "submitted");
  assert.equal(workflowTransition({ id: 7, role: "partner" }, "artists", ownArtist, "submit"), null);
});

test("reviewer may approve or reject submitted records but cannot publish", () => {
  const reviewer = { id: 3, role: "reviewer" };
  const submitted = { ...ownArtist, status: "submitted" };
  assert.equal(workflowTransition(reviewer, "artists", submitted, "approve"), "approved");
  assert.equal(workflowTransition(reviewer, "artists", submitted, "reject"), "rejected");
  assert.equal(workflowTransition(reviewer, "artists", { ...submitted, status: "approved" }, "publish"), null);
});

test("editor may submit content but cannot approve, reject, or publish", () => {
  const editor = { id: 4, role: "editor" };
  assert.equal(workflowTransition(editor, "artists", ownArtist, "submit"), "submitted");
  assert.equal(workflowTransition(editor, "artists", { ...ownArtist, status: "submitted" }, "approve"), null);
  assert.equal(workflowTransition(editor, "artists", { ...ownArtist, status: "approved" }, "publish"), null);
});

test("only content admins and super admins may publish approved records", () => {
  const approved = { ...ownArtist, status: "approved" };
  assert.equal(workflowTransition({ id: 1, role: "content_admin" }, "artists", approved, "publish"), "published");
  assert.equal(workflowTransition({ id: 1, role: "super_admin" }, "events", { ...approved, owner_user_id: null }, "publish"), "published");
  assert.equal(workflowTransition({ id: 2, role: "reviewer" }, "artists", approved, "publish"), null);
  assert.equal(workflowTransition({ id: 4, role: "editor" }, "artists", approved, "publish"), null);
});

test("only publishing roles may archive published records", () => {
  const published = { ...ownArtist, status: "published" };
  assert.equal(workflowTransition({ id: 1, role: "content_admin" }, "artists", published, "archive"), "archived");
  assert.equal(workflowTransition({ id: 3, role: "reviewer" }, "artists", published, "archive"), null);
});

test("workflow transitions reject unsupported collections, roles and states", () => {
  assert.equal(workflowTransition({ id: 7, role: "artist" }, "events", ownArtist, "submit"), null);
  assert.equal(workflowTransition({ id: 7, role: "artist" }, "artists", ownArtist, "publish"), null);
});
