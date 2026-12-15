/* The PR & IR reception tracker: what the page and the server both need to know.

   Four lists people edit — ideas nobody has started, drafts being written, items that are
   live, and the reason typed for a heavy volume day — and two that are only read: the daily
   BHAV prices and the trust facts from the 10-Q. */

export type TrackerSet = "ideas" | "drafts" | "events" | "volume_notes" | "prices" | "facts";
export type Row = Record<string, string>;
export type TrackerData = Record<TrackerSet, Row[]>;

/* How each table is laid out for everybody: the order of its columns, a new name for a heading
   and a chosen width. A table with nothing here shows as it was built. */
export type Layout = {
  order: Record<string, string[]>;
  labels: Record<string, Record<string, string>>;
  widths: Record<string, Record<string, number>>;
};
export const emptyLayout = (): Layout => ({ order: {}, labels: {}, widths: {} });

export const EDITABLE: TrackerSet[] = ["ideas", "drafts", "events", "volume_notes"];
export const KINDS = ["PR", "Filing", "Blog"];
export const STAGES = ["Pre-deal", "S0", "S1", "S2", "S3", "S4", "S5", "S6", "S7"];
export const SIGNALS = ["BUY", "HOLD", "SELL"];
export const CATEGORIES: [string, string][] = [
  ["Deal announcement", "#05a99b"], ["Acquisition", "#048201"], ["Funding", "#8b9d06"],
  ["SEC filing", "#0578a4"], ["Financial results", "#4d8efe"], ["Investor event", "#6647c0"],
  ["Thought leadership", "#ac66dc"], ["Media coverage", "#a22c85"], ["Leadership", "#df5281"],
  ["Milestone", "#b32519"], ["Partnership", "#db7201"], ["Product", "#896704"],
];
export const KIND_COLOUR: Record<string, string> = { PR: "#4d8efe", Filing: "#c98500", Blog: "#df5281" };
export const SET_NAME: Record<string, string> = { ideas: "Brainstorming", drafts: "Drafts", events: "Posted" };

export const COLS: Record<string, string[]> = {
  events: ["id", "date", "kind", "category", "short", "title", "channel", "link", "stage", "retail", "algo", "arb", "signal_override", "confidence", "note"],
  drafts: ["id", "kind", "category", "writing", "takeaway", "owner", "publish_with", "publish_date", "link", "file", "status", "retail", "algo", "arb", "note"],
  ideas: ["id", "kind", "category", "writing", "takeaway", "brainstorming", "note", "owner"],
  volume_notes: ["date", "reason", "source"],
};
export const NEED: Record<string, string[]> = { events: ["date", "kind", "category", "title", "link"], drafts: ["kind", "category", "writing"], ideas: [], volume_notes: [] };
const LABEL: Record<string, string> = { date: "Date", kind: "Type", category: "Category", title: "Item", link: "Link", writing: "What we are writing" };
const DATES = ["date", "publish_date"], SCORES = ["retail", "algo", "arb"], URLS = ["link", "source"];
const ONEDRIVE = /^https:\/\/([a-z0-9-]+\.)*(sharepoint\.com|onedrive\.live\.com|1drv\.ms)\//i;
export const isWorkingFileLink = (u: string) => /sharepoint\.com|onedrive\.live\.com|1drv\.ms/i.test(u || "");

/* What is wrong with one typed value, in words for the person who typed it; null when fine.
   `blankMatters` is for a row that already exists: a column it needs cannot be emptied. */
export function checkValue(set: string, col: string, val: string, blankMatters = false): string | null {
  if (blankMatters && (NEED[set] || []).includes(col) && !val) return `${LABEL[col] || col} cannot be blank.`;
  if (DATES.includes(col) && val && !/^\d{4}-\d{2}-\d{2}$/.test(val)) return "Check the date.";
  /* Drafts link to the working file, so only OneDrive or SharePoint links are taken there. */
  if (set === "drafts" && col === "link" && val && !ONEDRIVE.test(val)) return "Paste the OneDrive link to the draft, from Share or Copy link in OneDrive.";
  if (URLS.includes(col) && val && !/^https?:\/\//i.test(val)) return "Links must start with http:// or https://.";
  if (SCORES.includes(col) && val !== "" && !(Number(val) >= 0 && Number(val) <= 100)) return "Scores must be from 0 to 100.";
  if (col === "kind" && val && !KINDS.includes(val)) return "Type must be PR, Filing or Blog.";
  if (col === "signal_override" && val && !SIGNALS.includes(val)) return "Signal override must be BUY, HOLD or SELL.";
  return null;
}
export function missing(set: string, row: Row): string | null {
  const col = (NEED[set] || []).find((c) => !row[c]);
  return col ? `${LABEL[col] || col} cannot be blank.` : null;
}

export const signal = (x: number | null): string => (x == null ? "" : x >= 70 ? "BUY" : x >= 45 ? "HOLD" : "SELL");
export const num = (x: string | undefined): number | null => (x === "" || x == null ? null : Number(x));

const idPrefix = (set: string, kind: string) => (set === "drafts" ? "D-" : set === "ideas" ? "I-" : kind === "Blog" ? "B-" : kind === "Filing" ? "F-" : "PR-");
export function nextId(set: string, kind: string, rows: Row[]): string {
  const prefix = idPrefix(set, kind);
  const top = rows.filter((r) => String(r.id).startsWith(prefix)).reduce((m, r) => Math.max(m, Number(String(r.id).slice(prefix.length)) || 0), 0);
  return prefix + String(top + 1).padStart(2, "0");
}

/* ---- moving a line between Brainstorming, Drafts and Posted ----

   Each table shows its own columns. Everything else a line holds travels in a hidden `carry`
   column, so nothing is lost and it all comes back on the return trip — its old id included. */

const ALIAS: Record<string, Record<string, string>> = { events: { title: "writing", date: "publish_date" } };
const named = (set: string, col: string) => ALIAS[set]?.[col] || col;
const MARK = "Inspiration: ";
export type Rec = { fields: Row; ids: Row };

export function carried(row: Row): Rec {
  try {
    const c = JSON.parse(row.carry || "{}") as { fields?: Row; ids?: Row } & Row;
    if (c.fields || c.ids) return { fields: c.fields || {}, ids: c.ids || {} };
    return { fields: c as Row, ids: {} };
  } catch { return { fields: {}, ids: {} }; }
}

/* A line as one flat record, by the names Drafts uses, with what it was carrying. */
export function record(set: string, row: Row): Rec {
  const { fields, ids } = carried(row);
  const out: Row = { ...fields };
  for (const c of Object.keys(row)) {
    if (c === "id" || c === "carry") continue;
    const name = named(set, c);
    if (row[c] !== "" && row[c] != null) out[name] = row[c];
    else if ((COLS[set] || []).includes(c)) delete out[name];
  }
  if (set === "drafts" && out.note) {
    /* Notes on Drafts show the inspiration; take it back out so it returns to its own column. */
    const tail = out.brainstorming ? MARK + out.brainstorming : null;
    if (tail && out.note === tail) delete out.note;
    else if (tail && out.note.endsWith(` ${tail}`)) out.note = out.note.slice(0, -tail.length - 1);
    else if (tail || !row.carry) {
      const at = out.note.startsWith(MARK) ? 0 : out.note.lastIndexOf(` ${MARK}`);
      if (at >= 0) {
        out.brainstorming = out.note.slice(at === 0 ? MARK.length : at + 1 + MARK.length);
        if (at === 0) delete out.note; else out.note = out.note.slice(0, at);
      }
    }
  }
  return { fields: out, ids: { ...ids, [set]: row.id } };
}

/* A line that comes back takes its old id if nothing has used it since. */
export function targetId(to: string, rec: Rec, kind: string, rows: Row[]): string {
  const old = rec.ids[to];
  if (old && String(old).startsWith(idPrefix(to, kind)) && !rows.some((r) => r.id === old)) return old;
  return nextId(to, kind, rows);
}

/* The line as the next table keeps it; `over` is what was typed in the Posted form. */
export function buildRow(to: string, rec: Rec, rows: Row[], over: Row = {}): Row {
  const rest: Row = { ...rec.fields };
  const row: Row = {};
  for (const c of COLS[to]) {
    if (c === "id") continue;
    const name = named(to, c);
    row[c] = rest[name] == null ? "" : rest[name];
    delete rest[name];
  }
  Object.assign(row, over);
  if (to === "drafts") {
    row.status = row.status && row.status !== "Posted" ? row.status : "Draft";
    if (rest.brainstorming) {
      const tail = MARK + rest.brainstorming;
      if (!String(row.note).endsWith(tail)) row.note = row.note ? `${row.note} ${tail}` : tail;
    }
  }
  if (to === "events" && !row.short) row.short = String(row.title || "").slice(0, 24);
  row.id = targetId(to, rec, row.kind, rows);
  row.carry = JSON.stringify({ fields: rest, ids: { ...rec.ids, [to]: row.id } });
  return row;
}

/* What the Posted form starts with for a line coming from Drafts or Brainstorming. Posted needs
   the live link; the OneDrive file link is not it. */
export function postedDefaults(from: string, row: Row): Row {
  const f = record(from, row).fields;
  return {
    kind: KINDS.includes(f.kind) ? f.kind : "PR", category: f.category || "", title: f.writing || "",
    short: f.short || String(f.writing || "").slice(0, 24), date: f.publish_date || "", channel: f.channel || "",
    link: isWorkingFileLink(f.link) ? "" : f.link || "",
    stage: f.stage || (["Deal announcement", "SEC filing"].includes(f.category) ? "S0" : "Pre-deal"),
    retail: f.retail || "", algo: f.algo || "", arb: f.arb || "", signal_override: f.signal_override || "", confidence: f.confidence || "", note: f.note || "",
  };
}

/* ---- the sums the Posted tab shows, worked out from the prices ---- */

type P = { d: string; c: number; v: number };
const addDays = (d: string, n: number) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

export type Reaction = Row & {
  n: { retail: number | null; algo: number | null; arb: number | null; total: number | null };
  sig: { retail: string; algo: string; arb: string; total: string };
  day_price: number | null; day_vol: number | null; day_ret: number | null;
  week_price: number | null; week_vol: number | null; week_ret: number | null; week_open: boolean;
  month_price: number | null; month_vol: number | null; month_ret: number | null; month_open: boolean;
};

export function sortedPrices(prices: Row[]): P[] {
  return prices.map((p) => ({ d: p.date, c: Number(p.close), v: Number(p.volume) })).filter((p) => p.d && Number.isFinite(p.c)).sort((a, b) => (a.d < b.d ? -1 : 1));
}
export function trustPerShare(facts: Row[]): number | null {
  const v = Number(facts.find((f) => f.fact === "Trust per share")?.value);
  return Number.isFinite(v) && v > 0 ? v : null;
}

/* Each live item with BHAV's close and the shares traded on its day, over 7 days and over 30.
   Total weights arb 50, algo 25, retail 25 before the vote and retail 40, algo 40, arb 20 after. */
export function reactions(events: Row[], prices: Row[]): Reaction[] {
  const pr = sortedPrices(prices);
  const last = pr.length ? pr[pr.length - 1].d : "";
  const win = (d: string, n: number) => {
    const base = pr.filter((p) => p.d < d).pop();
    const after = pr.filter((p) => p.d >= d && p.d < addDays(d, n));
    if (!after.length) return { price: null, vol: null, ret: null, open: false };
    const close = after[after.length - 1].c;
    return { price: close, vol: after.reduce((s, p) => s + p.v, 0), ret: base ? close / base.c - 1 : null, open: !!last && addDays(d, n) > addDays(last, 1) };
  };
  return events.filter((e) => e.date && e.link).map((e) => {
    const retail = num(e.retail), algo = num(e.algo), arb = num(e.arb);
    const post = e.stage === "S6" || e.stage === "S7";
    const total = retail == null || algo == null || arb == null ? null
      : Math.round(post ? 0.4 * retail + 0.4 * algo + 0.2 * arb : 0.25 * retail + 0.25 * algo + 0.5 * arb);
    const first = pr.find((p) => p.d >= e.date) || null;
    const base = pr.filter((p) => p.d < e.date).pop() || null;
    const w = win(e.date, 7), m = win(e.date, 30);
    const s = (x: number | null) => e.signal_override || signal(x);
    return {
      ...e,
      n: { retail, algo, arb, total }, sig: { retail: s(retail), algo: s(algo), arb: s(arb), total: s(total) },
      day_price: first ? first.c : null, day_vol: first ? first.v : null, day_ret: first && base ? first.c / base.c - 1 : null,
      week_price: w.price, week_vol: w.vol, week_ret: w.ret, week_open: w.open,
      month_price: m.price, month_vol: m.vol, month_ret: m.ret, month_open: m.open,
    } as Reaction;
  });
}

export function kpi(prices: Row[], facts: Row[], events: Row[]) {
  const pr = sortedPrices(prices);
  if (!pr.length) return null;
  const l = pr[pr.length - 1], trust = trustPerShare(facts), last20 = pr.slice(-20);
  const pub = events.filter((e) => e.date && e.link).sort((a, b) => (a.date < b.date ? -1 : 1));
  return {
    last_date: l.d, close: l.c, last_vol: l.v, trust, premium: trust ? l.c / trust - 1 : null,
    avg_vol20: Math.round(last20.reduce((s, p) => s + p.v, 0) / last20.length),
    published: pub.length, latest: pub.length ? pub[pub.length - 1].short || pub[pub.length - 1].title : "",
  };
}

/* The five heaviest days, the nearest live item within three days, and what was typed for them. */
export function spikes(prices: Row[], events: Row[], notes: Row[]) {
  const gap = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
  return sortedPrices(prices).sort((a, b) => b.v - a.v).slice(0, 5).map((p) => {
    const e = events.filter((x) => x.date && gap(x.date, p.d) <= 3).sort((a, b) => gap(a.date, p.d) - gap(b.date, p.d))[0];
    const n = notes.find((x) => x.date === p.d);
    return { date: p.d, volume: p.v, close: p.c, nearest: e ? `${e.id} · ${e.title}` : "", reason: n?.reason || "", source: n?.source || "" };
  });
}
