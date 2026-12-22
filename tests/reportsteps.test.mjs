import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/* The dashboard on Reports: the next steps rest on real numbers and go away when the work is
   done, and nothing is compared with a stretch of time that was never read. */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reportsteps-"));
const load = async (name) => {
  const src = fs.readFileSync(new URL(`../src/lib/${name}.ts`, import.meta.url), "utf8");
  const out = path.join(dir, `${name}.mjs`);
  fs.writeFileSync(out, ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText);
  return import(pathToFileURL(out).href);
};
const S = await load("reportsteps");
const C = await load("channelmath");

const clear = {
  today: "2026-12-15", complaints: { n: 0, drafted: 0, oldest: "", linkedin: true }, comments: 0, approve: null, late: null, unowned: 0,
  quiet: [], empty: 0, meta_days: null, facebook_reach_missing: false, best: null, overdue_bills: 0,
};
const keys = (f) => S.nextSteps({ ...clear, ...f }).map((x) => x.key);

test("nothing to do means no steps", () => assert.deepEqual(keys({}), []));

test("each step says why with its number, and how", () => {
  const [a] = S.nextSteps({ ...clear, complaints: { n: 2, drafted: 2, oldest: "2026-07-04", linkedin: true } });
  assert.equal(a.title, "Answer 2 complaints");
  assert.match(a.why, /164 days/);
  assert.match(a.why, /Replies are already written/);
  assert.ok(a.how.some((h) => /Yes, send it/.test(h)));
  const [l] = S.nextSteps({ ...clear, late: { n: 1, title: "X", date: "2026-12-14" } });
  assert.equal(l.title, "Clear 1 late task");
  assert.match(l.why, /1 day past/);
});

test("urgent steps come first", () => {
  const got = keys({ facebook_reach_missing: true, unowned: 3, late: { n: 1, title: "X", date: "2026-12-01" } });
  assert.deepEqual(got, ["late", "unowned", "fbreach"]);
});

test("an account is quiet after a fortnight, not before", () => {
  assert.deepEqual(keys({ quiet: [{ platform: "Instagram", days: 13 }] }), []);
  assert.deepEqual(keys({ quiet: [{ platform: "Instagram", days: 14 }], empty: 14 }), ["quiet"]);
  assert.deepEqual(keys({ empty: 14 }), ["empty"]);
});

test("a Meta connection that renews itself, or has months left, is not a step", () => {
  assert.deepEqual(keys({ meta_days: null }), []);
  assert.deepEqual(keys({ meta_days: 45 }), []);
  assert.deepEqual(keys({ meta_days: 28 }), ["meta"]);
});

test("a format is only recommended when it is clearly better", () => {
  const best = { platform: "Instagram", format: "Carousel", worst: "Still", worst_value: 100, posts: 9 };
  assert.deepEqual(keys({ best: { ...best, value: 120 } }), []);
  assert.deepEqual(keys({ best: { ...best, value: 200 } }), ["format"]);
});

const NOW = new Date("2026-12-15T12:00:00").getTime();
const post = (day) => ({ posted_at: new Date(`${day}T10:00:00`).toISOString(), platform: "Instagram" });

test("a stretch and the one before it do not overlap", () => {
  const { cur, prev } = C.stretch([post("2026-12-01"), post("2026-07-01"), post("2026-03-01"), post("2025-12-01")], 6, NOW);
  assert.equal(cur.length, 2);
  assert.equal(prev.length, 1);
});

test("the end of a long month does not spill over", () => {
  const { from } = C.stretch([], 1, new Date("2026-03-31T12:00:00").getTime());
  assert.equal(new Date(from).getMonth(), 1);
});

test("no comparison with a stretch that was not read in full", () => {
  const before = Date.parse("2024-12-15");
  assert.equal(C.comparable({ since: "2025-04-11", complete: false }, before), false);
  assert.equal(C.comparable({ since: "2025-04-11", complete: true }, before), true);
  assert.equal(C.comparable({ since: "2024-01-01", complete: false }, before), true);
  assert.equal(C.comparable({ since: "", complete: false }, before), false);
});

test("LinkedIn reach from before its twelve-month window is not whole", () => {
  assert.equal(C.linkedinWhole("2025-05-05T00:00:00Z", "2026-12-14"), false);
  assert.equal(C.linkedinWhole("2026-01-23T00:00:00Z", "2026-12-14"), true);
});

test("Instagram reach from more than two years before the first read is not whole", () => {
  assert.equal(C.instagramWhole("2024-05-24T00:00:00Z", "2026-12-15"), false);
  assert.equal(C.instagramWhole("2025-01-10T00:00:00Z", "2026-12-15"), true);
});

test("quiet days count from the latest post", () => {
  assert.equal(C.quietDays([], NOW), null);
  assert.equal(C.quietDays([post("2026-12-05"), post("2026-11-01")], NOW), 10);
});
