/* Loads the AI tools and what they cost into Circuit's Money page.

   The sheet lives in SharePoint behind a Microsoft sign-in, so it cannot be fetched from here.
   Save it next to this script as a CSV - in Excel, File > Save As > CSV - or paste the rows
   into a file, and point this at it.

   Column names are read from the header row and matched loosely, because no two sheets name
   them the same way:

     tool / name / software / subscription      what it is          (required)
     plan / tier / licence                      which plan
     cost / price / amount / monthly / per month   what it costs    (required)
     cycle / billing / frequency                monthly or yearly   (yearly is divided by 12)
     card / paid by / payment                   which card pays it
     used for / purpose / notes                 what it is for
     owner / user / who                         whose it is

   A yearly figure is converted to a monthly one, because that is the number the Money page
   adds up. Both are kept: period_cost is what is actually charged, monthly_cost is the share.

   Prints what it would do and changes nothing unless you pass --yes.

   Run with:  node scripts/import-ai-tools.cjs "AI Tools purchased.csv"
         or:  node scripts/import-ai-tools.cjs "AI Tools purchased.csv" --yes
*/
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const Database = require(path.join(process.cwd(), "node_modules", "better-sqlite3"));

const file = process.argv.find((a) => /\.(csv|txt|tsv)$/i.test(a));
const go = process.argv.includes("--yes");
if (!file) { console.error("Give it a CSV: node scripts/import-ai-tools.cjs \"AI Tools purchased.csv\""); process.exit(1); }
if (!fs.existsSync(file)) { console.error(`${file} is not there`); process.exit(1); }

/* A CSV reader that copes with quoted fields and commas inside them, which prices in rupees
   have rather often. */
function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  const t = text.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === "," || c === "\t") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const rows = parseCsv(fs.readFileSync(file, "utf8"));
if (rows.length < 2) { console.error("That file has no rows under its header"); process.exit(1); }

const header = rows[0].map((h) => h.trim().toLowerCase());
const find = (...names) => header.findIndex((h) => names.some((n) => h.includes(n)));
const col = {
  tool: find("tool", "name", "software", "subscription", "app"),
  plan: find("plan", "tier", "licence", "license"),
  cost: find("monthly", "per month", "cost", "price", "amount", "spend"),
  cycle: find("cycle", "billing", "frequency", "period"),
  card: find("card", "paid by", "payment"),
  used: find("used for", "purpose", "notes", "remark"),
  owner: find("owner", "user", "who", "holder"),
};
if (col.tool < 0 || col.cost < 0) {
  console.error(`Could not find the columns. The header reads: ${header.join(" | ")}`);
  console.error("It needs one column naming the tool and one giving what it costs.");
  process.exit(1);
}

/* "₹2,400", "2400/mo", "$20" -> 2400 / 20. Anything with no digits is not a cost. */
const money = (s) => {
  const n = Number(String(s).replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const at = (r, i) => (i >= 0 ? (r[i] || "").trim() : "");

const items = [];
for (const r of rows.slice(1)) {
  const tool = at(r, col.tool);
  if (!tool) continue;
  const raw = money(at(r, col.cost));
  if (!raw) continue;
  /* How many months the charge covers. A three-year domain registration entered at face value
     would put ₹3,256 on the monthly run rate instead of ₹90 — the Money page adds these up to
     answer "what do we spend a month", and one yearly line read as monthly is enough to make
     that number meaningless. The real charge is kept as period_cost either way. */
  const cycleText = `${at(r, col.cycle)} ${at(r, col.cost)}`.toLowerCase();
  const years = cycleText.match(/(\d+)\s*(?:year|yr)/);
  const months = years ? Number(years[1]) * 12
    : /year|annual|p\.?a\.?|yr/.test(cycleText) ? 12
    : /quarter|3\s*month/.test(cycleText) ? 3
    : /half.?year|6\s*month/.test(cycleText) ? 6
    : 1;
  items.push({
    tool,
    plan: at(r, col.plan),
    period_cost: raw,
    cycle: months === 1 ? "monthly" : months === 12 ? "yearly" : `${months} months`,
    months,
    monthly_cost: months === 1 ? raw : Math.round((raw / months) * 100) / 100,
    card_name: at(r, col.card),
    used_for: at(r, col.used),
    owner: at(r, col.owner),
  });
}

if (!items.length) { console.error("No rows with both a tool and a cost"); process.exit(1); }

const db = new Database(path.join(process.cwd(), "data", "circuit.db"));
const have = new Map(
  db.prepare("SELECT id, tool, monthly_cost FROM subscriptions").all().map((r) => [r.tool.trim().toLowerCase(), r]),
);

console.log(`${items.length} tool${items.length === 1 ? "" : "s"} read from ${path.basename(file)}\n`);
let total = 0;
for (const it of items) {
  const seen = have.get(it.tool.toLowerCase());
  const what = !seen ? "add   " : seen.monthly_cost === it.monthly_cost ? "same  " : "update";
  total += it.monthly_cost;
  console.log(`  ${what} ${it.tool.padEnd(26)} ${String(it.monthly_cost).padStart(9)}/month${it.months > 1 ? `  (${it.period_cost} every ${it.cycle === "yearly" ? "year" : it.cycle})` : ""}${it.plan ? `  ${it.plan}` : ""}`);
}
console.log(`\n  AI tools      ${String(total).padStart(8)}/month`);

const people = db.prepare("SELECT COALESCE(SUM(monthly_cost), 0) n FROM people WHERE ended_on = ''").get().n;
console.log(`  the two of you ${String(people).padStart(7)}/month`);
console.log(`  together      ${String(total + people).padStart(8)}/month`);

if (!go) { console.log("\nNothing changed. Pass --yes to write it."); process.exit(0); }

const now = () => new Date().toISOString();
const write = db.transaction((list) => {
  for (const it of list) {
    const seen = have.get(it.tool.toLowerCase());
    if (seen) {
      db.prepare(`UPDATE subscriptions SET plan = ?, monthly_cost = ?, period_cost = ?, cycle = ?,
                   card_name = ?, used_for = ?, owner = ?, kind = 'ai', updated_at = ? WHERE id = ?`)
        .run(it.plan, it.monthly_cost, it.period_cost, it.cycle, it.card_name, it.used_for, it.owner, now(), seen.id);
    } else {
      db.prepare(`INSERT INTO subscriptions (id, tool, plan, monthly_cost, billing_day, card_name, used_for,
                   status, starts_on, ends_on, notes, owner, currency, foreign_cost, period_cost, cycle, kind,
                   card_holder, last_paid, created_at, updated_at)
                  VALUES (?, ?, ?, ?, 0, ?, ?, 'active', '', '', '', ?, 'INR', 0, ?, ?, 'ai', '', '', ?, ?)`)
        .run(crypto.randomUUID(), it.tool, it.plan, it.monthly_cost, it.card_name, it.used_for, it.owner,
          it.period_cost, it.cycle, now(), now());
    }
  }
});
write(items);
console.log(`\nWritten. ${items.length} tool${items.length === 1 ? "" : "s"} on the Money page.`);
db.close();
