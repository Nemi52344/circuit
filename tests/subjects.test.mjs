import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/* The subjects beyond marketing have to hold together the way the course does: every lesson
   short and complete, every check a real question with one right answer, and no id that the
   marketing course — or the way an attempt's kind is stored — would trip over. */
const load = async (name) => {
  const src = fs.readFileSync(new URL(`../src/lib/${name}.ts`, import.meta.url), "utf8");
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sub-")), `${name}.mjs`);
  fs.writeFileSync(out, js);
  return import(pathToFileURL(out).href);
};
const s = await load("subjects");
const syl = await load("syllabus");

test("the six subjects are there, six lessons each", () => {
  assert.deepEqual(s.SUBJECTS.map((x) => x.key), ["psychology", "philosophy", "communication", "business", "thinking", "leadership"]);
  for (const x of s.SUBJECTS) {
    assert.match(x.key, /^[a-z]+$/, x.key);
    assert.ok(x.label && x.short && x.what, `${x.key} text`);
    assert.ok(x.short.length <= 12, `${x.key} short label fits the map`);
    assert.equal(x.lessons.length, 6, x.key);
  }
  assert.ok(!s.SUBJECTS.some((x) => x.key === s.MARKETING_SUBJECT.key));
});

test("lesson ids can be stored as an attempt's kind and collide with nothing", () => {
  const ids = [...s.SUBJECT_LESSONS.map((l) => l.id), ...syl.ALL_LESSONS.map((l) => l.id)];
  assert.equal(new Set(ids).size, ids.length, "a lesson id is used twice");
  /* lib/learning.ts keeps the kind only if it matches this; anything else is filed as "mixed". */
  for (const l of s.SUBJECT_LESSONS) assert.match(`lesson:${l.id}`, /^(lesson|level):[a-z0-9]+$/, l.id);
  const qids = [...s.SUBJECT_LESSONS, ...syl.ALL_LESSONS].flatMap((l) => l.checks.map((_, i) => syl.questionId(l.id, i)));
  assert.equal(new Set(qids).size, qids.length);
});

test("every lesson is short and complete, every check has four options and one key", () => {
  for (const l of s.SUBJECT_LESSONS) {
    assert.ok(l.title && l.minutes >= 3 && l.minutes <= 5, `${l.id} minutes`);
    assert.ok(l.short && l.example && l.tryThis, `${l.id} text`);
    assert.ok(l.points.length >= 3 && l.points.length <= 4, `${l.id} points`);
    assert.equal(new Set(l.points.map((p) => p.h)).size, l.points.length, `${l.id} point headings`);
    for (const p of l.points) assert.ok(p.h && p.t, `${l.id} point`);
    assert.ok(l.terms.length >= 2, `${l.id} terms`);
    assert.equal(new Set(l.terms.map(([t]) => t)).size, l.terms.length, `${l.id} terms repeat`);
    assert.equal(l.checks.length, 3, `${l.id} checks`);
    for (const [q, opts, a, why] of l.checks) {
      assert.ok(q.length > 10, `${l.id} question`);
      assert.equal(opts.length, 4, q);
      assert.equal(new Set(opts).size, 4, `${q} has a repeated option`);
      assert.ok(Number.isInteger(a) && a >= 0 && a < 4, q);
      assert.ok(why.length > 10, q);
    }
  }
});

test("the right answer is not always in the same place", () => {
  for (const x of s.SUBJECTS) {
    const keys = new Set(x.lessons.flatMap((l) => l.checks.map((c) => c[2])));
    assert.ok(keys.size >= 3, `${x.key} keys sit in ${[...keys].join(",")}`);
  }
});

test("mastery is the best check score on each lesson, averaged over all of them", () => {
  const lessons = [{ id: "a", checks: 3 }, { id: "b", checks: 3 }, { id: "c", checks: [1, 2, 3] }, { id: "d", checks: 3 }];
  assert.equal(s.masteryOf(lessons, {}), 0);
  assert.equal(s.masteryOf([], {}), 0);
  assert.equal(s.masteryOf(lessons, { a: { best: 3, total: 3 } }), 25);
  assert.equal(s.masteryOf(lessons, { a: { best: 3, total: 3 }, b: { best: 2, total: 3 }, c: { best: 0, total: 3 } }), 42);
  assert.equal(s.masteryOf(lessons, Object.fromEntries(lessons.map((l) => [l.id, { best: 3, total: 3 }]))), 100);
});
