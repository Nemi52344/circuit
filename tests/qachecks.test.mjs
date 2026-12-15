import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/* The four checks before a picture is allowed out.

   The bug this guards against is not a broken function - it is two lists.

   The approve screen printed four sentences as plain text: "The bike looks like the real
   Challenger", "The colour matches", and two more. Nothing to tick. The server enforced a
   different four - product, logo, legible, rights - and refused the approval with
   "Check it first: the product is right; the logo is right; ..." naming items that were
   nowhere on the screen and could not be ticked from it. The step could not be completed.

   So the screen and the route must read the same definition, and the screen must not grow its
   own copy again. */

const qaSrc = fs.readFileSync(new URL("../src/lib/qa.ts", import.meta.url), "utf8");
const js = ts.transpileModule(qaSrc, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "qa-")), "qa.mjs");
fs.writeFileSync(out, js);
const Q = await import(pathToFileURL(out).href);

const approveScreen = fs.readFileSync(new URL("../src/app/slot/[id]/page.tsx", import.meta.url), "utf8");
const creation = fs.readFileSync(new URL("../src/lib/creation.ts", import.meta.url), "utf8");
const route = fs.readFileSync(new URL("../src/app/api/creations/route.ts", import.meta.url), "utf8");

test("the list has no database behind it, so the screen can read it", () => {
  /* this is what let the two lists drift: the definition lived in a server-only module */
  assert.doesNotMatch(qaSrc, /@\/lib\/db|node:fs|node:child_process/, "lib/qa must stay importable from a client component");
});

test("there is exactly one definition of the four checks", () => {
  assert.match(qaSrc, /export const QA_CHECKS = \[/);
  assert.doesNotMatch(creation, /export const QA_CHECKS = \[/, "creation.ts has its own copy again");
  assert.match(creation, /export \{[^}]*QA_CHECKS[^}]*\} from "@\/lib\/qa"/, "creation.ts should re-export, not redefine");
});

test("the approve screen renders the enforced list, not its own", () => {
  assert.match(approveScreen, /QA_CHECKS\.map\(/, "the screen must render the real checks");
  /* the old hardcoded sentences must not come back */
  for (const gone of ["The bike looks like the real Challenger", "The colour matches", "No competitor logo or text is left"]) {
    assert.ok(!approveScreen.includes(gone), `"${gone}" is a second, unenforced checklist`);
  }
});

test("the screen can actually tick them", () => {
  /* the old list was <li> text with no input: there was no way to satisfy the server */
  assert.match(approveScreen, /type="checkbox"/, "the checks must be tickable");
  assert.match(approveScreen, /qa: \{ \[key\]: on \}/, "ticking must be saved");
});

test("ticking refreshes the post rather than patching the slot", () => {
  /* The first version called patch({}) to refresh after a tick. patch() sends a slot update,
     and a tick changes nothing about the slot, so an empty update went out and the API
     answered "Nothing to update" - a red error toast on every single tick, on a step whose
     whole job is to feel checked and deliberate. */
  const tick = approveScreen.match(/const tick = async[\s\S]*?\n  \};/);
  assert.ok(tick, "the tick handler has gone");
  assert.doesNotMatch(tick[0], /patch\(\{\}\)/, "an empty slot patch is rejected as 'Nothing to update'");
  assert.match(tick[0], /await load\(\)/, "ticking should reload the post");
});

test("approve is held until all four are ticked", () => {
  assert.match(approveScreen, /disabled=\{busy \|\| !ready\}/, "the button must be held until the checks pass");
  assert.match(approveScreen, /qaComplete\(/, "readiness must come from the shared helper");
});

test("the server still refuses, as a backstop", () => {
  /* the button being disabled is a courtesy; the route is the rule */
  assert.match(route, /qaOutstanding\(/);
  assert.match(route, /Check it first/);
});

/* ---- the helpers themselves ---- */

test("an unticked list is incomplete and names what is left", () => {
  assert.equal(Q.qaComplete({}), false);
  assert.deepEqual(Q.qaOutstanding({}), Q.QA_CHECKS.map((c) => c.label));
});

test("a fully ticked list is complete and names nothing", () => {
  const all = Object.fromEntries(Q.QA_CHECKS.map((c) => [c.key, true]));
  assert.equal(Q.qaComplete(all), true);
  assert.deepEqual(Q.qaOutstanding(all), []);
});

test("only true counts as ticked", () => {
  /* a value of "true" or 1 arriving from JSON must not pass for a safety check */
  const sloppy = Object.fromEntries(Q.QA_CHECKS.map((c) => [c.key, "true"]));
  assert.equal(Q.qaComplete(sloppy), false, "a string must not satisfy a safety check");
  assert.equal(Q.qaComplete({ product: 1, logo: 1, legible: 1, rights: 1 }), false);
});

test("stored rubbish reads as nothing ticked, not as approved", () => {
  for (const raw of ["", null, undefined, "not json", "[]", '"a string"', "null"]) {
    assert.deepEqual(Q.readQa(raw), {}, `${JSON.stringify(raw)} should read as an empty checklist`);
    assert.equal(Q.qaComplete(Q.readQa(raw)), false);
  }
});

test("four checks, and four is the point", () => {
  assert.equal(Q.QA_CHECKS.length, 4, "a longer list gets ticked without being read");
  for (const c of Q.QA_CHECKS) {
    assert.ok(c.key && c.label && c.hint, `${c.key} is missing its label or hint`);
  }
});
