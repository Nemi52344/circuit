import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/* The phrase the references step searches for.

   This is the step where you choose the pictures the post will be built from, so what it opens
   with decides what the post ends up looking like. It used to take the first three keywords
   ChatGPT returned, in the order they were returned. The 14 November Children's Day post came
   back with "diyas, warm light, challenger, rangoli, doorway, bnc logo, crayon, children,
   drawing, dreams, family, colour" - a fine list, and a search for the first three gives Diwali
   lamps. Nothing on the screen would have had anything to do with Children's Day.

   The rule now: the topic says what the post is about, so the topic leads; keywords are there
   to add what the topic does not already say. */

const src = fs.readFileSync(new URL("../src/lib/slotui.ts", import.meta.url), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "slotui-")), "slotui.mjs");
fs.writeFileSync(out, js);
const { pictureQuery } = await import(pathToFileURL(out).href);

/* The real slot, with the keywords and angle the research actually returned. The keywords were
   written for a Diwali post and the topic later became Children's Day, which is why half of
   them describe something else entirely - a stale list is the normal case, not a freak one. */
const CHILDRENS_DAY = {
  topic: "Childrens day poster",
  pillar_name: "Festival",
  research: {
    angle: "Celebrate children's imagination",
    keywords: ["diyas", "warm light", "challenger", "rangoli", "doorway", "bnc logo", "crayon", "children", "drawing", "dreams", "family", "colour"],
  },
};

test("the topic leads, not whichever keyword came back first", () => {
  const q = pictureQuery(CHILDRENS_DAY);
  assert.match(q, /^childrens/, `"${q}" should start from the topic`);
  assert.doesNotMatch(q, /diyas|rangoli/, `"${q}" is searching for Diwali imagery on a Children's Day post`);
});

test("format words are left out, because they match pictures of themselves", () => {
  /* "poster" in a stock library returns photographs of posters on walls */
  assert.doesNotMatch(pictureQuery(CHILDRENS_DAY), /poster/);
  assert.doesNotMatch(pictureQuery({ topic: "A carousel about charging", research: {} }), /carousel/);
  assert.doesNotMatch(pictureQuery({ topic: "Reel: the daily commute", research: {} }), /reel/);
});

test("a stale keyword the angle does not back up is left out", () => {
  /* "crayon", "dreams" and "colour" are plausible for this post and still unused: nothing in
     the topic or the angle mentions them, and the list has already proved it can be stale. A
     short accurate search beats a longer one that is partly about another post. */
  const q = pictureQuery(CHILDRENS_DAY);
  assert.doesNotMatch(q, /crayon|dreams|colour|doorway|challenger/, `"${q}" used an uncorroborated keyword`);
});

test("the search is never a single bare word", () => {
  const q = pictureQuery(CHILDRENS_DAY).split(" ");
  assert.ok(q.length > 1, `"${q.join(" ")}" is too thin to return anything useful`);
  assert.ok(q.length <= 6, `"${q.join(" ")}" is too long for an image search`);
});

test("a keyword that repeats a word already there is dropped", () => {
  /* "children" after "childrens" tells a stock library nothing new */
  const q = pictureQuery(CHILDRENS_DAY).split(" ");
  const stems = q.map((w) => w.slice(0, 5));
  assert.equal(new Set(stems).size, stems.length, `"${q.join(" ")}" says the same thing twice`);
});

test("a topic with no keywords still searches for itself", () => {
  const q = pictureQuery({ topic: "Battery swapping: planned versus available", research: {} });
  assert.match(q, /battery/);
  assert.match(q, /swapping/);
  assert.doesNotMatch(q, /versus|planned and available/);
});

test("no topic yet falls back to the pillar, not to nothing", () => {
  /* the references step is reachable before a topic is chosen; an empty search box there is
     the thing being fixed */
  const q = pictureQuery({ topic: "", pillar_name: "Savings & EV education", research: {} });
  assert.ok(q.length > 0, "an empty query means an empty step");
  assert.match(q, /savings|education/);
});

test("nothing at all returns nothing, rather than a stray word", () => {
  assert.equal(pictureQuery({ topic: "", pillar_name: "", research: {} }), "");
  assert.equal(pictureQuery({}), "");
});

test("research that is not the shape expected does not throw", () => {
  /* research is free-form JSON written by several different jobs */
  assert.doesNotThrow(() => pictureQuery({ topic: "A topic", research: { keywords: "not an array" } }));
  assert.doesNotThrow(() => pictureQuery({ topic: "A topic", research: null }));
  assert.equal(pictureQuery({ topic: "Charging at home", research: { keywords: "nonsense" } }), "charging home");
});
