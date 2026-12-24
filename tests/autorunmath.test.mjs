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
const m = await load("autorunmath");
const NOW = Date.parse("2026-12-24T12:00:00.000Z");
const post = (x) => ({ id: "p", status: "scheduled", scheduled_at: "2026-12-24T11:00:00.000Z", approved: true, ...x });

test("an approved post whose time has come is published; one still ahead is not", () => {
  const posts = [post({ id: "due" }), post({ id: "later", scheduled_at: "2026-12-24T13:00:00.000Z" })];
  assert.deepEqual(m.duePosts(posts, NOW, []), ["due"]);
});

test("nothing goes out unapproved, twice, or after it has already gone", () => {
  const posts = [post({ id: "unsigned", approved: false }), post({ id: "tried" }), post({ id: "gone", status: "posted" })];
  assert.deepEqual(m.duePosts(posts, NOW, ["tried"]), []);
});

test("a post more than a day late waits for a person", () => {
  assert.deepEqual(m.duePosts([post({ id: "old", scheduled_at: "2026-12-22T11:00:00.000Z" }), post({ id: "bad", scheduled_at: "" })], NOW, []), []);
});

test("the earliest due post goes first", () => {
  const posts = [post({ id: "b", scheduled_at: "2026-12-24T11:30:00.000Z" }), post({ id: "a", scheduled_at: "2026-12-24T09:00:00.000Z" })];
  assert.deepEqual(m.duePosts(posts, NOW, []), ["a", "b"]);
});

const slot = (x) => ({ id: "s", date: "2026-12-26", topic: "Range in the rain", status: "planned", posts: 0, auto: "never", working: false, ...x });

test("posts in the coming fortnight with a topic are started, soonest first", () => {
  const slots = [slot({ id: "late", date: "2026-12-30" }), slot({ id: "soon", date: "2026-12-25" }), slot({ id: "far", date: "2027-02-01" }), slot({ id: "past", date: "2026-12-20" }), slot({ id: "empty", topic: " " })];
  assert.deepEqual(m.toStart(slots, "2026-12-24"), ["soon", "late"]);
});

test("a post somebody switched off, already scheduled, or approved is left alone", () => {
  const slots = [slot({ id: "off", auto: "off" }), slot({ id: "on", auto: "on" }), slot({ id: "has", posts: 2 }), slot({ id: "sched", status: "scheduled" })];
  assert.deepEqual(m.toStart(slots, "2026-12-24"), []);
});

test("never more than three being made at once", () => {
  const busy = [slot({ id: "w1", auto: "on", working: true }), slot({ id: "w2", auto: "on", working: true })];
  const fresh = [slot({ id: "a", date: "2026-12-25" }), slot({ id: "b", date: "2026-12-26" }), slot({ id: "c", date: "2026-12-27" })];
  assert.deepEqual(m.toStart([...busy, ...fresh], "2026-12-24"), ["a"]);
  assert.deepEqual(m.toStart([...busy, slot({ id: "w3", auto: "on", working: true }), ...fresh], "2026-12-24"), []);
  assert.equal(m.addDays("2026-12-24", 14), "2027-01-07");
});
