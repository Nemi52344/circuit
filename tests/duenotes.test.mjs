import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const js = ts.transpileModule(fs.readFileSync(new URL("../src/lib/duenotes.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { dueNotes, sameNotice } = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
const t = (id, end_date) => ({ id, title: `Task ${id}`, end_date });

test("twelve old late tasks are one line a day, not twelve", () => {
  const n = dueNotes(Array.from({ length: 12 }, (_, i) => t(String(i), "2026-11-20")), "2026-12-15");
  assert.equal(n.length, 1);
  assert.equal(n[0].title, "12 tasks are still late");
  assert.match(n[0].body, /and 9 more/);
});

test("a task is named the day it becomes late, and when it falls due", () => {
  const n = dueNotes([t("a", "2026-12-14"), t("b", "2026-12-15"), t("c", "2026-12-16"), t("d", "2026-12-20")], "2026-12-15");
  assert.deepEqual(n.map((x) => x.title), ["Late: Task a", "Due today: Task b", "Due tomorrow: Task c"]);
});

test("due tomorrow and then due today are two notices, each said once", () => {
  const eve = dueNotes([t("b", "2026-12-15")], "2026-12-14")[0].dedupe;
  const day = dueNotes([t("b", "2026-12-15")], "2026-12-15")[0].dedupe;
  assert.notEqual(eve, day);
});

test("the same notice on another day is recognised, and a one-off is not", () => {
  assert.equal(sameNotice("alert:nothing_scheduled:2026-12-15"), "alert:nothing_scheduled:");
  assert.equal(sameNotice("late:all:2026-12-15"), "late:all:");
  assert.equal(sameNotice("wait:1234"), "");
});
