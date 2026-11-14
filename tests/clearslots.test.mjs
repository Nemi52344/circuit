import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

/* The rules that make a bulk clear safe to put in front of someone.

   A button that empties a month is the kind of thing that gets pressed by accident, and the
   damage is not evenly spread: losing a draft is a morning, losing the record of what was
   actually published is not recoverable at all, and deleting a finished picture throws away a
   render and the edit after it.

   So three properties hold at every depth, and this is what fails if any of them is quietly
   dropped later. The behaviour itself was checked against the real schema by seeding posts,
   running each depth and rolling back; this guards the rules, which are the part that erodes.

   The route reaches the database, so it is read rather than imported. */

const src = fs.readFileSync(new URL("../src/app/api/slots/clear/route.ts", import.meta.url), "utf8");

test("a published post is out of reach at every depth", () => {
  assert.match(src, /NOT_POSTED\s*=\s*"status != 'posted'"/, "the published-post guard has gone");
  /* it must be part of the shared predicate, not bolted onto one branch */
  const parse = src.match(/function parse\([\s\S]*?\n\}/);
  assert.ok(parse, "parse() not found");
  assert.match(parse[0], /NOT_POSTED/, "the guard must apply to every depth, not just one");
});

test("finished pictures and scheduled posts are unlinked, never deleted", () => {
  assert.match(src, /UPDATE creations SET slot_id = NULL/, "creations must be detached, not destroyed");
  assert.match(src, /UPDATE posts SET slot_id = NULL/, "posts must be detached, not destroyed");
  assert.doesNotMatch(src, /DELETE FROM creations/, "a clear must never delete a creation");
  assert.doesNotMatch(src, /DELETE FROM posts\b/, "a clear must never delete a post");
});

test("only the calendar depth removes the post itself", () => {
  const del = src.match(/if \(p\.what === "calendar"\)[\s\S]{0,160}/);
  assert.ok(del, "the calendar branch has gone");
  assert.match(del[0], /DELETE FROM slots/);
  /* and nowhere else */
  const all = [...src.matchAll(/DELETE FROM slots/g)];
  assert.equal(all.length, 1, "slots are deleted in more than one place — content clears must keep the slot");
});

test("anything irreversible takes a copy of the database first", () => {
  assert.match(src, /safetyCopy\(/, "no safety copy is taken");
  assert.match(src, /if \(p\.what !== "posters"\)/, "the copy must cover content and calendar");
  /* and a failed copy must stop the clear, not be shrugged off. Anchored on the call, not on
     the import line - which is what the first version of this test matched. */
  const guard = src.match(/await safetyCopy\([\s\S]{0,320}/);
  assert.ok(guard, "safetyCopy is imported but never called");
  assert.match(guard[0], /return bad\(/, "if the copy fails the clear must not proceed");
});

test("the count in the question comes from the server", () => {
  /* the screen can be seconds stale; a confirmation has to name the number that will actually
     go, so there is a GET that answers it */
  assert.match(src, /export const GET/, "no endpoint to ask how many would be cleared");
  assert.match(src, /posted/, "the answer should also say how many are being left alone");
});

test("the safety copy is kept out of the daily rotation", () => {
  const backup = fs.readFileSync(new URL("../src/lib/backup.ts", import.meta.url), "utf8");
  const fn = backup.match(/export async function safetyCopy[\s\S]*?\n\}/);
  assert.ok(fn, "safetyCopy has gone");
  assert.match(fn[0], /before-/, "it must not be named like a daily backup, or prune() will delete it");
  assert.doesNotMatch(fn[0], /setSetting\(\s*"last_backup"/, "it must not look like the daily backup to the health panel");

  /* prune only removes circuit-<date>.db, which is what keeps the copy alive */
  assert.match(backup, /\/\^circuit-\\d\{4\}/, "prune's filename pattern changed; safety copies may now be deleted");
});
