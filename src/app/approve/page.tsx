"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, postJson, fileUrl } from "@/lib/api";
import { Empty, useToast } from "@/components/ui";
import { PlatformMarks } from "@/components/Platform";
import { approveProblems, fullCaption, instagramBox } from "@/lib/readiness";

/* Approvals: one post after another, made for a phone held in one hand.

   The picture, the words, the day, one button. Everything the button needs is on the card, and
   what is still in the way is written above it, so it never fails by surprise. */

type Cap = { platform: string; caption: string; hashtags: string; title: string };
type Item = {
  id: string; date: string; time: string; topic: string; format: string; pillar: string; platforms: string[];
  state: "ready" | "working" | "stuck" | "done"; why: string; auto: boolean; captions: Cap[]; pictures: { id: string; file_id: string }[]; chosen: string | null; sources: { title: string; url: string }[];
};
type Post = { id: string; platform: string; caption: string; when: string; file_id: string | null; topic: string; note: string; sent_back: boolean; handed: boolean };
type Data = {
  today: string; can_approve: boolean; can_create: boolean; checks: { key: string; label: string; hint: string }[];
  ready: Item[]; making: Item[]; waiting: Post[]; approved: Post[];
  publish: { platform: string; ready: boolean; note: string }[]; phone: string[];
};
type Push = (t: string, tone?: string) => void;

const day = (iso: string, today: string) => {
  const d = iso.slice(0, 10);
  const n = Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  const label = new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  return n === 0 ? "Today" : n === 1 ? "Tomorrow" : label;
};

export default function ApprovePage() {
  const { push, view } = useToast();
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => api<Data>("/api/approve").then((x) => { setD(x); setErr(""); }).catch((e: Error) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, 15000); return () => clearInterval(t); }, [load]);

  if (err && !d) return <div className="note bad"><strong>Couldn&apos;t load approvals</strong>{err}</div>;
  if (!d) return <p className="muted">Loading…</p>;
  const n = d.ready.length + d.waiting.length;
  return (
    <div className="stack ap">
      {view}
      <div>
        <h1>Approvals</h1>
        <p className="lede" style={{ margin: 0 }}>{n ? `${n} to look at` : "Nothing to approve right now"}{d.making.length ? ` · ${d.making.length} being made` : ""}{d.approved.length ? ` · ${d.approved.length} approved` : ""}</p>
      </div>

      {d.ready.map((i) => <ReadyCard key={i.id} item={i} d={d} load={load} push={push} />)}
      {d.waiting.map((p) => <WaitingCard key={p.id} post={p} d={d} load={load} push={push} />)}
      {!n ? <Empty title="You're up to date" hint={d.making.length ? "Posts come here by themselves once the words and the picture are done." : "Press Fill empty days on the calendar to start the next ones."} /> : null}

      {d.approved.length ? (
        <section className="stack" style={{ gap: 10 }}>
          <h3>Approved, not out yet</h3>
          {d.approved.map((p) => <ApprovedRow key={p.id} post={p} d={d} load={load} push={push} />)}
        </section>
      ) : null}

      {d.making.length ? (
        <section className="stack" style={{ gap: 10 }}>
          <h3>Being made</h3>
          {d.making.map((i) => <MakingRow key={i.id} item={i} d={d} load={load} push={push} />)}
        </section>
      ) : null}

      {d.phone.length ? (
        <p className="small muted" style={{ margin: 0 }}>On your phone, on the same Wi-Fi as this computer, open {d.phone.map((u, i) => <span key={u}>{i ? " or " : ""}<a href={u}><strong>{u.replace("http://", "")}</strong></a></span>)} and sign in.</p>
      ) : null}
    </div>
  );
}

function ReadyCard({ item, d, load, push }: { item: Item; d: Data; load: () => Promise<unknown>; push: Push }) {
  const [pic, setPic] = useState(item.pictures.find((p) => p.id === item.chosen)?.id || (item.pictures.length === 1 ? item.pictures[0].id : ""));
  const [ticks, setTicks] = useState<string[]>([]);
  const [caps, setCaps] = useState<Cap[]>(item.captions);
  const [tab, setTab] = useState(item.captions[0]?.platform || "");
  const [date, setDate] = useState(item.date < d.today ? d.today : item.date);
  const [time, setTime] = useState(item.time);
  const [busy, setBusy] = useState(false);
  const [back, setBack] = useState<"" | "words" | "picture">("");
  const [note, setNote] = useState("");
  const [framed, setFramed] = useState(false);

  const isText = item.format === "text";
  const problems = approveProblems({
    format: item.format, has_picture: Boolean(pic), checks_left: d.checks.filter((c) => !ticks.includes(c.key)).map((c) => c.label),
    captions: caps, date, today: d.today,
  });
  const cap = caps.find((c) => c.platform === tab) || caps[0];
  const edit = (change: Partial<Cap>) => setCaps((all) => all.map((c) => (c.platform === cap.platform ? { ...c, ...change } : c)));
  // a tick is a statement about one picture, so choosing another starts the list again
  const choose = (id: string) => { if (id !== pic) { setPic(id); setTicks([]); } };

  const act = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    try { await postJson("/api/approve", { slot_id: item.id, ...body }); push(done, "ok"); await load(); }
    catch (e) { push((e as Error).message, "bad"); }
    finally { setBusy(false); }
  };

  /* New pictures start from the one that is chosen, or from nothing when none is close. */
  const redraw = async () => {
    setBusy(true);
    try {
      await postJson("/api/approve", { slot_id: item.id, action: "prepare" });
      await postJson(`/api/slots/${item.id}/iterate`, { count: 2, provider: "chatgpt", notes: note, parent_id: pic || undefined });
      push("Drawing two new pictures with your note", "ok");
      await load();
    } catch (e) { push((e as Error).message, "bad"); } finally { setBusy(false); }
  };

  return (
    <article className="panel ap-card">
      <header className="ap-head">
        <h2>{item.topic}</h2>
        <span className="small muted">{item.pillar}</span>
        <PlatformMarks names={item.platforms} />
      </header>

      {!isText ? (
        <div className="ap-pics">
          {item.pictures.map((p, i) => (
            <button key={p.id} type="button" className={pic === p.id ? "on" : ""} aria-pressed={pic === p.id} aria-label={`Picture ${i + 1}`} onClick={() => choose(p.id)}>
              <img src={fileUrl(p.file_id)} alt={`Picture ${i + 1} for ${item.topic}`} onLoad={(e) => { if (instagramBox(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)) setFramed(true); }} />
              <span>{pic === p.id ? "✓ This one" : "Choose"}</span>
            </button>
          ))}
        </div>
      ) : null}
      {!isText && framed && item.platforms.includes("Instagram") ? <p className="small muted" style={{ margin: 0 }}>This picture is taller than Instagram allows, so on Instagram it goes out whole with soft edges at the sides.</p> : null}

      {cap ? (
        <div className="stack" style={{ gap: 8 }}>
          {caps.length > 1 ? <div className="chips">{caps.map((c) => <button key={c.platform} type="button" className={`chip ${c.platform === cap.platform ? "on" : ""}`} onClick={() => setTab(c.platform)}>{c.platform}</button>)}</div> : null}
          {cap.title ? <input className="input" aria-label="Title" value={cap.title} onChange={(e) => edit({ title: e.target.value })} /> : null}
          <textarea className="textarea" aria-label={`${cap.platform} caption`} rows={Math.min(14, Math.max(5, Math.ceil(cap.caption.length / 46) + cap.caption.split("\n").length / 2))} value={cap.caption} onChange={(e) => edit({ caption: e.target.value })} />
          {cap.platform !== "Blog" ? <input className="input" aria-label="Hashtags" value={cap.hashtags} placeholder="Hashtags" onChange={(e) => edit({ hashtags: e.target.value })} /> : null}
          {cap.platform === "X" ? <span className="small muted">{fullCaption(cap).length} of 280 characters</span> : null}
        </div>
      ) : null}

      {item.sources.length ? (
        <details className="ap-sources">
          <summary>Check the facts ({item.sources.length} source{item.sources.length === 1 ? "" : "s"})</summary>
          <ul>{item.sources.map((x) => <li key={x.url}><a href={x.url} target="_blank" rel="noreferrer">{x.title}</a></li>)}</ul>
        </details>
      ) : null}

      <div className="ap-when">
        <label className="field"><span>Day</span><input className="input" type="date" min={d.today} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="field"><span>Time</span><input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
      </div>

      {!isText && pic && d.can_approve ? (
        <ul className="ap-checks">
          {d.checks.map((c) => (
            <li key={c.key}><label><input type="checkbox" checked={ticks.includes(c.key)} onChange={(e) => setTicks((t) => (e.target.checked ? [...t, c.key] : t.filter((x) => x !== c.key)))} /><span><strong>{c.label}</strong><em>{c.hint}</em></span></label></li>
          ))}
        </ul>
      ) : null}

      {d.can_approve ? (
        <>
          {problems.length ? <ul className="ap-left">{problems.map((p) => <li key={p}>{p}</li>)}</ul> : null}
          <button type="button" className="btn primary big ap-go" disabled={busy || problems.length > 0} onClick={() => act({ action: "approve", creation_id: pic || undefined, checks: ticks, captions: caps, date, time }, "Approved. It is on the calendar")}>{busy ? "Saving…" : "Approve"}</button>
        </>
      ) : <p className="small muted" style={{ margin: 0 }}>Waiting for an approver. Your account cannot sign work off.</p>}

      {back ? (
        <div className="stack" style={{ gap: 8 }}>
          <textarea className="textarea" rows={2} autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder={back === "words" ? "What should change in the words?" : "What should change in the picture?"} />
          <div className="actions">
            <button type="button" className="btn" disabled={busy || !note.trim()} onClick={() => (back === "words" ? act({ action: "redo", note }, "Writing the captions again with your note") : redraw())}>{back === "words" ? "Write them again" : "Draw them again"}</button>
            <button type="button" className="btn ghost" onClick={() => setBack("")}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="actions">
          {!isText && d.can_create ? <button type="button" className="btn small ghost" onClick={() => setBack("picture")}>New pictures</button> : null}
          <button type="button" className="btn small ghost" onClick={() => setBack("words")}>New captions</button>
          <Link className="btn small ghost" href={`/slot/${item.id}`}>Open the full post</Link>
        </div>
      )}
    </article>
  );
}

/* A post made outside the calendar, or one edited after it was approved. */
function WaitingCard({ post, d, load, push }: { post: Post; d: Data; load: () => Promise<unknown>; push: Push }) {
  const [busy, setBusy] = useState(false);
  const [back, setBack] = useState(false);
  const [note, setNote] = useState("");
  const decide = async (decision: "approved" | "rejected") => {
    setBusy(true);
    try { await postJson("/api/signoff", { id: post.id, decision, note }); push(decision === "approved" ? "Approved" : "Sent back with your note", "ok"); setBack(false); await load(); }
    catch (e) { push((e as Error).message, "bad"); }
    finally { setBusy(false); }
  };
  return (
    <article className="panel ap-card">
      <header className="ap-head"><h2>{post.topic || `${post.platform} post`}</h2><span className="small muted">{post.platform} · {day(post.when, d.today)}</span></header>
      {post.file_id ? <img className="ap-one" src={fileUrl(post.file_id)} alt="" /> : null}
      <p className="ap-text">{post.caption}</p>
      <p className="small muted" style={{ margin: 0 }}>{post.note}</p>
      {d.can_approve ? <button type="button" className="btn primary big ap-go" disabled={busy} onClick={() => decide("approved")}>Approve</button> : null}
      {d.can_approve && back ? (
        <div className="stack" style={{ gap: 8 }}>
          <textarea className="textarea" rows={2} autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="What should change?" />
          <div className="actions"><button type="button" className="btn" disabled={busy || !note.trim()} onClick={() => decide("rejected")}>Send back</button><button type="button" className="btn ghost" onClick={() => setBack(false)}>Cancel</button></div>
        </div>
      ) : d.can_approve && !post.sent_back ? <div className="actions"><button type="button" className="btn small ghost" onClick={() => setBack(true)}>Send back</button></div> : null}
    </article>
  );
}

function ApprovedRow({ post, d, load, push }: { post: Post; d: Data; load: () => Promise<unknown>; push: Push }) {
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState("");
  const how = d.publish.find((p) => p.platform === post.platform);
  const go = async () => {
    if (!confirm(`Publish this on ${post.platform} now?\n\n${post.caption.slice(0, 160)}${post.caption.length > 160 ? "…" : ""}${post.platform === "Instagram" ? "\n\nAn Instagram post can only be removed by hand." : ""}`)) return;
    setBusy(true);
    try {
      const r = await postJson<{ pending?: boolean; note?: string }>("/api/posting", { action: "publish", id: post.id });
      push(r.pending ? r.note || "Handed over" : `Published on ${post.platform}`, "ok");
      await load();
    } catch (e) { push((e as Error).message, "bad"); } finally { setBusy(false); }
  };
  const byHand = async () => {
    setBusy(true);
    try { await postJson("/api/posting", { id: post.id, posted_url: link }); push("Marked as posted", "ok"); await load(); }
    catch (e) { push((e as Error).message, "bad"); } finally { setBusy(false); }
  };
  return (
    <div className="panel ap-row">
      {post.file_id ? <img src={fileUrl(post.file_id)} alt="" /> : null}
      <div>
        <strong>{post.topic || post.caption.split("\n")[0].slice(0, 80)}</strong>
        <p className="small muted" style={{ margin: 0 }}>{post.platform} · {day(post.when, d.today)}{post.when.slice(0, 10) < d.today ? " (its day has passed)" : ""}</p>
        {post.handed ? <p className="small muted" style={{ margin: 0 }}>On its way to {post.platform}. It shows as posted when it is live</p>
          : how?.ready ? <div className="actions"><button type="button" className="btn small primary" disabled={busy} onClick={go}>{busy ? "Publishing…" : `Publish on ${post.platform}`}</button></div>
          : (
            <div className="stack" style={{ gap: 6 }}>
              <p className="small muted" style={{ margin: 0 }}>{how?.note || `Traction can't post to ${post.platform}.`} {post.platform === "X" ? "Press Open X, add the picture and post it there. Then paste the link here." : "Post it yourself, then paste the link."}</p>
              <div className="actions">
                {post.platform === "X" ? <a className="btn small primary" href={`https://x.com/intent/post?text=${encodeURIComponent(post.caption)}`} target="_blank" rel="noreferrer">Open X with the words in</a> : null}
                {post.file_id ? <a className="btn small" href={fileUrl(post.file_id)} download={`${(post.topic || "picture").replace(/[^a-z0-9]+/gi, "-").slice(0, 50)}.png`}>Save the picture</a> : null}
                <button type="button" className="btn small" onClick={() => navigator.clipboard.writeText(post.caption).then(() => push("Text copied", "ok"), () => push("Couldn't copy. Select the text instead", "bad"))}>Copy the text</button>
                <input className="input" aria-label="Live link" placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} />
                <button type="button" className="btn small" disabled={busy || !link.trim()} onClick={byHand}>Mark posted</button>
              </div>
            </div>
          )}
      </div>
    </div>
  );
}

function MakingRow({ item, d, load, push }: { item: Item; d: Data; load: () => Promise<unknown>; push: Push }) {
  const [busy, setBusy] = useState(false);
  const act = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    try { await postJson("/api/approve", { slot_id: item.id, ...body }); push(done, "ok"); await load(); }
    catch (e) { push((e as Error).message, "bad"); } finally { setBusy(false); }
  };
  const running = item.auto && item.state === "working";
  const picture = item.format === "video" || item.format === "carousel";
  return (
    <div className="panel ap-row">
      <div>
        <strong>{item.topic}</strong>
        <p className="small muted" style={{ margin: 0 }}>{day(item.date, d.today)} · {item.platforms.join(", ")}</p>
        <p className="small" style={{ margin: 0 }}>{running ? <><span className="pulse" aria-hidden="true" /> {item.why}</> : item.auto || item.state === "stuck" ? item.why : "Not started"}</p>
        <div className="actions">
          {!running && d.can_create ? <button type="button" className="btn small primary" disabled={busy} onClick={() => act({ action: "prepare", format: picture ? "image" : undefined }, "Started. It comes to the top of this page when it is done")}>{item.auto ? "Try again" : picture ? "Make it as a picture post" : "Get it ready"}</button> : null}
          <Link className="btn small ghost" href={`/slot/${item.id}`}>Open</Link>
          {running && d.can_create ? <button type="button" className="btn small ghost" disabled={busy} onClick={() => act({ action: "stop" }, "Stopped")}>Stop</button> : null}
        </div>
      </div>
    </div>
  );
}
