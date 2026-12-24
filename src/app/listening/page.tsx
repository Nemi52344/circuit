"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, postJson, fmtDay } from "@/lib/api";
import { Pill, Empty, Modal, useToast } from "@/components/ui";
import { Kpi, Tabs } from "@/components/Sheet";
import type { Comment } from "@/lib/listen";
import { foldSame } from "@/lib/calmath";

/* What people said back, and what to say to them.

   Nexus drafts every reply in the brand's voice and then stops. You read it, change what is
   wrong, copy it, and post it yourself. That is deliberate: a reply from the brand account is
   the brand speaking in public, usually to somebody who is annoyed, and nothing in this app
   should do that on its own at half past nine in the morning. */

type Reach = { platform: string; connected: boolean; canRead: boolean; note: string };
type Data = {
  comments: Comment[];
  summary: { waiting: number; drafted: number; sent: number; complaints: number; questions: number };
  reach: Reach[]; kinds: string[]; statuses: string[];
};

const KIND_TONE: Record<string, string> = { complaint: "bad", question: "warn", buying: "ok", praise: "ok", spam: "" };

export default function ListeningPage() {
  const [d, setD] = useState<Data | null>(null);
  const [tab, setTab] = useState("open");
  const [busy, setBusy] = useState("");
  const [paste, setPaste] = useState<{ platform: string; text: string; post: string } | null>(null);
  const { push, view } = useToast();
  const router = useRouter();
  const [xlink, setXlink] = useState<string | null>(null);
  /* The reply a person is about to send in public: asked once more before it goes. */
  const [confirm, setConfirm] = useState("");

  const load = useCallback(() => api<Data>("/api/listening").then(setD).catch((e: Error) => push(e.message, "bad")), [push]);
  useEffect(() => { load(); }, [load]);

  const act = async (body: Record<string, unknown>, label: string) => {
    setBusy(label);
    try {
      const r = await postJson<Record<string, unknown>>("/api/listening", body);
      if (body.action === "draft") {
        const n = Number(r.drafted || 0);
        const errs = (r.errors as string[]) || [];
        push(errs.length ? errs[0] : n ? `${n} repl${n === 1 ? "y" : "ies"} drafted — read them before sending` : "Nothing new to answer", errs.length ? "bad" : n ? "ok" : "");
      } else if (body.action === "pull") {
        const errs = (r.errors as string[]) || [];
        push(errs.length ? errs[0] : `${r.added} new of ${r.found} found`, errs.length ? "bad" : "ok");
      } else if (body.action === "pull_linkedin") {
        const errs = (r.errors as string[]) || [];
        push(errs.length ? errs[0] : `LinkedIn read: ${r.added} new of ${r.found} comments`, errs.length ? "bad" : "ok");
      } else if (body.action === "link") {
        push("Added. Draft the replies to get an answer for it.", "ok");
        setXlink(null);
      } else if (body.action === "send") {
        push("Reply sent on LinkedIn", "ok");
        setConfirm("");
      } else if (body.action === "paste") {
        push(`${r.added} added`, "ok");
        setPaste(null);
      }
      load();
    } catch (e) { push((e as Error).message, "bad"); } finally { setBusy(""); }
  };

  const patch = async (id: string, body: Record<string, unknown>) => {
    try { await postJson("/api/listening", { id, ...body }); load(); }
    catch (e) { push((e as Error).message, "bad"); }
  };

  /* The copies of one comment, set aside together once the first has been dealt with. */
  const leaveCopies = async (ids: string[]) => {
    setBusy("copies");
    try {
      for (const id of ids) await postJson("/api/listening", { id, status: "ignored" });
      push(`${ids.length} cop${ids.length === 1 ? "y" : "ies"} moved to Left alone`, "ok");
      load();
    } catch (e) { push((e as Error).message, "bad"); } finally { setBusy(""); }
  };

  const copy = async (c: Comment) => {
    try {
      await navigator.clipboard.writeText(c.draft);
      push("Copied — paste it into the post and then mark it sent", "ok");
    } catch { push("Could not reach the clipboard; select the text instead", "bad"); }
  };

  if (!d) return <p className="muted">Loading…</p>;
  const s = d.summary;
  const shown = d.comments.filter((c) =>
    tab === "open" ? c.status === "new" || c.status === "drafted"
      : tab === "sent" ? c.status === "sent"
      : tab === "ignored" ? c.status === "ignored" : true);
  const groups = foldSame(shown);

  return (
    <div className="stack">
      {view}
      <div className="page-head">
        <div>
          <h1>Engager</h1>
          <p className="lede">
            Comments on our own posts, and a reply drafted for each one in our voice.
            Nexus writes them; you read them and press Send. Nothing here is posted on its own.
          </p>
        </div>
        <span className="actions">
          <button className="btn" type="button" disabled={Boolean(busy)} onClick={() => setPaste({ platform: "LinkedIn", text: "", post: "" })}>Paste comments</button>
          <button className="btn" type="button" disabled={Boolean(busy)} onClick={() => setXlink("")}>Add a reply from X</button>
          <button className="btn" type="button" disabled={Boolean(busy)} onClick={() => act({ action: "pull" }, "pull")}>{busy === "pull" ? "Reading…" : "Read Instagram"}</button>
          <button className="btn" type="button" disabled={Boolean(busy)} onClick={() => act({ action: "pull_linkedin" }, "pull_linkedin")}>{busy === "pull_linkedin" ? "Reading, about a minute…" : "Read LinkedIn"}</button>
          <button className="btn primary" type="button" disabled={Boolean(busy)} onClick={() => act({ action: "draft" }, "draft")}>{busy === "draft" ? "Writing…" : "Draft the replies"}</button>
        </span>
      </div>

      <Tabs
        tabs={[{ key: "join", label: "Other people's posts" }, { key: "own", label: "Comments on our posts", count: s.waiting }]}
        active="own" onPick={(k) => { if (k === "join") router.push("/engage"); }}
      />

      <div className="grid-cards">
        <Kpi label="Waiting on you" value={String(s.waiting)} hint={s.drafted ? `${s.drafted} already drafted` : "nothing drafted yet"} tone={s.waiting ? "graphite" : ""} />
        <Kpi label="Complaints" value={String(s.complaints)} hint={s.complaints ? "Answer these first" : "none open"} tone={s.complaints ? "graphite" : ""} />
        <Kpi label="Questions" value={String(s.questions)} />
        <Kpi label="Replied" value={String(s.sent)} hint="Marked sent by you" />
      </div>

      <section className="panel stack" style={{ gap: 10 }}>
        <div className="panel-head" style={{ marginBottom: 0 }}><h3>Where we can listen</h3></div>
        <div className="list">
          {d.reach.map((r) => (
            <div key={r.platform} className="list-item" style={{ gridTemplateColumns: "auto 1fr auto" }}>
              <div className={`dot ${r.canRead ? "ok" : r.connected ? "warn" : "bad"}`} />
              <div><strong>{r.platform}</strong><p>{r.note}</p></div>
              <Pill tone={r.canRead ? "ok" : ""}>{r.canRead ? "reads by itself" : "paste it in"}</Pill>
            </div>
          ))}
        </div>
      </section>

      <Tabs
        tabs={[
          { key: "open", label: "To answer", count: d.comments.filter((c) => c.status === "new" || c.status === "drafted").length },
          { key: "sent", label: "Replied", count: d.comments.filter((c) => c.status === "sent").length },
          { key: "ignored", label: "Left alone", count: d.comments.filter((c) => c.status === "ignored").length },
          { key: "all", label: "Everything", count: d.comments.length },
        ]}
        active={tab} onPick={setTab}
      />

      {shown.length ? (
        <div className="stack" style={{ gap: 10 }}>
          {groups.map(({ lead: c, copies }) => (
            <section key={c.id} className="panel stack" style={{ gap: 9 }}>
              <div className="fact-top">
                <Pill>{c.platform}</Pill>
                {c.kind !== "unsorted" ? <Pill tone={KIND_TONE[c.kind] || ""}>{c.kind}</Pill> : null}
                <span className="small muted">
                  {c.author ? `${c.author} · ` : ""}{c.posted_at ? fmtDay(c.posted_at) : ""}
                  {c.post_title ? ` · on “${c.post_title}”` : ""}
                </span>
                {c.post_ref?.startsWith("http") ? <a className="btn small ghost" href={c.post_ref} target="_blank" rel="noreferrer">See the post ↗</a> : null}
              </div>
              <blockquote className="said">{c.text}</blockquote>
              {copies.length ? (
                <div className="note small" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                  <span>The same comment was left under {copies.length} other post{copies.length === 1 ? "" : "s"}. One reply here is enough.</span>
                  {tab === "open" ? (
                    <button className="btn small" type="button" disabled={Boolean(busy)} onClick={() => leaveCopies(copies.map((x) => x.id))}>
                      {busy === "copies" ? "Moving…" : `Leave the other ${copies.length}`}
                    </button>
                  ) : null}
                </div>
              ) : null}

              {c.draft ? (
                <>
                  <label className="field">
                    <span>Our reply <em className="muted">change anything you do not like</em></span>
                    <textarea className="textarea" rows={3} defaultValue={c.draft}
                      onBlur={(e) => e.target.value !== c.draft && patch(c.id, { draft: e.target.value })} />
                  </label>
                  {c.why ? <p className="small muted" style={{ margin: 0 }}>Why this: {c.why}</p> : null}
                  <div className="actions">
                    {c.platform === "LinkedIn" && c.source === "linkedin" && c.status !== "sent" ? (
                      confirm === c.id ? (
                        <>
                          <span className="small">This goes out in public from the company page. Send it?</span>
                          <button className="btn small primary" type="button" disabled={Boolean(busy)} onClick={() => act({ action: "send", id: c.id }, `send-${c.id}`)}>{busy === `send-${c.id}` ? "Sending…" : "Yes, send it"}</button>
                          <button className="btn small ghost" type="button" disabled={Boolean(busy)} onClick={() => setConfirm("")}>Not yet</button>
                        </>
                      ) : <button className="btn small primary" type="button" disabled={Boolean(busy)} onClick={() => setConfirm(c.id)}>Send on LinkedIn</button>
                    ) : null}
                    {c.platform === "X" && /^\d+$/.test(c.external_id) && c.status !== "sent" ? (
                      <a className="btn small primary" target="_blank" rel="noreferrer"
                        href={`https://x.com/intent/post?in_reply_to=${c.external_id}&text=${encodeURIComponent(c.draft)}`}>Reply on X ↗</a>
                    ) : null}
                    <button className={`btn small ${(c.platform === "LinkedIn" && c.source === "linkedin") || (c.platform === "X" && /^\d+$/.test(c.external_id)) ? "" : "primary"}`} type="button" onClick={() => copy(c)}>Copy the reply</button>
                    {c.status !== "sent" ? <button className="btn small" type="button" onClick={() => patch(c.id, { status: "sent" })}>I have posted it</button> : null}
                    <button className="btn small ghost" type="button" onClick={() => patch(c.id, { status: "ignored" })}>Leave it</button>
                  </div>
                </>
              ) : (
                <div className="actions">
                  <span className="small muted">No reply drafted yet.</span>
                  <button className="btn small" type="button" disabled={Boolean(busy)} onClick={() => act({ action: "draft" }, "draft")}>Draft the replies</button>
                  <button className="btn small ghost" type="button" onClick={() => patch(c.id, { status: "ignored" })}>Leave it</button>
                </div>
              )}
            </section>
          ))}
        </div>
      ) : (
        <Empty title={tab === "open" ? "Nothing waiting" : "Nothing here"}
          hint={tab === "open" ? "Press Read LinkedIn, add a reply from X by its link, or paste comments in." : ""} />
      )}

      {paste ? (
        <Modal title="Paste comments" eyebrow="One per line" onClose={() => setPaste(null)}>
          <div className="stack">
            <p className="small muted" style={{ margin: 0 }}>
              Copy the comments off the post and paste them here, one per line.
              <code>Name: what they said</code> is understood; a bare line works too.
            </p>
            <div className="form-grid">
              <label className="field"><span>Where from</span>
                <select className="select" value={paste.platform} onChange={(e) => setPaste({ ...paste, platform: e.target.value })}>
                  <option>LinkedIn</option><option>X</option><option>Instagram</option><option>Facebook</option><option>YouTube</option>
                </select>
              </label>
              <label className="field"><span>Which post <em className="muted">optional</em></span>
                <input className="input" value={paste.post} onChange={(e) => setPaste({ ...paste, post: e.target.value })} placeholder="so the reply knows what it is under" />
              </label>
            </div>
            <label className="field"><span>The comments</span>
              <textarea className="textarea" rows={9} value={paste.text} onChange={(e) => setPaste({ ...paste, text: e.target.value })}
                placeholder={"Ramesh: what is the real range in city traffic?\nPriya: service centre near Velachery?"} />
            </label>
            <div className="actions">
              <button className="btn primary" type="button" disabled={!paste.text.trim() || Boolean(busy)}
                onClick={() => act({ action: "paste", platform: paste.platform, paste: paste.text, post_title: paste.post }, "paste")}>Add them</button>
              <button className="btn ghost" type="button" onClick={() => setPaste(null)}>Cancel</button>
            </div>
          </div>
        </Modal>
      ) : null}

      {xlink !== null ? (
        <Modal title="Add a reply from X" eyebrow="By its link" onClose={() => setXlink(null)}>
          <div className="stack">
            <p className="small muted" style={{ margin: 0 }}>
              Open the reply on X, press Share, then Copy link, and paste it here. Nexus reads what they wrote,
              drafts our answer, and Reply on X opens X with the answer already typed under their post.
            </p>
            <label className="field"><span>Link to the reply</span>
              <input className="input" autoFocus value={xlink} onChange={(e) => setXlink(e.target.value)} placeholder="https://x.com/someone/status/1234567890" />
            </label>
            <div className="actions">
              <button className="btn primary" type="button" disabled={!xlink.trim() || Boolean(busy)} onClick={() => act({ action: "link", url: xlink }, "link")}>{busy === "link" ? "Reading…" : "Add it"}</button>
              <button className="btn ghost" type="button" onClick={() => setXlink(null)}>Cancel</button>
            </div>
          </div>
        </Modal>
      ) : null}

    </div>
  );
}
