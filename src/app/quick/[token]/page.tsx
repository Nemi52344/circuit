"use client";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api, postJson } from "@/lib/api";
import { niceDate } from "@/lib/slotui";
import "./quick.css";

type View = {
  state: "open" | "approved" | "sent_back" | "expired" | "changed"; why: string; approver: string;
  post: { topic: string; date: string; time: string; goes: string; format: string; platforms: string[] };
  captions: { platform: string; caption: string; hashtags: string; title: string }[];
  pictures: { id: string; file_id: string }[];
  checks: string[];
};

/* The page behind a link in the daily message: one post, on a phone, with two buttons. */
export default function QuickPage() {
  const { token } = useParams<{ token: string }>();
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [pick, setPick] = useState("");
  const [note, setNote] = useState("");
  const [back, setBack] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api<View>(`/api/quick/${token}`).then((x) => { setV(x); setPick((p) => p || x.pictures[0]?.id || ""); }).catch((e: Error) => setErr(e.message)), [token]);
  useEffect(() => { load(); }, [load]);

  const act = async (body: Record<string, unknown>) => {
    setBusy(true);
    setMsg("");
    try { setV(await postJson<View>(`/api/quick/${token}`, body)); }
    catch (e) { setMsg((e as Error).message); }
    finally { setBusy(false); }
  };

  if (err) return <div className="qk"><div className="note bad"><strong>Can&apos;t open this post</strong>{err}</div></div>;
  if (!v) return <div className="qk"><p className="muted">Loading…</p></div>;
  const moved = v.post.goes !== v.post.date;
  return (
    <div className="qk">
      <p className="small muted qk-who">Nexus · for {v.approver}</p>
      <h1>{v.post.topic}</h1>
      <p className="qk-when">{niceDate(v.post.goes)} at {v.post.time} · {v.post.platforms.join(", ")}</p>
      {moved && v.state === "open" ? <p className="small qk-moved">Its day ({niceDate(v.post.date)}) has passed, so it will be set for today.</p> : null}

      {v.state === "approved" ? <div className="note ok"><strong>Approved</strong>{v.why || `It is on the calendar for ${niceDate(v.post.goes)} at ${v.post.time}.`}</div> : null}
      {v.state === "sent_back" ? <div className="note"><strong>Sent back</strong>The captions are being written again with your note. It will be in a later message.</div> : null}
      {v.state === "expired" || v.state === "changed" ? <div className="note bad"><strong>Nothing to do here</strong>{v.why}</div> : null}

      {v.state === "open" ? (<>
        {v.pictures.length ? (
          <div className="qk-pics">
            {v.pictures.map((p) => (
              <button key={p.id} type="button" className={`qk-pic${pick === p.id ? " on" : ""}`} onClick={() => setPick(p.id)} aria-pressed={pick === p.id}>
                <img src={`/api/quick/${token}/picture/${p.id}`} alt="A picture made for this post" />
                <span>{pick === p.id ? "This one" : "Use this one"}</span>
              </button>
            ))}
          </div>
        ) : null}

        {v.captions.map((c) => (
          <section key={c.platform} className="qk-cap">
            <h2>{c.platform}</h2>
            {c.title ? <p className="qk-title">{c.title}</p> : null}
            <p className="qk-text">{c.caption}</p>
            {c.hashtags ? <p className="small muted">{c.hashtags}</p> : null}
          </section>
        ))}

        {v.pictures.length ? (
          <div className="qk-checks">
            <p className="small"><strong>Approving means you looked and:</strong></p>
            <ul className="small">{v.checks.map((c) => <li key={c}>{c}</li>)}</ul>
          </div>
        ) : null}

        {msg ? <div className="note bad"><strong>Not done</strong>{msg}</div> : null}

        {back ? (
          <div className="qk-back">
            <textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What should change?" aria-label="What should change" />
            <div className="qk-btns">
              <button className="btn ghost" type="button" disabled={busy} onClick={() => setBack(false)}>Cancel</button>
              <button className="btn" type="button" disabled={busy || !note.trim()} onClick={() => act({ action: "back", note })}>Send back</button>
            </div>
          </div>
        ) : (
          <div className="qk-btns">
            <button className="btn ghost" type="button" disabled={busy} onClick={() => setBack(true)}>Send back</button>
            <button className="btn" type="button" disabled={busy} onClick={() => act({ action: "approve", creation_id: pick })}>{busy ? "…" : "Approve"}</button>
          </div>
        )}
        <p className="small muted">Approving puts it on the calendar. To change the words yourself, open Approvals in Nexus.</p>
      </>) : null}
    </div>
  );
}
