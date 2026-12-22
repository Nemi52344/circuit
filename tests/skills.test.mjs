import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "skills-"));
const load = async (name) => {
  const src = fs.readFileSync(new URL(`../src/lib/${name}.ts`, import.meta.url), "utf8");
  const file = path.join(dir, `${name}.mjs`);
  fs.writeFileSync(file, ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText);
  return import(pathToFileURL(file).href);
};
const { SKILLS, SKILL_GROUPS, USE_LABEL, skillsFor, skillsAsked, originalFor, tidySkill, playbookText, SKILL_MAX } = await load("skillbook");
const { linkedinPrompt, readPublishResult } = await load("linkedinpost");

test("every kind of work the queue does has at least one skill", () => {
  for (const k of Object.keys(USE_LABEL)) assert.ok(skillsFor(k, true).length, k);
});
test("every skill has its own key, a group that is drawn, and an original that could be saved", () => {
  assert.equal(new Set(SKILLS.map((s) => s.key)).size, SKILLS.length);
  for (const s of SKILLS) {
    assert.ok(SKILL_GROUPS.includes(s.group), s.key);
    assert.ok(s.uses.length || s.words, `${s.key} is never used`);
    assert.equal(tidySkill(s.body).error, "", s.key);
    assert.equal(tidySkill(s.body).text, s.body, `${s.key} would count as changed when saved untouched`);
  }
});
test("another brand never gets BNC's facts or look", () => {
  for (const k of Object.keys(USE_LABEL)) for (const s of skillsFor(k, false)) assert.doesNotMatch(`${s.name} ${originalFor(s, false)}`, /BNC|Challenger|Etrol|Coimbatore/, s.key);
  assert.ok(skillsFor("copy", false).some((s) => s.key === "house-rules"));
});
test("skills say nothing about the agent app they came from", () => {
  for (const s of SKILLS) assert.doesNotMatch(s.body, /paperclip|circuit|C:\/|set the task|sub-task|board approval/i, s.key);
});
test("a question on Home calls in the specialist it asks for, and only then", () => {
  assert.deepEqual(skillsAsked("write me a newsletter for dealers").map((s) => s.key), ["email"]);
  assert.deepEqual(skillsAsked("plan a Google Ads campaign").map((s) => s.key), ["paid-ads"]);
  assert.deepEqual(skillsAsked("give me a blog outline with keywords").map((s) => s.key), ["seo"]);
  assert.deepEqual(skillsAsked("what is due this week?"), []);
  assert.deepEqual(skillsAsked("who added the new leads?"), []);
});
test("an empty or enormous skill is refused", () => {
  assert.ok(tidySkill("   ").error);
  assert.ok(tidySkill(undefined).error);
  assert.ok(tidySkill("x".repeat(SKILL_MAX + 1)).error);
});
test("the playbook goes before the task and gives way to it", () => {
  const t = playbookText([{ name: "House rules", body: "Be plain." }], "copy") + "Write captions.";
  assert.ok(t.indexOf("Be plain.") < t.indexOf("Write captions."));
  assert.match(t, /the task wins/);
  assert.match(playbookText([{ name: "A", body: "B" }], "image"), /never words to draw/);
  assert.equal(playbookText([], "copy"), "");
});

test("the LinkedIn step carries the exact words and asks for one attempt", () => {
  const text = "Built to carry.\n\n200+ kg (tested).";
  const t = linkedinPrompt({ text, image: "", target: "linkedin_company", pageId: "123" });
  assert.ok(t.includes(`<<<POST\n${text}\nPOST>>>`));
  assert.match(t, /ONCE/);
  assert.match(t, /company_id = 123, exactly/);
  assert.match(t, /Never post to any other page/);
  assert.doesNotMatch(t, /Picture address/);
  assert.match(linkedinPrompt({ text, image: "https://x.test/a.jpg", target: "linkedin_personal", pageId: "" }), /Picture address: https:\/\/x\.test\/a\.jpg/);
});
test("only a clear answer counts as posted or failed", () => {
  assert.deepEqual(readPublishResult("ok\nRESULT: OK https://www.linkedin.com/feed/update/urn:li:share:1\n"), { state: "posted", url: "https://www.linkedin.com/feed/update/urn:li:share:1", why: "" });
  assert.equal(readPublishResult("RESULT: OK urn:li:share:1").url, "");
  assert.deepEqual(readPublishResult("RESULT: FAILED no page offered"), { state: "failed", url: "", why: "no page offered" });
  assert.equal(readPublishResult("I have posted it for you!").state, "unsure");
  assert.equal(readPublishResult("").state, "unsure");
});
