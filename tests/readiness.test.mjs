import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/* Getting a post ready by itself, filling empty days, and what holds an approval back. */

const src = fs.readFileSync(new URL("../src/lib/readiness.ts", import.meta.url), "utf8");
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ready-")), "readiness.mjs");
fs.writeFileSync(out, ts.transpileModule(src, { compilerOptions: { module: "ESNext", target: "ES2022" } }).outputText);
const m = await import(pathToFileURL(out).href);

const facts = (x = {}) => ({
  topic: "Winter charging", format: "image", platforms: ["Instagram", "Facebook"], analysed: true, angles: 3, has_angle: true,
  research: "done", copy: "", drafted: [], saved: [], drafts: 0, renders_open: 0, render: "", posts: 0, ...x,
});

test("a new topic is researched, then given an angle, then written and drawn at once", () => {
  assert.deepEqual(m.nextAuto(facts({ analysed: false, angles: 0, has_angle: false, research: "" })).actions, ["research"]);
  assert.deepEqual(m.nextAuto(facts({ analysed: false, angles: 0, has_angle: false, research: "running" })).actions, []);
  assert.deepEqual(m.nextAuto(facts({ has_angle: false })).actions, ["angle"]);
  assert.deepEqual(m.nextAuto(facts()).actions, ["copy", "pictures"]);
});

test("nothing is asked for twice while it is being made", () => {
  const p = m.nextAuto(facts({ copy: "running", renders_open: 2, render: "running" }));
  assert.equal(p.state, "working");
  assert.deepEqual(p.actions, []);
});

test("it stops at ready, and never approves or schedules", () => {
  const p = m.nextAuto(facts({ copy: "done", drafted: ["Instagram", "Facebook"], saved: ["Instagram", "Facebook"], drafts: 2, render: "done" }));
  assert.deepEqual([p.state, p.actions], ["ready", []]);
  assert.equal(m.nextAuto(facts({ posts: 2 })).state, "done");
});

test("a failure is reported and not retried for ever, and the other half still finishes", () => {
  const p = m.nextAuto(facts({ copy: "failed", drafts: 2, render: "done" }));
  assert.deepEqual([p.state, p.actions], ["stuck", []]);
  assert.deepEqual(m.nextAuto(facts({ copy: "failed" })).actions, ["pictures"]);
  assert.equal(m.nextAuto(facts({ copy: "done", drafted: ["Instagram"], saved: ["Instagram"], drafts: 1 })).state, "stuck", "a platform nobody wrote for");
});

test("words need no picture; a video needs real footage", () => {
  const saved = { copy: "done", saved: ["Instagram", "Facebook"] };
  assert.equal(m.nextAuto(facts({ ...saved, format: "text" })).state, "ready");
  const v = m.nextAuto(facts({ ...saved, format: "video" }));
  assert.equal(v.state, "stuck");
  assert.match(v.why, /footage/);
});

test("the caption chosen is one with every fact settled that fits the platform", () => {
  const open = { caption: "Costs [check spec sheet] after that." };
  const good = { caption: "Charge at home.", hashtags: "#BNC" };
  assert.equal(m.pickCaption("Instagram", [open, good]), good);
  assert.equal(m.pickCaption("Instagram", [open]), open, "shown, then held back at approval");
  const long = { caption: "x".repeat(275), hashtags: "#BNCMotors" };
  assert.equal(m.pickCaption("X", [long]).hashtags, "", "hashtags go before the words do");
  assert.equal(m.pickCaption("X", []), null);
});

test("an approval is held back by an unsettled fact, an unticked check, a long caption or a past day", () => {
  const ok = { format: "image", has_picture: true, checks_left: [], captions: [{ platform: "Instagram", caption: "Charge at home." }], date: "2026-12-16", today: "2026-12-15" };
  assert.deepEqual(m.approveProblems(ok), []);
  assert.match(m.approveProblems({ ...ok, captions: [{ platform: "Facebook", caption: "Price is [check spec sheet]" }] })[0], /\[check/);
  assert.match(m.approveProblems({ ...ok, checks_left: ["The logo is right"] })[0], /logo/);
  assert.match(m.approveProblems({ ...ok, captions: [{ platform: "X", caption: "x".repeat(281) }] })[0], /too long/);
  assert.match(m.approveProblems({ ...ok, date: "2026-12-14" })[0], /passed/);
  assert.match(m.approveProblems({ ...ok, has_picture: false })[0], /picture/);
  assert.deepEqual(m.approveProblems({ ...ok, format: "text", has_picture: false }), []);
});

test("empty days get topics that do not repeat each other or the calendar", () => {
  const days = [
    { slot_id: "b", date: "2026-12-23", ideas: [{ topic: "Winter charging tips at home" }, { topic: "Buying before year end" }] },
    { slot_id: "a", date: "2026-12-20", ideas: [{ topic: "Winter charging tips" }] },
    { slot_id: "c", date: "2026-12-25", ideas: [] },
  ];
  assert.deepEqual(m.suggestTopics(days, []), { a: 0, b: 1, c: -1 });
  assert.equal(m.sameStory("Merry Christmas from our riders", "Where every Challenger starts"), false);
});

test("the photo follows the machine named in the post", () => {
  const list = [{ id: "c", name: "Challenger 110", path: "front.jpg" }, { id: "e1", name: "Etrol 40", path: "swap-station.png" }, { id: "e2", name: "Etrol 40", color: "Black", path: "black-front.png" }];
  assert.equal(m.matchProduct("What Etrol already meets", list).id, "e2");
  assert.equal(m.matchProduct("Winter mornings", list), null);
  assert.equal(m.matchProduct("A smaller petrol bill every month", list), null);
  assert.equal(m.matchProduct("Petrol against the Challenger", list).id, "c");
  assert.equal(m.matchProduct("Etrol: swap in two minutes", list).name, "Etrol 40");
});

test("a post that names no machine shows the one the company mainly sells, not the newest photo", () => {
  const list = [
    { id: "c1", name: "Challenger 110", color: "", tags: "folder riding" },
    { id: "c2", name: "Challenger 110", color: "Black", tags: "folder black side" },
    { id: "c3", name: "Challenger 110", color: "Red", tags: "folder red side" },
    { id: "e1", name: "Etrol 40", color: "Black", tags: "folder black front" },
  ];
  const pick = m.defaultProduct(list, "Christmas gift for the family");
  assert.ok(["c2", "c3"].includes(pick.id), pick.id);
  assert.equal(m.defaultProduct(list, "Christmas gift for the family").id, pick.id);
  const seen = new Set(["a", "b", "c", "d", "e", "f", "g", "h"].map((s) => m.defaultProduct(list, s).id));
  assert.deepEqual([...seen].sort(), ["c2", "c3"]);
  assert.equal(m.defaultProduct([], "x"), null);
  assert.equal(m.defaultProduct([{ id: "only", name: "" }], "x").id, "only");
});

test("only pictures Instagram would refuse are reframed", () => {
  assert.deepEqual(m.instagramBox(1024, 1536), { w: 1080, h: 1350 });
  assert.equal(m.instagramBox(1080, 1350), null);
  assert.equal(m.instagramBox(1080, 1080), null);
  assert.deepEqual(m.instagramBox(2400, 1000), { w: 1080, h: 566 });
});

test("the publishing code never posts twice for one press, and cleans up what it set down", () => {
  const pub = fs.readFileSync(new URL("../src/lib/publish.ts", import.meta.url), "utf8");
  assert.match(pub, /going\.has\(postId\)/);
  assert.match(pub, /finally \{\s*for \(const p of placed\) await p\.drop\(\)/);
});
