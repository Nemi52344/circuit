import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/* The PR & IR page picks its tasks off the Work board by the words in them. The lists here are
   the real cards from the Teams board, so a change to the matcher that drops one is caught. */
const src = fs.readFileSync(new URL("../src/lib/irshared.ts", import.meta.url), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "irshared-")), "irshared.mjs");
fs.writeFileSync(out, js);
const I = await import(pathToFileURL(out).href);

test("the Teams board's PR and IR cards are recognised", () => {
  for (const title of [
    "PRs for Month of Dec", "PR Strategy - US", "S4 Filing With SEC",
    "Go through Giri's List of Strategic Investors for Comps", "Get NOBO list for retail shareholders",
    "Investor Deck Update", "Cold email drafts for strategic investor list", "Stocktwits admin setup",
  ]) assert.ok(I.isPrIrText(title), `missed: ${title}`);
});

test("ordinary marketing work is left on the Work board", () => {
  for (const title of ["Instagram reel for the new scooter", "Approve the first poster", "30 sec video edit", "Reprint dealer brochure", "Fix the price list"])
    assert.ok(!I.isPrIrText(title), `wrongly matched: ${title}`);
});

test("a CSV cell is quoted when it must be and never runs as a formula", () => {
  assert.equal(I.csvCell('He said "yes", twice'), '"He said ""yes"", twice"');
  assert.equal(I.csvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(I.toCsv(["a", "b"], [[1, "x\ny"]]), 'a,b\r\n1,"x\ny"');
});

test("overdue means before today, and no date is never overdue", () => {
  assert.ok(I.isPast("2026-12-01", "2026-12-14"));
  assert.ok(!I.isPast("2026-12-14", "2026-12-14"));
  assert.ok(!I.isPast("", "2026-12-14"));
});
