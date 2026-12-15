import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/* Bringing the agent team's work into Circuit.

   Two guesses decide where a task's work lands: which text is the deliverable, and which draft
   shelf it goes on. Both are cheap to get wrong in a way nobody notices - a status note saved
   as "the captions", or an email filed under captions - so both are pinned here. The module
   also talks to the other app over HTTP; that part is not run, only the pure parts. */

const src = fs.readFileSync(new URL("../src/lib/agentteam.ts", import.meta.url), "utf8");
const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "agentteam-")), "agentteam.mjs");
fs.writeFileSync(file, out);
const { draftType, pickDeliverable } = await import(pathToFileURL(file).href);

test("a task's title picks the draft shelf, captions by default", () => {
  assert.equal(draftType("BNC Motors January 2027: captions for all 13 posts"), "caption");
  assert.equal(draftType("Welcome email sequence for new leads"), "email");
  assert.equal(draftType("Title tag and meta description for the scooter page"), "blog");
  assert.equal(draftType("Meta ads: three angles for the launch"), "ad");
  assert.equal(draftType("WhatsApp broadcast for dealers"), "whatsapp");
  /* "ad" must be a word, not three letters inside another one. */
  assert.equal(draftType("Headlines for the roadshow"), "caption");
});

test("a document on the task is the deliverable, not the chat about it", () => {
  const got = pickDeliverable(
    [{ title: "January captions", body: "# Captions\n\n1. First post" }],
    [{ authorAgentId: "a1", body: "Done. The captions are in the document. ".repeat(40) }],
  );
  assert.equal(got.from, "document");
  assert.match(got.body, /First post/);
});

test("with no document, the longest thing an agent said is taken - never a person's comment", () => {
  const got = pickDeliverable([], [
    { authorAgentId: "a1", body: "Starting now." },
    { authorAgentId: null, body: "Please make it longer and friendlier, and add a call to action at the end of each one." },
    { authorAgentId: "a1", body: "Here are the three subject lines:\n1. One\n2. Two\n3. Three" },
    { authorAgentId: "a1", body: "x".repeat(500), deletedAt: "2026-12-09T00:00:00Z" },
  ]);
  assert.equal(got.from, "comment");
  assert.match(got.body, /three subject lines/);
});

test("several documents are kept together, each under its own heading", () => {
  const got = pickDeliverable([{ title: "Plan", body: "A" }, { title: "Captions", body: "B" }, { title: "Empty", body: "  " }], []);
  assert.equal(got.from, "document");
  assert.match(got.body, /# Plan[\s\S]*# Captions/);
  assert.doesNotMatch(got.body, /Empty/);
});

test("a task with nothing written says so instead of saving an empty draft", () => {
  assert.equal(pickDeliverable([], []).from, "nothing");
});
