"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { fmtDate } from "@/lib/api";
import { Empty } from "@/components/ui";
import type { HumanQueue, HumanItem } from "@/lib/humanqueue";
import "./human.css";

/* Needs a person: every place the automation has stopped and is waiting for somebody, in one
   list. Longest wait first. Each line says what it is, how long it has waited, who it is
   waiting on, and has the one button that goes to where that person deals with it. */

const waited = (m: number | null): string => {
  if (m === null) return "";
  if (m < 1) return "just now";
  if (m < 60) return `${m} minute${m === 1 ? "" : "s"}`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} hour${h === 1 ? "" : "s"}`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"}`;
};

function Row({ i }: { i: HumanItem }) {
  return (
    <div className={`hq-item ${i.tone === "bad" ? "bad" : ""}`}>
      <span className="hq-mark" aria-hidden />
      <div className="hq-main">
        <strong>{i.title}</strong>
        {i.detail ? <p>{i.detail}</p> : null}
        <div className="hq-meta">
          <span>{i.waited_minutes === null ? "Waiting — start not recorded" : <>Waiting <b>{waited(i.waited_minutes)}</b></>}</span>
          <span>On <b>{i.who}</b></span>
        </div>
      </div>
      <div className="hq-side">
        <span className="hq-group">{i.group}</span>
        {i.external
          ? <a className="btn small primary" href={i.link} target="_blank" rel="noreferrer">{i.action}</a>
          : <Link className="btn small primary" href={i.link}>{i.action}</Link>}
      </div>
    </div>
  );
}

export default function HumanView({ data, error, onReload }: { data: HumanQueue | null; error: string; onReload: () => void }) {
  const [group, setGroup] = useState("");
  const shown = useMemo(() => (data ? data.items.filter((i) => !group || i.group === group) : []), [data, group]);

  if (!data) {
    return (
      <div className="stack">
        {error
          ? <div className="note bad"><strong>Could not read what is waiting</strong>{error} <button className="btn small" type="button" onClick={onReload} style={{ marginLeft: 8 }}>Try again</button></div>
          : <Empty title="Looking for anything that is waiting" hint="One moment." />}
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h2>Needs a person</h2>
          <p className="lede">
            Every place where Traction has stopped and is waiting for somebody — posts, routines, failed jobs, the agent
            team and connections — in one list, longest wait first.
          </p>
        </div>
        <div className="actions">
          <span className="small muted">Checked {fmtDate(data.checked_at)}</span>
          <button className="btn small" type="button" onClick={onReload}>Check again</button>
        </div>
      </div>

      <div className="stat-row">
        <div className="stat"><b>{data.count}</b><span>waiting for a person</span></div>
        <div className="stat"><b>{data.oldest_minutes === null ? "—" : waited(data.oldest_minutes)}</b><span>the longest wait</span></div>
        <div className="stat"><b>{data.items.filter((i) => i.tone === "bad").length}</b><span>failed or broken</span></div>
      </div>

      {data.notes.length ? (
        <div className="note stack" style={{ gap: 6 }}>
          <strong className="small">What this list could not see</strong>
          {data.notes.map((n, k) => <div key={k} className="small muted">{n}</div>)}
        </div>
      ) : null}

      <section className="panel stack">
        <div className="panel-head" style={{ marginBottom: 0 }}>
          <h3>Waiting now</h3>
          {data.groups.length > 1 ? (
            <div className="hq-filter">
              <button type="button" className={`chip ${group === "" ? "on" : ""}`} onClick={() => setGroup("")}>All · {data.count}</button>
              {data.groups.map((g) => (
                <button key={g.group} type="button" className={`chip ${group === g.group ? "on" : ""}`} onClick={() => setGroup(g.group)}>{g.group} · {g.count}</button>
              ))}
            </div>
          ) : null}
        </div>
        {shown.length
          ? <div className="hq-list">{shown.map((i) => <Row key={i.id} i={i} />)}</div>
          : <Empty title="Nothing is waiting for a person" hint="Everything that can run by itself is running. This list fills when something stops." />}
      </section>

      <section className="panel stack">
        <div className="panel-head" style={{ marginBottom: 0 }}>
          <h3>Where a person is always needed</h3>
          <span className="muted small">These steps are a person&apos;s by design. Traction will never do them by itself.</span>
        </div>
        <div className="hq-always">
          {data.always.map((s) => (
            <div key={s.label} className="hq-step">
              <strong>{s.label}</strong>
              <p>{s.what}</p>
              <span className="hq-who">{s.who}</span>
              <p>{s.why}</p>
            </div>
          ))}
          <div className="hq-step">
            <strong>Pressing Publish</strong>
            <p>A signed-off post goes out only when somebody presses Publish on it.</p>
            <span className="hq-who">Your team</span>
            <p>Always a person. Traction will not do this by itself.</p>
          </div>
          <div className="hq-step">
            <strong>Giving out work</strong>
            <p>A task that Traction could not match to anybody waits until someone is chosen for it.</p>
            <span className="hq-who">A manager</span>
            <p>Always a person. Traction will not do this by itself.</p>
          </div>
        </div>
        {data.manual_steps.length ? (
          <>
            <div className="panel-head" style={{ marginBottom: 0 }}>
              <h3 style={{ fontSize: 15 }}>Routines that stop for you</h3>
              <span className="muted small">Drawn into the routine as a step for you. It waits there every time it runs.</span>
            </div>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Routine</th><th className="wrap">The step that is yours</th></tr></thead>
                <tbody>
                  {data.manual_steps.map((m, k) => (
                    <tr key={k}>
                      <td><strong>{m.routine}</strong></td>
                      <td className="wrap">{m.step}{m.note ? <div className="small muted" style={{ marginTop: 3 }}>{m.note}</div> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div><Link className="btn small" href="/automation?tab=workflows">Open Workflows</Link></div>
          </>
        ) : null}
      </section>
    </div>
  );
}
