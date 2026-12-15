import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

/* Two faults that had been running daily, and neither was a broken function.

   ONE. A workflow run left "running" by a restart. The recovery for this already existed and
   was correct - sweepStuckRuns() closes any run still claiming to be running after an hour.
   It was simply never called by anything that runs on its own: its only caller was
   recentRuns(), and recentRuns()'s only caller was GET /api/workflows, which fires when a
   person opens the Automation screen. Nobody opened it, so a run stranded at 03:18 on the
   16th was still marked running twenty-eight hours later, through a rebuild and two service
   restarts. A recovery that waits for somebody to look is not a recovery.

   TWO. The morning briefing reported "failed: No Zapier hook saved yet" every day from the
   13th to the 17th. Nothing was broken. The briefing was built and filed under Intel each
   morning; email had never been set up, so there was nowhere to send it. But a failed step
   failed the run, a failed run failed the worker's pass, and the health screen showed the
   background worker in red - so a genuine worker failure would have looked identical to a
   setting nobody had filled in. */

const worker = fs.readFileSync(new URL("../src/lib/worker.ts", import.meta.url), "utf8");
const workflows = fs.readFileSync(new URL("../src/lib/workflows.ts", import.meta.url), "utf8");
const health = fs.readFileSync(new URL("../src/lib/health.ts", import.meta.url), "utf8");

/* ---- one: a stranded run is closed without anybody looking ---- */

test("the worker closes stranded runs when it starts", () => {
  const fn = worker.match(/function requeueStranded\(\)[\s\S]*?\n\}/);
  assert.ok(fn, "requeueStranded has gone");
  assert.match(fn[0], /sweepStuckRuns\(/, "a restart must close the runs it interrupted");
});

test("at startup it sweeps with no age limit", () => {
  /* The default is an hour, which is right while the server is up and wrong at startup: the
     worker starts before anything can be running, so every "running" row is already dead. An
     hour's grace there just means an hour of a run that looks alive and is not. */
  const fn = worker.match(/function requeueStranded\(\)[\s\S]*?\n\}/)[0];
  assert.match(fn, /sweepStuckRuns\(0\)/, "a restart should not wait an hour to admit what it interrupted");
});

test("it also sweeps while the server stays up", () => {
  /* A run can hang without the process dying - a ChatGPT call that never returns. That one
     needs the hour, and needs somebody other than a page view to notice it. */
  const pass = worker.match(/async function brandPass[\s\S]*?\n\}/);
  assert.ok(pass, "brandPass has gone");
  assert.match(pass[0], /sweepStuckRuns\(\)/, "nothing closes a run that hangs while we are up");
});

test("the sweep is still reachable from the screen too", () => {
  assert.match(workflows, /sweepStuckRuns\(\);\s*\n\s*closeSupersededRuns\(\);/,
    "recentRuns should go on tidying up when somebody does look");
});

/* ---- two: not set up is not the same as failed ---- */

test("an action can say it was never set up", () => {
  assert.match(workflows, /runAction\(key: ActionKey\): Promise<\{[^}]*unset\?: boolean/,
    "there must be a third answer besides worked and failed");
});

test("the briefing says so instead of failing", () => {
  const step = workflows.match(/case "email_intel": \{[\s\S]*?\n      \}/);
  assert.ok(step, "the email step has gone");
  assert.match(step[0], /unset: true/, "no email set up is a setting to fill in, not a failure");
  assert.match(step[0], /hookUrl\(\) \|\| !mailTo\(\)/, "both halves must be checked - a hook with no address sends nowhere");
});

test("a step that was never set up is skipped, and does not fail the run", () => {
  const loop = workflows.match(/const r = await runAction\(step\.action\);[\s\S]*?if \(!r\.ok[^\n]*\n/);
  assert.ok(loop, "the action step loop has gone");
  assert.match(loop[0], /r\.unset \? "skipped"/, "it should be skipped, not failed");
  assert.match(loop[0], /if \(!r\.ok && !r\.unset\) status = "failed"/,
    "one unfilled setting should not mark the whole routine failed");
});

test("the worker only counts a run as bad when it really failed", () => {
  /* This is the line that turns the health light red, and it reads the run's status - so the
     run being honest is what keeps the worker honest. */
  assert.match(worker, /ok: run\.status !== "failed"/);
});

test("email not being set up is shown where the other unset things are", () => {
  assert.match(health, /function emailCheck\(\): Check/, "the fact has to live somewhere a person reads");
  assert.match(health, /emailCheck\(\), \.\.\.setupCheck\(\)/, "emailCheck is not in the report");
  const fn = health.match(/function emailCheck\(\): Check \{[\s\S]*?\n\}/)[0];
  assert.match(fn, /state: "warn"/, "not set up is a warning, never a failure");
  assert.doesNotMatch(fn, /state: "bad"/, "nothing here is broken, so nothing here is red");
  assert.match(fn, /graphSettings\(\)\.ready/, "it must test email the same way the routine does");
});
