import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/* Different agents work side by side; one agent takes one job at a time. */
const src = fs.readFileSync(new URL("../src/lib/lanes.ts", import.meta.url), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lanes-")), "lanes.mjs");
fs.writeFileSync(out, js);
const { pickJobs } = await import(pathToFileURL(out).href);

const team = (k) => ({ research: "Researcher", copy: "Social", ideas: "Strategist", topics: "Strategist", brand: "Strategist", slides: "Copywriter", postercopy: "Copywriter", image: "Image" })[k];
const job = (id, kind, slot_id = "", brand = "bnc") => ({ id, kind, slot_id, brand });
const ids = (l) => l.map((j) => j.id).sort();

test("captions for one post do not wait for another post's research", () => {
  const running = [{ ...job("r1", "research", "A"), lane: "Researcher" }];
  assert.deepEqual(ids(pickJobs([job("c1", "copy", "B")], running, team)), ["c1"]);
});
test("captions wait for the same post's research, queued or running", () => {
  assert.deepEqual(ids(pickJobs([job("c1", "copy", "A")], [{ ...job("r1", "research", "A"), lane: "Researcher" }], team)), []);
  assert.deepEqual(ids(pickJobs([job("c1", "copy", "A"), job("r1", "research", "A")], [], team)), ["r1"]);
});
test("one agent takes one job at a time, oldest first", () => {
  assert.deepEqual(ids(pickJobs([job("r1", "research", "A"), job("r2", "research", "B")], [], team)), ["r1"]);
});
test("nothing starts for a brand that is still being read, but another brand carries on", () => {
  const running = [{ ...job("b1", "brand"), lane: "Strategist" }];
  assert.deepEqual(ids(pickJobs([job("r1", "research", "A")], running, team)), []);
  assert.deepEqual(ids(pickJobs([job("r1", "research", "A", "booma")], running, team)), ["r1"]);
});
test("with ChatGPT doing everything it is one at a time, as before", () => {
  assert.equal(pickJobs([job("r1", "research", "A"), job("c1", "copy", "B")], [], () => "ChatGPT").length, 1);
});
test("never more than the ceiling, and never the same job twice", () => {
  const q = [job("i", "ideas"), job("r", "research", "A"), job("s", "slides", "B"), job("c", "copy", "C")];
  assert.equal(pickJobs(q, [], team).length, 3);
  assert.deepEqual(ids(pickJobs([job("r", "research", "A")], [{ ...job("r", "research", "A"), lane: "Researcher" }], team)), []);
});
