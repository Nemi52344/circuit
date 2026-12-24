"use client";
import { useCallback, useEffect, useState } from "react";
import { api, postJson, fmtDate } from "@/lib/api";
import { Pill } from "@/components/ui";
import { useMe } from "@/components/Gate";
import { can } from "@/lib/roles";

/* What Nexus does with nobody pressing anything, in one place: two switches a manager can turn,
   and the things that already run by themselves, so nobody has to wonder which is which. */

type Status = {
  plan: boolean; publish: boolean;
  last_plan: { at: string; asked: number; topics: number; started: number } | null;
  being_made: number; coming: number; waiting_to_go: number;
  comments: { active: boolean; at: string; last: string } | null;
};

export function AutomaticPanel({ push }: { push: (t: string, tone?: string) => void }) {
  const { me } = useMe();
  const [s, setS] = useState<Status | null>(null);
  const load = useCallback(() => api<Status>("/api/autorun").then(setS).catch(() => null), []);
  useEffect(() => { load(); }, [load]);
  if (!s) return null;
  const mine = can(me, "manage");

  const set = async (body: { plan?: boolean; publish?: boolean }, done: string) => {
    if (body.publish && !confirm("Posts you approve will go out by themselves at their planned time, on the real pages. Switch this on?")) return;
    try { setS(await postJson<Status>("/api/autorun", body)); push(done, "ok"); }
    catch (e) { push((e as Error).message, "bad"); load(); }
  };

  const look = async () => {
    try {
      const r = await postJson<Status & { did: { asked: number; topics: number; started: number } }>("/api/autorun", { look: true });
      setS(r);
      push(r.did.topics || r.did.started || r.did.asked ? `Asked for ideas on ${r.did.asked}, chose ${r.did.topics} topic${r.did.topics === 1 ? "" : "s"}, started ${r.did.started} post${r.did.started === 1 ? "" : "s"}` : "Nothing new to start right now", "ok");
    } catch (e) { push((e as Error).message, "bad"); }
  };

  return (
    <>
      <section className="panel stack">
        <div className="panel-head" style={{ marginBottom: 0 }}><h3>Plan and write posts</h3>{s.plan ? <Pill tone="ok">On</Pill> : <Pill>Off</Pill>}</div>
        <p className="small muted" style={{ margin: 0 }}>
          Keeps the next two weeks full. Empty days get a topic, then Nexus researches, writes the captions and makes the picture, three posts at a time.
          Every post stops at Approve and waits for a person.
        </p>
        <label className="switch"><input type="checkbox" checked={s.plan} disabled={!mine} onChange={(e) => set({ plan: e.target.checked }, e.target.checked ? "Nexus will plan and write posts by itself" : "Stopped. Posts already being made carry on")} /><span>Plan and write by itself</span></label>
        {s.plan && mine ? <div><button className="btn small ghost" type="button" onClick={look}>Look now</button></div> : null}
        <p className="small muted" style={{ margin: 0 }}>
          {s.coming} post{s.coming === 1 ? "" : "s"} in the next two weeks · {s.being_made} being made now
          {s.last_plan ? ` · last looked ${fmtDate(s.last_plan.at)}` : ""}
        </p>
      </section>

      <section className="panel stack">
        <div className="panel-head" style={{ marginBottom: 0 }}><h3>Publish approved posts</h3>{s.publish ? <Pill tone="ok">On</Pill> : <Pill>Off</Pill>}</div>
        <p className="small muted" style={{ margin: 0 }}>
          A post goes out at the day and time it was approved for. Only approved posts, only once, and only within a day of their time.
          If a post fails it is not tried again by itself: the approvers are told and it waits under Approve.
        </p>
        <label className="switch"><input type="checkbox" checked={s.publish} disabled={!mine} onChange={(e) => set({ publish: e.target.checked }, e.target.checked ? "Approved posts will go out at their time" : "Stopped. Approved posts wait for the Publish button")} /><span>Publish by itself</span></label>
        <p className="small muted" style={{ margin: 0 }}>{s.waiting_to_go} approved post{s.waiting_to_go === 1 ? "" : "s"} waiting for their time</p>
      </section>

      <section className="panel stack">
        <div className="panel-head" style={{ marginBottom: 0 }}><h3>Already running by itself</h3><Pill tone="ok">On</Pill></div>
        <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
          <li>Comment replies: new comments are read and a reply is drafted every day{s.comments ? ` at ${s.comments.at}` : ""}. A person presses Send.</li>
          <li>Numbers: Instagram, Facebook and LinkedIn are read a few times a day.</li>
          <li>Reports: the morning check every day and the weekly note every Monday.</li>
          <li>Backup: a copy of the data every day.</li>
        </ul>
        {!mine ? <p className="small muted" style={{ margin: 0 }}>Only a manager or the owner can change these.</p> : null}
      </section>
    </>
  );
}
