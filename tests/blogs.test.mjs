import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blogs-"));
const load = async (name) => {
  const src = fs.readFileSync(new URL(`../src/lib/${name}.ts`, import.meta.url), "utf8");
  const file = path.join(dir, `${name}.mjs`);
  fs.writeFileSync(file, ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText);
  return import(pathToFileURL(file).href);
};
const m = await load("blogmath");
const { skillsFor } = await load("skillbook");

const body = `Running an electric bike for deliveries costs less per kilometre than petrol.\n\n## What you pay each day\n${"A plain sentence about the daily cost of riding. ".repeat(60)}\n\n## What to check before buying\n- Payload\n- Range\n\nRead the [Challenger page](https://bncmotors.in/challenger.php).`;

test("a blog is written by the house rules, the writing skills and the search skill", () => {
  const keys = skillsFor("blog", true).map((s) => s.key);
  for (const k of ["house-rules", "copywriting", "copy-style", "final-check", "seo"]) assert.ok(keys.includes(k), k);
  assert.ok(!skillsFor("blog", false).some((s) => s.key === "copy-style"), "another brand must not get BNC's style");
});
test("a request needs a topic, and odd lengths fall back to standard", () => {
  assert.ok(m.tidyRequest({ topic: " ev" }).error);
  const q = m.tidyRequest({ topic: "Cost of running an electric bike", length: "huge", keyword: 5 });
  assert.equal(q.error, "");
  assert.equal(q.length, "standard");
  assert.equal(q.keyword, "");
  assert.equal(m.wordsFor("long"), 1500);
});
test("the writer's answer is cleaned, and a useless one is refused", () => {
  const a = m.tidyArticle({ title: "# Cost of an Electric Delivery Bike", description: "What it costs.", keywords: ["electric delivery bike cost", "ev running cost"], body: `# Cost of an Electric Delivery Bike\n\n${body}`, sources: [{ title: "A", url: "https://example.com/a" }, { title: "bad", url: "javascript:alert(1)" }] });
  assert.equal(a.error, "");
  assert.equal(a.title, "Cost of an Electric Delivery Bike");
  assert.equal(a.slug, "cost-of-an-electric-delivery-bike");
  assert.equal(a.keywords, "electric delivery bike cost, ev running cost");
  assert.ok(!a.body.startsWith("#"), "the title must not be repeated in the article");
  assert.equal(a.sources.length, 1);
  assert.ok(m.tidyArticle({ title: "T", body: "too short" }).error);
  assert.ok(m.tidyArticle({ body }).error);
  assert.ok(m.tidyArticle("not json").error);
});
test("the checks point at what a person should look at", () => {
  const good = { title: "Electric delivery bike cost per km", description: "What an electric delivery bike costs to run each day, worked out simply for riders and fleet owners.", keywords: "electric delivery bike cost", keyword: "", body: `The electric delivery bike cost is low.\n\n${body}`, length: "short", sources: [{ title: "A", url: "https://example.com" }] };
  assert.ok(m.blogChecks(good).every((c) => c.ok), JSON.stringify(m.blogChecks(good).filter((c) => !c.ok)));
  const bad = m.blogChecks({ ...good, title: "x".repeat(80), description: "short", body: "Range is 300 km [check]. Top speed 200 [CHECK: confirm].", sources: [] });
  assert.equal(bad.filter((c) => !c.ok).length, bad.length);
  assert.ok(bad.some((c) => /2 facts marked/.test(c.label)));
});
test("the article becomes a safe web page", () => {
  const html = m.markdownHtml(`## Heading <one>\n\nSome **bold** text and a [link](https://bncmotors.in/x) and a [bad](javascript:alert(1)).\n<script>alert(1)</script>\n\n- one\n- two\n\n1. first\n2. second\n\n| A | B |\n|---|---|\n| 1 | 2 |`);
  assert.match(html, /<h2>Heading &lt;one&gt;<\/h2>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /<a href="https:\/\/bncmotors\.in\/x">link<\/a>/);
  assert.doesNotMatch(html, /<script|href="javascript/);
  assert.match(html, /<ul>\n<li>one<\/li>\n<li>two<\/li>\n<\/ul>\n<ol>\n<li>first<\/li>/);
  assert.match(html, /<table><thead><tr><th>A<\/th><th>B<\/th><\/tr><\/thead><tbody><tr><td>1<\/td><td>2<\/td><\/tr>/);
  const page = m.blogPage({ title: 'A "quoted" title', description: "d", keywords: "", body });
  assert.match(page, /<title>A &quot;quoted&quot; title<\/title>/);
  assert.match(page, /<h1>A &quot;quoted&quot; title<\/h1>/);
});
test("the instructions carry the topic, the length and the no-invention rule", () => {
  const p = m.blogPrompt({ topic: "Cost of an EV", keyword: "ev cost", length: "long", notes: "", brand: { name: "X" }, learned: [], pages: [], written: ["Old one"] });
  assert.match(p, /About 1500 words/);
  assert.match(p, /Never invent/);
  assert.match(p, /"topic":"Cost of an EV"/);
  assert.match(p, /"written":\["Old one"\]/);
  assert.match(m.blogPrompt({ topic: "t", keyword: "", length: "short", notes: "", brand: {}, learned: [], pages: [], written: [], previous: { title: "T", body: "B" }, change: "shorter" }), /sent back/);
  assert.equal(m.tidyIdeas({ ideas: [{ title: "A", keyword: "k", why: "w" }, { why: "no title" }] }).length, 1);
});
test("a published blog is read out of its web page, without the menu or the scripts", () => {
  const para = "A real paragraph about electric bikes that is long enough to count as part of the article. ";
  const html = `<html><head><title>Hub motors | BNC blog</title><script>var x="<p>not this one at all, it is script</p>"</script></head><body><nav><li>Home page link here</li></nav><article><h1>Hub motors explained</h1><p>${para.repeat(8)}</p><h2>Why they matter &amp; when</h2><p>${para.repeat(8)}</p><ul><li>Fewer moving parts</li></ul><h3>A smaller point</h3><p>${para.repeat(6)}</p></article><footer><p>Copyright text that is long enough to be mistaken for a paragraph.</p></footer></body></html>`;
  const a = m.articleFromHtml(html);
  assert.equal(a.title, "Hub motors explained");
  assert.deepEqual(a.headings, ["Why they matter & when", "A smaller point"]);
  assert.match(a.text, /## Why they matter & when/);
  assert.match(a.text, /- Fewer moving parts/);
  assert.doesNotMatch(a.text, /not this one|Copyright|Home page/);
  const t = m.tidyExample({ ...a, url: "https://bncmotors.in/blog/hub-motors/" });
  assert.equal(t.error, "");
  assert.ok(t.words > 150);
  assert.ok(m.tidyExample({ text: "too little", url: "ftp://x" }).error);
  assert.equal(m.tidyExample({ text: `## One\n${para.repeat(20)}`, url: "javascript:1" }).url, "");
  assert.deepEqual(m.tidyExample({ text: `## One\n${para.repeat(20)}` }).headings, ["One"]);
});
test("examples change the instructions only when there are some", () => {
  const base = { topic: "t", keyword: "", length: "short", notes: "", brand: {}, learned: [], pages: [], written: [] };
  assert.doesNotMatch(m.blogPrompt(base), /already published and is happy with/);
  const p = m.blogPrompt({ ...base, examples: [{ title: "Old", words: 900, headings: ["A"], text: "body of the old one" }] });
  assert.match(p, /already published and is happy with/);
  assert.match(p, /Never copy a sentence/);
  assert.match(p, /"examples":\[\{"title":"Old"/);
});
