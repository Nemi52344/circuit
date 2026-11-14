import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/* "What did we post for this last year?"

   The references step offers our own posts from around the same date a year earlier, which for
   the 14 November Children's Day post is last year's Children's Day post - on brand by
   construction, with the engagement already known.

   The window is the part that can quietly go wrong. Year arithmetic has two traps: a fixed
   date falls on a different weekday each year, and 29 February has no anniversary at all. */

const src = fs.readFileSync(new URL("../src/lib/slotui.ts", import.meta.url), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lastyear-")), "slotui.mjs");
fs.writeFileSync(out, js);
const { lastYearWindow } = await import(pathToFileURL(out).href);

test("the anniversary is the same date one year back", () => {
  const w = lastYearWindow("2026-11-14");
  assert.equal(w.anniversary, "2025-11-14");
});

test("the window is a fortnight either side", () => {
  const w = lastYearWindow("2026-11-14");
  assert.equal(w.from, "2025-10-31");
  assert.equal(w.to, "2025-11-28");
  /* last year's Children's Day post sits inside it */
  assert.ok("2025-11-14" >= w.from && "2025-11-14" <= w.to);
});

test("it reaches back across a year boundary", () => {
  /* a post on 5 January looks at the previous December, which is a different year again */
  const w = lastYearWindow("2026-01-05");
  assert.equal(w.anniversary, "2025-01-05");
  assert.equal(w.from, "2024-12-22");
  assert.ok(w.from < w.anniversary && w.anniversary < w.to);
});

test("29 February does not produce a broken date", () => {
  /* 2028 is a leap year and 2027 is not, so there is no 29 February to step back to. The
     result must still be a real date in the right neighbourhood rather than NaN or 31 Feb. */
  const w = lastYearWindow("2028-02-29");
  assert.ok(w, "a leap day must still return a window");
  assert.match(w.anniversary, /^2027-0(2-28|3-01)$/, `got ${w.anniversary}`);
  assert.match(w.from, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(w.to, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(w.from < w.to);
});

test("the window always widens, never inverts", () => {
  for (const d of ["2026-01-01", "2026-12-31", "2026-03-01", "2026-06-15", "2028-02-29"]) {
    const w = lastYearWindow(d);
    assert.ok(w.from < w.anniversary, `${d}: from is not before the anniversary`);
    assert.ok(w.anniversary < w.to, `${d}: to is not after the anniversary`);
  }
});

test("a custom width is honoured", () => {
  const w = lastYearWindow("2026-11-14", 3);
  assert.equal(w.from, "2025-11-11");
  assert.equal(w.to, "2025-11-17");
});

test("rubbish in gives nothing out, rather than a wrong window", () => {
  /* a slot with no date would otherwise silently look at a year either side of 1970 */
  assert.equal(lastYearWindow(""), null);
  assert.equal(lastYearWindow("not a date"), null);
  assert.equal(lastYearWindow(undefined), null);
  assert.equal(lastYearWindow("2026-13-45"), null, "an impossible date must not be accepted");
});

test("a full timestamp is accepted, not just a bare date", () => {
  /* posted_at carries a time; slot.date does not. Both should work. */
  const w = lastYearWindow("2026-11-14T18:30:00.000Z");
  assert.equal(w.anniversary, "2025-11-14");
});
