import type Database from "better-sqlite3";
import { getDb, getSetting, setSetting, now } from "@/lib/db";
import { userError } from "@/lib/http";
import {
  COLS, EDITABLE, buildRow, checkValue, emptyLayout, missing, nextId, record,
  type Layout, type Row, type TrackerData, type TrackerSet,
} from "@/lib/irtrackershared";

/* Where the reception tracker's rows are kept: one small table, one row per line of each list,
   the line itself as JSON. The lists have different columns and gain new ones over time, so a
   column per field would mean a migration for every new heading.

   Made here, once per database, like the rest of PR & IR. */
const ready = new WeakSet<Database.Database>();
function db(): Database.Database {
  const d = getDb();
  if (ready.has(d)) return d;
  d.exec(`
    CREATE TABLE IF NOT EXISTS ir_tracker (
      set_name TEXT NOT NULL,
      id TEXT NOT NULL,
      pos INTEGER NOT NULL DEFAULT 0,
      data TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (set_name, id)
    );
  `);
  ready.add(d);
  return d;
}

const SETS: TrackerSet[] = ["ideas", "drafts", "events", "volume_notes", "prices", "facts"];
const keyOf = (set: string) => (set === "volume_notes" || set === "prices" ? "date" : set === "facts" ? "fact" : "id");

function rows(set: string): Row[] {
  const list = db().prepare("SELECT id, data FROM ir_tracker WHERE set_name = ? ORDER BY " + (set === "prices" ? "id" : "pos, id")).all(set) as { id: string; data: string }[];
  return list.map((r) => { try { return { ...(JSON.parse(r.data) as Row), [keyOf(set)]: r.id }; } catch { return { [keyOf(set)]: r.id }; } });
}

export function getTracker(): TrackerData {
  return Object.fromEntries(SETS.map((s) => [s, rows(s)])) as TrackerData;
}

function put(set: string, id: string, row: Row, pos?: number) {
  const d = db();
  const at = pos ?? ((d.prepare("SELECT pos FROM ir_tracker WHERE set_name = ? AND id = ?").get(set, id) as { pos: number } | undefined)?.pos
    ?? (((d.prepare("SELECT MAX(pos) m FROM ir_tracker WHERE set_name = ?").get(set) as { m: number | null }).m ?? 0) + 1));
  d.prepare("INSERT INTO ir_tracker (set_name, id, pos, data, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(set_name, id) DO UPDATE SET data = excluded.data, pos = excluded.pos, updated_at = excluded.updated_at")
    .run(set, id, at, JSON.stringify(row), now());
}

const clean = (set: string, values: Record<string, unknown>, blankMatters = false): Row => {
  const out: Row = {};
  for (const c of COLS[set] || []) {
    if (!(c in values) || c === "id") continue;
    const v = String(values[c] ?? "").trim().slice(0, 4000);
    const err = checkValue(set, c, v, blankMatters);
    if (err) throw userError(err);
    out[c] = v;
  }
  return out;
};
const editable = (set: string) => { if (!EDITABLE.includes(set as TrackerSet)) throw userError("That list cannot be changed here."); };

/* Change some fields of one line, or add a line when there is no id. A volume-day reason is
   kept by its date, so saving one makes the line if it is not there yet. */
export function saveRow(set: string, id: string, values: Record<string, unknown>): Row {
  editable(set);
  const all = rows(set);
  if (set === "volume_notes") {
    const patch = clean(set, values);
    const date = id || String(values.date || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw userError("Check the date.");
    const row = { ...(all.find((r) => r.date === date) || {}), ...patch, date };
    put(set, date, row);
    return row;
  }
  const old = id ? all.find((r) => r.id === id) : undefined;
  if (id && !old) throw userError("That row is not here any more.");
  const patch = clean(set, values, !!old);
  const row: Row = { ...(old || (set === "drafts" ? { status: "Draft" } : {})), ...patch };
  if (set === "events" && row.title && !row.short) row.short = row.title.slice(0, 24);
  /* A new draft or idea starts empty and is filled in cell by cell; a live item must be whole. */
  const gap = set === "events" ? missing(set, row) : null;
  if (gap) throw userError(gap);
  row.id = old ? old.id : nextId(set, row.kind || "PR", all);
  put(set, row.id, row);
  return row;
}

export function removeRow(set: string, id: string) {
  editable(set);
  db().prepare("DELETE FROM ir_tracker WHERE set_name = ? AND id = ?").run(set, id);
}

/* Move a line between Brainstorming, Drafts and Posted. What the next table has no column for
   travels along in `carry`. Posted holds only what is live, so going there needs the date and
   the live link, sent as `values` from the Posted form. */
export function moveRow(from: string, id: string, to: string, values: Record<string, unknown> = {}): Row {
  editable(from); editable(to);
  if (from === to || from === "volume_notes" || to === "volume_notes") throw userError("That move is not possible.");
  const source = rows(from).find((r) => r.id === id);
  if (!source) throw userError(`${id} is no longer there.`);
  const row = buildRow(to, record(from, source), rows(to), to === "events" ? clean(to, values) : {});
  if (to === "events") {
    row.stage = row.stage || "Pre-deal";
    const gap = missing("events", row);
    if (gap) throw userError(gap);
  }
  const d = db();
  d.transaction(() => {
    put(to, row.id, row);
    d.prepare("DELETE FROM ir_tracker WHERE set_name = ? AND id = ?").run(from, id);
  })();
  return row;
}

/* A new order for one table's rows, as the ids from top to bottom. Ids left out keep their
   place after the ones named. */
export function orderRows(set: string, ids: string[]) {
  editable(set);
  if (set === "volume_notes") throw userError("Those rows cannot be moved.");
  const have = rows(set).map((r) => r.id);
  const next = [...ids.filter((i, n) => have.includes(i) && ids.indexOf(i) === n), ...have.filter((i) => !ids.includes(i))];
  const d = db();
  const set1 = d.prepare("UPDATE ir_tracker SET pos = ? WHERE set_name = ? AND id = ?");
  d.transaction(() => { next.forEach((i, n) => set1.run(n + 1, set, i)); })();
}

/* Put whole tables back as they were: what Undo sends after a delete, a move or a reorder. */
export function restoreSets(sets: Record<string, unknown>) {
  const d = db();
  d.transaction(() => {
    for (const [set, list] of Object.entries(sets || {})) {
      editable(set);
      if (!Array.isArray(list) || list.length > 2000) throw userError("Nothing to put back.");
      const key = keyOf(set);
      d.prepare("DELETE FROM ir_tracker WHERE set_name = ?").run(set);
      list.forEach((raw, n) => {
        const row: Row = {};
        for (const [k, v] of Object.entries((raw || {}) as Record<string, unknown>)) if (typeof v === "string") row[k.slice(0, 60)] = v.slice(0, 8000);
        if (row[key]) put(set, row[key], row, n + 1);
      });
    }
  })();
}

/* ---- how the tables are laid out, the same for everybody ---- */
const TABLES = ["pipeline", "ideas", "tracker", "spikes"];

export function getLayout(): Layout {
  try {
    const l = JSON.parse(getSetting("ir_tracker_layout") || "{}") as Partial<Layout>;
    return { order: l.order || {}, labels: l.labels || {}, widths: l.widths || {} };
  } catch { return emptyLayout(); }
}

/* A column order replaces the table's old one; names and widths change one column at a time.
   A blank name or a width of 0 goes back to how the column was built. */
export function saveLayout(patch: Partial<Layout>): Layout {
  const l = getLayout();
  for (const t of TABLES) {
    const order = patch.order?.[t];
    if (Array.isArray(order)) l.order[t] = order.map((c) => String(c).slice(0, 40)).slice(0, 40);
    for (const [col, name] of Object.entries(patch.labels?.[t] || {})) {
      l.labels[t] = { ...(l.labels[t] || {}) };
      const text = String(name || "").trim().slice(0, 60);
      if (text) l.labels[t][col] = text; else delete l.labels[t][col];
    }
    for (const [col, w] of Object.entries(patch.widths?.[t] || {})) {
      l.widths[t] = { ...(l.widths[t] || {}) };
      const n = Math.round(Number(w) || 0);
      if (n > 0) l.widths[t][col] = Math.max(50, Math.min(900, n)); else delete l.widths[t][col];
    }
  }
  setSetting("ir_tracker_layout", JSON.stringify(l));
  return l;
}

/* ---- the daily BHAV prices ----

   Nasdaq's own daily history, which is free and needs no key. Read a few times a day so a late
   correction to yesterday's volume is picked up; only a brand that already keeps prices asks. */
const TICKER = "BHAV";
const PRICE_EVERY_MS = 6 * 60 * 60 * 1000;
const day = (d: Date) => d.toISOString().slice(0, 10);

export function pricesState() {
  return { checked_at: getSetting("ir_prices_checked_at") || "", error: getSetting("ir_prices_error") || "" };
}

export function pricesDue(): boolean {
  const last = Date.parse(getSetting("ir_prices_checked_at") || "");
  if (Number.isFinite(last) && Date.now() - last < PRICE_EVERY_MS) return false;
  return !!db().prepare("SELECT 1 FROM ir_tracker WHERE set_name = 'prices' LIMIT 1").get();
}

type NasdaqRow = { date: string; close: string; volume: string; open: string; high: string; low: string };

export async function updatePrices(): Promise<{ added: number; changed: number; last: string }> {
  setSetting("ir_prices_checked_at", now());
  try {
    const have = rows("prices");
    const latest = have.map((r) => r.date).sort().pop() || "";
    /* Go back a fortnight over what is already here: Nasdaq fills in a day's volume late. */
    const from = latest ? day(new Date(Date.parse(`${latest}T00:00:00Z`) - 14 * 864e5)) : day(new Date(Date.now() - 200 * 864e5));
    const url = `https://api.nasdaq.com/api/quote/${TICKER}/historical?assetclass=stocks&fromdate=${from}&todate=${day(new Date())}&limit=400`;
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36", Accept: "application/json" },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`Nasdaq answered ${res.status}`);
    const body = (await res.json()) as { data?: { tradesTable?: { rows?: NasdaqRow[] } } };
    const list = body.data?.tradesTable?.rows;
    if (!Array.isArray(list)) throw new Error("Nasdaq sent no prices");
    const n = (x: string) => String(x || "").replace(/[$,]/g, "");
    const old = new Map(have.map((r) => [r.date, r]));
    let added = 0, changed = 0, last = latest;
    for (const r of list) {
      const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(r.date || "");
      const close = Number(n(r.close));
      if (!m || !Number.isFinite(close) || close <= 0) continue;
      const date = `${m[3]}-${m[1]}-${m[2]}`;
      const vol = Number(n(r.volume));
      const row: Row = { date, open: n(r.open), high: n(r.high), low: n(r.low), close: n(r.close), volume: String(Number.isFinite(vol) ? vol : 0) };
      const was = old.get(date);
      if (was && Number(was.close) === close && Number(was.volume) === Number(row.volume)) continue;
      put("prices", date, row, Number(date.replace(/-/g, "")));
      if (was) changed += 1; else added += 1;
      if (date > last) last = date;
    }
    setSetting("ir_prices_error", "");
    return { added, changed, last };
  } catch (e) {
    setSetting("ir_prices_error", (e as Error).message);
    throw e;
  }
}
