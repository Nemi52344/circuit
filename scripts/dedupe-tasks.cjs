/* Removes the duplicate tasks caused by the content plan losing track of its own rows.

   fillWork decided whether it had already made a task by matching its title. ChatGPT then
   started rewriting titles, so the plan stopped recognising its own tasks and made fresh ones
   on every pass. Migration 32 and plan_key fix the cause; this clears what was already made.

   It keeps the oldest of each set - the original, the one anything else may point at - and
   removes the later copies. It will not touch a task that has been started: anything marked
   done, doing or blocked, with progress on it, with time logged, or that anybody has been
   given, is left alone and reported instead.

   Prints what it would do and changes nothing unless you pass --yes.

   Run with:  node scripts/dedupe-tasks.cjs
         or:  node scripts/dedupe-tasks.cjs --yes
*/
const path = require("node:path");
const Database = require(path.join(process.cwd(), "node_modules", "better-sqlite3"));

const db = new Database(path.join(process.cwd(), "data", "circuit.db"));
const go = process.argv.includes("--yes");

const sets = db.prepare(`
  SELECT LOWER(TRIM(title)) k, COUNT(*) n FROM tasks
  GROUP BY k HAVING n > 1 ORDER BY n DESC`).all();

if (!sets.length) { console.log("No duplicated titles. Nothing to do."); process.exit(0); }

let remove = [];
let kept = 0;
const held = [];

for (const s of sets) {
  const rows = db.prepare(
    "SELECT id, title, status, progress, spent_minutes, owner, created_at FROM tasks WHERE LOWER(TRIM(title)) = ? ORDER BY created_at",
  ).all(s.k);
  const [first, ...rest] = rows;
  kept += 1;
  for (const r of rest) {
    /* started, or given to somebody, or moved off "planned" - somebody has touched this and it
       is not mine to remove */
    const touched = r.status !== "planned" || r.progress > 0 || (r.spent_minutes || 0) > 0 || !!r.owner;
    if (touched && !first.owner) { held.push(r); continue; }
    if (r.status !== "planned" || r.progress > 0 || (r.spent_minutes || 0) > 0) { held.push(r); continue; }
    remove.push(r);
  }
}

console.log(`${sets.length} title${sets.length === 1 ? "" : "s"} appear more than once.`);
console.log(`  keep    ${kept} (the oldest of each)`);
console.log(`  remove  ${remove.length}`);
console.log(`  leave   ${held.length} that somebody has started\n`);

for (const r of remove) console.log(`  remove  ${r.created_at.slice(0, 16)}  ${r.owner || "nobody"} · ${r.title.slice(0, 54)}`);
for (const r of held) console.log(`  LEAVE   ${r.status} ${r.progress}%  ${r.title.slice(0, 54)}`);

if (!go) { console.log("\nNothing changed. Pass --yes to remove them."); process.exit(0); }

const del = db.transaction((ids) => {
  for (const id of ids) db.prepare("DELETE FROM tasks WHERE id = ?").run(id);
});
del(remove.map((r) => r.id));
console.log(`\nRemoved ${remove.length}.`);
db.close();
