"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, postJson, fmtDate } from "@/lib/api";
import { Pill, Empty, useToast } from "@/components/ui";

type Agent = { id: string; name: string; title: string; runs_on: string; status: string; last_active: string; link: string };
type Task = { id: string; ref: string; title: string; status: string; owner: string; updated: string; link: string };
type Approval = { id: string; title: string; summary: string; asked: string; link: string };
type Picture = {
  online: boolean; url: string; company: string; reason?: string;
  agents: Agent[]; waiting: Task[]; working: Task[]; done: Task[]; approvals: Approval[];
  summary: { agents: number; waiting: number; working: number; approvals: number; done: number };
};

const AGENT_TONE: Record<string, string> = { idle: "ok", running: "info", active: "info", error: "bad", paused: "warn" };
const TASK_WORD: Record<string, string> = { in_review: "Needs your review", blocked: "Stuck", todo: "Queued", in_progress: "Working", done: "Done" };
type Brought = { ref: string; note: string; draft: { id: string } | null; pictures: { saved: number; already: number }; slot: { id: string; date: string } | null };
const PLATFORMS = ["Instagram", "Facebook", "LinkedIn", "X", "Blog"];
const TASK_TONE: Record<string, string> = { in_review: "warn", blocked: "bad", todo: "", in_progress: "info", done: "ok" };

/* The agent team runs in its own app on this computer. This page is the window onto it: what
   is waiting for a person comes first, because that is the only part that cannot move by
   itself. Everything opens in the team's app, where the approving and the briefing happen. */
export default function AgentTeamPage() {
  const [d, setD] = useState<Picture | null>(null);
  const { push, view } = useToast();
  /* Bringing a task's work in: which row is open, the optional day and platforms for the
     calendar, and what came of each one so the row can say where the work went. */
  const [openRow, setOpenRow] = useState("");
  const [date, setDate] = useState("");
  const [plats, setPlats] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [brought, setBrought] = useState<Record<string, Brought>>({});

  const bring = (t: Task) => {
    setBusy(t.id);
    postJson<Brought>("/api/agentteam", { task_id: t.id, date: date || undefined, platforms: plats })
      .then((r) => { setBrought((b) => ({ ...b, [t.id]: r })); setOpenRow(""); setDate(""); setPlats([]); push(`${r.ref}: ${r.note}`, "ok"); })
      .catch((e: Error) => push(e.message, "bad"))
      .finally(() => setBusy(""));
  };

  const load = useCallback(() => {
    api<Picture>("/api/agentteam").then(setD).catch((e: Error) => push(e.message, "bad"));
  }, [push]);
  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  if (!d) return <div className="stack">{view}<Empty title="Asking the agent team" hint="One moment." /></div>;

  const open = (href: string, label: string) => (
    <a className="btn small ghost" href={href} target="_blank" rel="noreferrer">{label}</a>
  );
  const taskTable = (rows: Task[], canBring = false) => (
    <div className="table-wrap">
      <table className="data">
        <thead><tr><th>Task</th><th>Who</th><th>Where it stands</th><th>Last change</th><th></th></tr></thead>
        <tbody>
          {rows.flatMap((t) => [
            <tr key={t.id}>
              <td><span className="mono muted">{t.ref}</span> {t.title}</td>
              <td>{t.owner || "—"}</td>
              <td><Pill tone={TASK_TONE[t.status] ?? ""}>{TASK_WORD[t.status] ?? t.status}</Pill></td>
              <td className="muted small">{t.updated ? fmtDate(t.updated) : "—"}</td>
              <td style={{ whiteSpace: "nowrap" }}>
                {open(t.link, "Open")}{" "}
                {canBring ? (
                  <button className="btn small" onClick={() => { setOpenRow(openRow === t.id ? "" : t.id); setDate(""); setPlats([]); }}>
                    {brought[t.id] ? "Bring in again" : "Bring into Traction"}
                  </button>
                ) : null}
              </td>
            </tr>,
            brought[t.id] && openRow !== t.id ? (
              <tr key={`${t.id}-done`}>
                <td colSpan={5} className="small">
                  <span className="muted">{brought[t.id].note}.</span>{" "}
                  {brought[t.id].draft ? <Link href="/drafts">Open Drafts</Link> : null}
                  {brought[t.id].pictures.saved + brought[t.id].pictures.already > 0 ? <>{" · "}<Link href="/library">Open Library</Link></> : null}
                  {brought[t.id].slot ? <>{" · "}<Link href={`/slot/${brought[t.id].slot!.id}`}>Open the calendar post</Link></> : null}
                </td>
              </tr>
            ) : null,
            openRow === t.id ? (
              <tr key={`${t.id}-bring`}>
                <td colSpan={5}>
                  <div className="stack" style={{ gap: 10 }}>
                    <div className="small muted">
                      The writing goes to Drafts and any pictures go to the Library. Pick a day only if it should also
                      become a planned post on the Calendar. Nothing arrives approved, and the task itself is not changed.
                    </div>
                    <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
                      <label className="small">Calendar day (optional){" "}
                        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                      </label>
                      {date ? PLATFORMS.map((p) => (
                        <label key={p} className="small" style={{ display: "inline-flex", gap: 5, alignItems: "center" }}>
                          <input type="checkbox" checked={plats.includes(p)} onChange={() => setPlats((x) => (x.includes(p) ? x.filter((y) => y !== p) : [...x, p]))} />
                          {p}
                        </label>
                      )) : null}
                      <button className="btn small primary" disabled={busy === t.id} onClick={() => bring(t)}>
                        {busy === t.id ? "Bringing it in…" : "Bring it in"}
                      </button>
                      <button className="btn small ghost" onClick={() => setOpenRow("")}>Cancel</button>
                    </div>
                  </div>
                </td>
              </tr>
            ) : null,
          ])}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="stack">
      {view}
      <div className="page-head">
        <div>
          <h2>Agent team</h2>
          <p className="lede">
            The AI team that researches, plans, writes, draws and publishes. It runs in its own app on this
            computer; this page shows what it is doing and what is waiting for you.
          </p>
        </div>
        {d.online ? <a className="btn primary" href={d.url} target="_blank" rel="noreferrer">Open the agent workspace</a> : null}
      </div>

      {!d.online ? (
        <Empty title="The agent team is not reachable" hint={d.reason} />
      ) : (
        <>
          <div className="stat-row">
            <div className="stat"><b>{d.summary.approvals}</b><span>approvals waiting for you</span></div>
            <div className="stat"><b>{d.summary.waiting}</b><span>tasks waiting for you</span></div>
            <div className="stat"><b>{d.summary.working}</b><span>tasks in hand</span></div>
            <div className="stat"><b>{d.summary.agents}</b><span>agents on the team</span></div>
          </div>

          <section className="panel stack">
            <div className="panel-head">
              <h3>Waiting for you</h3>
              <span className="muted small">Nothing here moves until a person decides. Approving and replying happen in the agent workspace.</span>
            </div>
            {d.approvals.length === 0 && d.waiting.length === 0 ? (
              <Empty title="Nothing is waiting" hint="When an agent needs a decision or has work to review, it shows here." />
            ) : null}
            {d.approvals.length ? (
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Approval asked</th><th>What it says</th><th>Asked</th><th></th></tr></thead>
                  <tbody>
                    {d.approvals.map((a) => (
                      <tr key={a.id}>
                        <td>{a.title}</td>
                        <td className="muted small">{a.summary.length > 180 ? `${a.summary.slice(0, 180)}…` : a.summary}</td>
                        <td className="muted small">{a.asked ? fmtDate(a.asked) : "—"}</td>
                        <td>{open(a.link, "Decide")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {d.waiting.length ? taskTable(d.waiting, true) : null}
          </section>

          {d.working.length ? (
            <section className="panel stack">
              <div className="panel-head"><h3>In hand</h3><span className="muted small">Queued or being worked on by an agent.</span></div>
              {taskTable(d.working)}
            </section>
          ) : null}

          <section className="panel stack">
            <div className="panel-head">
              <h3>The team</h3>
              <span className="muted small">{d.company} · each agent thinks with one of your own sign-ins.</span>
            </div>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Agent</th><th>Runs on</th><th>State</th><th>Last active</th><th></th></tr></thead>
                <tbody>
                  {d.agents.map((a) => (
                    <tr key={a.id}>
                      <td>{a.name}</td>
                      <td>{a.runs_on}</td>
                      <td><Pill tone={AGENT_TONE[a.status] ?? ""}>{a.status || "—"}</Pill></td>
                      <td className="muted small">{a.last_active ? fmtDate(a.last_active) : "Not used yet"}</td>
                      <td>{open(a.link, "Open")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {d.done.length ? (
            <section className="panel stack">
              <div className="panel-head">
                <h3>Finished lately</h3>
                <span className="muted small">Bring a task in to put its writing in Drafts, its pictures in the Library and, if you pick a day, a post on the Calendar.</span>
              </div>
              {taskTable(d.done, true)}
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
