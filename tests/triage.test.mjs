import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/* ChatGPT reading work typed onto the board, and giving it to somebody.

   Two boxes sat next to each other on the Work page doing very different things with the same
   words. "Paste a message" sent them to ChatGPT, which found the tasks and gave each one to a
   person. "Tasks" - the box people actually type into - did not: the line became a task titled
   exactly as typed, kind guessed by keyword, due today, belonging to nobody. "Brochures ppts
   for different industry x services" was filed as "Other", due today, unassigned.

   What matters here is not that ChatGPT is called. It is what happens to what it says: a kind
   that is not a kind, a date in the past, a person who is not on the team. Any of those
   written into a task would look considered and be wrong, which is worse than the keyword
   guess it replaced. So everything it returns is checked against something real first. */

const src = fs.readFileSync(new URL("../src/lib/triage.ts", import.meta.url), "utf8");

/* The module reaches the database and ChatGPT, so the pure parts are transpiled and run and
   the wiring is read. */
const pure = src
  .replace(/^import .*$/gm, "")
  .replace(/export async function runTriage[\s\S]*$/m, "")
  .replace(/export function pendingTriage[\s\S]*?\n\}/m, "")
  .replace(/export function countPending[\s\S]*?\n\}/m, "");
const js = ts.transpileModule(`const KIND_KEYS = ["poster","video","photo","print","event","website","ads","vendor","reply","deck","report","social_post","other"];
const isKind = (k) => KIND_KEYS.includes(k);
const kindLabel = (k) => k;
${pure}`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "triage-")), "t.mjs");
fs.writeFileSync(out, js);
const T = await import(pathToFileURL(out).href);

const TODAY = "2026-11-17";
const TEAM = [
  { id: "u1", name: "Gowtham Raj", takes_work: true, kinds: ["print", "deck"] },
  { id: "u2", name: "Divya", takes_work: true, kinds: ["social_post"] },
];

/* ---- what comes back is checked before it is written ---- */

test("a kind that is not a kind is dropped, not written", () => {
  const [r] = T.cleanTriage({ tasks: [{ id: "a", kind: "brochure-ish" }] }, ["a"], TODAY);
  assert.equal(r.kind, undefined, "an invented kind would look considered and be wrong");
});

test("a real kind is kept", () => {
  const [r] = T.cleanTriage({ tasks: [{ id: "a", kind: "deck" }] }, ["a"], TODAY);
  assert.equal(r.kind, "deck");
});

test("a due date already gone is dropped", () => {
  /* ChatGPT answers with last year's date more often than you would like, and a task that
     arrives already overdue is read as a failure by everyone who sees it. */
  const [r] = T.cleanTriage({ tasks: [{ id: "a", due: "2025-01-04" }] }, ["a"], TODAY);
  assert.equal(r.due, undefined);
});

test("a date that is not a date is dropped", () => {
  for (const due of ["next Friday", "2026-13-01x", "", "soon"]) {
    const [r] = T.cleanTriage({ tasks: [{ id: "a", due }] }, ["a"], TODAY);
    assert.equal(r.due, undefined, `"${due}" should not reach the task`);
  }
});

test("today is still allowed, because some work really is due today", () => {
  const [r] = T.cleanTriage({ tasks: [{ id: "a", due: TODAY }] }, ["a"], TODAY);
  assert.equal(r.due, TODAY);
});

test("it answers only about the tasks it was given", () => {
  const got = T.cleanTriage({ tasks: [{ id: "a", kind: "deck" }, { id: "somebody-elses", kind: "video" }] }, ["a"], TODAY);
  assert.equal(got.length, 1);
  assert.equal(got[0].id, "a");
});

test("the same id twice is taken once", () => {
  const got = T.cleanTriage({ tasks: [{ id: "a", kind: "deck" }, { id: "a", kind: "video" }] }, ["a"], TODAY);
  assert.equal(got.length, 1);
  assert.equal(got[0].kind, "deck", "the first answer stands");
});

test("rubbish in place of an answer is nothing, not a crash", () => {
  for (const raw of [null, undefined, "", 7, [], { tasks: null }, { tasks: "x" }, { nope: [] }]) {
    assert.deepEqual(T.cleanTriage(raw, ["a"], TODAY), [], `${JSON.stringify(raw)} should read as no answer`);
  }
});

test("a one-character title is not a title", () => {
  const [r] = T.cleanTriage({ tasks: [{ id: "a", title: "x" }] }, ["a"], TODAY);
  assert.equal(r.title, undefined, "the typed words are better than one letter");
});

test("a priority it made up is dropped", () => {
  const [r] = T.cleanTriage({ tasks: [{ id: "a", priority: "VERY URGENT!!" }] }, ["a"], TODAY);
  assert.equal(r.priority, undefined);
});

/* ---- a person is only a person if they are on the team ---- */

test("a name nobody has is not matched to anybody", () => {
  assert.equal(T.matchPerson("Rahul", TEAM), null, "inventing an assignee is worse than leaving it open");
});

test("a full name matches", () => {
  assert.equal(T.matchPerson("Gowtham Raj", TEAM).id, "u1");
});

test("a first name matches, because that is how people are named", () => {
  assert.equal(T.matchPerson("Gowtham", TEAM).id, "u1");
});

test("case and spacing do not matter", () => {
  assert.equal(T.matchPerson("  divya  ", TEAM).id, "u2");
});

test("one or two characters never match", () => {
  /* otherwise an empty or near-empty answer lands on whoever is first in the list */
  for (const n of ["", " ", "G", "D"]) assert.equal(T.matchPerson(n, TEAM), null, `"${n}" should match nobody`);
});

test("nobody matches when the team is empty", () => {
  assert.equal(T.matchPerson("Gowtham", []), null);
});

/* ---- the prompt tells ChatGPT the truth about the team ---- */

test("the prompt lists who does what", () => {
  const p = T.triagePrompt([{ id: "a", title: "Brochures ppts", notes: "" }], TEAM, TODAY);
  assert.match(p, /Gowtham Raj/);
  assert.match(p, /Divya/);
  assert.match(p, /id=a/, "the id must come back, so it must go out");
});

test("with no team it is told to leave the person empty", () => {
  /* The real case here: one account, an owner, who defaults to not taking work. Asking
     ChatGPT to choose somebody from an empty list invites it to invent one. */
  const p = T.triagePrompt([{ id: "a", title: "Brochures ppts", notes: "" }], [], TODAY);
  assert.match(p, /Nobody on the team is set up to take work/);
  assert.match(p, /leave "person" empty/);
});

test("the prompt refuses to let everything land on today", () => {
  const p = T.triagePrompt([{ id: "a", title: "x", notes: "" }], TEAM, TODAY);
  assert.match(p, /Never put everything on today/);
});

test("it is told not to invent a brief", () => {
  const p = T.triagePrompt([{ id: "a", title: "x", notes: "" }], TEAM, TODAY);
  assert.match(p, /do not invent a brief/i);
});

/* ---- the wiring ---- */

test("a card appears before ChatGPT is asked", () => {
  /* quickAdd must stay instant. Waiting minutes for a typed line to become a visible card
     would be a worse app than one whose cards improve a moment later. */
  const inbox = fs.readFileSync(new URL("../src/lib/inbox.ts", import.meta.url), "utf8");
  const fn = inbox.match(/export function quickAdd[\s\S]*?\n\}/)[0];
  assert.doesNotMatch(fn, /await runChatGptJson|runTriage/, "quickAdd must not wait on ChatGPT");
  assert.match(fn, /triaged = \?/, "but it must mark what it made for reading");
});

test("work somebody assigned by hand is left alone", () => {
  const inbox = fs.readFileSync(new URL("../src/lib/inbox.ts", import.meta.url), "utf8");
  const fn = inbox.match(/export function quickAdd[\s\S]*?\n\}/)[0];
  assert.match(fn, /chosen \? 1 : 0/, "a person who picked the assignee has already decided");
});

test("the worker reads the waiting tasks on every pass", () => {
  const worker = fs.readFileSync(new URL("../src/lib/worker.ts", import.meta.url), "utf8");
  assert.match(worker, /runTriage/, "nothing would ever read them");
});

test("a task is never read twice, and a failure does not spin", () => {
  assert.match(src, /UPDATE tasks SET triaged = \? WHERE id = \?/, "it must record that it looked");
  assert.match(src, /COULD_NOT/, "a task it cannot read must stop asking");
  /* a timeout leaves the task waiting: the next pass should try again rather than give up */
  const fn = src.match(/catch \(e\) \{[\s\S]*?return 0;\s*\n  \}/);
  assert.ok(fn, "the ChatGPT failure path has gone");
  assert.doesNotMatch(fn[0], /COULD_NOT/, "a timeout is not a reason to leave work mis-sorted for good");
});

test("existing work is not sent through ChatGPT on the next start", () => {
  const migrate = fs.readFileSync(new URL("../src/lib/migrate.ts", import.meta.url), "utf8");
  assert.match(migrate, /addColumn\(db, "tasks", "triaged", "INTEGER NOT NULL DEFAULT 1"\)/,
    "a default of 0 would queue every task ever made");
});

/* ---- what the first real run got wrong ---- */

test("a month named in the task fixes the month it is due", () => {
  /* The first live run put five lots of "November posts" in late December - 2026-12-20, 25,
     27, 28 and 30. The prompt had told it to judge the date by the size of the job and not to
     put everything on today, and it answered by pushing everything a month out, straight past
     the month written in the task's own title. */
  const p = T.triagePrompt([{ id: "a", title: "7 Rider stories - November posts", notes: "" }], TEAM, TODAY);
  assert.match(p, /"November posts" are due in November, never in December/);
});

test("work it cannot read keeps the words that were typed", () => {
  /* One task came back as "Clarify the task for ..." - ChatGPT turning a line it did not
     understand into a chore about understanding it, and throwing away what was written. */
  const p = T.triagePrompt([{ id: "a", title: "x", notes: "" }], TEAM, TODAY);
  assert.match(p, /keep the typed words as the title/);
  assert.match(p, /Never turn a task into "clarify"/);
});

test("work the content plan makes is read too, not just what you type", () => {
  /* Seven tasks kept reappearing under "Nobody yet" with no kind and no reason at all. They
     were not typed - workplan.ts rebuilds them from the content plan on every worker pass, and
     nothing on that path had ever set an owner or asked for one. Marking them at the one place
     every task is created is what catches all of it: the Work box, a pasted message, the
     content plan, the programme. */
  const books = fs.readFileSync(new URL("../src/lib/books.ts", import.meta.url), "utf8");
  const insert = books.match(/const waiting = [\s\S]*?INSERT INTO tasks[\s\S]*?\.run\([\s\S]*?\);/);
  assert.ok(insert, "saveTask no longer marks new work for reading");
  assert.match(insert[0], /const waiting = t\.owner \? 1 : 0/, "a task with nobody on it must wait to be read");
  assert.match(insert[0], /triaged/, "the column must actually be written");
});

test("a task the content plan owns keeps the plan's wording", () => {
  /* Two other places match those rows by their words: fillWork rebuilds the month from the
     calendar, and syncWork marks work Circuit raised as done once it stops being suggested.
     Rewriting such a title made the first make a duplicate, and could in principle walk a
     title into the second - which marks things done. ChatGPT sets the kind, the date, the
     priority and the person on those rows; the wording stays the plan's. */
  assert.match(src, /if \(a\.title && !t\.plan_key\)/, "a plan-owned task must not be renamed");
  assert.match(src, /end_date, plan_key FROM tasks/, "triage must read plan_key to know");
});

test("the plan finds its tasks by its own key, not by their title", () => {
  const plan = fs.readFileSync(new URL("../src/lib/workplan.ts", import.meta.url), "utf8");
  assert.match(plan, /if \(t\.plan_key\) existing\.set\(t\.plan_key, t\)/, "matching on the title duplicates once a title is rewritten");
  assert.match(plan, /saveTask\(\{ \.\.\.task, plan_key: key \}\)/, "new plan tasks must carry the key");
  assert.match(plan, /UPDATE tasks SET plan_key = \? WHERE id = \?/, "older rows must be claimed when matched");
});
