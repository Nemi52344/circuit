import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/* Reading a question typed into the box on Home.

   The box answers "What is planned for December?" from the calendar, and it can only do that
   if the month, the week and the word "late" are read the way a person means them. A wrong
   year here shows somebody an empty month and tells them nothing is planned. */
const src = fs.readFileSync(new URL("../src/lib/askparse.ts", import.meta.url), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ask-")), "askparse.mjs");
fs.writeFileSync(out, js);
const { askRange, readQuestion, askScore, askExcerpt } = await import(pathToFileURL(out).href);

const TODAY = "2026-12-14"; // a Monday

test("a named month is the nearest one, not always this year", () => {
  assert.deepEqual(askRange("What is planned for December?", TODAY), { from: "2026-12-01", to: "2026-12-31", label: "December 2026" });
  assert.equal(askRange("what about January", TODAY).from, "2027-01-01");
  assert.equal(askRange("what did we post in October", TODAY).from, "2026-10-01");
  assert.equal(askRange("plans for Feb 2026", TODAY).to, "2026-02-28");
  assert.equal(askRange("anything in december", "2026-01-10").from, "2025-12-01");
});

test("weeks run Monday to Sunday", () => {
  assert.deepEqual(askRange("What is late this week?", TODAY), { from: "2026-12-14", to: "2026-12-20", label: "this week" });
  assert.deepEqual(askRange("what is due next week", "2026-12-17"), { from: "2026-12-21", to: "2026-12-27", label: "next week" });
  assert.equal(askRange("due today", TODAY).from, TODAY);
  assert.equal(askRange("next month", TODAY).from, "2027-01-01");
});

test("'may' the word is not May the month unless it reads like one", () => {
  assert.equal(askRange("what may go wrong with the launch", TODAY), null);
  assert.equal(askRange("what is planned for May", "2026-03-02").label, "May 2026");
  assert.equal(askRange("how is the launch going", TODAY), null);
});

test("the filler is taken out and what is left is worth searching for", () => {
  const q = readQuestion("Draft a LinkedIn post about fleet chargers", TODAY);
  assert.deepEqual(q.words, ["fleet", "charger"]);
  assert.deepEqual(q.platforms, ["LinkedIn"]);
  assert.equal(q.late, false);
  const late = readQuestion("What is late this week?", TODAY);
  assert.deepEqual(late.words, []);
  assert.equal(late.late, true);
  assert.equal(late.range.label, "this week");
});

test("scoring counts the words a text holds, and an excerpt shows the hit", () => {
  assert.equal(askScore("Fleet charging at depots", ["fleet", "charger", "depot"]), 2);
  assert.equal(askScore("anything", []), 0);
  const long = `${"x ".repeat(300)}the subsidy ends in March ${"y ".repeat(300)}`;
  assert.ok(askExcerpt(long, ["subsidy"], 120).includes("subsidy"));
  assert.ok(askExcerpt(long, ["subsidy"], 120).length < 130);
});
