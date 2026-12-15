"use client";
import { cloneElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, postJson } from "@/lib/api";
import {
  CATEGORIES, KINDS, KIND_COLOUR, SET_NAME, SIGNALS, STAGES, emptyLayout, kpi, num, postedDefaults, reactions, signal, sortedPrices, spikes, trustPerShare,
  type Layout, type Reaction, type Row, type TrackerData,
} from "@/lib/irtrackershared";

/* The PR & IR reception tracker.

   Drafts & plan: what is being written, with the predicted reception of each crowd, and under
   it the ideas nobody has started. Posted: every live press release, filing and blog post with
   its retail, algo and arb score and what BHAV's price and volume did over the next day, week
   and month, the tape with each release marked on it, and the heaviest volume days.

   Click a cell to change it. A line moves between Brainstorming, Drafts and Posted with
   "Move to", carrying everything it had. Rows drag up and down by their dots; columns drag
   sideways, take a new name on a double-click and a new width from their right edge. The last
   change to a table can be undone from the line above it. */

type Data = TrackerData & { can_edit: boolean; layout?: Layout; prices_state?: { checked_at: string; error: string } };
type Kind = "text" | "long" | "date" | "score" | "kind" | "category" | "link" | "stage";
type Push = (text: string, tone?: string) => void;
type Undo = { run: () => void; pair?: string[] };
type Note = { text: string; undo?: Undo };
type TableId = "pipeline" | "ideas" | "tracker" | "spikes";
type ColSpec = { col: string; label: string; num?: boolean; group?: string; sort?: "asc" | "desc" };
type Spike = ReturnType<typeof spikes>[number];

const TABLES: Record<TableId, { set: string; actions: boolean; cols: ColSpec[] }> = {
  pipeline: { set: "drafts", actions: true, cols: [
    { col: "id", label: "ID" }, { col: "publish_date", label: "Publish by", sort: "asc" }, { col: "status", label: "Status" },
    { col: "retail", label: "Retail", num: true }, { col: "algo", label: "Algo", num: true }, { col: "arb", label: "Arb", num: true },
    { col: "kind", label: "Type" }, { col: "category", label: "Category" }, { col: "writing", label: "What we are writing" },
    { col: "owner", label: "Owner" }, { col: "publish_with", label: "Publishing with" }, { col: "link", label: "OneDrive link" },
    { col: "takeaway", label: "Reader takeaway" }, { col: "note", label: "Notes" },
  ] },
  ideas: { set: "ideas", actions: true, cols: [
    { col: "id", label: "ID" }, { col: "kind", label: "Type" }, { col: "category", label: "Category" }, { col: "writing", label: "Idea" },
    { col: "takeaway", label: "Reader takeaway" }, { col: "brainstorming", label: "Inspiration" }, { col: "note", label: "What must be true first" }, { col: "owner", label: "Owner" },
  ] },
  tracker: { set: "events", actions: true, cols: [
    { col: "id", label: "ID" }, { col: "date", label: "Date", sort: "desc" }, { col: "kind", label: "Type" }, { col: "category", label: "Category" },
    { col: "title", label: "Item" }, { col: "channel", label: "Channel" }, { col: "link", label: "Link" },
    { col: "retail", label: "Retail", num: true, group: "Sentiment" }, { col: "algo", label: "Algo", num: true, group: "Sentiment" },
    { col: "arb", label: "Arb", num: true, group: "Sentiment" }, { col: "total", label: "Total", num: true, group: "Sentiment" },
    { col: "day_price", label: "Price", num: true, group: "Day" }, { col: "day_vol", label: "Volume", num: true, group: "Day" },
    { col: "week_price", label: "Price", num: true, group: "Week" }, { col: "week_vol", label: "Volume", num: true, group: "Week" },
    { col: "month_price", label: "Price", num: true, group: "Month" }, { col: "month_vol", label: "Volume", num: true, group: "Month" },
    { col: "note", label: "Why this score" },
  ] },
  spikes: { set: "volume_notes", actions: false, cols: [
    { col: "date", label: "Date", sort: "desc" }, { col: "volume", label: "Volume", num: true }, { col: "close", label: "Close", num: true },
    { col: "nearest", label: "Logged item within 3 days" }, { col: "reason", label: "Reason" }, { col: "source", label: "Source" },
  ] },
};
const baseOf = (t: TableId) => TABLES[t].cols.map((c) => c.col);
/* A saved order with anything unknown dropped and anything new put back where it was built. */
const tidy = (t: TableId, saved?: string[]) => {
  const base = baseOf(t);
  if (!Array.isArray(saved)) return base;
  const out = saved.filter((c, i) => base.includes(c) && saved.indexOf(c) === i);
  base.forEach((c, i) => { if (!out.includes(c)) out.splice(i ? out.indexOf(base[i - 1]) + 1 : 0, 0, c); });
  return out;
};
const same = (a: string[], b: string[]) => a.join("\u0001") === b.join("\u0001");
const customised = (l: Layout, t: TableId) => !same(tidy(t, l.order[t]), baseOf(t)) || Object.values(l.widths[t] || {}).some(Boolean);
/* The same merge the server does, so the screen changes at once. */
function merged(l: Layout, patch: Partial<Layout>): Layout {
  const out: Layout = { order: { ...l.order }, labels: { ...l.labels }, widths: { ...l.widths } };
  for (const [t, o] of Object.entries(patch.order || {})) out.order[t] = o;
  for (const [t, m] of Object.entries(patch.labels || {})) {
    out.labels[t] = { ...(out.labels[t] || {}) };
    for (const [c, v] of Object.entries(m)) { if (v) out.labels[t][c] = v; else delete out.labels[t][c]; }
  }
  for (const [t, m] of Object.entries(patch.widths || {})) {
    out.widths[t] = { ...(out.widths[t] || {}) };
    for (const [c, v] of Object.entries(m)) { if (v) out.widths[t][c] = v; else delete out.widths[t][c]; }
  }
  return out;
}

const usd = (x: number) => `$${x.toFixed(Math.max(2, (String(Number(x.toFixed(4))).split(".")[1] || "").length))}`;
const pct = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(2)}%`;
const int = (x: number) => x.toLocaleString("en-US");
const day = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const short = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const catColour = (name: string) => CATEGORIES.find((c) => c[0] === name)?.[1] || "#8a8a85";
const webLink = (u: string) => (/^https?:\/\//i.test(u || "") ? u : "");
const css = (name: string, value: string) => ({ [name]: value }) as React.CSSProperties;

function Pill({ score, sig }: { score: number | null; sig?: string }) {
  if (score == null) return <span className="rt-muted">—</span>;
  return <span className={`rt-pill s-${sig || signal(score)}`}>{score}</span>;
}

/* One cell: shows its value, and turns into a field when clicked by somebody who may edit.
   Enter saves, Escape leaves it as it was, Tab saves and opens the next cell of the row. */
function Cell({ value, kind = "text", canEdit, onSave, empty = "—", cats, sig, className = "", cellKey, full, ...rest }: {
  value: string; kind?: Kind; canEdit: boolean; onSave: (v: string) => void; empty?: string; cats?: string[]; sig?: string; className?: string;
  cellKey?: string; full?: boolean; "data-col"?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState(value);
  const done = useRef(false);
  const start = () => { if (canEdit) { setDraft(value); setTyping(false); done.current = false; setEditing(true); } };
  const finish = (keep: boolean, v = draft) => {
    if (done.current) return;
    done.current = true;
    setEditing(false);
    if (keep && v.trim() !== value && v !== "__new") onSave(v.trim());
  };
  if (editing) {
    const common = {
      autoFocus: true, className: "rt-input", value: draft, "aria-label": rest["data-col"] || "value",
      onBlur: () => finish(true),
      onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
        if (e.key === "Escape") { e.preventDefault(); finish(false); }
        else if (e.key === "Enter" && !(kind === "long" && e.shiftKey)) { e.preventDefault(); finish(true); }
        else if (e.key === "Tab") {
          e.preventDefault();
          const td = e.currentTarget.closest("td");
          const cells = td?.parentElement ? [...td.parentElement.querySelectorAll<HTMLElement>("td[data-cell]")] : [];
          const next = td ? cells[cells.indexOf(td as HTMLElement) + (e.shiftKey ? -1 : 1)] : undefined;
          finish(true);
          if (next) setTimeout(() => next.click(), 0);
        }
      },
    };
    const pick = (options: string[], more?: string) => (
      <select
        {...common}
        onChange={(e) => {
          if (e.target.value === "__new") { setDraft(""); setTyping(true); return; }
          setDraft(e.target.value); finish(true, e.target.value);
        }}
      >
        {!value ? <option value="">Choose</option> : null}
        {[...new Set([...options, ...(value ? [value] : [])])].map((o) => <option key={o}>{o}</option>)}
        {more ? <option value="__new">{more}</option> : null}
      </select>
    );
    return (
      <td className={`rt-editing ${className}`} data-cell={cellKey} {...rest}>
        {kind === "long" ? <textarea {...common} rows={4} onChange={(e) => setDraft(e.target.value)} />
          : kind === "kind" ? pick(KINDS)
          : kind === "stage" ? pick(STAGES)
          : kind === "category" && !typing ? pick(cats || CATEGORIES.map((c) => c[0]), "New category…")
          : <input {...common} placeholder={typing ? "New category" : undefined} type={kind === "date" ? "date" : kind === "score" ? "number" : "text"} min={kind === "score" ? 0 : undefined} max={kind === "score" ? 100 : undefined} onChange={(e) => setDraft(e.target.value)} />}
      </td>
    );
  }
  let shown: React.ReactNode;
  if (!value) shown = <span className="rt-muted">{empty}</span>;
  else if (kind === "score") shown = <Pill score={num(value)} sig={sig} />;
  else if (kind === "kind") shown = <span className="rt-type" style={css("--k", KIND_COLOUR[value] || "#8a8a85")}>{value}</span>;
  else if (kind === "category") shown = <span className="rt-chip" style={css("--c", catColour(value))}>{value}</span>;
  else if (kind === "date") shown = day(value);
  else if (kind === "link") shown = webLink(value) ? <a href={value} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>Open</a> : <span className="rt-muted">{value}</span>;
  /* Long text shows two lines so rows stay short. Hover shows it all, and Show full text opens every row. */
  else if (kind === "long") shown = full || value.length < 40 ? value : <div className="rt-clamp" title={value}>{value}</div>;
  else shown = value;
  return (
    <td
      className={`${canEdit ? "rt-cell" : ""} ${kind === "score" ? "num" : ""} ${kind === "long" ? "wide" : ""} ${className}`}
      tabIndex={canEdit ? 0 : undefined}
      data-cell={cellKey}
      {...rest}
      onClick={start}
      onKeyDown={(e) => { if (e.key === "Enter" && canEdit) { e.preventDefault(); start(); } }}
    >{shown}</td>
  );
}

function Filters({ kind, setKind, cat, setCat, cats }: { kind: string; setKind: (k: string) => void; cat: string; setCat: (c: string) => void; cats: string[] }) {
  return (
    <div className="rt-tools">
      <div className="rt-seg" role="group" aria-label="Filter by type">
        <span className="rt-seglabel">Type</span>
        {["", ...KINDS].map((k) => (
          <button key={k || "all"} type="button" className="rt-segbtn" aria-pressed={kind === k} onClick={() => setKind(k)}>
            {k ? <span className="rt-type" style={css("--k", KIND_COLOUR[k])}>{k}</span> : "All"}
          </button>
        ))}
      </div>
      <label className="rt-filter">Category{" "}
        <select value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">All categories</option>
          {cats.map((c) => <option key={c}>{c}</option>)}
        </select>
      </label>
    </div>
  );
}

/* One table whose columns can be dragged into a new order, renamed and resized, and whose rows
   can be dragged up and down. The order of the rows and the layout of the columns are saved for
   everybody; a date sort is only for the person looking. */
function DataTable<T>({ id, rows, rowKey, value, cell, tools, can, layout, onLayout, sort, setSort, onReorder, onBlocked, foot }: {
  id: TableId; rows: T[]; rowKey: (r: T) => string; value: (r: T, col: string) => string;
  cell: (col: string, r: T) => React.ReactElement; tools?: (r: T) => React.ReactNode;
  can: boolean; layout: Layout; onLayout: (patch: Partial<Layout>, said: string, back?: Partial<Layout>) => void;
  sort: string; setSort: (s: string) => void;
  onReorder?: (id: string, beforeId: string | null) => void; onBlocked?: () => void; foot?: React.ReactNode;
}) {
  const spec = TABLES[id];
  const by = useMemo(() => Object.fromEntries(spec.cols.map((c) => [c.col, c])), [spec]);
  const order = tidy(id, layout.order[id]);
  const labels = layout.labels[id] || {};
  const [live, setLive] = useState<{ col: string; w: number } | null>(null);
  const [renaming, setRenaming] = useState("");
  const [name, setName] = useState("");
  const [dragCol, setDragCol] = useState("");
  const [dragRow, setDragRow] = useState("");
  const widths: Record<string, number> = { ...(layout.widths[id] || {}), ...(live ? { [live.col]: live.w } : {}) };
  const scroller = useRef<HTMLDivElement>(null), table = useRef<HTMLTableElement>(null), colLine = useRef<HTMLDivElement>(null), rowLine = useRef<HTMLDivElement>(null);
  const dragged = useRef(false), sortTimer = useRef<ReturnType<typeof setTimeout> | null>(null), renameDone = useRef(false);
  const labelOf = (c: string) => labels[c] || by[c].label;
  const sortCol = spec.cols.find((c) => c.sort);

  const shown = useMemo(() => {
    if (!sort || !sortCol) return rows;
    const sign = sort === "asc" ? 1 : -1;
    /* Undated rows stay last whichever way the dates run. */
    return [...rows].sort((a, b) => {
      const x = value(a, sortCol.col), y = value(b, sortCol.col);
      if (!x || !y) return x ? -1 : y ? 1 : 0;
      return x < y ? -sign : x > y ? sign : 0;
    });
  }, [rows, sort, sortCol, value]);

  const moveCol = (col: string, index: number) => {
    const next = order.filter((c) => c !== col);
    next.splice(index, 0, col);
    if (!same(next, order)) onLayout({ order: { [id]: next } }, "Column moved.", { order: { [id]: order } });
  };

  const resize = (ev: React.PointerEvent, col: string, th: HTMLElement) => {
    ev.preventDefault();
    const startX = ev.clientX, start = th.offsetWidth, before = (layout.widths[id] || {})[col] || 0;
    let w = start, moved = false;
    const move = (e: PointerEvent) => {
      if (Math.abs(e.clientX - startX) < 2) return;
      moved = true;
      w = Math.max(50, Math.min(900, Math.round(start + e.clientX - startX)));
      setLive({ col, w });
    };
    const stop = (keep: boolean) => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", cancel);
      dragged.current = true;
      setTimeout(() => { dragged.current = false; }, 50);
      if (keep && moved) onLayout({ widths: { [id]: { [col]: w } } }, "Column width saved.", { widths: { [id]: { [col]: before } } });
      setLive(null);
    };
    const up = () => stop(true), cancel = () => stop(false);
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", cancel);
  };

  const colDown = (ev: React.PointerEvent<HTMLElement>, col: string) => {
    if (!can || ev.button !== 0) return;
    const t = ev.target as HTMLElement;
    if (t.closest(".rt-headinput")) return;
    if (t.closest(".rt-resize")) { resize(ev, col, ev.currentTarget); return; }
    const box = scroller.current, tb = table.current, line = colLine.current;
    if (!box || !tb || !line) return;
    const startX = ev.clientX;
    let x = startX, active = false, at = -1, raf = 0;
    const heads = () => [...tb.querySelectorAll<HTMLElement>("thead th[data-field]")];
    const aim = () => {
      const list = heads(), rects = list.map((h) => h.getBoundingClientRect());
      at = rects.findIndex((r) => x < r.left + r.width / 2);
      if (at < 0) at = list.length;
      const from = list.findIndex((h) => h.dataset.field === col);
      if (at === from || at === from + 1) { line.hidden = true; return; }
      const b = box.getBoundingClientRect();
      const edge = at < list.length ? rects[at].left : rects[list.length - 1].right;
      line.style.left = `${edge - b.left - box.clientLeft + box.scrollLeft}px`;
      line.style.top = `${tb.offsetTop}px`;
      line.style.height = `${tb.offsetHeight}px`;
      line.hidden = false;
    };
    const tick = () => {
      const b = box.getBoundingClientRect(), edge = 56;
      const dx = x < b.left + edge ? x - b.left - edge : x > b.right - edge ? x - b.right + edge : 0;
      if (dx) { box.scrollLeft += Math.max(-24, Math.min(24, dx / 3)); aim(); }
      raf = requestAnimationFrame(tick);
    };
    const stop = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", stop);
      document.removeEventListener("keydown", key, true);
      cancelAnimationFrame(raf);
      line.hidden = true;
      setDragCol("");
    };
    const move = (e: PointerEvent) => {
      x = e.clientX;
      if (!active) {
        if (Math.abs(x - startX) < 5) return;
        active = true;
        setDragCol(col);
        raf = requestAnimationFrame(tick);
      }
      aim();
    };
    const up = () => {
      const was = active, from = order.indexOf(col);
      stop();
      if (!was) return;
      dragged.current = true;
      setTimeout(() => { dragged.current = false; }, 50);
      if (at >= 0 && at !== from && at !== from + 1) moveCol(col, at > from ? at - 1 : at);
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); stop(); } };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", stop);
    document.addEventListener("keydown", key, true);
  };

  const startRename = (col: string) => { if (can) { renameDone.current = false; setName(labelOf(col)); setRenaming(col); } };
  const endRename = (keep: boolean) => {
    if (renameDone.current) return;
    renameDone.current = true;
    const col = renaming, text = name.trim();
    setRenaming("");
    if (!keep || !col) return;
    const before = labels[col] || "";
    const next = !text || text === by[col].label ? "" : text;
    if (next !== before) onLayout({ labels: { [id]: { [col]: next } } }, "Heading changed.", { labels: { [id]: { [col]: before } } });
  };
  const headDouble = (ev: React.MouseEvent, col: string) => {
    if (!can || (ev.target as HTMLElement).closest(".rt-headinput")) return;
    if (sortTimer.current) clearTimeout(sortTimer.current);
    if ((ev.target as HTMLElement).closest(".rt-resize")) {
      const before = (layout.widths[id] || {})[col] || 0;
      if (before) onLayout({ widths: { [id]: { [col]: 0 } } }, "Column width saved.", { widths: { [id]: { [col]: before } } });
      return;
    }
    startRename(col);
  };
  /* Click a date heading: its natural direction, then the other way, then back to the table's own order. */
  const sortClick = (ev: React.MouseEvent, first: string) => {
    if (dragged.current) return;
    const go = () => setSort(!sort ? first : sort === first ? (first === "asc" ? "desc" : "asc") : "");
    if (sortTimer.current) clearTimeout(sortTimer.current);
    /* A mouse click waits a moment, in case it is the start of a double-click to rename. */
    if (ev.detail === 0) go(); else sortTimer.current = setTimeout(go, 260);
  };
  const gripKey = (ev: React.KeyboardEvent, col: string) => {
    if (ev.key === "Enter") { ev.preventDefault(); startRename(col); return; }
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(ev.key)) return;
    ev.preventDefault();
    const i = order.indexOf(col);
    const to = ev.key === "ArrowLeft" ? i - 1 : ev.key === "ArrowRight" ? i + 1 : ev.key === "Home" ? 0 : order.length - 1;
    if (to < 0 || to >= order.length || to === i) return;
    moveCol(col, to);
    setTimeout(() => table.current?.querySelector<HTMLElement>(`thead th[data-field="${col}"] .rt-grip`)?.focus(), 60);
  };

  const rowIds = () => [...(table.current?.querySelectorAll<HTMLElement>("tbody tr[data-id]") || [])];
  const rowDown = (ev: React.PointerEvent, rid: string) => {
    if (!can || !onReorder || ev.button !== 0) return;
    ev.preventDefault();
    if (sort) { onBlocked?.(); return; }
    const box = scroller.current, tb = table.current, line = rowLine.current;
    if (!box || !tb || !line) return;
    const startY = ev.clientY;
    let y = startY, active = false, target: string | null | undefined, raf = 0;
    const aim = () => {
      const list = rowIds(), rects = list.map((r) => r.getBoundingClientRect());
      let at = rects.findIndex((r) => y < r.top + r.height / 2);
      if (at < 0) at = list.length;
      const from = list.findIndex((r) => r.dataset.id === rid);
      if (at === from || at === from + 1) { target = undefined; line.hidden = true; return; }
      target = at < list.length ? list[at].dataset.id || null : null;
      const b = box.getBoundingClientRect();
      const edge = at < list.length ? rects[at].top : rects[list.length - 1].bottom;
      line.style.top = `${edge - b.top - box.clientTop + box.scrollTop}px`;
      line.style.left = `${tb.offsetLeft}px`;
      line.style.width = `${tb.offsetWidth}px`;
      line.hidden = false;
    };
    const tick = () => {
      const h = window.innerHeight, dy = y < 60 ? y - 60 : y > h - 60 ? y - h + 60 : 0;
      if (dy) { window.scrollBy(0, Math.max(-20, Math.min(20, dy / 3))); aim(); }
      raf = requestAnimationFrame(tick);
    };
    const stop = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", stop);
      document.removeEventListener("keydown", key, true);
      cancelAnimationFrame(raf);
      line.hidden = true;
      setDragRow("");
    };
    const move = (e: PointerEvent) => {
      y = e.clientY;
      if (!active) {
        if (Math.abs(y - startY) < 4) return;
        active = true;
        setDragRow(rid);
        raf = requestAnimationFrame(tick);
      }
      aim();
    };
    const up = () => {
      const go = active && target !== undefined, to = target;
      stop();
      if (go) onReorder(rid, to ?? null);
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); stop(); } };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", stop);
    document.addEventListener("keydown", key, true);
  };
  const rowKeyMove = (ev: React.KeyboardEvent, rid: string) => {
    if (!onReorder || (ev.key !== "ArrowUp" && ev.key !== "ArrowDown")) return;
    ev.preventDefault();
    if (sort) { onBlocked?.(); return; }
    const list = rowIds().map((r) => r.dataset.id || ""), i = list.indexOf(rid);
    if (ev.key === "ArrowUp") { if (i < 1) return; onReorder(rid, list[i - 1]); }
    else { if (i < 0 || i >= list.length - 1) return; onReorder(rid, i + 2 < list.length ? list[i + 2] : null); }
    setTimeout(() => table.current?.querySelector<HTMLElement>(`tr[data-id="${rid}"] .rt-rowgrip`)?.focus({ preventScroll: true }), 250);
  };

  /* the group row over the headings, one cell for each run of columns that share a group */
  const groups: { group: string; span: number }[] = [];
  if (spec.cols.some((c) => c.group)) {
    const add = (g: string) => { const last = groups[groups.length - 1]; if (last && last.group === g) last.span += 1; else groups.push({ group: g, span: 1 }); };
    if (spec.actions) add("");
    order.forEach((c) => add(by[c].group || ""));
  }
  const sized = Object.entries(widths).filter(([, w]) => w)
    .map(([c, w]) => `.rt table[data-t="${id}"] [data-col="${c}"]{width:${w}px;min-width:${w}px;max-width:${w}px;box-sizing:border-box;overflow:hidden;overflow-wrap:anywhere}`).join("");
  const span = order.length + (spec.actions ? 1 : 0);

  return (
    <div className="rt-card rt-scroll" ref={scroller}>
      {sized ? <style>{sized}</style> : null}
      <div className="rt-dropline" ref={colLine} hidden />
      <div className="rt-dropline rt-rowline" ref={rowLine} hidden />
      <table data-t={id} ref={table}>
        <thead>
          {groups.length ? <tr className="rt-grp">{groups.map((g, i) => <th key={i} colSpan={g.span} className={g.group ? "num" : ""}>{g.group}</th>)}</tr> : null}
          <tr>
            {spec.actions ? <th aria-label="Actions" /> : null}
            {order.map((c) => {
              const s = by[c];
              return (
                <th
                  key={c} data-field={c} data-col={c}
                  className={`${s.num ? "num" : ""} ${can ? "rt-movable" : ""} ${dragCol === c ? "rt-dragging" : ""} ${live?.col === c ? "rt-resizing" : ""}`}
                  aria-sort={s.sort && sort ? (sort === "asc" ? "ascending" : "descending") : undefined}
                  onPointerDown={(e) => colDown(e, c)}
                  onDoubleClick={(e) => headDouble(e, c)}
                >
                  {can ? <button type="button" className="rt-grip" aria-label={`Move ${labelOf(c)} column. Use the left and right arrow keys.`} onKeyDown={(e) => gripKey(e, c)} /> : null}
                  {renaming === c ? (
                    <input
                      className="rt-input rt-headinput" autoFocus value={name} maxLength={60} placeholder={s.label}
                      aria-label="New name for this heading. Leave it blank for the original name."
                      onChange={(e) => setName(e.target.value)} onBlur={() => endRename(true)}
                      onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); endRename(true); } else if (e.key === "Escape") { e.preventDefault(); endRename(false); } }}
                    />
                  ) : s.sort ? (
                    <button type="button" className="rt-sort" title="Sort by date" onClick={(e) => sortClick(e, s.sort as string)}>
                      {labelOf(c)}<i aria-hidden="true">{sort === "asc" ? "↑" : sort === "desc" ? "↓" : "↕"}</i>
                    </button>
                  ) : labelOf(c)}
                  {can ? <span className="rt-resize" title="Drag to change the width. Double-click to go back to the normal width." /> : null}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {shown.length ? shown.map((r) => {
            const k = rowKey(r);
            return (
              <tr key={k} data-id={k} className={dragRow === k ? "rt-rowdragging" : ""}>
                {spec.actions ? (
                  <td className="rt-rowtools">
                    {can && onReorder ? (
                      <button
                        type="button" className="rt-rowgrip" title="Drag to move this row up or down"
                        aria-label={`Move ${k} up or down. Use the up and down arrow keys.`}
                        onPointerDown={(e) => rowDown(e, k)} onKeyDown={(e) => rowKeyMove(e, k)}
                      />
                    ) : null}
                    {tools ? tools(r) : null}
                  </td>
                ) : null}
                {order.map((c) => cloneElement(cell(c, r) as React.ReactElement<Record<string, unknown>>, { key: c, "data-col": c }))}
              </tr>
            );
          }) : <tr><td colSpan={span} className="rt-muted">Nothing matches this filter yet.</td></tr>}
        </tbody>
        {foot ? <tfoot><tr><td className="rt-addrow" colSpan={span}>{foot}</td></tr></tfoot> : null}
      </table>
    </div>
  );
}

/* The tape: daily close against the trust value, volume underneath, each live item marked. */
function Tape({ prices, trust, marks, notes }: { prices: Row[]; trust: number | null; marks: Reaction[]; notes: Row[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(900);
  const [tip, setTip] = useState<{ x: number; y: number; lines: string[]; dot?: [number, number] } | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setW(Math.max(300, el.clientWidth));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const rows = useMemo(() => sortedPrices(prices).map((p) => ({ ...p, t: Date.parse(`${p.d}T00:00:00Z`) })), [prices]);
  if (rows.length < 2) return <div className="rt-chart" ref={box}><p className="rt-muted">No prices yet.</p></div>;

  const m = { r: 14, b: 26, l: 52 }, ph = 200, gap = 18;
  const t0 = rows[0].t, t1 = rows[rows.length - 1].t;
  const x = (t: number) => m.l + ((t - t0) / (t1 - t0)) * (W - m.l - m.r);
  /* Labels for the releases sit in lanes above the plot so they do not run into each other. */
  const lanes: [number, number][][] = [];
  const placed = marks.map((e) => {
    const t = Date.parse(`${e.date}T00:00:00Z`);
    return { e, t, r: rows.find((r) => r.d >= e.date) };
  }).filter((k) => k.t >= t0 && k.t <= t1).sort((a, b) => a.t - b.t).map((k) => {
    const label = `${k.e.kind} · ${k.e.short || k.e.title.slice(0, 24)}`;
    const len = label.length * 6.4, px = x(k.t);
    const flip = px + 16 + len > W - m.r;
    const a = flip ? px - 16 - len : px + 5, b = flip ? px - 5 : px + 16 + len;
    let lane = lanes.findIndex((l) => l.every(([p, q]) => b + 8 < p || a - 8 > q));
    if (lane < 0) { lanes.push([]); lane = lanes.length - 1; }
    lanes[lane].push([a, b]);
    return { ...k, label, px, flip, ly: 12 + lane * 14 };
  });
  const top = Math.max(44, 12 + lanes.length * 14 + 4), H = top + 296;
  const closes = rows.map((r) => r.c);
  const lo = Math.min(...closes, trust ?? Infinity) - 0.02, hi = Math.max(...closes, trust ?? -Infinity) + 0.02;
  const y = (v: number) => top + ph - ((v - lo) / (hi - lo)) * ph;
  const vmax = Math.max(...rows.map((r) => r.v), 1);
  const vy = (v: number) => H - m.b - Math.sqrt(v / vmax) * (H - m.b - (top + ph + gap));
  const bw = Math.max(1.5, Math.min(8, ((W - m.l - m.r) / rows.length) * 0.6));
  const ticks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4);
  const xn = Math.max(2, Math.floor(W / 130));
  const xticks = Array.from({ length: xn + 1 }, (_, i) => rows[Math.round(((rows.length - 1) * i) / xn)]);
  const noteOf = new Map(notes.filter((n) => n.reason).map((n) => [n.date, n.reason]));

  const hover = (ev: React.PointerEvent<SVGRectElement>) => {
    const b = ev.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const px = ((ev.clientX - b.left) / b.width) * W;
    const t = t0 + ((px - m.l) / (W - m.l - m.r)) * (t1 - t0);
    const r = rows.reduce((best, cur) => (Math.abs(cur.t - t) < Math.abs(best.t - t) ? cur : best), rows[0]);
    const why = noteOf.get(r.d);
    setTip({
      x: (x(r.t) / W) * b.width, y: (y(r.c) / H) * b.height, dot: [x(r.t), y(r.c)],
      lines: [day(r.d), `Close ${usd(r.c)}${trust ? ` · ${pct(r.c / trust - 1)} vs trust` : ""}`, `Volume ${int(r.v)}`, ...(why ? [`Why: ${why.length > 60 ? `${why.slice(0, 57)}…` : why}`] : [])],
    });
  };

  return (
    <div className="rt-chart" ref={box}>
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="BHAV daily close and volume">
        {ticks.map((v) => (
          <g key={v}>
            <line x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} className="rt-grid" />
            <text x={m.l - 8} y={y(v)} dy="0.32em" textAnchor="end">${v.toFixed(2)}</text>
          </g>
        ))}
        {trust ? (
          <g>
            <line x1={m.l} x2={W - m.r} y1={y(trust)} y2={y(trust)} className="rt-trust" />
            <text x={W - m.r} y={y(trust) - 6} textAnchor="end">Trust ${trust.toFixed(2)}</text>
          </g>
        ) : null}
        {rows.map((r) => <rect key={r.d} x={x(r.t) - bw / 2} width={bw} y={vy(r.v)} height={H - m.b - vy(r.v)} rx={1} className="rt-vol" />)}
        <text x={m.l - 8} y={top + ph + gap + 4} textAnchor="end">Vol</text>
        <path className="rt-line" d={rows.map((r, i) => `${i ? "L" : "M"}${x(r.t).toFixed(1)},${y(r.c).toFixed(1)}`).join("")} />
        {xticks.map((r, i) => <text key={`${r.d}-${i}`} x={x(r.t)} y={H - 6} textAnchor="middle">{short(r.d)}</text>)}
        {tip?.dot ? <circle cx={tip.dot[0]} cy={tip.dot[1]} r={4} className="rt-hoverdot" /> : null}
        <rect x={m.l} y={0} width={W - m.l - m.r} height={H} fill="transparent" onPointerMove={hover} onPointerLeave={() => setTip(null)} />
        {placed.map((k) => {
          const col = KIND_COLOUR[k.e.kind] || "#8a8a85";
          return (
            <g key={k.e.id}>
              <line x1={k.px} x2={k.px} y1={k.ly + 4} y2={H - m.b} stroke={col} strokeWidth={1.25} strokeDasharray="3 3" />
              {k.r ? <circle cx={x(k.r.t)} cy={y(k.r.c)} r={4.5} className="rt-dot" stroke={col} /> : null}
              <text x={k.flip ? k.px - 16 : k.px + 16} y={k.ly} textAnchor={k.flip ? "end" : "start"} className="rt-marklabel">{k.label}</text>
              <rect x={k.flip ? k.px - 13 : k.px + 5} y={k.ly - 8} width={8} height={8} rx={2} fill={col} />
              <rect
                x={k.px - 7} y={0} width={14} height={H - m.b} fill="transparent"
                onPointerEnter={(ev) => {
                  const b = ev.currentTarget.ownerSVGElement!.getBoundingClientRect();
                  setTip({
                    x: (k.px / W) * b.width, y: (40 / H) * b.height,
                    lines: [
                      `${k.e.kind} · ${k.e.category || ""} · ${day(k.e.date)}`,
                      k.e.title.length > 60 ? `${k.e.title.slice(0, 57)}…` : k.e.title,
                      `Retail ${k.e.n.retail ?? "—"} · Algo ${k.e.n.algo ?? "—"} · Arb ${k.e.n.arb ?? "—"} · Total ${k.e.n.total ?? "—"}`,
                      ...(k.e.day_price != null ? [`Day ${usd(k.e.day_price)} · ${int(k.e.day_vol || 0)} shares`] : []),
                    ],
                  });
                }}
                onPointerLeave={() => setTip(null)}
              />
            </g>
          );
        })}
      </svg>
      {tip ? (
        <div className="rt-tip" style={{ left: Math.min(Math.max(0, tip.x + 12), Math.max(0, W - 280)), top: tip.y + 10 }}>
          {tip.lines.map((l, i) => <div key={i}>{l}</div>)}
        </div>
      ) : null}
    </div>
  );
}

/* Every field of a draft or a live item, the ones no column shows included. */
type Field = [col: string, label: string, type: "text" | "date" | "score" | "kind" | "category" | "stage" | "signal" | "area" | "url", span?: boolean];
const FORM: Record<"drafts" | "events", Field[]> = {
  drafts: [
    ["kind", "Type", "kind"], ["category", "Category", "category"], ["status", "Status", "text"],
    ["writing", "What we are writing", "text", true], ["takeaway", "Reader takeaway", "area", true],
    ["owner", "Owner", "text"], ["publish_with", "Publishing with, team or person", "text"], ["publish_date", "Publish by", "date"],
    ["link", "OneDrive link", "url", true], ["file", "Local file", "text", true],
    ["retail", "Retail, predicted", "score"], ["algo", "Algo, predicted", "score"], ["arb", "Arb, predicted", "score"],
    ["note", "Notes", "area", true],
  ],
  events: [
    ["date", "Date posted", "date"], ["kind", "Type", "kind"], ["category", "Category", "category"],
    ["title", "Item title", "text", true], ["short", "Short label on chart", "text"], ["channel", "Channel", "text"],
    ["link", "Link", "url", true], ["stage", "Deal stage", "stage"],
    ["retail", "Retail, 0 to 100", "score"], ["algo", "Algo, 0 to 100", "score"], ["arb", "Arb, 0 to 100", "score"],
    ["signal_override", "Signal override", "signal"], ["confidence", "Confidence", "text"],
    ["note", "Why this score", "area", true],
  ],
};
type Panel = { set: "drafts" | "events"; id: string; from: { set: string; id: string } | null; values: Row };

export default function ReceptionTracker({ view, push, go }: { view: "drafts" | "posted"; push: Push; go: (tab: string) => void }) {
  const [d, setD] = useState<Data | null>(null);
  const [failed, setFailed] = useState("");
  const [kind, setKind] = useState("");
  const [cat, setCat] = useState("");
  const [panel, setPanel] = useState<Panel | null>(null);
  const [notes, setNotes] = useState<Record<string, Note>>({});
  const [sorts, setSorts] = useState<Record<string, string>>({});
  const [full, setFull] = useState<Record<string, boolean>>({});
  const [fetching, setFetching] = useState(false);
  const busy = useRef(false);

  const load = useCallback(() => api<Data>("/api/ir/tracker").then((r) => { setD(r); setFailed(""); }).catch((e) => setFailed((e as Error).message)), []);
  useEffect(() => { void load(); }, [load]);

  /* What the last change to a table was, with its Undo. A move's Undo sits on two tables and
     ends for both as soon as either one changes. */
  const say = useCallback((set: string, text: string, undo?: Undo) => {
    setNotes((n) => {
      const next = { ...n, [set]: { text, undo } };
      const old = n[set]?.undo;
      if (old?.pair && old !== undo) for (const s of old.pair) if (s !== set && next[s]?.undo === old) next[s] = { text: next[s].text };
      return next;
    });
  }, []);

  const act = useCallback(async <T,>(body: Record<string, unknown>): Promise<T | null> => {
    try {
      const r = await postJson<T>("/api/ir/tracker", body);
      await load();
      return r;
    } catch (e) { push((e as Error).message, "bad"); return null; }
  }, [load, push]);

  const live = useMemo(() => (d ? reactions(d.events, d.prices) : []), [d]);
  const heavy = useMemo(() => (d ? spikes(d.prices, d.events, d.volume_notes) : []), [d]);
  const valueOf = useCallback((r: Row, col: string) => String(r[col] ?? ""), []);
  const spikeValue = useCallback((r: Spike, col: string) => String((r as unknown as Record<string, unknown>)[col] ?? ""), []);
  if (!d) return failed ? <div className="ir-notice bad">{failed} <button type="button" className="btn small" onClick={load}>Try again</button></div> : <div className="wk-skeleton" />;

  const can = d.can_edit;
  const layout = d.layout || emptyLayout();
  const cats = [...new Set([...CATEGORIES.map((c) => c[0]), ...[...d.drafts, ...d.ideas, ...d.events].map((r) => r.category).filter(Boolean)])];
  const passes = (r: Row) => (!kind || r.kind === kind) && (!cat || r.category === cat);
  const listOf = (set: string) => (d as unknown as Record<string, Row[]>)[set] || [];

  const restore = async (sets: Record<string, Row[]>, said: string) => {
    if (await act({ action: "restore", sets })) for (const s of Object.keys(sets)) say(s, said);
  };
  const saveCell = (set: string, id: string) => (col: string) => async (v: string) => {
    say(set, "Saving");
    say(set, (await act({ action: "save", set, id, values: { [col]: v } })) ? "Saved" : "Not saved.");
  };
  const remove = async (set: string, id: string) => {
    const before = listOf(set);
    if (!(await act({ action: "delete", set, id }))) { say(set, `${id} was not deleted because the save failed. Please try again.`); return; }
    if (panel && panel.set === set && panel.id === id) setPanel(null);
    say(set, `${id} deleted`, { run: () => void restore({ [set]: before }, "Row restored") });
  };
  const moved = (from: string, id: string, to: string, row: Row, before: Record<string, Row[]>) => {
    const undo: Undo = { pair: [from, to], run: () => void restore(before, "Move undone.") };
    say(from, `${id} moved to ${SET_NAME[to]} as ${row.id}.`, undo);
    say(to, `${row.id} added from ${SET_NAME[from]}.`, undo);
  };
  const startPosted = (from: string, row: Row) => {
    go("posted");
    setPanel({ set: "events", id: "", from: { set: from, id: row.id }, values: postedDefaults(from, row) });
    say("events", `Add the date and live link, then Save to move ${row.id} here.`);
  };
  const move = async (from: string, r: Row, to: string) => {
    if (!to || busy.current) return;
    /* Posted holds published items only and its price windows use the real date, so moving there goes through the Posted form. */
    if (to === "events") { startPosted(from, r); return; }
    busy.current = true;
    const before = { [from]: listOf(from), [to]: listOf(to) };
    const res = await act<{ row: Row }>({ action: "move", set: from, id: r.id, to });
    if (res) moved(from, r.id, to, res.row, before);
    else say(from, `${r.id} was not moved because the save failed. Please try again.`);
    busy.current = false;
  };
  const reorder = async (set: string, id: string, beforeId: string | null) => {
    const before = listOf(set);
    const ids = before.map((r) => r.id).filter((i) => i !== id);
    const at = beforeId ? ids.indexOf(beforeId) : -1;
    ids.splice(at < 0 ? ids.length : at, 0, id);
    if (ids.every((i, n) => i === before[n].id)) return;
    if (await act({ action: "order", set, ids })) say(set, `${id} moved.`, { run: () => void restore({ [set]: before }, "Row moved back.") });
    else say(set, `${id} was not moved because the save failed. Please try again.`);
  };
  const addRow = async (set: "drafts" | "ideas") => {
    const res = await act<{ row: Row }>({ action: "save", set, id: "", values: { kind: kind || "PR", category: cat, ...(set === "drafts" ? { status: "Draft" } : {}) } });
    if (!res) return;
    say(set, `${res.row.id} added`);
    setTimeout(() => document.querySelector<HTMLElement>(`td[data-cell="${set}|${res.row.id}|writing"]`)?.click(), 80);
  };

  /* A change to a table's columns shows at once and is saved for everybody. */
  const layoutChange = (table: TableId) => async (patch: Partial<Layout>, said: string, back?: Partial<Layout>) => {
    const set = TABLES[table].set, was = layout;
    setD((cur) => (cur ? { ...cur, layout: merged(cur.layout || emptyLayout(), patch) } : cur));
    say(set, "Saving");
    try {
      await postJson("/api/ir/tracker", { action: "layout", patch });
      say(set, said, back ? { run: () => void layoutChange(table)(back, said === "Heading changed." ? "Heading changed back." : said === "Column moved." ? "Column moved back." : said) } : undefined);
    } catch (e) {
      setD((cur) => (cur ? { ...cur, layout: was } : cur));
      say(set, `That change was not saved: ${(e as Error).message}`);
    }
  };
  const resetColumns = (table: TableId) => {
    const zero = Object.fromEntries(Object.keys(layout.widths[table] || {}).map((c) => [c, 0]));
    void layoutChange(table)({ order: { [table]: baseOf(table) }, widths: { [table]: zero } }, "Columns reset.", { order: { [table]: tidy(table, layout.order[table]) }, widths: { [table]: layout.widths[table] || {} } });
  };

  const bar = (table: TableId, withText = true) => {
    const set = TABLES[table].set, note = notes[set];
    return (
      <div className="rt-notes">
        {withText ? <button type="button" className="rt-btn rt-rowedit" onClick={() => setFull((f) => ({ ...f, [table]: !f[table] }))}>{full[table] ? "Show less" : "Show full text"}</button> : null}
        {can && customised(layout, table) ? <button type="button" className="rt-btn rt-rowedit" onClick={() => resetColumns(table)}>Reset columns</button> : null}
        <span className="rt-msg" role="status">
          {note?.text || ""}
          {note?.undo ? <button type="button" className="rt-btn rt-rowedit rt-undo" onClick={() => note.undo?.run()}>Undo</button> : null}
        </span>
      </div>
    );
  };
  const rowTools = (set: string) => (r: Row) => (can ? (
    <>
      <select className="rt-btn rt-rowedit" aria-label={`Move ${r.id} to`} value="" onChange={(e) => void move(set, r, e.target.value)}>
        <option value="">Move to…</option>
        {set !== "ideas" ? <option value="ideas">Brainstorming</option> : null}
        {set !== "drafts" ? <option value="drafts">Drafts</option> : null}
        {set !== "events" ? <option value="events">Posted</option> : null}
      </select>
      {set !== "ideas" ? <button type="button" className="rt-btn rt-rowedit" onClick={() => { setPanel({ set: set as "drafts" | "events", id: r.id, from: null, values: { ...r } }); say(set, ""); }}>More</button> : null}
      <button type="button" className="rt-btn rt-rowedit rt-del" onClick={() => void remove(set, r.id)}>Delete</button>
    </>
  ) : null);

  /* ---- the full form: More on a row, Add item, and a line on its way to Posted ---- */
  const panelSave = async () => {
    if (!panel || busy.current) return;
    busy.current = true;
    const { set, id, from, values } = panel;
    const sent = Object.fromEntries(FORM[set].map(([c]) => [c, values[c] ?? ""]));
    if (from) {
      const before = { [from.set]: listOf(from.set), [set]: listOf(set) };
      const res = await act<{ row: Row }>({ action: "move", set: from.set, id: from.id, to: set, values: sent });
      if (res) { moved(from.set, from.id, set, res.row, before); setPanel(null); }
    } else if (await act({ action: "save", set, id, values: sent })) {
      say(set, "Saved");
      setPanel(null);
    }
    busy.current = false;
  };
  const panelCancel = () => {
    if (!panel) return;
    const from = panel.from;
    say(panel.set, from && listOf(from.set).some((r) => r.id === from.id) ? `${from.id} stayed in ${SET_NAME[from.set]}.` : "");
    setPanel(null);
  };
  /* A draft going live: what is typed in the form is saved first, so nothing is left behind. */
  const promote = async () => {
    if (!panel || panel.set !== "drafts" || !panel.id) return;
    const sent = Object.fromEntries(FORM.drafts.map(([c]) => [c, panel.values[c] ?? ""]));
    const res = await act<{ row: Row }>({ action: "save", set: "drafts", id: panel.id, values: sent });
    if (res) startPosted("drafts", res.row);
  };
  const form = (set: "drafts" | "events") => {
    if (!panel || panel.set !== set) return null;
    const put = (col: string, v: string) => setPanel({ ...panel, values: { ...panel.values, [col]: v } });
    const v = (col: string) => panel.values[col] || "";
    return (
      <div className="rt-edit">
        <strong>{panel.from ? `Move ${panel.from.id} to Posted` : panel.id ? `Edit ${panel.id}` : "Add a live item"}</strong>
        <div className="rt-fields">
          <label>ID<input readOnly value={panel.id || (panel.from ? "Given when saved" : "New")} /></label>
          {FORM[set].map(([col, label, type, span]) => (
            <label key={col} className={span ? "span" : ""}>{label}
              {type === "kind" || type === "stage" || type === "signal" ? (
                <select value={v(col)} onChange={(e) => put(col, e.target.value)}>
                  {type === "signal" ? <option value="">None</option> : !v(col) ? <option value="">Choose</option> : null}
                  {(type === "kind" ? KINDS : type === "stage" ? STAGES : SIGNALS).map((o) => <option key={o}>{o}</option>)}
                </select>
              ) : type === "area" ? (
                <textarea value={v(col)} onChange={(e) => put(col, e.target.value)} />
              ) : (
                <input
                  type={type === "date" ? "date" : type === "score" ? "number" : "text"} min={type === "score" ? 0 : undefined} max={type === "score" ? 100 : undefined}
                  list={type === "category" ? "rt-cats" : undefined}
                  placeholder={type === "url" ? (set === "drafts" ? "Paste the link from Share or Copy link in OneDrive" : "https://") : undefined}
                  value={v(col)} onChange={(e) => put(col, e.target.value)}
                />
              )}
            </label>
          ))}
        </div>
        <datalist id="rt-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
        <div className="rt-actions">
          <button type="button" className="btn primary small" onClick={() => void panelSave()}>Save</button>
          <button type="button" className="btn small" onClick={panelCancel}>Cancel</button>
          {set === "drafts" && panel.id ? <button type="button" className="btn small" onClick={() => void promote()}>Move to Posted</button> : null}
          {panel.id ? <button type="button" className="btn small rt-bad" onClick={() => void remove(set, panel.id)}>Delete</button> : null}
        </div>
      </div>
    );
  };

  const editable = (table: TableId, set: string, r: Row, col: string, extra: Partial<React.ComponentProps<typeof Cell>> = {}) => (
    <Cell value={r[col] || ""} canEdit={can} onSave={saveCell(set, r.id)(col)} cellKey={`${set}|${r.id}|${col}`} full={full[table]} cats={cats} {...extra} />
  );

  if (view === "drafts") {
    const drafts = d.drafts.filter(passes), ideas = d.ideas.filter(passes);
    const draftCell = (col: string, r: Row) => {
      const c = (extra?: Partial<React.ComponentProps<typeof Cell>>) => editable("pipeline", "drafts", r, col, extra);
      switch (col) {
        case "id": return <td className="rt-id">{r.id}</td>;
        case "publish_date": return c({ kind: "date", className: "nowrap" });
        case "status": return c({ className: "rt-status" });
        case "retail": case "algo": case "arb": return c({ kind: "score" });
        case "kind": return c({ kind: "kind", className: "nowrap" });
        case "category": return c({ kind: "category", className: "nowrap" });
        case "writing": return c({ kind: "long", className: "rt-title" });
        case "link": return c({ kind: "link", empty: r.file ? `Local file: ${r.file}` : "Add OneDrive link" });
        case "takeaway": case "note": return c({ kind: "long" });
        default: return c({ className: "nowrap" });
      }
    };
    const ideaCell = (col: string, r: Row) => {
      const c = (extra?: Partial<React.ComponentProps<typeof Cell>>) => editable("ideas", "ideas", r, col, extra);
      switch (col) {
        case "id": return <td className="rt-id">{r.id}</td>;
        case "kind": return c({ kind: "kind", className: "nowrap" });
        case "category": return c({ kind: "category", className: "nowrap" });
        case "writing": return c({ kind: "long", className: "rt-title" });
        case "brainstorming": return c({ kind: "long", className: "rt-brain" });
        case "takeaway": case "note": return c({ kind: "long" });
        default: return c({ className: "nowrap" });
      }
    };
    return (
      <div className="rt">
        <section className="rt-sec">
          <h2>Drafts and what we are working on</h2>
          <div className="rt-tools">
            <Filters kind={kind} setKind={setKind} cat={cat} setCat={setCat} cats={cats} />
            {bar("pipeline")}
          </div>
          {form("drafts")}
          <DataTable
            id="pipeline" rows={drafts} rowKey={(r) => r.id} value={valueOf} cell={draftCell} tools={rowTools("drafts")}
            can={can} layout={layout} onLayout={layoutChange("pipeline")}
            sort={sorts.pipeline || ""} setSort={(s) => setSorts((x) => ({ ...x, pipeline: s }))}
            onReorder={(id, before) => void reorder("drafts", id, before)} onBlocked={() => say("drafts", "Turn off the date sort first, then drag the row.")}
            foot={can ? <button type="button" className="rt-btn" onClick={() => void addRow("drafts")}>+ Add row</button> : null}
          />
        </section>

        <section className="rt-sec">
          <h2>Brainstorming</h2>
          <p className="rt-note">Ideas we haven&apos;t started writing. Nothing here is a plan yet. When we decide to write one, Move to on its row sends it to Drafts, and it can come back with everything it had. The type and category filters above apply to this table too.</p>
          <div className="rt-tools">{bar("ideas")}</div>
          <DataTable
            id="ideas" rows={ideas} rowKey={(r) => r.id} value={valueOf} cell={ideaCell} tools={rowTools("ideas")}
            can={can} layout={layout} onLayout={layoutChange("ideas")} sort="" setSort={() => undefined}
            onReorder={(id, before) => void reorder("ideas", id, before)}
            foot={can ? <button type="button" className="rt-btn" onClick={() => void addRow("ideas")}>+ Add idea</button> : null}
          />
        </section>
      </div>
    );
  }

  const k = kpi(d.prices, d.facts, d.events);
  const trust = trustPerShare(d.facts);
  const posted = live.filter(passes);
  const price = (p: number | null, ret: number | null, open: boolean) => (
    <td className={`num ${p == null ? "rt-muted" : ret != null && ret > 0 ? "up" : ret != null && ret < 0 ? "down" : ""} ${open && p != null ? "open" : ""}`} title={ret != null ? `${pct(ret)} from the last close before the release` : undefined}>{p == null ? "—" : usd(p)}</td>
  );
  const vol = (v: number | null, open: boolean) => <td className={`num ${v == null ? "rt-muted" : ""} ${open ? "open" : ""}`}>{v == null ? "—" : int(v)}</td>;
  const trackerCell = (col: string, r: Reaction) => {
    const c = (extra?: Partial<React.ComponentProps<typeof Cell>>) => editable("tracker", "events", r, col, extra);
    switch (col) {
      case "id": return <td className="rt-id">{r.id}</td>;
      case "date": return c({ kind: "date", className: "nowrap" });
      case "kind": return c({ kind: "kind", className: "nowrap" });
      case "category": return c({ kind: "category", className: "nowrap" });
      case "title": return c({ kind: "long", className: "rt-title" });
      case "link": return c({ kind: "link" });
      case "retail": return c({ kind: "score", sig: r.sig.retail });
      case "algo": return c({ kind: "score", sig: r.sig.algo });
      case "arb": return c({ kind: "score", sig: r.sig.arb });
      case "total": return <td className="num"><Pill score={r.n.total} sig={r.sig.total} /></td>;
      case "day_price": return price(r.day_price, r.day_ret, false);
      case "day_vol": return vol(r.day_vol, false);
      case "week_price": return price(r.week_price, r.week_ret, r.week_open);
      case "week_vol": return vol(r.week_vol, r.week_open);
      case "month_price": return price(r.month_price, r.month_ret, r.month_open);
      case "month_vol": return vol(r.month_vol, r.month_open);
      case "note": return c({ kind: "long" });
      default: return c();
    }
  };
  const noteSave = (date: string, col: string) => async (v: string) => {
    say("volume_notes", (await act({ action: "save", set: "volume_notes", id: date, values: { [col]: v } })) ? "Saved" : "Not saved.");
  };
  const spikeCell = (col: string, r: Spike) => {
    switch (col) {
      case "date": return <td className="nowrap">{day(r.date)}</td>;
      case "volume": return <td className="num">{int(r.volume)}</td>;
      case "close": return <td className="num">{usd(r.close)}</td>;
      case "nearest": return <td className={r.nearest ? "" : "rt-muted"}>{r.nearest || "None logged"}</td>;
      case "reason": return <Cell value={r.reason} kind="long" full empty={can ? "Add reason" : "—"} canEdit={can} onSave={noteSave(r.date, "reason")} className="rt-reason" />;
      default: return <Cell value={r.source} kind="link" empty={can ? "Add link" : "—"} canEdit={can} onSave={noteSave(r.date, "source")} />;
    }
  };

  return (
    <div className="rt">
      {k ? (
        <>
          <p className="rt-take">
            BHAV last closed at <b>{usd(k.close)}</b> on <b>{day(k.last_date)}</b>{k.premium != null ? <>, <b>{pct(k.premium)}</b> against the trust</> : null}, on <b>{int(k.avg_vol20)}</b> shares a day.
            Each published PR, filing and blog post gets one row: its retail, algo and arb sentiment from the trader-reception scorecard, and what BHAV&apos;s price and volume did over the next day, week and month.
          </p>
          <div className="rt-tiles">
            <div className="rt-tile"><span className="rt-lab">BHAV last close</span><span className="rt-big">{usd(k.close)}</span><span className="rt-sub">Day volume {int(k.last_vol)} shares</span></div>
            <div className="rt-tile"><span className="rt-lab">Price vs trust</span><span className="rt-big">{k.premium != null ? pct(k.premium) : "—"}</span><span className="rt-sub">{k.trust ? `Trust ${usd(k.trust)} a share at 30 Jun 2026` : "No trust figure"}</span></div>
            <div className="rt-tile"><span className="rt-lab">Avg daily volume</span><span className="rt-big">{int(k.avg_vol20)}</span><span className="rt-sub">Last 20 trading days</span></div>
            <div className="rt-tile"><span className="rt-lab">Items published</span><span className="rt-big">{k.published}</span><span className="rt-sub">Latest {k.latest || "—"}</span></div>
          </div>
        </>
      ) : null}

      <section className="rt-sec">
        <h2>Release tracker</h2>
        <p className="rt-note">Sentiment is 0 to 100 per crowd: 70 and up reads as BUY, 45 to 69 HOLD, under 45 SELL. Total weights arb 50, algo 25, retail 25 before the vote (S0 to S5) and retail 40, algo 40, arb 20 after it. Price is BHAV&apos;s close on the release day and at the end of the week and month, green or red against the last close before the release. Volume is every share traded in that window, added up. Week is 7 days and month is 30 days, counted from the release day.</p>
        <div className="rt-tools">
          <Filters kind={kind} setKind={setKind} cat={cat} setCat={setCat} cats={cats} />
          {can ? <button type="button" className="rt-btn" onClick={() => { setPanel({ set: "events", id: "", from: null, values: { kind: kind || "PR", category: cat, stage: "Pre-deal" } }); say("events", ""); }}>Add item</button> : null}
          {bar("tracker")}
        </div>
        {form("events")}
        <DataTable
          id="tracker" rows={posted} rowKey={(r) => r.id} value={valueOf} cell={trackerCell} tools={rowTools("events")}
          can={can} layout={layout} onLayout={layoutChange("tracker")}
          sort={sorts.tracker || ""} setSort={(s) => setSorts((x) => ({ ...x, tracker: s }))}
          onReorder={(id, before) => void reorder("events", id, before)} onBlocked={() => say("events", "Turn off the date sort first, then drag the row.")}
        />
        <div className="rt-legend">
          <span><span className="rt-pill s-BUY">70+</span> BUY</span>
          <span><span className="rt-pill s-HOLD">45–69</span> HOLD</span>
          <span><span className="rt-pill s-SELL">&lt;45</span> SELL</span>
          <span><span className="open">italic</span> window still open, value so far</span>
        </div>
      </section>

      <section className="rt-sec">
        <h2>BHAV tape with releases marked</h2>
        <p className="rt-note">Daily close against the trust value, with volume underneath. A day with no trades shows zero volume at the last traded price. Each published item is marked on the day it went out, with a dot where BHAV closed that day. Hover a marker for the item and its scores.</p>
        <div className="rt-legend">
          {KINDS.map((x) => <span key={x}><i className="rt-key" style={{ borderColor: KIND_COLOUR[x] }} />{x}</span>)}
          <span><i className="rt-key dashed" />Trust value</span>
        </div>
        <div className="rt-card"><Tape prices={d.prices} trust={trust} marks={posted} notes={d.volume_notes} /></div>
      </section>

      <section className="rt-sec">
        <h2>Biggest volume days</h2>
        <p className="rt-note">Heavy days with no logged item nearby are flow you can&apos;t explain yet. Write what you think drove the day under Reason, and link the evidence under Source. Reasons also show on the chart when you hover that day.</p>
        <div className="rt-tools">{bar("spikes", false)}</div>
        <DataTable
          id="spikes" rows={heavy} rowKey={(r) => r.date} value={spikeValue} cell={spikeCell}
          can={can} layout={layout} onLayout={layoutChange("spikes")}
          sort={sorts.spikes || ""} setSort={(s) => setSorts((x) => ({ ...x, spikes: s }))}
        />
      </section>

      <p className="rt-note">
        Only items that are live are listed under Posted. Prices: Nasdaq&apos;s daily history for BHAV, to {k ? day(k.last_date) : "—"}, updated by Traction on its own a few times a day
        {d.prices_state?.checked_at ? ` (last checked ${new Date(d.prices_state.checked_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })})` : ""}.
        {d.prices_state?.error ? <b className="down"> The last check failed: {d.prices_state.error}.</b> : null}{" "}
        {can ? (
          <button
            type="button" className="rt-btn" disabled={fetching}
            onClick={async () => {
              setFetching(true);
              try {
                const r = await postJson<{ added: number; changed: number }>("/api/ir/tracker", { action: "prices" });
                push(r.added || r.changed ? `Prices updated: ${r.added} new day${r.added === 1 ? "" : "s"}, ${r.changed} corrected` : "Prices are already up to date");
                await load();
              } catch (e) { push((e as Error).message, "bad"); }
              setFetching(false);
            }}
          >{fetching ? "Checking…" : "Update prices now"}</button>
        ) : null}{" "}
        Trust and deadline: BHAV 10-Q for the quarter to 30 Jun 2026. Edits save straight to Traction, and the price and volume windows recalculate from the new rows.
      </p>
    </div>
  );
}
