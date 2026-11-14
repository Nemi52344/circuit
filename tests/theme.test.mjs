import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/* The colour engine behind brand theming.

   The app was one brand's green written into the stylesheet by hand. Making it brand-agnostic
   is only worth anything if it holds for brands that are nothing like that green - a pale
   yellow, a near-black navy, a mid grey - so the real test here is the sweep at the bottom:
   every brand colour in that list must come out with button text that reads on the button and
   link text that reads on the page, in both light and dark.

   That is the failure this guards against. Deriving tints is easy; deriving them so the result
   is still legible is the part that quietly breaks, and it breaks per brand, which is exactly
   the sort of thing nobody notices until a customer opens it. */

const src = fs.readFileSync(new URL("../src/lib/theme.ts", import.meta.url), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "theme-")), "theme.mjs");
fs.writeFileSync(out, js);
const T = await import(pathToFileURL(out).href);

test("hex parsing takes the forms people actually type", () => {
  assert.deepEqual(T.parseHex("#0A4938"), { r: 10, g: 73, b: 56 });
  assert.deepEqual(T.parseHex("0A4938"), { r: 10, g: 73, b: 56 });
  assert.deepEqual(T.parseHex("#fff"), { r: 255, g: 255, b: 255 });
  assert.equal(T.parseHex("emerald"), null, "a colour name is not a hex and must not pretend to be");
  assert.equal(T.parseHex("#12345"), null);
  assert.equal(T.parseHex(""), null);
});

test("luminance and contrast match the published anchors", () => {
  assert.ok(Math.abs(T.luminance("#ffffff") - 1) < 1e-6);
  assert.ok(Math.abs(T.luminance("#000000")) < 1e-6);
  /* black on white is 21:1, the maximum the formula can produce */
  assert.ok(Math.abs(T.contrast("#000000", "#ffffff") - 21) < 0.01);
  assert.ok(Math.abs(T.contrast("#ffffff", "#ffffff") - 1) < 0.01);
});

test("mixing moves the right way and stops at the ends", () => {
  assert.equal(T.mix("#000000", "#ffffff", 0), "#000000");
  assert.equal(T.mix("#000000", "#ffffff", 1), "#ffffff");
  assert.equal(T.mix("#000000", "#ffffff", 0.5), "#808080");
  assert.equal(T.mix("#000000", "#ffffff", 5), "#ffffff", "an out-of-range amount is clamped, not extrapolated");
});

test("the foreground is chosen by measurement, not by assumption", () => {
  /* the whole point: a pale brand gets dark text, a deep brand gets light text */
  assert.equal(T.readableOn("#FFE600"), "#0B0F0D", "white on pale yellow is the classic unreadable button");
  assert.equal(T.readableOn("#0A2540"), "#FFFFFF");
  for (const c of ["#FFE600", "#0A2540", "#D92D20", "#10A37E", "#808080"]) {
    assert.ok(T.contrast(c, T.readableOn(c)) >= 4.5, `${c} got a foreground it cannot carry`);
  }
});

test("colours in the awkward mid band still get a readable foreground", () => {
  /* The soft near-black used for button text is not pure black, and that leaves a gap: a
     background clears 4.5:1 against #0B0F0D only above luminance 0.195, while white stops
     clearing at 0.183. Anything between fails both unless the true extremes are tried. BNC's
     own emerald, lifted for dark mode, lands in there - this is the case that caught it. */
  for (let l = 0.18; l <= 0.2; l += 0.002) {
    const grey = T.mix("#000000", "#ffffff", Math.cbrt(l) * 0.86);
    const fg = T.readableOn(grey);
    assert.ok(T.contrast(grey, fg) >= 4.5, `${grey} got ${fg} at only ${T.contrast(grey, fg).toFixed(2)}:1`);
  }
});

test("accent text is pushed until it genuinely clears the threshold", () => {
  const ground = T.GROUND.light;
  /* a pale yellow link on a near-white page is the hard case */
  const fixed = T.readableText("#FFE600", ground);
  assert.ok(T.contrast(fixed, ground) >= 4.5, `only reached ${T.contrast(fixed, ground).toFixed(2)}:1`);
  /* something already legible is left alone rather than needlessly darkened */
  assert.equal(T.readableText("#0A4938", ground), "#0A4938");
});

test("a colour that cannot reach the target returns its best, not a lie", () => {
  /* white text on a white ground can never clear 4.5; it must still improve and must not
     return the original unchanged, which would look like success */
  const ground = "#FFFFFF";
  const got = T.readableText("#FFFFFF", ground, 4.5);
  assert.notEqual(got, "#FFFFFF", "it should have moved towards something readable");
  assert.ok(T.contrast(got, ground) > T.contrast("#FFFFFF", ground));
});

test("every token is produced for both modes", () => {
  for (const mode of ["light", "dark"]) {
    const t = T.brandTokens("#0A4938", mode);
    for (const k of ["--accent", "--accent-hover", "--accent-text", "--accent-soft", "--accent-line", "--accent-on", "--focus"]) {
      assert.ok(t[k], `${mode} is missing ${k}`);
    }
  }
});

test("a brand colour that is not a colour falls back instead of emitting rubbish", () => {
  const t = T.brandTokens("Emerald, graphite, bone", "light");
  assert.match(t["--accent"], /^#[0-9a-f]{6}$/i, "free text must not reach the stylesheet");
});

test("the emitted CSS covers both grounds and outranks the stylesheet", () => {
  const css = T.brandCss("#0A4938");
  /* doubled selector on purpose: it has to beat globals.css whichever order they land in */
  assert.match(css, /^:root:root\{/);
  assert.match(css, /:root:root\[data-theme="dark"\]\{/);
  assert.ok(!css.includes("\n"), "it goes in a style tag; keep it one line");
  assert.ok(!css.includes("!important"), "specificity should carry this, not !important");
});

test("the two Brand types stay in step", () => {
  /* There are two: lib/brand.ts for the server and lib/types.ts for the client. Adding
     `accent` to one and not the other compiles fine on the server and fails only where the
     form touches it, which is a long way from the edit. They have to match. */
  const fields = (rel) => {
    const src = fs.readFileSync(new URL(rel, import.meta.url), "utf8");
    const m = src.match(/export type Brand = \{([^}]*)\}/);
    assert.ok(m, `no Brand type found in ${rel}`);
    return m[1].split(";").map((s) => s.trim().split(":")[0].trim()).filter(Boolean).sort();
  };
  assert.deepEqual(fields("../src/lib/brand.ts"), fields("../src/lib/types.ts"),
    "lib/brand.ts and lib/types.ts describe the same brand and must list the same fields");
});

test("the default brand colour is a colour the engine can use", () => {
  const src = fs.readFileSync(new URL("../src/lib/brand.ts", import.meta.url), "utf8");
  const m = src.match(/accent:\s*"([^"]+)"/);
  assert.ok(m, "DEFAULT_BRAND has no accent");
  assert.ok(T.parseHex(m[1]), `the default accent ${m[1]} is not a hex the theme can parse`);
});

/* ---- the sweep ------------------------------------------------------------------------ */

const BRANDS = [
  ["emerald (BNC today)", "#0A4938"],
  ["pale yellow", "#FFE600"],
  ["near-black navy", "#05101F"],
  ["hot pink", "#FF2D8E"],
  ["mid grey", "#808080"],
  ["bright cyan", "#00E5FF"],
  ["deep red", "#8B0000"],
  ["orange", "#FF6A00"],
];

for (const [label, hex] of BRANDS) {
  test(`${label} reads properly in both light and dark`, () => {
    for (const mode of ["light", "dark"]) {
      const t = T.brandTokens(hex, mode);
      const ground = T.GROUND[mode];

      const onButton = T.contrast(t["--accent"], t["--accent-on"]);
      assert.ok(onButton >= 4.5, `${mode}: button text on the accent is only ${onButton.toFixed(2)}:1`);

      const linkOnPage = T.contrast(t["--accent-text"], ground);
      assert.ok(linkOnPage >= 4.5, `${mode}: accent text on the page is only ${linkOnPage.toFixed(2)}:1`);

      /* the soft fill is a background for quiet panels; it must stay distinct from the page
         ground, or those panels vanish */
      assert.ok(t["--accent-soft"] !== ground, `${mode}: the soft fill is the same as the ground`);
    }
  });
}
