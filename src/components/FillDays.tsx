"use client";
import { useCallback, useEffect, useState } from "react";
import { api, postJson } from "@/lib/api";
import { Modal } from "@/components/ui";
import { FORMAT_LABEL, niceDate } from "@/lib/slotui";
import { makeable, type Idea } from "@/lib/readiness";

/* The month's empty days in one list, each with a topic already suggested. Change any of them,
   untick any of them, press once. */

type Day = { slot_id: string; date: string; pillar: string; platforms: string[]; ideas: Idea[]; pick: number };
type Data = { days: Day[]; waiting: boolean };
const OWN = -2;

export function FillDays({ month, monthName, onClose, onDone, push }: { month: string; monthName: string; onClose: () => void; onDone: () => void; push: (t: string, tone?: string) => void }) {
  const [d, setD] = useState<Data | null>(null);
  const [choice, setChoice] = useState<Record<string, number>>({});
  const [own, setOwn] = useState<Record<string, string>>({});
  const [off, setOff] = useState<string[]>([]);
  const [prepare, setPrepare] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api<Data>(`/api/slots/fill?month=${month}`).then(setD).catch((e: Error) => push(e.message, "bad")), [month, push]);
  useEffect(() => { load(); }, [load]);
  const missing = (d?.days || []).filter((x) => !x.ideas.length).length;
  // days with no ideas yet: ask for them once, then look again until they arrive
  const waiting = Boolean(d?.waiting);
  useEffect(() => {
    if (!missing || waiting) return;
    postJson("/api/slots/fill", { month, ask: true }).then(load).catch((e: Error) => push(e.message, "bad"));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing > 0]);
  useEffect(() => { if (!waiting) return; const t = setInterval(load, 8000); return () => clearInterval(t); }, [waiting, load]);

  const at = (x: Day) => choice[x.slot_id] ?? x.pick;
  const topicOf = (x: Day) => (at(x) === OWN ? own[x.slot_id] || "" : x.ideas[at(x)]?.topic || "");
  const formatOf = (x: Day) => { const f = at(x) === OWN ? "image" : x.ideas[at(x)]?.format || "image"; return prepare ? makeable(f) : f; };
  const chosen = (d?.days || []).filter((x) => !off.includes(x.slot_id) && topicOf(x).trim());

  const save = async () => {
    setBusy(true);
    try {
      const r = await postJson<{ filled: number }>("/api/slots/fill", { prepare, picks: chosen.map((x) => ({ slot_id: x.slot_id, topic: topicOf(x), format: formatOf(x) })) });
      push(prepare ? `${r.filled} day${r.filled === 1 ? "" : "s"} filled. They come to Approvals as each one is done` : `${r.filled} day${r.filled === 1 ? "" : "s"} filled`, "ok");
      onDone();
    } catch (e) { push((e as Error).message, "bad"); } finally { setBusy(false); }
  };

  return (
    <Modal title={`Fill the empty days in ${monthName}`} onClose={onClose}>
      <div className="stack" style={{ gap: 14 }}>
        {!d ? <p className="muted">Loading…</p> : !d.days.length ? <div className="note ok"><strong>No empty days left</strong>Every post from today on has a topic.</div> : (
          <>
            <ul className="fill-list">
              {d.days.map((x) => {
                const skip = off.includes(x.slot_id);
                const idea = x.ideas[at(x)];
                return (
                  <li key={x.slot_id} className={skip ? "off" : ""}>
                    <label className="fill-day">
                      <input type="checkbox" checked={!skip} onChange={(e) => setOff((o) => (e.target.checked ? o.filter((y) => y !== x.slot_id) : [...o, x.slot_id]))} />
                      <span><strong>{niceDate(x.date)}</strong> <span className="small muted">{[x.pillar, x.platforms.join(", ")].filter(Boolean).join(" · ")}</span></span>
                    </label>
                    {x.ideas.length || at(x) === OWN ? (
                      <select className="select" aria-label={`Topic for ${niceDate(x.date)}`} disabled={skip} value={at(x)} onChange={(e) => setChoice((c) => ({ ...c, [x.slot_id]: Number(e.target.value) }))}>
                        {x.ideas.map((i, n) => <option key={i.topic} value={n}>{i.topic}</option>)}
                        <option value={OWN}>Write my own…</option>
                      </select>
                    ) : <span className="small muted">{waiting ? "Ideas are being written. They appear here in a few minutes." : "No ideas yet"}</span>}
                    {at(x) === OWN ? <input className="input" autoFocus aria-label="Your topic" placeholder="Your topic" maxLength={120} value={own[x.slot_id] || ""} onChange={(e) => setOwn((o) => ({ ...o, [x.slot_id]: e.target.value }))} /> : null}
                    {!skip && idea?.why ? <span className="small muted">{idea.why}</span> : null}
                    {!skip && prepare && idea && makeable(idea.format) !== (idea.format || "image") ? <span className="small muted">Suggested as a {(FORMAT_LABEL[idea.format || ""] || idea.format || "").toLowerCase()}. It will be made as one picture.</span> : null}
                  </li>
                );
              })}
            </ul>
            <label className="fill-day">
              <input type="checkbox" checked={prepare} onChange={(e) => setPrepare(e.target.checked)} />
              <span><strong>Write and draw them too</strong> <span className="small muted">Research, captions and two pictures for each. Nothing goes out until you approve it and press Publish.</span></span>
            </label>
            <div className="actions">
              <button type="button" className="btn primary big" disabled={busy || !chosen.length} onClick={save}>{busy ? "Filling…" : `Fill ${chosen.length} day${chosen.length === 1 ? "" : "s"}`}</button>
              <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
