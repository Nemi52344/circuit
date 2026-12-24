import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const load = async (file) => {
  const src = fs.readFileSync(new URL(`../src/lib/${file}.ts`, import.meta.url), "utf8");
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), `${file}-`)), `${file}.mjs`);
  fs.writeFileSync(out, js);
  return import(pathToFileURL(out).href);
};
const m = await load("calmath");
const slot = (x) => ({ id: "s", date: "2026-12-28", time: "10:00", topic: "", status: "planned", ...x });

test("the calendar draws planned pieces, but not ones that already have a post", () => {
  const slots = [slot({ id: "a", topic: "Range in the rain" }), slot({ id: "b", topic: "EMI against petrol" })];
  assert.deepEqual(m.planChips(slots, ["b"], "2026-12-24").map((s) => s.id), ["a"]);
});

test("a day that passed without a topic is not drawn; a coming one is", () => {
  const slots = [slot({ id: "old", date: "2026-12-01" }), slot({ id: "oldtopic", date: "2026-12-01", topic: "Battery rules" }), slot({ id: "soon", date: "2026-12-30" }), slot({ id: "today", date: "2026-12-24" })];
  assert.deepEqual(m.planChips(slots, [], "2026-12-24").map((s) => s.id), ["oldtopic", "soon", "today"]);
  assert.equal(m.planLabel(slots[0]), "To plan");
  assert.equal(m.planLabel(slots[1]), "Battery rules");
});

test("the day key is the local date", () => {
  assert.equal(m.ymd(new Date(2026, 0, 5, 23, 30)), "2026-01-05");
});

test("the same long comment under many posts is folded into one, drafted copy on top", () => {
  const long = "My vehicle's registration number is XX 00 X 0000. I need two tires, please assist.";
  const list = [
    { id: "1", platform: "LinkedIn", author: "", text: long, draft: "" },
    { id: "2", platform: "LinkedIn", author: "", text: `${long}  `, draft: "We are sorry" },
    { id: "3", platform: "LinkedIn", author: "", text: long.toUpperCase(), draft: "" },
    { id: "4", platform: "X", author: "", text: long, draft: "" },
    { id: "5", platform: "LinkedIn", author: "", text: "Nice", draft: "" },
    { id: "6", platform: "LinkedIn", author: "", text: "Nice", draft: "" },
  ];
  const g = m.foldSame(list);
  assert.equal(g.length, 4);
  assert.equal(g[0].lead.id, "2");
  assert.deepEqual(g[0].copies.map((c) => c.id), ["1", "3"]);
  assert.equal(g.filter((x) => x.lead.text === "Nice").length, 2);
});

test("two named people saying the same thing stay apart", () => {
  const t = "When will the Challenger be available in Kolkata showrooms please?";
  const g = m.foldSame([{ id: "1", platform: "X", author: "a", text: t, draft: "" }, { id: "2", platform: "X", author: "b", text: t, draft: "" }]);
  assert.equal(g.length, 2);
});
