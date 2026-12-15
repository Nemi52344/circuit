import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/* The agent team as Circuit's second engine.

   The part worth pinning is the part that fails quietly: what counts as an answer. An agent
   leaves a file; Circuit either takes it as the research for a post or refuses it. Taking a
   half-answer, or prose with a JSON object somewhere inside it, would put rubbish on a post
   with nobody the wiser. The HTTP side talks to the other app and is not run here. */

const src = fs.readFileSync(new URL("../src/lib/agentteamengine.ts", import.meta.url), "utf8")
  .replace('import { getSetting, setSetting } from "@/lib/db";', "const store = {}; const getSetting = (k) => store[k]; const setSetting = (k, v) => { store[k] = v; };");
const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "agentteamengine-")), "engine.mjs");
fs.writeFileSync(file, out);
const { parseAnswer, agentFor, taskText, textEngine, setTextEngine } = await import(pathToFileURL(file).href);

test("a bare JSON object is the answer", () => {
  assert.deepEqual(parseAnswer('{"posts":[{"platform":"X","caption":"Built to carry."}]}'), { posts: [{ platform: "X", caption: "Built to carry." }] });
});

test("a code fence or a byte-order mark around the object is tolerated", () => {
  assert.deepEqual(parseAnswer('```json\n{"angles":[]}\n```'), { angles: [] });
  assert.deepEqual(parseAnswer('\uFEFF{"angles":[]}\n'), { angles: [] });
});

test("anything that is not one JSON object is refused, not repaired", () => {
  assert.equal(parseAnswer('Here is the research:\n{"angles":[]}'), null);
  assert.equal(parseAnswer('[{"angles":[]}]'), null);
  assert.equal(parseAnswer('{"angles":['), null); // a file caught half-written
  assert.equal(parseAnswer(""), null);
});

test("each kind of job goes to the agent whose work it is", () => {
  assert.equal(agentFor("research"), "Market Researcher");
  assert.equal(agentFor("copy"), "Social Media Manager");
  assert.equal(agentFor("postercopy"), "Copywriter");
  assert.equal(agentFor("ideas"), "Content Strategist");
  assert.equal(agentFor("something-new"), "Agency Director");
});

test("the task tells the agent not to stop and ask, and where to leave the answer", () => {
  const t = taskText("Researching a post", "C:\\Users\\x\\jobs\\research-1.brief.md", "C:\\Users\\x\\jobs\\research-1.result.json");
  assert.match(t, /do not ask questions/);
  assert.match(t, /C:\/Users\/x\/jobs\/research-1\.brief\.md/);
  assert.match(t, /C:\/Users\/x\/jobs\/research-1\.result\.json/);
});

test("ChatGPT stays the engine until somebody chooses the team", () => {
  assert.equal(textEngine(), "chatgpt");
  setTextEngine("agentteam");
  assert.equal(textEngine(), "agentteam");
  setTextEngine("nonsense");
  assert.equal(textEngine(), "chatgpt");
});
