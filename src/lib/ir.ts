import type Database from "better-sqlite3";
import { getDb, newId, now } from "@/lib/db";
import { userError } from "@/lib/http";
import { listTasks } from "@/lib/books";
import {
  RELEASE_STAGES, INVESTOR_TYPES, INVESTOR_STAGES, TOUCH_KINDS, EVENT_KINDS, EVENT_STATUS, isPrIrText,
  type Coverage, type Release, type Investor, type Touch, type IrEvent, type IrTask,
} from "@/lib/irshared";

/* The PR & IR tracker: press releases, investors and the touches logged against them, and the
   dated filings. Everything here is typed in by the team; nothing is seeded.

   The tables are made here, not in migrate.ts, and once per database: each brand has its own
   SQLite file, so "already done" is remembered per connection rather than per process. */
const ready = new WeakSet<Database.Database>();

function db(): Database.Database {
  const d = getDb();
  if (ready.has(d)) return d;
  d.exec(`
    CREATE TABLE IF NOT EXISTS ir_releases (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      target_date TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'idea',
      outlet TEXT NOT NULL DEFAULT '',
      link TEXT NOT NULL DEFAULT '',
      owner TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      coverage TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ir_investors (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      firm TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL DEFAULT 'Strategic',
      stage TEXT NOT NULL DEFAULT 'research',
      contact TEXT NOT NULL DEFAULT '',
      last_contact TEXT NOT NULL DEFAULT '',
      next_step TEXT NOT NULL DEFAULT '',
      next_step_date TEXT NOT NULL DEFAULT '',
      owner TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ir_touches (
      id TEXT PRIMARY KEY,
      investor_id TEXT NOT NULL,
      date TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'email',
      note TEXT NOT NULL DEFAULT '',
      by_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ir_touches_investor ON ir_touches (investor_id, date);
    CREATE TABLE IF NOT EXISTS ir_events (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'Other',
      due_date TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'upcoming',
      owner TEXT NOT NULL DEFAULT '',
      link TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  ready.add(d);
  return d;
}

/* ---- cleaning what was typed ---- */

const text = (v: unknown, max: number): string => (typeof v === "string" ? v : "").trim().slice(0, max);

function day(v: unknown, what: string): string {
  const s = text(v, 10);
  if (!s) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(new Date(`${s}T00:00:00Z`).getTime())) throw userError(`${what} is not a date`);
  return s;
}

/* A link is stored only if it is a web address. "example.com/x" gets https:// put in front;
   anything else with a scheme (javascript:, file:) is refused, because it is shown as a link. */
function link(v: unknown): string {
  const s = text(v, 600);
  if (!s) return "";
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`;
  let u: URL;
  try { u = new URL(withScheme); } catch { throw userError("That link is not a web address"); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw userError("A link has to start with http:// or https://");
  return u.toString();
}

function oneOf(v: unknown, allowed: readonly string[], what: string): string {
  if (typeof v !== "string" || !allowed.includes(v)) throw userError(`Pick a ${what} from the list`);
  return v;
}

function coverage(v: unknown): Coverage[] {
  if (!Array.isArray(v)) return [];
  const out: Coverage[] = [];
  for (const c of v.slice(0, 40)) {
    const outlet = text((c as Coverage)?.outlet, 120);
    const url = link((c as Coverage)?.url);
    if (outlet || url) out.push({ outlet, url });
  }
  return out;
}

const parseCoverage = (s: string): Coverage[] => {
  try { const v = JSON.parse(s); return Array.isArray(v) ? v.filter((c) => c && typeof c === "object").map((c) => ({ outlet: String(c.outlet || ""), url: String(c.url || "") })) : []; }
  catch { return []; }
};

const keys = <T extends { key: string }>(l: readonly T[]) => l.map((x) => x.key);

/* Only the fields that were sent are changed, so dragging a card to another column does not
   need to send the whole release back. */
function update(table: string, id: string, set: Record<string, unknown>) {
  const cols = Object.keys(set);
  if (!cols.length) return;
  const r = db().prepare(`UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(", ")}, updated_at = ? WHERE id = ?`).run(...cols.map((c) => set[c]), now(), id);
  if (!r.changes) throw userError("That one is no longer there. Refresh the page.", 404);
}

function insert(table: string, row: Record<string, unknown>): string {
  const id = newId();
  const at = now();
  const all: Record<string, unknown> = { id, ...row, created_at: at, updated_at: at };
  const cols = Object.keys(all);
  db().prepare(`INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).run(...cols.map((c) => all[c]));
  return id;
}

/* ---- press releases ---- */

type ReleaseRow = Omit<Release, "coverage"> & { coverage: string };

export const listReleases = (): Release[] =>
  (db().prepare("SELECT * FROM ir_releases ORDER BY target_date = '', target_date, created_at").all() as ReleaseRow[])
    .map((r) => ({ ...r, coverage: parseCoverage(r.coverage) }));

export function saveRelease(b: Partial<Release>): Release {
  const set: Record<string, unknown> = {};
  if (b.title !== undefined || !b.id) { set.title = text(b.title, 200); if (!set.title) throw userError("Give the release a title"); }
  if (b.summary !== undefined) set.summary = text(b.summary, 2000);
  if (b.target_date !== undefined) set.target_date = day(b.target_date, "The target date");
  if (b.status !== undefined) set.status = oneOf(b.status, keys(RELEASE_STAGES), "stage");
  if (b.outlet !== undefined) set.outlet = text(b.outlet, 200);
  if (b.link !== undefined) set.link = link(b.link);
  if (b.owner !== undefined) set.owner = text(b.owner, 80);
  if (b.notes !== undefined) set.notes = text(b.notes, 4000);
  if (b.coverage !== undefined) set.coverage = JSON.stringify(coverage(b.coverage));
  const id = b.id ? (update("ir_releases", b.id, set), b.id) : insert("ir_releases", set);
  return listReleases().find((r) => r.id === id) as Release;
}

/* ---- investors ---- */

export function listInvestors(): Investor[] {
  const d = db();
  const touches = d.prepare("SELECT * FROM ir_touches ORDER BY date DESC, created_at DESC").all() as Touch[];
  const by = new Map<string, Touch[]>();
  for (const t of touches) by.set(t.investor_id, [...(by.get(t.investor_id) || []), t]);
  return (d.prepare("SELECT * FROM ir_investors ORDER BY name COLLATE NOCASE").all() as Omit<Investor, "touches">[])
    .map((i) => ({ ...i, touches: by.get(i.id) || [] }));
}

export function saveInvestor(b: Partial<Investor>): Investor {
  const set: Record<string, unknown> = {};
  if (b.name !== undefined || !b.id) { set.name = text(b.name, 160); if (!set.name) throw userError("Give the investor a name"); }
  if (b.firm !== undefined) set.firm = text(b.firm, 160);
  if (b.type !== undefined) set.type = oneOf(b.type, INVESTOR_TYPES, "type");
  if (b.stage !== undefined) set.stage = oneOf(b.stage, keys(INVESTOR_STAGES), "stage");
  if (b.contact !== undefined) set.contact = text(b.contact, 200);
  if (b.last_contact !== undefined) set.last_contact = day(b.last_contact, "The last contact date");
  if (b.next_step !== undefined) set.next_step = text(b.next_step, 300);
  if (b.next_step_date !== undefined) set.next_step_date = day(b.next_step_date, "The next step date");
  if (b.owner !== undefined) set.owner = text(b.owner, 80);
  if (b.notes !== undefined) set.notes = text(b.notes, 4000);
  const id = b.id ? (update("ir_investors", b.id, set), b.id) : insert("ir_investors", set);
  return listInvestors().find((i) => i.id === id) as Investor;
}

/* Logging a touch also moves "last contact" forward, so nobody has to type the date twice. It
   never moves it back: a touch written up late does not undo a newer one. */
export function addTouch(b: { investor_id?: string; date?: string; kind?: string; note?: string }, byName: string): Investor {
  const d = db();
  const inv = d.prepare("SELECT id, last_contact FROM ir_investors WHERE id = ?").get(b.investor_id || "") as { id: string; last_contact: string } | undefined;
  if (!inv) throw userError("That investor is no longer there. Refresh the page.", 404);
  const date = day(b.date, "The date") || now().slice(0, 10);
  const kind = oneOf(b.kind ?? "email", keys(TOUCH_KINDS), "kind of contact");
  const note = text(b.note, 1000);
  if (!note) throw userError("Say in a few words what happened");
  d.prepare("INSERT INTO ir_touches (id, investor_id, date, kind, note, by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(newId(), inv.id, date, kind, note, text(byName, 80), now());
  if (date > inv.last_contact) d.prepare("UPDATE ir_investors SET last_contact = ?, updated_at = ? WHERE id = ?").run(date, now(), inv.id);
  return listInvestors().find((i) => i.id === inv.id) as Investor;
}

/* ---- filings and dates ---- */

export const listEvents = (): IrEvent[] =>
  db().prepare("SELECT * FROM ir_events ORDER BY due_date = '', due_date, title").all() as IrEvent[];

export function saveEvent(b: Partial<IrEvent>): IrEvent {
  const set: Record<string, unknown> = {};
  if (b.title !== undefined || !b.id) { set.title = text(b.title, 200); if (!set.title) throw userError("Give it a title"); }
  if (b.kind !== undefined) set.kind = oneOf(b.kind, EVENT_KINDS, "kind");
  if (b.due_date !== undefined) set.due_date = day(b.due_date, "The due date");
  if (b.status !== undefined) set.status = oneOf(b.status, keys(EVENT_STATUS), "status");
  if (b.owner !== undefined) set.owner = text(b.owner, 80);
  if (b.link !== undefined) set.link = link(b.link);
  if (b.notes !== undefined) set.notes = text(b.notes, 4000);
  const id = b.id ? (update("ir_events", b.id, set), b.id) : insert("ir_events", set);
  return listEvents().find((e) => e.id === id) as IrEvent;
}

/* ---- deleting ---- */

const TABLES: Record<string, string> = { release: "ir_releases", investor: "ir_investors", event: "ir_events", touch: "ir_touches" };

export function removeIr(what: string, id: string): void {
  const table = TABLES[what];
  if (!table || !id) throw userError("Nothing to delete");
  const d = db();
  d.transaction(() => {
    if (what === "investor") d.prepare("DELETE FROM ir_touches WHERE investor_id = ?").run(id);
    d.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
  })();
}

/* ---- the Work board's PR and IR tasks, read only ---- */

export function prIrTasks(): IrTask[] {
  return listTasks()
    .filter((t) => isPrIrText(`${t.title}\n${t.notes || ""}`))
    .map((t) => ({
      id: t.id, title: t.title, notes: t.notes || "", owner: t.owner || "", status: t.status,
      start_date: t.start_date || "", end_date: t.end_date || "", progress: t.progress || 0,
      teams: Boolean(t.plan_key?.startsWith("teams:")),
    }));
}
