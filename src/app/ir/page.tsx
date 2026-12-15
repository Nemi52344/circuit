"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { api, postJson, downloadText } from "@/lib/api";
import { Empty, Modal, useToast } from "@/components/ui";
import { SectionTabs, useTab } from "@/components/SectionTabs";
import {
  RELEASE_STAGES, INVESTOR_TYPES, INVESTOR_STAGES, TOUCH_KINDS, EVENT_KINDS, EVENT_STATUS, labelOf, isPast, toCsv,
  type Coverage, type Release, type Investor, type IrEvent, type IrTask,
} from "@/lib/irshared";
import ReceptionTracker from "./ReceptionTracker";
import "./ir.css";

type Data = { releases: Release[]; investors: Investor[]; events: IrEvent[]; tasks: IrTask[]; people: string[]; can_edit: boolean };

const TABS = [
  /* The reception tracker comes first: what is being written, and how what went out was received. */
  { key: "drafts", label: "Drafts & plan" },
  { key: "posted", label: "Posted" },
  { key: "press", label: "Release board" },
  { key: "investors", label: "Investors" },
  { key: "filings", label: "Filings & dates" },
  { key: "tasks", label: "Tasks" },
];

const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/* A plain YYYY-MM-DD read as a day on this computer, not as midnight in London. */
const asDate = (day: string) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const showDay = (day: string) => (day ? asDate(day).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "No date");
const monthName = (ym: string, year = false) => asDate(`${ym}-01`).toLocaleDateString("en-IN", year ? { month: "long", year: "numeric" } : { month: "long" });
const CLOSED_INVESTOR = ["committed", "passed"];
const OPEN_EVENT = ["upcoming", "in_progress"];
const TASK_WORD: Record<string, string> = { planned: "To do", doing: "Doing", blocked: "Stuck", done: "Done" };

/* Press releases, investors, filings and the PR and IR work from the Work board, in one place.
   Everything is typed in by the team. Only an Admin or a Marketing Manager can change it. */
export default function IrPage() {
  const [tab, setTab] = useTab(TABS, "drafts");
  const [d, setD] = useState<Data | null>(null);
  const [failed, setFailed] = useState("");
  const { push, view } = useToast();
  const today = localDay();

  const [relOpen, setRelOpen] = useState<string | null>(null);   // an id, or "new"
  const [invOpen, setInvOpen] = useState<string | null>(null);
  const [evOpen, setEvOpen] = useState<string | null>(null);
  const [relView, setRelView] = useState<"board" | "list">("board");
  const [month, setMonth] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [fStage, setFStage] = useState("");
  const [fType, setFType] = useState("");
  const [fOwner, setFOwner] = useState("");
  const [lateOnly, setLateOnly] = useState(false);

  const load = useCallback(() => api<Data>("/api/ir").then((x) => { setD(x); setFailed(""); }).catch((e: Error) => { setFailed(e.message); }), []);
  useEffect(() => { load(); }, [load]);

  /* Save, then read everything again, so what is on screen is what is stored. */
  const save = useCallback(async (body: Record<string, unknown>, said = "Saved"): Promise<boolean> => {
    try { await postJson("/api/ir", body); await load(); if (said) push(said, "ok"); return true; }
    catch (e) { push((e as Error).message, "bad"); await load(); return false; }
  }, [load, push]);

  const remove = useCallback(async (what: string, id: string, ask: string): Promise<boolean> => {
    if (!confirm(ask)) return false;
    try { await api(`/api/ir?what=${what}&id=${encodeURIComponent(id)}`, { method: "DELETE" }); await load(); push("Deleted", "ok"); return true; }
    catch (e) { push((e as Error).message, "bad"); return false; }
  }, [load, push]);

  const releases = useMemo(() => d?.releases ?? [], [d]);
  const investors = useMemo(() => d?.investors ?? [], [d]);
  const events = useMemo(() => d?.events ?? [], [d]);
  const tasks = useMemo(() => d?.tasks ?? [], [d]);

  /* The months that have a release in them, and always this one. */
  const months = useMemo(() => {
    const set = new Set<string>([today.slice(0, 7)]);
    for (const r of releases) if (r.target_date) set.add(r.target_date.slice(0, 7));
    return [...set].sort().map((ym) => {
      const mine = releases.filter((r) => r.target_date.startsWith(ym));
      const published = mine.filter((r) => r.status === "published").length;
      return { ym, planned: mine.length - published, published };
    });
  }, [releases, today]);

  const investorLate = useCallback((i: Investor) => !CLOSED_INVESTOR.includes(i.stage) && isPast(i.next_step_date, today), [today]);
  const eventLate = useCallback((e: IrEvent) => OPEN_EVENT.includes(e.status) && isPast(e.due_date, today), [today]);

  if (!d) {
    return (
      <div className="stack wk ir">
        {view}
        <SectionTabs title="PR & IR" tabs={TABS} active={tab} onPick={setTab} />
        {failed ? <div className="ir-notice bad">{failed} <button type="button" className="btn small" onClick={load}>Try again</button></div> : <div className="wk-skeleton" />}
      </div>
    );
  }

  const canEdit = d.can_edit;
  const ownersFor = (current: string) => (current && !d.people.includes(current) ? [current, ...d.people] : d.people);

  /* ---------------- press releases ---------------- */

  const shownReleases = month ? releases.filter((r) => r.target_date.startsWith(month)) : releases;
  const thisMonth = months.find((m) => m.ym === today.slice(0, 7));

  const moveRelease = (r: Release, status: string) => {
    if (r.status === status) return;
    setD((cur) => (cur ? { ...cur, releases: cur.releases.map((x) => (x.id === r.id ? { ...x, status } : x)) } : cur));
    save({ what: "release", id: r.id, status }, `Moved to ${labelOf(RELEASE_STAGES, status)}`);
  };

  const dropZone = (key: string) => ({
    onDragOver: (e: React.DragEvent) => { if (!canEdit) return; e.preventDefault(); setOver(key); },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const id = e.dataTransfer.getData("text/plain") || dragId;
      const r = releases.find((x) => x.id === id);
      setDragId(null); setOver(null);
      if (r && canEdit) moveRelease(r, key);
    },
  });

  const releaseCard = (r: Release) => {
    const late = r.status !== "published" && isPast(r.target_date, today);
    return (
      <div key={r.id} className={`wk-card ir-card ${dragId === r.id ? "is-drag" : ""}`} draggable={canEdit}
        onDragStart={(e) => { setDragId(r.id); e.dataTransfer.setData("text/plain", r.id); e.dataTransfer.effectAllowed = "move"; }}
        onDragEnd={() => { setDragId(null); setOver(null); }}
        onClick={() => setRelOpen(r.id)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") setRelOpen(r.id); }}>
        <div className="wk-card-body">
          <div className="wk-title">{r.title}</div>
          {r.summary ? <p className="ir-sum">{r.summary}</p> : null}
          <div className="wk-meta">
            <span className={`wk-due ${late ? "late" : ""}`}>{late ? `Was due ${showDay(r.target_date)}` : showDay(r.target_date)}</span>
            {r.owner ? <span className="wk-flag">{r.owner}</span> : null}
            {r.outlet ? <span className="wk-flag">{r.outlet}</span> : null}
            {r.coverage.length ? <span className="wk-flag ir-cov">{r.coverage.length} coverage</span> : null}
          </div>
        </div>
      </div>
    );
  };

  const exportReleases = () => downloadText("﻿" + toCsv(
    ["Title", "Summary", "Target date", "Stage", "Wire / outlet", "Link", "Owner", "Notes", "Coverage"],
    shownReleases.map((r) => [r.title, r.summary, r.target_date, labelOf(RELEASE_STAGES, r.status), r.outlet, r.link, r.owner, r.notes,
      r.coverage.map((c) => [c.outlet, c.url].filter(Boolean).join(" ")).join(" | ")]),
  ), `press-releases-${today}.csv`, "text/csv");

  const press = (
    <>
      <div className="ir-bar">
        <p className="ir-lede">
          {thisMonth && thisMonth.planned + thisMonth.published
            ? <><b>{thisMonth.planned}</b> planned for {monthName(thisMonth.ym)}, <b>{thisMonth.published}</b> published.</>
            : <>Nothing planned for {monthName(today.slice(0, 7))} yet.</>}
        </p>
        <div className="ir-actions">
          <div className="seg small" role="group" aria-label="How to show the releases">
            <button type="button" className={relView === "board" ? "on" : ""} onClick={() => setRelView("board")}>Board</button>
            <button type="button" className={relView === "list" ? "on" : ""} onClick={() => setRelView("list")}>List</button>
          </div>
          <button type="button" className="btn small" onClick={exportReleases} disabled={!shownReleases.length}>Export CSV</button>
          {canEdit ? <button type="button" className="btn small primary" onClick={() => setRelOpen("new")}>Add release</button> : null}
        </div>
      </div>

      <div className="ir-months" role="group" aria-label="Show one month">
        <button type="button" className={`ir-month ${month === "" ? "on" : ""}`} onClick={() => setMonth("")}><strong>All</strong><span>{releases.length} in total</span></button>
        {months.map((m) => (
          <button key={m.ym} type="button" className={`ir-month ${month === m.ym ? "on" : ""}`} onClick={() => setMonth(month === m.ym ? "" : m.ym)}>
            <strong>{monthName(m.ym, true)}</strong>
            <span>{m.planned} planned · {m.published} published</span>
          </button>
        ))}
      </div>

      {!releases.length ? (
        <Empty title="No press releases yet" hint={canEdit ? "Add the first one with “Add release”. It starts as an idea and you drag it along as it gets drafted, reviewed, wired and published." : "An Admin or a Marketing Manager can add the first one."} />
      ) : relView === "board" ? (
        <div className="ir-board">
          {RELEASE_STAGES.map((s) => {
            const col = shownReleases.filter((r) => r.status === s.key);
            return (
              <section key={s.key} className={`wk-col ${over === s.key ? "is-over" : ""}`} aria-label={s.label} {...dropZone(s.key)}>
                <header className="wk-col-head"><span className={`wk-dot ir-dot-${s.key}`} />{s.label}<span className="wk-count">{col.length}</span></header>
                <div className="wk-lane-body">{col.length ? col.map(releaseCard) : <p className="wk-empty">{canEdit ? "Drop a release here" : "Nothing here"}</p>}</div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="table-wrap ir-table">
          <table className="data">
            <thead><tr><th>Date</th><th>Release</th><th>Stage</th><th>Where it went</th><th>Owner</th><th>Coverage</th><th /></tr></thead>
            <tbody>
              {shownReleases.map((r) => {
                const late = r.status !== "published" && isPast(r.target_date, today);
                return (
                  <tr key={r.id} className={late ? "ir-late" : ""}>
                    <td className="ir-nowrap">{showDay(r.target_date)}{late ? <span className="wk-flag urgent ir-gap">Overdue</span> : null}</td>
                    <td className="strong">{r.title}{r.summary ? <span className="sub">{r.summary}</span> : null}</td>
                    <td>{canEdit ? (
                      <select className="select ir-inline" value={r.status} aria-label={`Stage of ${r.title}`} onChange={(e) => moveRelease(r, e.target.value)}>
                        {RELEASE_STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                      </select>
                    ) : labelOf(RELEASE_STAGES, r.status)}</td>
                    <td>{r.link ? <a className="ir-link" href={r.link} target="_blank" rel="noreferrer">{r.outlet || "Open link"} ↗</a> : r.outlet || "—"}</td>
                    <td>{r.owner || "—"}</td>
                    <td>{r.coverage.length || "—"}</td>
                    <td className="act"><button type="button" className="btn small ghost" onClick={() => setRelOpen(r.id)}>{canEdit ? "Edit" : "Open"}</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!shownReleases.length ? <p className="ir-none">Nothing in {monthName(month, true)}.</p> : null}
        </div>
      )}
    </>
  );

  /* ---------------- investors ---------------- */

  const needle = q.trim().toLowerCase();
  const shownInvestors = investors.filter((i) =>
    (!fStage || i.stage === fStage) && (!fType || i.type === fType) && (!fOwner || i.owner === fOwner) && (!lateOnly || investorLate(i)) &&
    (!needle || [i.name, i.firm, i.contact, i.next_step, i.notes].some((s) => s.toLowerCase().includes(needle))));
  const lateCount = investors.filter(investorLate).length;
  const investorOwners = [...new Set(investors.map((i) => i.owner).filter(Boolean))].sort();

  const exportInvestors = () => downloadText("﻿" + toCsv(
    ["Name", "Firm", "Type", "Stage", "Contact", "Last contact", "Next step", "Next step date", "Owner", "Notes", "Touches", "Latest touch"],
    shownInvestors.map((i) => [i.name, i.firm, i.type, labelOf(INVESTOR_STAGES, i.stage), i.contact, i.last_contact, i.next_step, i.next_step_date, i.owner, i.notes,
      i.touches.length, i.touches[0] ? `${i.touches[0].date} ${labelOf(TOUCH_KINDS, i.touches[0].kind)}: ${i.touches[0].note}` : ""]),
  ), `investors-${today}.csv`, "text/csv");

  const investorsTab = (
    <>
      <div className="ir-bar">
        <p className="ir-lede">
          {investors.length
            ? <><b>{investors.length}</b> {investors.length === 1 ? "investor" : "investors"}. {lateCount ? <span className="ir-warn"><b>{lateCount}</b> with a next step overdue.</span> : "No next step is overdue."}</>
            : "Who you are talking to, where each one stands, and what happens next."}
        </p>
        <div className="ir-actions">
          <button type="button" className="btn small" onClick={exportInvestors} disabled={!shownInvestors.length}>Export CSV</button>
          {canEdit ? <button type="button" className="btn small primary" onClick={() => setInvOpen("new")}>Add investor</button> : null}
        </div>
      </div>

      {investors.length ? (
        <div className="wk-filters">
          <input className="input wk-search" type="search" placeholder="Search name, firm, notes" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search investors" />
          <select className="select ir-filter" value={fStage} onChange={(e) => setFStage(e.target.value)} aria-label="Stage">
            <option value="">Every stage</option>
            {INVESTOR_STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <select className="select ir-filter" value={fType} onChange={(e) => setFType(e.target.value)} aria-label="Type">
            <option value="">Every type</option>
            {INVESTOR_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <select className="select ir-filter" value={fOwner} onChange={(e) => setFOwner(e.target.value)} aria-label="Owner">
            <option value="">Everyone</option>
            {investorOwners.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
          <label className="ir-check"><input type="checkbox" checked={lateOnly} onChange={(e) => setLateOnly(e.target.checked)} /> Overdue only</label>
        </div>
      ) : null}

      {!investors.length ? (
        <Empty title="No investors yet" hint={canEdit ? "Add the first one with “Add investor”. Then log each email, call or meeting against them so the history stays in one place." : "An Admin or a Marketing Manager can add the first one."} />
      ) : !shownInvestors.length ? (
        <Empty title="Nobody matches" hint="Clear the search or the filters." />
      ) : (
        <div className="table-wrap ir-table">
          <table className="data">
            <thead><tr><th>Investor</th><th>Type</th><th>Stage</th><th>Last contact</th><th>Next step</th><th>Owner</th><th>Log</th><th /></tr></thead>
            <tbody>
              {shownInvestors.map((i) => {
                const late = investorLate(i);
                return (
                  <tr key={i.id} className={late ? "ir-late" : ""}>
                    <td className="strong">{i.name}{i.firm ? <span className="sub">{i.firm}</span> : null}</td>
                    <td>{i.type}</td>
                    <td>{canEdit ? (
                      <select className="select ir-inline" value={i.stage} aria-label={`Stage of ${i.name}`} onChange={(e) => save({ what: "investor", id: i.id, stage: e.target.value }, `Moved to ${labelOf(INVESTOR_STAGES, e.target.value)}`)}>
                        {INVESTOR_STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                      </select>
                    ) : labelOf(INVESTOR_STAGES, i.stage)}</td>
                    <td className="ir-nowrap">{i.last_contact ? showDay(i.last_contact) : "Never"}</td>
                    <td>
                      {i.next_step || (i.next_step_date ? "" : "—")}
                      {i.next_step_date ? <span className="sub">{showDay(i.next_step_date)}{late ? <span className="wk-flag urgent ir-gap">Overdue</span> : null}</span> : null}
                    </td>
                    <td>{i.owner || "—"}</td>
                    <td>{i.touches.length || "—"}</td>
                    <td className="act"><button type="button" className="btn small ghost" onClick={() => setInvOpen(i.id)}>{canEdit ? "Open" : "View"}</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );

  /* ---------------- filings and dates ---------------- */

  const lateEvents = events.filter(eventLate).length;
  const filings = (
    <>
      <div className="ir-bar">
        <p className="ir-lede">
          {events.length
            ? <><b>{events.filter((e) => OPEN_EVENT.includes(e.status)).length}</b> still to do. {lateEvents ? <span className="ir-warn"><b>{lateEvents}</b> overdue.</span> : "Nothing is overdue."}</>
            : "SEC filings, earnings, shareholder letters and any other date that must not be missed."}
        </p>
        <div className="ir-actions">
          {canEdit ? <button type="button" className="btn small primary" onClick={() => setEvOpen("new")}>Add a date</button> : null}
        </div>
      </div>
      {!events.length ? (
        <Empty title="No filings or dates yet" hint={canEdit ? "Add the first one with “Add a date”, for example an SEC filing and the day it is due." : "An Admin or a Marketing Manager can add the first one."} />
      ) : (
        <div className="table-wrap ir-table">
          <table className="data">
            <thead><tr><th>Due</th><th>What</th><th>Kind</th><th>Status</th><th>Owner</th><th>Link</th><th /></tr></thead>
            <tbody>
              {events.map((e) => {
                const late = eventLate(e);
                return (
                  <tr key={e.id} className={`${late ? "ir-late" : ""} ${OPEN_EVENT.includes(e.status) ? "" : "ir-closed"}`}>
                    <td className="ir-nowrap">{showDay(e.due_date)}{late ? <span className="wk-flag urgent ir-gap">Overdue</span> : e.due_date === today && OPEN_EVENT.includes(e.status) ? <span className="wk-due today ir-gap">Today</span> : null}</td>
                    <td className="strong">{e.title}{e.notes ? <span className="sub">{e.notes}</span> : null}</td>
                    <td>{e.kind}</td>
                    <td>{canEdit ? (
                      <select className="select ir-inline" value={e.status} aria-label={`Status of ${e.title}`} onChange={(ev) => save({ what: "event", id: e.id, status: ev.target.value }, `Marked ${labelOf(EVENT_STATUS, ev.target.value).toLowerCase()}`)}>
                        {EVENT_STATUS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                      </select>
                    ) : labelOf(EVENT_STATUS, e.status)}</td>
                    <td>{e.owner || "—"}</td>
                    <td>{e.link ? <a className="ir-link" href={e.link} target="_blank" rel="noreferrer">Open ↗</a> : "—"}</td>
                    <td className="act">{canEdit ? <button type="button" className="btn small ghost" onClick={() => setEvOpen(e.id)}>Edit</button> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );

  /* ---------------- tasks from the Work board ---------------- */

  const openTasks = tasks.filter((t) => t.status !== "done");
  const doneTasks = tasks.filter((t) => t.status === "done");
  const taskRow = (t: IrTask) => {
    const late = t.status !== "done" && isPast(t.end_date, today);
    return (
      <tr key={t.id} className={`${late ? "ir-late" : ""} ${t.status === "done" ? "ir-closed" : ""}`}>
        <td className="strong">{t.title}{t.teams ? <span className="wk-flag teams ir-gap" title="This card comes from the Teams board">Teams</span> : null}</td>
        <td>{t.owner || "Nobody yet"}</td>
        <td className="ir-nowrap">{t.end_date ? showDay(t.end_date) : "—"}{late ? <span className="wk-flag urgent ir-gap">Overdue</span> : null}</td>
        <td>{TASK_WORD[t.status] || t.status}</td>
      </tr>
    );
  };
  const tasksTab = (
    <>
      <div className="ir-bar">
        <p className="ir-lede">Work-board tasks that mention press, investors, filings and the like, including the cards from the Teams board. They are shown here to read. Change them on the Work board.</p>
        <div className="ir-actions"><Link className="btn small" href="/work">Open the Work board</Link></div>
      </div>
      {!tasks.length ? (
        <Empty title="No PR or IR tasks on the Work board" hint="A task shows up here when its title or notes mention words such as press, PR, investor, IR, SEC, filing, shareholder, deck, NOBO or Stocktwits." />
      ) : (
        <div className="table-wrap ir-table">
          <table className="data">
            <thead><tr><th>Task</th><th>Who has it</th><th>Due</th><th>Status</th></tr></thead>
            <tbody>{openTasks.map(taskRow)}{doneTasks.map(taskRow)}</tbody>
          </table>
        </div>
      )}
    </>
  );

  const relEditing = relOpen && relOpen !== "new" ? releases.find((r) => r.id === relOpen) : undefined;
  const invEditing = invOpen && invOpen !== "new" ? investors.find((i) => i.id === invOpen) : undefined;
  const evEditing = evOpen && evOpen !== "new" ? events.find((e) => e.id === evOpen) : undefined;

  return (
    <div className="stack wk ir">
      {view}
      <SectionTabs title="PR & IR" tabs={TABS} active={tab} onPick={setTab} />
      {!canEdit ? <div className="ir-notice">You can read everything here. Only an Admin or a Marketing Manager can add or change it.</div> : null}
      {tab === "drafts" || tab === "posted" ? <ReceptionTracker view={tab} push={push} go={setTab} /> : tab === "press" ? press : tab === "investors" ? investorsTab : tab === "filings" ? filings : tasksTab}

      {relOpen && (relOpen === "new" || relEditing) ? (
        <ReleaseForm key={relOpen} release={relEditing} owners={ownersFor(relEditing?.owner || "")} canEdit={canEdit} onClose={() => setRelOpen(null)}
          onSave={async (b) => { if (await save({ what: "release", ...b })) setRelOpen(null); }}
          onDelete={relEditing ? async () => { if (await remove("release", relEditing.id, `Delete “${relEditing.title}”? This cannot be undone.`)) setRelOpen(null); } : undefined} />
      ) : null}
      {invOpen && (invOpen === "new" || invEditing) ? (
        <InvestorForm key={invOpen} investor={invEditing} owners={ownersFor(invEditing?.owner || "")} canEdit={canEdit} today={today} onClose={() => setInvOpen(null)}
          onSave={async (b) => { if (await save({ what: "investor", ...b })) setInvOpen(null); }}
          onTouch={(b) => save({ what: "touch", ...b }, "Logged")}
          onDeleteTouch={(id) => remove("touch", id, "Delete this entry from the log?")}
          onDelete={invEditing ? async () => { if (await remove("investor", invEditing.id, `Delete ${invEditing.name} and the whole contact log? This cannot be undone.`)) setInvOpen(null); } : undefined} />
      ) : null}
      {evOpen && (evOpen === "new" || evEditing) ? (
        <EventForm key={evOpen} event={evEditing} owners={ownersFor(evEditing?.owner || "")} onClose={() => setEvOpen(null)}
          onSave={async (b) => { if (await save({ what: "event", ...b })) setEvOpen(null); }}
          onDelete={evEditing ? async () => { if (await remove("event", evEditing.id, `Delete “${evEditing.title}”? This cannot be undone.`)) setEvOpen(null); } : undefined} />
      ) : null}
    </div>
  );
}

/* ---------------- the forms ---------------- */

function OwnerPick({ value, owners, onChange }: { value: string; owners: string[]; onChange: (v: string) => void }) {
  return (
    <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Nobody yet</option>
      {owners.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}

function Foot({ canEdit = true, busy, onClose, onDelete, saveWord }: { canEdit?: boolean; busy: boolean; onClose: () => void; onDelete?: () => void; saveWord: string }) {
  return (
    <div className="ir-foot">
      {canEdit && onDelete ? <button type="button" className="btn danger" onClick={onDelete} disabled={busy}>Delete</button> : <span />}
      <div className="ir-actions">
        <button type="button" className="btn" onClick={onClose}>{canEdit ? "Cancel" : "Close"}</button>
        {canEdit ? <button type="submit" className="btn primary" disabled={busy}>{busy ? "Saving" : saveWord}</button> : null}
      </div>
    </div>
  );
}

function ReleaseForm({ release, owners, canEdit, onClose, onSave, onDelete }: {
  release?: Release; owners: string[]; canEdit: boolean; onClose: () => void;
  onSave: (b: Partial<Release>) => Promise<void>; onDelete?: () => void;
}) {
  const [f, setF] = useState({
    title: release?.title || "", summary: release?.summary || "", target_date: release?.target_date || "", status: release?.status || "idea",
    outlet: release?.outlet || "", link: release?.link || "", owner: release?.owner || "", notes: release?.notes || "",
  });
  const [cov, setCov] = useState<Coverage[]>(release?.coverage || []);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    await onSave({ ...(release ? { id: release.id } : {}), ...f, coverage: cov.filter((c) => c.outlet.trim() || c.url.trim()) });
    setBusy(false);
  };
  return (
    <Modal title={release ? release.title : "New press release"} eyebrow="Press release" onClose={onClose}>
      <form onSubmit={submit}>
        <fieldset className="ir-fields" disabled={!canEdit}>
          <div className="form-grid">
            <label className="field full"><span>Title</span><input className="input" value={f.title} onChange={set("title")} required maxLength={200} autoFocus={!release} placeholder="What the release announces" /></label>
            <label className="field full"><span>Topic or summary</span><textarea className="textarea" rows={2} value={f.summary} onChange={set("summary")} /></label>
            <label className="field"><span>Target date</span><input className="input" type="date" value={f.target_date} onChange={set("target_date")} /></label>
            <label className="field"><span>Stage</span>
              <select className="select" value={f.status} onChange={set("status")}>{RELEASE_STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
            </label>
            <label className="field"><span>Wire or outlet <em>where it went</em></span><input className="input" value={f.outlet} onChange={set("outlet")} placeholder="Business Wire, PR Newswire…" /></label>
            <label className="field"><span>Link</span><input className="input" value={f.link} onChange={set("link")} placeholder="https://" inputMode="url" /></label>
            <label className="field"><span>Owner</span><OwnerPick value={f.owner} owners={owners} onChange={(v) => setF((x) => ({ ...x, owner: v }))} /></label>
            <label className="field full"><span>Notes</span><textarea className="textarea" rows={3} value={f.notes} onChange={set("notes")} /></label>
          </div>
          <div className="ir-sub">
            <h4>Coverage picked up</h4>
            {cov.length ? cov.map((c, i) => (
              <div key={i} className="ir-cov-row">
                <input className="input" value={c.outlet} placeholder="Outlet" aria-label="Outlet" onChange={(e) => setCov((l) => l.map((x, j) => (j === i ? { ...x, outlet: e.target.value } : x)))} />
                <input className="input" value={c.url} placeholder="https://" aria-label="Link to the coverage" inputMode="url" onChange={(e) => setCov((l) => l.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
                {c.url && /^https?:\/\//i.test(c.url) ? <a className="btn small ghost" href={c.url} target="_blank" rel="noreferrer">Open ↗</a> : null}
                {canEdit ? <button type="button" className="x-btn" aria-label="Remove this coverage" onClick={() => setCov((l) => l.filter((_, j) => j !== i))}>×</button> : null}
              </div>
            )) : <p className="ir-none">No coverage noted yet.</p>}
            {canEdit ? <button type="button" className="btn small" onClick={() => setCov((l) => [...l, { outlet: "", url: "" }])}>Add coverage</button> : null}
          </div>
        </fieldset>
        <Foot canEdit={canEdit} busy={busy} onClose={onClose} onDelete={onDelete} saveWord={release ? "Save" : "Add release"} />
      </form>
    </Modal>
  );
}

function InvestorForm({ investor, owners, canEdit, today, onClose, onSave, onTouch, onDeleteTouch, onDelete }: {
  investor?: Investor; owners: string[]; canEdit: boolean; today: string; onClose: () => void;
  onSave: (b: Partial<Investor>) => Promise<void>;
  onTouch: (b: { investor_id: string; date: string; kind: string; note: string }) => Promise<boolean>;
  onDeleteTouch: (id: string) => Promise<boolean>; onDelete?: () => void;
}) {
  const [f, setF] = useState({
    name: investor?.name || "", firm: investor?.firm || "", type: investor?.type || INVESTOR_TYPES[0], stage: investor?.stage || "research",
    contact: investor?.contact || "", last_contact: investor?.last_contact || "", next_step: investor?.next_step || "",
    next_step_date: investor?.next_step_date || "", owner: investor?.owner || "", notes: investor?.notes || "",
  });
  const [t, setT] = useState({ date: today, kind: "email", note: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); await onSave({ ...(investor ? { id: investor.id } : {}), ...f }); setBusy(false); };
  const log = async () => {
    if (!investor || !t.note.trim()) return;
    setBusy(true);
    if (await onTouch({ investor_id: investor.id, ...t })) {
      /* The log moves "last contact" forward on the server; keep the form in step so saving it
         afterwards does not put the old date back. */
      setF((x) => ({ ...x, last_contact: t.date > x.last_contact ? t.date : x.last_contact }));
      setT({ date: today, kind: "email", note: "" });
    }
    setBusy(false);
  };
  return (
    <Modal title={investor ? investor.name : "New investor"} eyebrow="Investor" onClose={onClose}>
      <form onSubmit={submit}>
        <fieldset className="ir-fields" disabled={!canEdit}>
          <div className="form-grid">
            <label className="field"><span>Name</span><input className="input" value={f.name} onChange={set("name")} required maxLength={160} autoFocus={!investor} /></label>
            <label className="field"><span>Firm</span><input className="input" value={f.firm} onChange={set("firm")} /></label>
            <label className="field"><span>Type</span><select className="select" value={f.type} onChange={set("type")}>{INVESTOR_TYPES.map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
            <label className="field"><span>Stage</span><select className="select" value={f.stage} onChange={set("stage")}>{INVESTOR_STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
            <label className="field"><span>Email or phone</span><input className="input" value={f.contact} onChange={set("contact")} /></label>
            <label className="field"><span>Owner</span><OwnerPick value={f.owner} owners={owners} onChange={(v) => setF((x) => ({ ...x, owner: v }))} /></label>
            <label className="field"><span>Next step</span><input className="input" value={f.next_step} onChange={set("next_step")} placeholder="Send the deck, book a call…" /></label>
            <label className="field"><span>Next step date</span><input className="input" type="date" value={f.next_step_date} onChange={set("next_step_date")} /></label>
            <label className="field"><span>Last contact</span><input className="input" type="date" value={f.last_contact} onChange={set("last_contact")} /></label>
            <label className="field full"><span>Notes</span><textarea className="textarea" rows={3} value={f.notes} onChange={set("notes")} /></label>
          </div>
        </fieldset>
        <Foot canEdit={canEdit} busy={busy} onClose={onClose} onDelete={onDelete} saveWord={investor ? "Save" : "Add investor"} />
      </form>
      {investor ? (
        <div className="ir-sub ir-log">
          <h4>Contact log</h4>
          {canEdit ? (
            <div className="ir-log-add">
              <input className="input" type="date" value={t.date} max={today} aria-label="Date" onChange={(e) => setT((x) => ({ ...x, date: e.target.value }))} />
              <select className="select" value={t.kind} aria-label="Kind of contact" onChange={(e) => setT((x) => ({ ...x, kind: e.target.value }))}>{TOUCH_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select>
              <input className="input" value={t.note} placeholder="What happened, in a few words" aria-label="Note" maxLength={1000}
                onChange={(e) => setT((x) => ({ ...x, note: e.target.value }))} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); log(); } }} />
              <button type="button" className="btn small" onClick={log} disabled={busy || !t.note.trim()}>Log it</button>
            </div>
          ) : null}
          {investor.touches.length ? (
            <ul className="ir-touches">
              {investor.touches.map((x) => (
                <li key={x.id}>
                  <span className="ir-touch-when">{showDay(x.date)}</span>
                  <span className="wk-flag">{labelOf(TOUCH_KINDS, x.kind)}</span>
                  <span className="ir-touch-note">{x.note}{x.by_name ? <em> · {x.by_name}</em> : null}</span>
                  {canEdit ? <button type="button" className="x-btn" aria-label="Delete this entry" onClick={() => onDeleteTouch(x.id)}>×</button> : null}
                </li>
              ))}
            </ul>
          ) : <p className="ir-none">Nothing logged yet.</p>}
        </div>
      ) : <p className="ir-none ir-log">Add the investor first. Then you can log emails, calls and meetings against them.</p>}
    </Modal>
  );
}

function EventForm({ event, owners, onClose, onSave, onDelete }: {
  event?: IrEvent; owners: string[]; onClose: () => void; onSave: (b: Partial<IrEvent>) => Promise<void>; onDelete?: () => void;
}) {
  const [f, setF] = useState({
    title: event?.title || "", kind: event?.kind || EVENT_KINDS[0], due_date: event?.due_date || "", status: event?.status || "upcoming",
    owner: event?.owner || "", link: event?.link || "", notes: event?.notes || "",
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); await onSave({ ...(event ? { id: event.id } : {}), ...f }); setBusy(false); };
  return (
    <Modal title={event ? event.title : "New filing or date"} eyebrow="Filings & dates" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label className="field full"><span>Title</span><input className="input" value={f.title} onChange={set("title")} required maxLength={200} autoFocus={!event} placeholder="S-4 filing with the SEC" /></label>
          <label className="field"><span>Kind</span><select className="select" value={f.kind} onChange={set("kind")}>{EVENT_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</select></label>
          <label className="field"><span>Due date</span><input className="input" type="date" value={f.due_date} onChange={set("due_date")} /></label>
          <label className="field"><span>Status</span><select className="select" value={f.status} onChange={set("status")}>{EVENT_STATUS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
          <label className="field"><span>Owner</span><OwnerPick value={f.owner} owners={owners} onChange={(v) => setF((x) => ({ ...x, owner: v }))} /></label>
          <label className="field full"><span>Link</span><input className="input" value={f.link} onChange={set("link")} placeholder="https://" inputMode="url" /></label>
          <label className="field full"><span>Notes</span><textarea className="textarea" rows={3} value={f.notes} onChange={set("notes")} /></label>
        </div>
        <Foot busy={busy} onClose={onClose} onDelete={onDelete} saveWord={event ? "Save" : "Add"} />
      </form>
    </Modal>
  );
}
