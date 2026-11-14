import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/* The stylesheet's colour tokens.

   Two failures this guards against, both of which were live in the file:

   `var(--bad, #ff7a6b)` where --bad is defined nowhere. It reads as a themed colour and is
   not - the fallback renders every time, in both themes, so changing the theme changes
   nothing and nobody notices because the page still looks fine.

   `var(--text)` with no fallback at all, where --text does not exist. The declaration is
   simply dropped and the element inherits, which is invisible until it is on a ground that
   makes it unreadable.

   A handful of tokens really are set from JavaScript at runtime. Those are listed, so the
   check stays strict about everything else. */

const css = fs.readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");

/* set inline from components, not in the stylesheet - verified by grep before listing them */
const SET_FROM_JS = new Set(["--h", "--safe-side", "--safe-top", "--safe-bottom", "--c", "--gt-col"]);

const defined = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]));
const used = [...css.matchAll(/var\(\s*(--[a-z0-9-]+)\s*(,[^)]*)?\)/gi)].map((m) => ({ name: m[1], fallback: m[2] }));

test("every token the stylesheet uses is defined somewhere", () => {
  const missing = [...new Set(used.map((u) => u.name))]
    .filter((n) => !defined.has(n) && !SET_FROM_JS.has(n));
  assert.deepEqual(missing, [], `used but never defined: ${missing.join(", ")}`);
});

test("no token is used with a colour fallback standing in for a real definition", () => {
  /* a fallback is fine for a value genuinely set at runtime; it is not fine as a way of
     shipping a colour that was supposed to become a token */
  const faking = used.filter((u) => u.fallback && /#[0-9a-f]{3,8}/i.test(u.fallback) && !SET_FROM_JS.has(u.name));
  assert.deepEqual(faking.map((f) => `${f.name}${f.fallback}`), [],
    "these render their fallback, not the theme");
});

test("the theme is defined in one place per ground", () => {
  /* :root was opened four times and the dark root four times, each redefining tokens the
     earlier blocks had already set - --line, --bg, --surface, --ink, --shadow among them. The
     last one silently won, so editing the block at the top of the file did nothing for those,
     which is most of why changing a colour here used to behave unpredictably.

     One block per ground. If a second appears, the token it redefines becomes unfindable. */
  /* plain :root at the start of a line, not :root[...] and not :root:root */
  const plain = (css.match(/(^|\n)\s*:root\s*\{/g) || []).length;
  const dark = (css.match(/(^|\n)\s*:root\[data-theme="dark"\]\s*\{/g) || []).length;
  assert.equal(plain, 1, `:root is defined ${plain} times; a later one silently overrides the first`);
  assert.equal(dark, 1, `the dark theme is defined ${dark} times`);
});

test("the status colours exist in both light and dark", () => {
  const block = (re) => (css.match(re) || [""])[0];
  const light = block(/:root\s*\{[\s\S]*?\}/);
  const dark = block(/:root\[data-theme="dark"\]\s*\{[\s\S]*?\}/);
  for (const t of ["--bad", "--bad-text", "--bad-soft", "--bad-line", "--warn", "--warn-soft", "--good"]) {
    assert.ok(light.includes(`${t}:`), `${t} missing from the light theme`);
    assert.ok(dark.includes(`${t}:`), `${t} missing from the dark theme — rules using it would need a hand-written override`);
  }
});

/* ---- the status colours have to be readable too -------------------------------------- */

const src = fs.readFileSync(new URL("../src/lib/theme.ts", import.meta.url), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "csstok-")), "theme.mjs");
fs.writeFileSync(out, js);
const T = await import(pathToFileURL(out).href);

const valueOf = (token, dark = false) => {
  const block = (css.match(dark ? /:root\[data-theme="dark"\]\s*\{[\s\S]*?\}/ : /:root\s*\{[\s\S]*?\}/) || [""])[0];
  const m = block.match(new RegExp(`${token}:\\s*([^;]+);`));
  return m ? m[1].trim() : null;
};

test("status text reads on the ground it sits on", () => {
  for (const [mode, dark] of [["light", false], ["dark", true]]) {
    const ground = T.GROUND[mode];
    for (const token of ["--bad-text", "--warn-text", "--good"]) {
      const v = valueOf(token, dark);
      if (!v || !T.parseHex(v)) continue; // rgba values are measured where they are composited
      const ratio = T.contrast(v, ground);
      assert.ok(ratio >= 4.5, `${mode} ${token} (${v}) is only ${ratio.toFixed(2)}:1 on ${ground}`);
    }
  }
});
