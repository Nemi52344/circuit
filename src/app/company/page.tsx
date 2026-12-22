"use client";
import { useCallback, useEffect, useState } from "react";
import { api, postJson, fmtDate } from "@/lib/api";
import { Empty, useToast } from "@/components/ui";
import { SectionTabs, useTab } from "@/components/SectionTabs";
import "./company.css";

type Mode = "agent" | "circuit" | "people" | "ask";
type Step = { key: string; stage: string; label: string; what: string; mode: Mode; who: string; default_who: string; done_30d: number };
type Agent = {
  id: string; name: string; title: string; runs_on: string; status: string; last_active: string;
  reports_to: string; branch: string; does: string[]; open: number; waiting: number; done: number; link: string;
};
type Person = { id: string; name: string; role: string; what: string };
type Picture = {
  online: boolean; reason: string; company: string; url: string; engine: string;
  people: Person[]; head: Agent | null; agents: Agent[]; steps: Step[]; names: string[];
};

const TABS = [{ key: "map", label: "How work flows" }, { key: "org", label: "Org chart" }];
const STAGES = ["Plan", "Research", "Write", "Design", "Approve", "Publish"];
const BRANCHES = ["Strategy and research", "Writing and design", "Getting it out"];
const MODE_WORD: Record<Mode, string> = { agent: "Automatic", circuit: "Traction itself", people: "A person", ask: "On request" };
const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

/* The company on one page. The map follows a post from plan to published and names who does
   each step; the chart shows who answers to whom. People decide, agents do the work between. */
export default function CompanyPage() {
  const [tab, setTab] = useTab(TABS, "map");
  const [d, setD] = useState<Picture | null>(null);
  const [busy, setBusy] = useState("");
  const { push, view } = useToast();

  const load = useCallback(() => { api<Picture>("/api/company").then(setD).catch((e: Error) => push(e.message, "bad")); }, [push]);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);

  const move = (kind: string, agent: string) => {
    setBusy(kind);
    postJson<Picture>("/api/company", { kind, agent })
      .then((p) => { setD(p); push(`${agent} now does this.`, "ok"); })
      .catch((e: Error) => push(e.message, "bad"))
      .finally(() => setBusy(""));
  };

  if (!d) return <div className="stack">{view}<Empty title="Drawing the company" hint="One moment." /></div>;
  const team = d.engine === "agentteam"; // the separate agent app does the work, rather than Traction

  const statusOf = (name: string) => [d.head, ...d.agents].find((a) => a?.name === name)?.status || "";
  const dot = (status: string) => <span className={`co-dot ${status === "running" || status === "active" ? "busy" : status === "error" ? "bad" : status === "paused" ? "warn" : "ok"}`} aria-hidden="true" />;

  const stepCard = (s: Step) => (
    <div key={s.key} className={`co-step m-${s.mode}`}>
      <div className="co-step-top">
        <strong>{s.label}</strong>
        <span className={`co-mode m-${s.mode}`}>{MODE_WORD[s.mode]}</span>
      </div>
      <p>{s.what}</p>
      <div className="co-who">
        <span className="co-av" aria-hidden="true">{initials(s.who)}</span>
        {s.mode === "agent" && d.online && d.names.length ? (
          <select className="select co-pick" value={s.who} disabled={busy === s.key} aria-label={`Who does ${s.label}`} onChange={(e) => move(s.key, e.target.value)}>
            {d.names.map((n) => <option key={n} value={n}>{n}{n === s.default_who ? " (usual)" : ""}</option>)}
          </select>
        ) : <span className="co-name">{s.who}</span>}
        {team && (s.mode === "agent" || s.mode === "ask") ? dot(statusOf(s.who)) : null}
      </div>
      {s.mode === "agent" ? <div className="co-count">{s.done_30d ? `${s.done_30d} done in the last 30 days` : "None done in the last 30 days"}</div> : null}
    </div>
  );

  const agentCard = (a: Agent, big = false) => (
    <a key={a.id} className={`co-node ${big ? "big" : ""}`} href={a.link} {...(team ? { target: "_blank", rel: "noreferrer" } : {})}>
      <div className="co-node-top">
        <span className="co-av">{initials(a.name)}</span>
        <div><strong>{a.name}</strong><small>{a.runs_on ? `AI agent on ${a.runs_on}` : "AI agent"}</small></div>
        {team ? dot(a.status) : null}
      </div>
      {a.does.length ? <ul>{a.does.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="co-none">No regular work connected</p>}
      {team ? (
        <>
          <div className="co-node-foot">
            <span>{a.open} in hand</span><span>{a.waiting} waiting on you</span><span>{a.done} done</span>
          </div>
          <div className="co-last">{a.last_active ? `Last worked ${fmtDate(a.last_active)}` : "Has not worked yet"}</div>
        </>
      ) : <div className="co-node-foot"><span>{a.done ? `${a.done} done in the last 30 days` : "None done in the last 30 days"}</span></div>}
    </a>
  );

  const grow = d.steps.filter((s) => s.stage === "Grow");

  return (
    <div className="stack co">
      {view}
      <SectionTabs title="Company" tabs={TABS} active={tab} onPick={setTab} />
      {!d.online ? <div className="co-notice bad">{d.reason}</div> : null}

      {tab === "map" ? (
        <>
          <p className="co-lede">A post travels left to right. Each step shows who does it today. Where it says <b>Automatic</b>, {team ? "Traction hands the job to that agent by itself and you can pick a different agent." : <>it happens by itself, following that role&apos;s <a href="/skills">skills</a>.</>}</p>
          <div className="co-flow">
            {STAGES.map((st, i) => (
              <section key={st} className="co-stage">
                <header><span className="co-num">{i + 1}</span><h3>{st}</h3></header>
                {d.steps.filter((s) => s.stage === st).map(stepCard)}
              </section>
            ))}
          </div>
          <h3 className="co-sub">Alongside the posts</h3>
          <p className="co-lede">{team ? "These agents are on the team but Traction does not send them work by itself. They work when given a task in the team's app." : "Nothing here runs by itself. Ask for it in the box on Home and it is written there."}</p>
          <div className="co-side">{grow.map(stepCard)}</div>
        </>
      ) : (
        <div className="co-org">
          <div className="co-tier">
            <div className="co-node people">
              <div className="co-node-top"><span className="co-av dark">You</span><div><strong>People</strong><small>Decide and sign off</small></div></div>
              <ul>{d.people.map((p) => <li key={p.id}><b>{p.name}</b> · {p.role}</li>)}</ul>
            </div>
          </div>
          {d.head ? <><div className="co-line" /><div className="co-tier">{agentCard(d.head, true)}</div></> : null}
          {d.agents.length ? (
            <>
              <div className="co-line" />
              <div className="co-branches">
                {BRANCHES.map((b) => {
                  const mine = d.agents.filter((a) => a.branch === b);
                  return mine.length ? (
                    <section key={b} className="co-branch">
                      <h3>{b}</h3>
                      {mine.map((a) => agentCard(a))}
                    </section>
                  ) : null;
                })}
              </div>
              <p className="co-lede">{team ? `Every agent reports to ${d.head?.name || "the director"}. The three groups are how this chart is drawn, by job title. Click an agent to open it in the team's app.` : "Every role answers to your team. Click one to read or change the skills it works by."}</p>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
