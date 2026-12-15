import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

/* What the Library opens on, and what you can filter it down to.

   The bug was not a broken function. The Library opened on "Our collateral", a tab that asks
   the files API for kinds `raw,product`. Nothing had ever been imported as `raw`, so the first
   thing anybody saw on opening the Library was eight pictures - out of a hundred and
   fifty-five. The rest were a tab away, and the natural reading of that screen is that the
   library lost them.

   The second half: `own_post` - what we have already published, fifty images, the largest block
   after the references - was in the database with no filter pointing at it. Every other kind
   had a button. That one could only be reached by scrolling past everything else.

   So two rules. The Library opens on everything it holds, and every kind of picture it stores
   has a way to be asked for. */

const page = fs.readFileSync(new URL("../src/app/library/page.tsx", import.meta.url), "utf8");
const everything = fs.readFileSync(new URL("../src/components/views/EverythingView.tsx", import.meta.url), "utf8");

/* the filter list, read out of the source rather than copied into the test */
function kinds() {
  const block = everything.match(/const KINDS = \[([\s\S]*?)\];/);
  assert.ok(block, "KINDS has gone");
  return [...block[1].matchAll(/\{\s*key:\s*"([^"]+)",\s*label:\s*"([^"]+)"/g)].map((m) => ({ key: m[1], label: m[2] }));
}

/* keys the filter works out for itself rather than matching against files.kind */
const COMPUTED = new Set(["all", "brand", "video"]);

test("the Library opens on everything it holds, not on one narrow kind", () => {
  const fallback = page.match(/useTab\(TABS,\s*"([^"]+)"\)/);
  assert.ok(fallback, "the default tab has gone");
  assert.equal(fallback[1], "everything",
    "opening on a filtered tab is how a library looks like it lost most of itself");
});

test("Everything is the first tab, so the narrow ones read as narrowings of it", () => {
  const first = page.match(/const TABS = \[\s*\{\s*key:\s*"([^"]+)"/);
  assert.ok(first, "TABS has gone");
  assert.equal(first[1], "everything");
});

test("the default tab is a tab that exists", () => {
  /* useTab silently falls back to its argument, so a typo here shows as an empty screen */
  const fallback = page.match(/useTab\(TABS,\s*"([^"]+)"\)/)[1];
  const keys = [...page.matchAll(/\{\s*key:\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(keys.includes(fallback), `nothing renders "${fallback}"`);
});

test("our own posts can be asked for", () => {
  const own = kinds().find((k) => k.key === "own_post");
  assert.ok(own, "own_post is the largest block of pictures after the references and had no filter");
  assert.equal(own.label, "Our posts");
});

test("every filter matches on files.kind unless it is one of the worked-out ones", () => {
  /* Both the filter and the count end in `f.kind === kind`, which is why adding a key is a
     one-line change. If that fall-through goes, a new key silently matches nothing. */
  assert.match(everything, /:\s*f\.kind === kind;/, "the filter no longer falls through to files.kind");
  assert.match(everything, /:\s*files\.filter\(\(f\) => f\.kind === k\)\.length/, "the count no longer falls through to files.kind");
});

test("no filter is listed twice", () => {
  const keys = kinds().map((k) => k.key);
  assert.equal(new Set(keys).size, keys.length, "a duplicate key makes one of them unreachable");
});

test("every filter points at a kind something actually writes", () => {
  /* A button that can never match anything is worse than no button: it reads as "we have none
     of those" when the truth is that nothing ever files anything under that name. */
  const src = ["src/lib", "src/app"].flatMap(function walk(dir) {
    return fs.readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [fs.readFileSync(new URL(`../${dir}/${e.name}`, import.meta.url), "utf8")] : []);
  }).join("\n");

  for (const { key, label } of kinds()) {
    if (COMPUTED.has(key)) continue;
    assert.ok(
      new RegExp(`['"]${key}['"]`).test(src),
      `"${label}" filters for kind "${key}", which nothing in the app ever writes`,
    );
  }
});
