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
const m = await load("signupmath");
const read = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

test("a request needs a name, a real email and a proper password", () => {
  const good = { name: "Asha Rao", email: "asha@example.com", password: "long-enough-pw" };
  assert.equal(m.requestProblem(good), null);
  assert.match(m.requestProblem({ ...good, name: "" }), /name/);
  assert.match(m.requestProblem({ ...good, email: "asha@" }), /email/);
  assert.match(m.requestProblem({ ...good, email: "a b@example.com" }), /email/);
  assert.match(m.requestProblem({ ...good, password: "short" }), /10 characters/);
  assert.match(m.requestProblem({ ...good, password: "12345678901" }), /Digits/);
});

test("one address may ask five times in fifteen minutes, then waits", () => {
  const log = new Map();
  for (let i = 0; i < 5; i++) assert.equal(m.mayAsk(log, "1.2.3.4", 1000 + i), true);
  assert.equal(m.mayAsk(log, "1.2.3.4", 2000), false);
  assert.equal(m.mayAsk(log, "5.6.7.8", 2000), true);
  assert.equal(m.mayAsk(log, "1.2.3.4", 1000 + m.ASK_WINDOW_MS + 10), true);
});

test("asking for an account never opens the door by itself", () => {
  const auth = read("lib/auth.ts");
  /* the request is stored switched off, as the weakest role, and marked as waiting */
  assert.match(auth, /VALUES \(\?, \?, \?, 'viewer', \?, \?, 0, 1, \?\)/);
  /* approving and refusing only ever touch a request that is still waiting */
  assert.match(auth, /WHERE id = \? AND pending = 1/);
  const route = read("app/api/auth/route.ts");
  const ask = route.slice(route.indexOf('b.action === "request"'), route.indexOf('b.action === "recover"'));
  assert.ok(ask.length > 50);
  assert.doesNotMatch(ask, /Set-Cookie|signIn\(/);
  /* only the Admin approves */
  const users = read("app/api/users/route.ts");
  assert.match(users, /export const PATCH = handleAdmin/);
});
