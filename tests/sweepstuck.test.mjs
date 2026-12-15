import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

/* The sweep itself, run against a real database rather than read.

   workflows.ts cannot be imported here - it reaches the database, ChatGPT and the mail - so
   the statement is lifted out of the source and run as it is written. If somebody changes the
   SQL, this runs the changed SQL; if they delete it, this fails to find it.

   The case that matters is the boundary. sweepStuckRuns takes an age in minutes and the worker
   now calls it two ways: with 0 at startup, where every "running" row belongs to a process
   that is already gone, and with the default hour while the server is up, where a run may
   genuinely still be working and must be left alone. */

const require = createRequire(import.meta.url);
const Database = require(path.join(process.cwd(), "node_modules", "better-sqlite3"));

const src = fs.readFileSync(new URL("../src/lib/workflows.ts", import.meta.url), "utf8");

/* the UPDATE as written, with the template literal's newlines intact */
function statement() {
  const fn = src.match(/export function sweepStuckRuns\([\s\S]*?\n\}/);
  assert.ok(fn, "sweepStuckRuns has gone - a restart will strand runs for good");
  const sql = fn[0].match(/`([^`]*UPDATE workflow_runs[^`]*)`/);
  assert.ok(sql, "the UPDATE has gone from sweepStuckRuns");
  return sql[1];
}

const ago = (mins) => new Date(Date.now() - mins * 60000).toISOString();

function db() {
  const d = new Database(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sweep-")), "t.db"));
  d.exec("CREATE TABLE workflow_runs (id TEXT PRIMARY KEY, workflow_id TEXT, status TEXT, steps TEXT, started_at TEXT, finished_at TEXT)");
  return d;
}

/* the call the worker makes, with the real SQL */
function sweep(d, olderThanMinutes) {
  const cutoff = ago(olderThanMinutes);
  const abandoned = JSON.stringify([{ title: "Abandoned", kind: "action", status: "failed", error: "The app stopped before this run finished." }]);
  return d.prepare(statement()).run(new Date().toISOString(), abandoned, cutoff).changes;
}

function add(d, id, status, startedMinsAgo, steps = "[]") {
  d.prepare("INSERT INTO workflow_runs (id, workflow_id, status, steps, started_at, finished_at) VALUES (?, 'w', ?, ?, ?, NULL)")
    .run(id, status, steps, ago(startedMinsAgo));
}

test("the run stranded yesterday is closed", () => {
  const d = db();
  add(d, "stuck", "running", 28 * 60); /* the real one: 03:18 on the 16th, read on the 17th */
  assert.equal(sweep(d, 60), 1);
  const r = d.prepare("SELECT status, finished_at FROM workflow_runs WHERE id = 'stuck'").get();
  assert.equal(r.status, "failed");
  assert.ok(r.finished_at, "a closed run must have an end time, or it still reads as in progress");
});

test("at startup it closes a run interrupted moments ago", () => {
  /* This is the whole point of passing 0. With the default hour, a restart during a run left
     it looking alive for another hour - and if nobody opened the Automation screen in that
     hour, for ever. */
  const d = db();
  add(d, "justnow", "running", 0.05);
  assert.equal(sweep(d, 0), 1, "a restart must not wait an hour to admit what it interrupted");
  assert.equal(d.prepare("SELECT status FROM workflow_runs WHERE id = 'justnow'").get().status, "failed");
});

test("while the server is up, a run still working is left alone", () => {
  const d = db();
  add(d, "working", "running", 5);
  assert.equal(sweep(d, 60), 0, "five minutes in is not abandoned");
  assert.equal(d.prepare("SELECT status FROM workflow_runs WHERE id = 'working'").get().status, "running");
});

test("it touches nothing that already finished", () => {
  const d = db();
  add(d, "done", "done", 90);
  add(d, "failed", "failed", 90);
  add(d, "waiting", "waiting", 90); /* waiting on a person is not abandoned, however long */
  assert.equal(sweep(d, 0), 0, "only a run claiming to be running is stranded");
  for (const id of ["done", "failed", "waiting"]) {
    assert.equal(d.prepare("SELECT status FROM workflow_runs WHERE id = ?").get(id).status, id);
  }
});

test("a run that got partway keeps what it did, and says why it stopped", () => {
  const d = db();
  const partway = JSON.stringify([
    { title: "Get this morning's briefing", kind: "action", status: "done" },
    { title: "Email it", kind: "action", status: "running" },
  ]);
  add(d, "partway", "running", 90, partway);
  assert.equal(sweep(d, 60), 1);
  const steps = JSON.parse(d.prepare("SELECT steps FROM workflow_runs WHERE id = 'partway'").get().steps);
  assert.equal(steps.length, 2, "the work it did get through must survive");
  assert.equal(steps[0].status, "done");

  /* and one that never recorded a step gets told it was abandoned, rather than showing blank */
  const e = db();
  add(e, "empty", "running", 90, "[]");
  sweep(e, 60);
  const note = JSON.parse(e.prepare("SELECT steps FROM workflow_runs WHERE id = 'empty'").get().steps);
  assert.equal(note[0].title, "Abandoned");
  assert.match(note[0].error, /stopped before this run finished/);
});

test("sweeping twice changes nothing the second time", () => {
  const d = db();
  add(d, "stuck", "running", 90);
  assert.equal(sweep(d, 60), 1);
  assert.equal(sweep(d, 60), 0, "a closed run must not be closed again on every tick");
});
