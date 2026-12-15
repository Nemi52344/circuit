import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/* Media ↔ Metrics in Reports: a number that was never collected must stay missing — out of the
   average, out of the ranking — and never turn into a zero on the way to the screen. */

const src = fs.readFileSync(new URL("../src/lib/mediamath.ts", import.meta.url), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mediamath-")), "mediamath.mjs");
fs.writeFileSync(out, js);
const M = await import(pathToFileURL(out).href);

const post = (id, o = {}) => ({
  id, permalink: "", type: "IMAGE", format: "Still", caption: "", posted_at: "2026-01-10T10:00:00+0000",
  reach: null, likes: null, comments: null, saved: null, shares: null, file_id: null, aside: false, ...o,
});

test("a missing number is missing, not zero", () => {
  const p = post("a", { likes: 10, comments: 2 });
  assert.equal(M.valueOf(p, "reach"), null);
  assert.equal(M.valueOf(p, "saved"), null);
  assert.equal(M.valueOf(p, "interactions"), 12);
  assert.equal(M.valueOf(p, "engagement"), null, "no reach, so no rate");
  assert.equal(M.valueOf(post("b"), "interactions"), null);
  assert.equal(M.showValue(null, "reach"), "—");
  assert.equal(M.showValue(0, "saved"), "0");
});

test("engagement is interactions over reach, to one decimal", () => {
  const p = post("a", { reach: 658, likes: 53, comments: 9, saved: 0, shares: 40 });
  assert.equal(M.valueOf(p, "engagement"), 15.5);
  assert.equal(M.showValue(15.5, "engagement"), "15.5%");
});

test("the average leaves out posts without the number", () => {
  const a = M.averages([post("a", { reach: 100 }), post("b", { reach: 300 }), post("c")]);
  assert.deepEqual(a.reach, { avg: 200, posts: 2 });
  assert.deepEqual(a.saved, { avg: null, posts: 0 });
});

test("against the average, in percent — and nothing when there is nothing to compare", () => {
  assert.equal(M.against(300, 200), 50);
  assert.equal(M.against(150, 200), -25);
  assert.equal(M.against(null, 200), null);
  assert.equal(M.against(5, null), null);
  assert.equal(M.against(5, 0), null);
});

test("ranking is best first and does not place a post it has no number for", () => {
  const r = M.rank([post("a", { reach: 5 }), post("b"), post("c", { reach: 50 }), post("d", { reach: 0 })], "reach");
  assert.deepEqual(r.ranked.map((x) => x.post.id), ["c", "a", "d"]);
  assert.equal(r.missing, 1);
});

test("best and worst never show the same post twice", () => {
  const n = (k) => Array.from({ length: k }, (_, i) => i + 1);
  assert.deepEqual(M.bestAndWorst(n(4)), { best: [1, 2, 3, 4], worst: [] });
  assert.deepEqual(M.bestAndWorst(n(8)), { best: [1, 2, 3], worst: [8, 7, 6, 5, 4] });
  const big = M.bestAndWorst(n(50));
  assert.equal(big.best.length, 10);
  assert.deepEqual(big.worst, [50, 49, 48, 47, 46]);
});

test("periods: a rolling window, a calendar year, and all time", () => {
  const now = Date.parse("2026-12-14T00:00:00Z");
  const posts = [post("old", { posted_at: "2025-06-01T00:00:00+0000" }), post("jan", { posted_at: "2026-01-26T03:29:28+0000" }), post("new", { posted_at: "2026-12-01T00:00:00+0000" })];
  assert.deepEqual(M.inPeriod(posts, "all", now).map((p) => p.id), ["old", "jan", "new"]);
  assert.deepEqual(M.inPeriod(posts, "90d", now).map((p) => p.id), ["new"]);
  assert.deepEqual(M.inPeriod(posts, "12m", now).map((p) => p.id), ["jan", "new"]);
  assert.deepEqual(M.inPeriod(posts, "y2025", now).map((p) => p.id), ["old"]);
  assert.deepEqual(M.periods(posts).map((p) => p.key), ["all", "90d", "6m", "12m", "y2026", "y2025"]);
});
