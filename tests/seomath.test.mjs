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
const m = await load("seomath");

const GOOD = `<!doctype html><html lang="en-IN"><head>
<title>Challenger S110 electric motorcycle | Example Motors</title>
<meta name="description" content="The Challenger S110 is an electric motorcycle built for daily city riding, with a removable battery and a service network across the south.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="canonical" href="https://example.com/challenger">
<meta property="og:title" content="Challenger S110"><meta property="og:image" content="https://example.com/a.jpg">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Example"},{"@type":["Product","Vehicle"],"name":"S110"},{"@type":"FAQPage","mainEntity":[{"@type":"Question","name":"q"}]}]}</script>
</head><body><h1>Challenger S110</h1><h2>How far does it go on one charge?</h2><h2>Built in Coimbatore</h2>
<p>${"word ".repeat(300)}</p>
<img src="a.jpg" alt="Red Challenger"><img src="b.jpg" alt="Battery"><img src="c.jpg" alt="Dash">
<a href="/about">About</a><a href="/dealers">Dealers</a><a href="/blog/charging">Charging</a><a href="https://other.com/x">Other</a>
</body></html>`;
const files = (x = {}) => ({ https: true, robots: "User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap.xml", sitemap: true, llms: true, broken: [], ...x });

test("a page is read the way a search engine reads it", () => {
  const p = m.readSeoPage("https://example.com/challenger", GOOD, 200, 400);
  assert.equal(p.title, "Challenger S110 electric motorcycle | Example Motors");
  assert.equal(p.h1.length, 1);
  assert.equal(p.canonical, "https://example.com/challenger");
  assert.equal(p.lang, "en-IN");
  assert.equal(p.viewport && p.og_title && p.og_image, true);
  assert.deepEqual([p.images, p.images_no_alt], [3, 0]);
  assert.equal(p.links_out, 3);
  assert.equal(p.question_headings, 1);
  assert.deepEqual(p.schema, ["FAQPage", "Organization", "Product", "Question", "Vehicle"]);
  assert.ok(p.words >= 300);
});

test("a healthy page on a healthy site has nothing to fix except a blog", () => {
  const p = m.readSeoPage("https://example.com/challenger", GOOD, 200, 400);
  const found = m.auditSite([p], files());
  assert.deepEqual(found.map((f) => f.key), ["no-blog"]);
  assert.equal(m.scores(found).find((s) => s.area === "Technical").score, 100);
});

test("a bare page is told what is missing, most serious first", () => {
  const bare = m.readSeoPage("http://example.com/", "<html><body><p>Hello</p><img src=a.jpg><img src=b.jpg><img src=c.jpg></body></html>", 200, 4200);
  const found = m.auditSite([bare], files({ https: false, robots: null, sitemap: false, llms: false, broken: [{ url: "http://example.com/old", why: "HTTP 404" }] }));
  const keys = found.map((f) => f.key);
  for (const k of ["https", "broken", "viewport", "title-missing", "desc-missing", "h1-missing", "alt", "thin", "sitemap", "robots", "schema-org", "schema-faq", "questions", "llms", "slow"]) assert.ok(keys.includes(k), k);
  assert.deepEqual(found.map((f) => f.priority), [...found.map((f) => f.priority)].sort());
  assert.deepEqual(found.find((f) => f.key === "broken").pages, ["/old"]);
  const all = m.scores(found);
  assert.equal(all[0].area, "Overall");
  assert.ok(all.every((s) => s.score >= 0 && s.score <= 100));
});

test("pages that share a title or a description are named together", () => {
  const a = m.readSeoPage("https://example.com/a", GOOD), b = m.readSeoPage("https://example.com/b", GOOD);
  const found = m.auditSite([a, b], files());
  assert.deepEqual(found.find((f) => f.key === "title-dupe").pages, ["/a", "/b"]);
  assert.ok(found.some((f) => f.key === "desc-dupe"));
});

test("robots.txt that shuts out AI assistants is caught, and a bot's own rule wins", () => {
  assert.deepEqual(m.blockedBots("User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /"), ["GPTBot"]);
  assert.deepEqual(m.blockedBots("User-agent: *\nDisallow: /\n\nUser-agent: ClaudeBot\nAllow: /").includes("ClaudeBot"), false);
  assert.equal(m.blockedBots("User-agent: *\nDisallow: /").length, m.AI_BOTS.length);
  assert.deepEqual(m.blockedBots("User-agent: *\nDisallow: /admin/"), []);
  assert.deepEqual(m.blockedBots("User-agent: GPTBot\nUser-agent: PerplexityBot\nDisallow: /"), ["GPTBot", "PerplexityBot"]);
  assert.deepEqual(m.blockedBots(null), []);
  const found = m.auditSite([m.readSeoPage("https://example.com/", GOOD)], files({ robots: "User-agent: GPTBot\nDisallow: /" }));
  assert.equal(found[0].key, "ai-blocked");
});

test("articles are asked for markup, a date and an author", () => {
  const post = m.readSeoPage("https://example.com/blog/charging", GOOD);
  const keys = m.auditSite([post], files()).map((f) => f.key);
  assert.ok(!keys.includes("no-blog"));
  assert.ok(keys.includes("article-schema") && keys.includes("article-author"));
});

test("the agent's answer is tidied, and rubbish in it is dropped", () => {
  const p = m.tidyPlan({ summary: "  Fine.  ", first_steps: [{ title: "Add titles", how: "On every page" }, { how: "no title" }], blog_topics: [{ topic: "How far does an electric bike go", keyword: "electric bike range", answers: "range", why: "asked often" }, {}, "x"], ai_questions: ["a?", 5, ""], keywords: ["ev bike", null] });
  assert.equal(p.summary, "Fine.");
  assert.equal(p.first_steps.length, 1);
  assert.equal(p.blog_topics.length, 1);
  assert.deepEqual(p.ai_questions, ["a?"]);
  assert.deepEqual(p.keywords, ["ev bike"]);
  assert.deepEqual(m.tidyPlan("nonsense").blog_topics, []);
});

test("an address is made whole, and things that are not addresses are refused", () => {
  assert.equal(m.siteAddress("bncmotors.in"), "https://bncmotors.in/");
  assert.equal(m.siteAddress(" http://example.com/a#top "), "http://example.com/a");
  for (const bad of ["", "hello world", "localhost", "ftp://example.com", "javascript:alert(1)"]) assert.equal(m.siteAddress(bad), "", bad);
});
