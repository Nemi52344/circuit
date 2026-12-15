/* Read-only look at what the app's own tables say is wrong right now.
   Nothing is written. Run with: node scripts/probe-state.cjs */
const Database = require("better-sqlite3");
const path = require("node:path");

const db = new Database(path.join(process.cwd(), "data", "circuit.db"), { readonly: true });

function q(sql, ...args) {
  try { return db.prepare(sql).all(...args); } catch (e) { return [{ ERROR: e.message }]; }
}

const tables = q("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").map((r) => r.name);

console.log("=== failed / stuck work ===");
for (const t of tables) {
  if (!/job|queue|run/i.test(t)) continue;
  const cols = q(`PRAGMA table_info(${t})`).map((c) => c.name);
  if (!cols.includes("status")) continue;
  const rows = q(`SELECT status, COUNT(*) AS n FROM ${t} GROUP BY status`);
  const line = rows.map((r) => `${r.status}=${r.n}`).join(" ");
  if (line) console.log(`  ${t.padEnd(22)} ${line}`);
}

console.log("\n=== the failures themselves ===");
for (const t of tables) {
  const cols = q(`PRAGMA table_info(${t})`).map((c) => c.name);
  if (!cols.includes("status")) continue;
  const errCol = cols.find((c) => /error|message|detail|note/i.test(c));
  const timeCol = cols.find((c) => /updated_at|created_at|at$/i.test(c));
  const rows = q(
    `SELECT ${errCol || "status"} AS why ${timeCol ? `, ${timeCol} AS whenn` : ""} FROM ${t} WHERE status IN ('failed','error','bad') ORDER BY rowid DESC LIMIT 5`,
  );
  for (const r of rows) {
    if (r.ERROR) continue;
    console.log(`  [${t}] ${r.whenn || ""} ${String(r.why || "").replace(/\s+/g, " ").slice(0, 180)}`);
  }
}

console.log("\n=== rows that point at nothing (broken links between tables) ===");
const links = [
  ["creations", "file_id", "files", "id"],
  ["creations", "inspiration_id", "inspirations", "id"],
  ["creations", "product_id", "products", "id"],
  ["inspirations", "file_id", "files", "id"],
  ["slot_samples", "inspiration_id", "inspirations", "id"],
  ["slot_samples", "slot_id", "slots", "id"],
  ["posts", "slot_id", "slots", "id"],
  ["products", "file_id", "files", "id"],
];
for (const [t, col, ref, refCol] of links) {
  if (!tables.includes(t) || !tables.includes(ref)) continue;
  const cols = q(`PRAGMA table_info(${t})`).map((c) => c.name);
  if (!cols.includes(col)) continue;
  const n = q(
    `SELECT COUNT(*) AS n FROM ${t} WHERE ${col} IS NOT NULL AND ${col} <> '' AND ${col} NOT IN (SELECT ${refCol} FROM ${ref})`,
  )[0];
  if (n && n.n > 0) console.log(`  ${t}.${col} -> ${ref}: ${n.n} dangling`);
}

console.log("\n=== files recorded but missing from disk ===");
const fs = require("node:fs");
if (tables.includes("files")) {
  const cols = q("PRAGMA table_info(files)").map((c) => c.name);
  const pathCol = cols.find((c) => /path|name|stored/i.test(c));
  if (pathCol) {
    const rows = q(`SELECT id, ${pathCol} AS p FROM files LIMIT 4000`);
    let missing = 0, checked = 0;
    for (const r of rows) {
      if (!r.p) continue;
      checked++;
      const abs = path.isAbsolute(r.p) ? r.p : path.join(process.cwd(), "data", r.p);
      if (!fs.existsSync(abs)) missing++;
    }
    console.log(`  ${missing} of ${checked} files are recorded but not on disk`);
  }
}

console.log("\n=== calendar ===");
if (tables.includes("slots")) {
  for (const r of q("SELECT status, COUNT(*) AS n FROM slots GROUP BY status")) console.log(`  slots ${r.status}=${r.n}`);
  const undated = q("SELECT COUNT(*) AS n FROM slots WHERE date IS NULL OR date = ''")[0];
  if (undated && undated.n) console.log(`  ${undated.n} slots with no date`);
}
db.close();
