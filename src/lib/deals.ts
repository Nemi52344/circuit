import type Database from "better-sqlite3";
import { getDb, newId, now } from "@/lib/db";
import { userError } from "@/lib/http";

/* Sales and leasing, kept as two plain lists under Management.

   One row is one deal: who it is with, what it is for, how many, what it is worth and how far
   along it is. A lease also has a monthly rent and the dates it runs between. Nothing here is
   worked out by Traction — it is the team's own record, typed in — and the totals on the page
   are sums of what was typed.

   The table is made here rather than in the migrations list so the feature stands on its own:
   it is created the first time either page is opened, once for each brand's database. */

export const DEAL_KINDS = ["sales", "leasing"] as const;
export type DealKind = (typeof DEAL_KINDS)[number];
export const DEAL_STAGES: Record<DealKind, string[]> = {
  sales: ["Lead", "Quoted", "Negotiating", "Won", "Delivered", "Lost"],
  leasing: ["Enquiry", "Proposal sent", "Agreement", "Active", "Ended", "Lost"],
};
export type Deal = {
  id: string; kind: DealKind; party: string; item: string; units: number;
  amount: number; monthly: number; stage: string; owner: string;
  deal_date: string; start_date: string; end_date: string; notes: string;
  created_at: string; updated_at: string;
};

const ready = new WeakSet<Database.Database>();
function db() {
  const d = getDb();
  if (!ready.has(d)) {
    d.exec(`CREATE TABLE IF NOT EXISTS deals (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, party TEXT NOT NULL, item TEXT NOT NULL DEFAULT '',
      units INTEGER NOT NULL DEFAULT 0, amount INTEGER NOT NULL DEFAULT 0, monthly INTEGER NOT NULL DEFAULT 0,
      stage TEXT NOT NULL DEFAULT '', owner TEXT NOT NULL DEFAULT '', deal_date TEXT NOT NULL DEFAULT '',
      start_date TEXT NOT NULL DEFAULT '', end_date TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS idx_deals_kind ON deals(kind, deal_date);`);
    ready.add(d);
  }
  return d;
}

export const isDealKind = (k: unknown): k is DealKind => DEAL_KINDS.includes(k as DealKind);
export const listDeals = (kind: DealKind): Deal[] =>
  db().prepare("SELECT * FROM deals WHERE kind = ? ORDER BY deal_date DESC, created_at DESC").all(kind) as Deal[];

const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
const whole = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));

export function saveDeal(kind: DealKind, d: Partial<Deal>): Deal {
  const base = db();
  const cur = d.id ? (base.prepare("SELECT * FROM deals WHERE id = ? AND kind = ?").get(d.id, kind) as Deal | undefined) : undefined;
  if (d.id && !cur) throw userError("That entry is not here any more", 404);
  const party = (d.party ?? cur?.party ?? "").trim().slice(0, 120);
  if (!party) throw userError(kind === "sales" ? "Say who the sale is to" : "Say who is leasing");
  const stage = d.stage ?? cur?.stage ?? DEAL_STAGES[kind][0];
  if (!DEAL_STAGES[kind].includes(stage)) throw userError("Unknown stage");
  const row = {
    party, stage,
    item: (d.item ?? cur?.item ?? "").trim().slice(0, 160),
    units: d.units !== undefined ? whole(d.units) : cur?.units ?? 0,
    amount: d.amount !== undefined ? whole(d.amount) : cur?.amount ?? 0,
    monthly: d.monthly !== undefined ? whole(d.monthly) : cur?.monthly ?? 0,
    owner: (d.owner ?? cur?.owner ?? "").trim().slice(0, 80),
    deal_date: d.deal_date !== undefined ? day(d.deal_date) : cur?.deal_date ?? now().slice(0, 10),
    start_date: d.start_date !== undefined ? day(d.start_date) : cur?.start_date ?? "",
    end_date: d.end_date !== undefined ? day(d.end_date) : cur?.end_date ?? "",
    notes: (d.notes ?? cur?.notes ?? "").slice(0, 2000),
  };
  const id = cur?.id || newId();
  const at = now();
  base.prepare(`INSERT INTO deals (id, kind, party, item, units, amount, monthly, stage, owner, deal_date, start_date, end_date, notes, created_at, updated_at)
                VALUES (@id, @kind, @party, @item, @units, @amount, @monthly, @stage, @owner, @deal_date, @start_date, @end_date, @notes, @at, @at)
                ON CONFLICT(id) DO UPDATE SET party = excluded.party, item = excluded.item, units = excluded.units, amount = excluded.amount,
                  monthly = excluded.monthly, stage = excluded.stage, owner = excluded.owner, deal_date = excluded.deal_date,
                  start_date = excluded.start_date, end_date = excluded.end_date, notes = excluded.notes, updated_at = excluded.updated_at`)
    .run({ id, kind, at, ...row });
  return base.prepare("SELECT * FROM deals WHERE id = ?").get(id) as Deal;
}

export function removeDeal(kind: DealKind, id: string): void {
  db().prepare("DELETE FROM deals WHERE id = ? AND kind = ?").run(id, kind);
}
