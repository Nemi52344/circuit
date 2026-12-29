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
const q = await load("quickmath");
const a = await load("autorunmath");
const MIN = 60000;

test("a failed post is tried again twice, and not before ten minutes have passed", () => {
  const now = Date.parse("2026-12-29T10:00:00Z");
  assert.equal(a.retryNow(0, now - 11 * MIN, now), true);
  assert.equal(a.retryNow(1, now - 11 * MIN, now), true);
  assert.equal(a.retryNow(2, now - 600 * MIN, now), false);
  assert.equal(a.retryNow(0, now - 5 * MIN, now), false);
  assert.equal(a.retryNow(0, NaN, now), true);
  assert.equal(a.retryNow(NaN, now - 60 * MIN, now), false);
});

test("a link works for seven days", () => {
  const now = Date.parse("2026-12-29T10:00:00Z");
  assert.equal(q.linkFresh("2026-12-23T10:00:00Z", now), true);
  assert.equal(q.linkFresh("2026-12-22T09:59:00Z", now), false);
  assert.equal(q.linkFresh("", now), false);
});

test("a post whose day has passed goes out today", () => {
  assert.equal(q.approveDay("2026-12-25", "2026-12-29"), "2026-12-29");
  assert.equal(q.approveDay("2026-12-30", "2026-12-29"), "2026-12-30");
  assert.equal(q.approveDay("", "2026-12-29"), "2026-12-29");
});

test("the message goes once a day, from its hour", () => {
  assert.equal(q.digestDue("2026-12-28", "2026-12-29", 9), true);
  assert.equal(q.digestDue("2026-12-28", "2026-12-29", 8), false);
  assert.equal(q.digestDue("2026-12-29", "2026-12-29", 15), false);
  assert.equal(q.digestDue("", "2026-12-29", 7, 7), true);
});

test("only a single plain address is taken", () => {
  assert.equal(q.mailAddress(" someone@example.com "), "someone@example.com");
  for (const bad of ["", "someone", "a@b", "a@b.com, c@d.com", "a b@c.com", "<a@b.com>"]) assert.equal(q.mailAddress(bad), "", bad);
});

test("the message lists each post with its own link, and escapes what it shows", () => {
  const m = q.digestMail([
    { topic: "Range <on> one charge & more", date: "2026-12-30", platforms: ["Instagram", "LinkedIn"], link: "https://x.example/quick/abc", late: false },
    { topic: "Christmas", date: "2026-12-25", platforms: ["Facebook"], link: "https://x.example/quick/def", late: true },
  ], "Example Motors", "https://x.example/approve");
  assert.equal(m.subject, "2 posts waiting for your approval");
  assert.ok(m.text.includes("Open: https://x.example/quick/abc") && m.text.includes("Open: https://x.example/quick/def"));
  assert.ok(m.text.includes("day passed"));
  assert.ok(m.html.includes("Range &lt;on&gt; one charge &amp; more") && !m.html.includes("<on>"));
  assert.equal(q.digestMail([{ topic: "One", date: "2026-12-30", platforms: [], link: "l", late: false }], "B", "").subject, "1 post waiting for your approval");
});

test("the online address is read from the link keeper's note", () => {
  assert.equal(q.linkInNote("Nexus is online at\nhttps://old-one.trycloudflare.com\nhttps://new-two-three.trycloudflare.com\n"), "https://new-two-three.trycloudflare.com");
  assert.equal(q.linkInNote("not online"), "");
});
