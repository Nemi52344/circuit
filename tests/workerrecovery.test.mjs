import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

/* Jobs stranded by a restart.

   The worker runs one job at a time and remembers which one in memory. If Circuit stops while
   ChatGPT is mid-answer - a reboot, a new build, a crash - the row stays marked "running" and
   nothing ever looks at it again, because the queue only asks for "queued". The post it
   belonged to then quietly never gets its research, and nothing reports a failure, because as
   far as the database is concerned the job is still in progress.

   Six went missing that way in one afternoon of deploys, which is how this was found.

   worker.ts cannot be imported here - it reaches the database, ChatGPT, Meta and the mail - so
   this reads the source. A guard against the line being dropped, not a test of the SQL; the
   SQL was checked by restarting Circuit with six stranded jobs and watching them come back. */

const src = fs.readFileSync(new URL("../src/lib/worker.ts", import.meta.url), "utf8");

test("the worker puts stranded jobs back on the queue when it starts", () => {
  const fn = src.match(/function requeueStranded\(\)[\s\S]*?\n\}/);
  assert.ok(fn, "requeueStranded has been removed — a restart will strand jobs for good");

  const body = fn[0];
  assert.match(body, /research_jobs[\s\S]*status\s*=\s*'queued'[\s\S]*status\s*=\s*'running'/,
    "research jobs left running must be returned to the queue");
  assert.match(body, /render_jobs[\s\S]*status\s*=\s*'queued'[\s\S]*status\s*=\s*'running'/,
    "render jobs left running must be returned to the queue too");
});

test("it runs before the worker starts taking new work", () => {
  const start = src.match(/export function startWorker\(\)[\s\S]*?\n\}/);
  assert.ok(start, "startWorker not found");
  const body = start[0];
  assert.match(body, /requeueStranded\(\)/, "startWorker no longer recovers stranded jobs");

  /* order matters: recovering after the timer is set means the first tick can collide with
     the recovery and claim a job that is about to be reset under it */
  const recoverAt = body.indexOf("requeueStranded()");
  const timerAt = body.indexOf("setInterval");
  assert.ok(recoverAt < timerAt, "stranded jobs must be recovered before the timer starts");
});

test("the guard against a second copy is still there", () => {
  /* Resetting every running job is only safe while one copy of Circuit runs at a time. The
     environment switch that keeps a test copy from doing work is part of that assumption. */
  assert.match(src, /CIRCUIT_WORKER === "0"/, "the switch that stops a second copy working has gone");
});
