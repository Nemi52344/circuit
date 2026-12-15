/* Colours written into the stylesheet by hand, which therefore cannot follow the brand.

   The brand colour reaches the page as seven custom properties. Any rule that names a colour
   directly instead keeps that colour whatever the brand is set to - which is what "the UI
   breaks when the colours change" looks like from the inside. This counts them and shows where.

   Declarations inside :root blocks are the palette itself and are excluded: those are meant to
   be literal. Read-only. */

import fs from "node:fs";

const css = fs.readFileSync("src/app/globals.css", "utf8");
const lines = css.split("\n");

/* mask out the :root blocks - they define the tokens rather than use them */
const masked = new Set();
{
  const re = /:root[^{]*\{/g;
  let m;
  while ((m = re.exec(css))) {
    let depth = 0, i = m.index + m[0].length - 1;
    for (; i < css.length; i++) {
      if (css[i] === "{") depth++;
      else if (css[i] === "}") { depth--; if (!depth) break; }
    }
    const from = css.slice(0, m.index).split("\n").length;
    const to = css.slice(0, i).split("\n").length;
    for (let L = from; L <= to; L++) masked.add(L);
  }
}

const COLOUR = /#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)|\bhsla?\([^)]*\)/g;
const hits = [];
lines.forEach((line, idx) => {
  const n = idx + 1;
  if (masked.has(n)) return;
  if (/^\s*\/\*|^\s*\*/.test(line)) return;
  const found = line.match(COLOUR);
  if (!found) return;
  /* a colour inside a var() fallback still follows the brand when the token exists */
  const bare = found.filter((c) => !new RegExp(`var\\([^)]*${c.replace(/[()]/g, "\\$&")}`).test(line));
  if (bare.length) hits.push({ n, line: line.trim(), colours: bare });
});

console.log(`${hits.length} rules outside :root name a colour directly\n`);

/* group by what the colour is doing, which is what decides whether it matters */
const groups = { "text colour": [], "background": [], "border": [], "shadow / glow": [], "gradient": [], other: [] };
for (const h of hits) {
  const l = h.line;
  let k = "other";
  if (/gradient/.test(l)) k = "gradient";
  else if (/box-shadow|text-shadow|filter|drop-shadow/.test(l)) k = "shadow / glow";
  else if (/border|outline/.test(l)) k = "border";
  else if (/background/.test(l)) k = "background";
  else if (/(^|[^-])color\s*:/.test(l)) k = "text colour";
  groups[k].push(h);
}
for (const [k, v] of Object.entries(groups)) {
  if (!v.length) continue;
  console.log(`${String(v.length).padStart(4)}  ${k}`);
}

console.log("\nthe ones that decide whether words can be read:");
for (const h of groups["text colour"].slice(0, 18)) {
  console.log(`  globals.css:${String(h.n).padEnd(5)} ${h.line.slice(0, 96)}`);
}
if (groups["text colour"].length > 18) console.log(`  ... and ${groups["text colour"].length - 18} more`);
