"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, postJson, fmtDate } from "@/lib/api";
import { Empty, useToast } from "@/components/ui";
import "./human.css";

/* Alerts: a short fixed list of things worth being told about, a switch on each, and the last
   twenty that were raised. They arrive through the bell at the top of every page. */

type Rule = { key: string; name: string; what: string; to: string; on: boolean };
type Raised = { title: string; body: string; link: string; at: string; to: string[] };
type Picture = { rules: Rule[]; recent: Raised[]; last: { at: string; raised: number; error?: string } | null; managers: string[]; ran?: { raised: number } };

export default function AlertsView() {
  const [d, setD] = useState<Picture | null>(null);
  const [busy, setBusy] = useState("");
  const { push, view } = useToast();

  const load = useCallback(() => {
    api<Picture>("/api/automation/alerts").then(setD).catch((e: Error) => push(e.message, "bad"));
  }, [push]);
  useEffect(() => { load(); }, [load]);

  const toggle = async (r: Rule) => {
    setBusy(r.key);
    try {
      setD(await postJson<Picture>("/api/automation/alerts", { key: r.key, on: !r.on }));
      push(r.on ? `Off: ${r.name}` : `On: ${r.name}`);
    } catch (e) { push((e as Error).message, "bad"); }
    setBusy("");
  };
  const checkNow = async () => {
    setBusy("run");
    try {
      const out = await postJson<Picture>("/api/automation/alerts", { action: "run" });
      setD(out);
      const n = out.ran?.raised || 0;
      push(n ? `${n} new alert${n === 1 ? "" : "s"} raised` : "Checked. Nothing new to tell anybody.");
    } catch (e) { push((e as Error).message, "bad"); }
    setBusy("");
  };

  if (!d) return <div className="stack">{view}<Empty title="Reading the alerts" hint="One moment." /></div>;

  const on = d.rules.filter((r) => r.on).length;
  return (
    <div className="stack">
      {view}
      <div className="page-head">
        <div>
          <h2>Alerts</h2>
          <p className="lede">
            The basic things Traction tells people about. They show up in the bell at the top of every page. Traction
            checks every half hour, and says each thing once a day at most.
          </p>
        </div>
        <div className="actions">
          <span className="small muted">{d.last ? `Last checked ${fmtDate(d.last.at)}` : "Not checked yet"}</span>
          <button className="btn small" type="button" disabled={busy === "run"} onClick={checkNow}>{busy === "run" ? "Checking…" : "Check now"}</button>
        </div>
      </div>

      {d.last?.error ? <div className="note bad"><strong>The last check did not finish</strong>{d.last.error}</div> : null}

      <section className="panel stack">
        <div className="panel-head" style={{ marginBottom: 0 }}>
          <h3>What to be told about</h3>
          <span className="muted small">{on} of {d.rules.length} on</span>
        </div>
        <div className="al-rules">
          {d.rules.map((r) => (
            <div key={r.key} className={`al-rule ${r.on ? "" : "off"}`}>
              <div>
                <strong>{r.name}</strong>
                <p>{r.what} Goes to: {r.to.toLowerCase()}.</p>
              </div>
              <label className="al-toggle">
                <input type="checkbox" checked={r.on} disabled={busy === r.key} onChange={() => toggle(r)} aria-label={r.name} />
                {r.on ? "On" : "Off"}
              </label>
            </div>
          ))}
        </div>
        <p className="small muted">
          A task alert goes to the person who has the task. If they have no login, or nobody has it, it goes to
          {d.managers.length ? ` ${d.managers.join(", ")}` : " the managers"} instead.
        </p>
      </section>

      <section className="panel stack">
        <div className="panel-head" style={{ marginBottom: 0 }}>
          <h3>The last 20 alerts</h3>
          <Link className="btn small ghost" href="/automation?tab=human">See what is waiting</Link>
        </div>
        {d.recent.length ? (
          <div className="al-recent">
            {d.recent.map((a, k) => (
              <Link key={k} className="al-line" href={a.link || "/automation?tab=human"}>
                <strong>{a.title}</strong>
                <time>{fmtDate(a.at)}</time>
                <p>{a.body ? `${a.body} ` : ""}{a.to.length ? `Told: ${a.to.join(", ")}.` : ""}</p>
              </Link>
            ))}
          </div>
        ) : <Empty title="No alerts yet" hint="When one of the rules above comes true, it shows here and in the bell." />}
      </section>
    </div>
  );
}
