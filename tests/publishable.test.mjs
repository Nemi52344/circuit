import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

/* What each platform says about itself, run for real with the settings stood in for. The LinkedIn
   line once asked the whole list about Facebook, which asked LinkedIn again, for ever. */
const code = ts.transpileModule(fs.readFileSync(new URL("../src/lib/publish.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
const publishableWith = (settings) => {
  const stubs = { "@/lib/db": { getSetting: (k) => settings[k] || "" }, "@/lib/meta": { META_API_VERSION: "v0" }, "@/lib/supabase": { supabaseSettings: () => ({ ready: false }) } };
  const out = {};
  new Function("exports", "require", code)(out, (n) => stubs[n] || {});
  return Object.fromEntries(out.publishable().map((p) => [p.platform, p]));
};

test("LinkedIn goes with its picture once Facebook is connected, and says words only until then", () => {
  assert.match(publishableWith({ meta_token: "t", meta_token_scopes: "pages_manage_posts,pages_show_list" }).LinkedIn.note, /with its picture/);
  assert.match(publishableWith({}).LinkedIn.note, /Words only/);
});
