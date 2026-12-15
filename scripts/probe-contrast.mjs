/* Measures the theme the app actually serves, rather than looking at it.

   brandTokens() emits only the accent family. Everything else - the page, the cards, the body
   text - is fixed in globals.css. So the pairs that matter when somebody changes the brand
   colour are the accent tokens against those fixed backgrounds, and that is what this checks,
   in both modes, against WCAG: 4.5:1 for text, 3:1 for a border or a large label.

   Read-only. Run with: node scripts/probe-contrast.mjs [#hex ...] */

import fs from "node:fs";
import ts from "typescript";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";

const src = fs.readFileSync("src/lib/theme.ts", "utf8");
const js = ts.transpileModule(src, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "theme-")), "theme.mjs");
fs.writeFileSync(out, js);
const T = await import(pathToFileURL(out).href);

/* the fixed half of the palette, read out of the stylesheet itself */
const css = fs.readFileSync("src/app/globals.css", "utf8");
function block(re) {
  const m = css.match(re);
  if (!m) return {};
  const o = {};
  for (const d of m[1].matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) o[d[1]] = d[2].trim();
  return o;
}
const light = block(/:root\s*\{([\s\S]*?)\}/);
const dark = block(/:root\[data-theme="dark"\]\s*\{([\s\S]*?)\}/);
const GROUND = { light, dark };

/* only pairs where both sides are a plain hex - a gradient or an rgba() is not a flat
   background and measuring it would be a number pretending to be a fact */
const hex = (v) => (typeof v === "string" && /^#[0-9a-f]{3,8}$/i.test(v.trim()) ? v.trim() : null);

const PAIRS = [
  ["--accent-text", "--bg", 4.5, "accent text on the page"],
  ["--accent-text", "--surface", 4.5, "accent text on a card"],
  ["--accent-text", "--accent-soft", 4.5, "accent text on its own tint"],
  ["--accent-on", "--accent", 4.5, "button label on the brand colour"],
  ["--accent", "--bg", 3, "the brand colour as a large label on the page"],
  ["--accent", "--surface", 3, "the brand colour as a large label on a card"],
  ["--accent-line", "--surface", 3, "an accent border on a card"],
  ["--accent-line", "--bg", 3, "an accent border on the page"],
];

function check(accent, mode, report) {
  const tok = { ...GROUND[mode], ...T.brandTokens(accent, mode) };
  const rows = [];
  for (const [fg, bg, target, what] of PAIRS) {
    const a = hex(tok[fg]), b = hex(tok[bg]);
    if (!a || !b) continue;
    const r = T.contrast(a, b);
    rows.push({ r, target, what, a, b, ok: r >= target });
    if (report) console.log(`  ${r >= target ? "ok  " : "FAIL"} ${r.toFixed(2).padStart(5)}:1 (needs ${target})  ${what}  ${a} on ${b}`);
  }
  return rows;
}

const args = process.argv.slice(2).filter((s) => s.startsWith("#"));

/* what the app is set to right now */
let accent = "#0A4938";
try {
  const Database = (await import("better-sqlite3")).default;
  const db = new Database("data/circuit.db", { readonly: true });
  for (const r of db.prepare("SELECT key, value FROM settings").all()) {
    if (!/brand/i.test(r.key)) continue;
    const m = String(r.value).match(/#[0-9a-fA-F]{6}/);
    if (m) { accent = m[0]; break; }
  }
  db.close();
} catch { /* default */ }

console.log(`the colour the app is set to: ${accent}`);
for (const mode of ["light", "dark"]) {
  console.log(`\n--- ${mode} ---`);
  check(accent, mode, true);
}

const trials = args.length ? args : ["#0A4938", "#D32F2F", "#1976D2", "#FBC02D", "#388E3C", "#7B1FA2", "#F57C00", "#00ACC1", "#000000", "#FFFFFF"];
console.log(`\n--- every pair, at ${trials.length} brand colours somebody might pick ---`);
let anyBad = 0;
for (const c of trials) {
  const bad = [];
  for (const mode of ["light", "dark"]) for (const r of check(c, mode, false)) if (!r.ok) bad.push({ ...r, mode });
  if (bad.length) {
    anyBad++;
    bad.sort((x, y) => x.r / x.target - y.r / y.target);
    const w = bad[0];
    console.log(`  FAIL ${c}  ${bad.length} unreadable pair${bad.length === 1 ? "" : "s"} · worst ${w.r.toFixed(2)}:1 of ${w.target} (${w.mode}, ${w.what})`);
  } else {
    console.log(`  ok   ${c}`);
  }
}
console.log(`\n${anyBad} of ${trials.length} brand colours produce something that cannot be read.`);
