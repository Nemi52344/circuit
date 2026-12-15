"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { api, postJson, fmtDay, fileUrl } from "@/lib/api";
import { Empty, Modal, useToast } from "@/components/ui";
import { LineChart, type Point } from "@/components/Chart";
import {
  CMETRICS, PERIODS, val, total, mean, show, change, slice, bestPeriod, buckets, byFormat, byWeekday, byTime, mix, ranked, findings, toCsv,
  type CPost, type CMetric, type Group,
} from "@/lib/channelmath";

/* Reports → Channels. Pick a channel and its numbers come up as charts: how they moved, post by
   post, what the interactions are made of, which format, day and time of day do best, and how
   the followers grew. "All channels" sets the four side by side.

   Each channel has a card that says how it is connected and lets it be read now. Nothing is
   estimated: a number a platform did not give is a dash, and a period with no posts is a gap. */

type Channel = { platform: string; connected: boolean; can_read: boolean; posts: number; followers: number | null; last_read: string; error: string; note: string; name: string };
type PageDay = { platform: string; day: string; followers: number | null; impressions: number | null; clicks: number | null; likes: number | null; comments: number | null; shares: number | null };
type Data = { channels: Channel[]; posts: CPost[]; pages: PageDay[]; reading: string[] };

const ago = (iso: string) => {
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (!Number.isFinite(m)) return "";
  return m < 2 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`;
};
const first = (s: string, n = 80) => { const t = s.replace(/\s+/g, " ").trim(); return t ? (t.length > n ? `${t.slice(0, n).trimEnd()}…` : t) : "No caption"; };

function Moved({ now, before, label }: { now: number | null; before: number | null; label: string }) {
  const c = change(now, before);
  if (c === null) return <small className="rc-move">{label}</small>;
  return <small className={`rc-move ${c > 0 ? "is-up" : c < 0 ? "is-down" : ""}`}>{c > 0 ? "↑" : c < 0 ? "↓" : "→"} {Math.abs(c)}% on the stretch before</small>;
}

/* Upright bars with a readout underneath. A bar with nothing behind it is not drawn at all. */
function Bars({ rows, metric, onPick, tall = 150 }: { rows: { key: string; label: string; value: number | null; note?: string }[]; metric: CMetric; onPick?: (key: string) => void; tall?: number }) {
  const [at, setAt] = useState<number | null>(null);
  const top = Math.max(1, ...rows.map((r) => r.value || 0));
  const shown = at !== null ? rows[at] : null;
  const every = Math.max(1, Math.ceil(rows.length / 12));
  return (
    <div className="rc-bars-wrap" onMouseLeave={() => setAt(null)}>
      <div className="rc-bars" style={{ height: tall }}>
        {rows.map((r, i) => (
          <button key={r.key} type="button" className={`rc-bar ${at === i ? "on" : ""} ${r.value === null ? "is-none" : ""}`} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)}
            onClick={() => onPick?.(r.key)} aria-label={`${r.label}: ${show(r.value, metric)}`} tabIndex={onPick ? 0 : -1}>
            <i style={{ height: r.value === null ? 0 : `${Math.max(2, (r.value / top) * 100)}%` }} />
          </button>
        ))}
      </div>
      <div className="rc-bars-axis">
        {rows.map((r, i) => <span key={r.key}>{i % every === 0 ? r.label : ""}</span>)}
      </div>
      <div className={`c-read ${shown ? "on" : ""}`} aria-live="polite">
        {shown ? <><b>{shown.label}</b><span>{show(shown.value, metric)}</span>{shown.note ? <i>{shown.note}</i> : null}</> : <i>Point at a bar to read it.</i>}
      </div>
    </div>
  );
}

/* Lying-down bars for a handful of groups: formats, weekdays, times of day. */
function Rows({ groups, metric }: { groups: Group[]; metric: CMetric }) {
  const top = Math.max(1, ...groups.map((g) => g.value || 0));
  const fair = groups.filter((g) => g.posts >= 3 && g.value !== null).sort((a, b) => b.value! - a.value!);
  const best = fair.length >= 2 ? fair[0] : null;
  return (
    <div className="rc-rows">
      {groups.map((g) => (
        <div key={g.label} className={`rc-row ${best && g.label === best.label ? "is-best" : ""}`}>
          <span className="rc-row-name">{g.label}</span>
          <span className="rc-row-track"><i style={{ width: g.value ? `${Math.max(3, (g.value / top) * 100)}%` : 0 }} /></span>
          <span className="rc-row-num">{show(g.value, metric)}</span>
          <small>{g.posts ? `${g.posts} post${g.posts === 1 ? "" : "s"}` : "none"}</small>
        </div>
      ))}
    </div>
  );
}

export default function ChannelsTab({ start = "" }: { start?: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [platform, setPlatformState] = useState(start || "Instagram");
  const [period, setPeriod] = useState("");
  const [metric, setMetric] = useState<CMetric>("views");
  const [xOpen, setXOpen] = useState(false);
  const [liOpen, setLiOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const { push, view } = useToast();
  const wasReading = useRef<string[]>([]);

  const load = useCallback(() => api<Data>("/api/reports/channels").then((x) => { setD(x); return x; }).catch((e: Error) => { setError(e.message); return null; }), []);
  useEffect(() => { load(); }, [load]);

  /* The channel is in the address (?channel=LinkedIn), so a view can be linked to. */
  useEffect(() => {
    const c = new URLSearchParams(window.location.search).get("channel");
    if (c) setPlatformState(c);
  }, []);
  const setPlatform = useCallback((p: string) => {
    setPlatformState(p); setPeriod(""); setMetric("views");
    const u = new URL(window.location.href);
    u.searchParams.set("channel", p);
    window.history.replaceState(null, "", u.toString());
  }, []);

  /* While a channel is being read, ask again every few seconds until it is done. */
  const reading = d?.reading || [];
  useEffect(() => {
    const done = wasReading.current.filter((p) => !reading.includes(p));
    wasReading.current = reading;
    for (const p of done) {
      const c = d?.channels.find((x) => x.platform === p);
      if (c?.error) push(`${p}: ${c.error}`, "bad"); else push(`${p} is up to date.`, "ok");
    }
    if (!reading.length) return;
    const t = setTimeout(load, 5000);
    return () => clearTimeout(t);
  }, [reading, d, load, push]);

  const read = async (p: string) => {
    try {
      const r = await postJson<{ reading: string[] }>("/api/reports/channels", { action: "read", platform: p });
      setD((x) => (x ? { ...x, reading: r.reading } : x));
    } catch (e) { push((e as Error).message, "bad"); }
  };

  const all = useMemo(() => d?.posts || [], [d]);
  const mine = useMemo(() => (platform === "All" ? all : all.filter((p) => p.platform === platform)), [all, platform]);
  const usePeriod = period || bestPeriod(mine);
  const { cur, prev } = useMemo(() => slice(mine, usePeriod), [mine, usePeriod]);
  const metrics = useMemo(() => CMETRICS.filter((m) => cur.some((p) => val(p, m.key) !== null)), [cur]);
  const m = metrics.find((x) => x.key === metric) || metrics[0] || CMETRICS[0];

  if (error) return <div className="note bad">Could not load the channels: {error}</div>;
  if (!d) return <p className="muted">Loading…</p>;

  const channel = d.channels.find((c) => c.platform === platform) || null;
  const days = PERIODS.find((p) => p.key === usePeriod)?.days || 0;
  const time = buckets(cur, days ? Date.now() - days * 86400_000 : undefined);
  const follow = d.pages.filter((p) => p.platform === platform && p.followers !== null);
  const followNow = channel?.followers ?? (platform === "All" ? d.channels.reduce((a, c) => a + (c.followers || 0), 0) || null : null);
  const top = ranked(cur, m.key);
  const words = findings(cur, prev, usePeriod);
  const parts = mix(cur);
  const partsSum = parts.reduce((a, b) => a + b.value, 0) || 1;
  const open = openId ? all.find((p) => p.id === openId) || null : null;
  const perPost = [...cur].reverse().slice(-60);
  const seenWord = platform === "LinkedIn" || platform === "X" ? "seen" : "reached";

  const download = () => {
    const blob = new Blob(["﻿" + toCsv(cur)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${platform.toLowerCase()}-posts-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const copy = async () => {
    const lines = [
      `${platform === "All" ? "All channels" : platform}: ${PERIODS.find((p) => p.key === usePeriod)?.label}`,
      `Posts: ${cur.length}`, `Reach: ${show(total(cur, "views"))}`, `Interactions: ${show(total(cur, "interactions"))}`,
      `Engagement rate: ${show(total(cur, "engagement"), "engagement")}`, followNow ? `Followers: ${show(followNow)}` : "", "", ...words.map((w) => `- ${w}`),
    ].filter((l, i) => l || i === 5);
    try { await navigator.clipboard.writeText(lines.join("\n")); push("Summary copied.", "ok"); } catch { push("Could not copy. Select the text and copy it by hand.", "bad"); }
  };

  return (
    <div className="stack rc">
      {view}

      {/* ---------------- the channels ---------------- */}
      <div className="rc-cards no-print">
        {d.channels.map((c) => {
          const busy = reading.includes(c.platform);
          return (
            <div key={c.platform} className={`rc-card ${platform === c.platform ? "on" : ""}`}>
              <button type="button" className="rc-card-main" onClick={() => setPlatform(c.platform)} aria-pressed={platform === c.platform}>
                <span className="rc-card-top">
                  <b>{c.platform}</b>
                  <span className={`pill ${c.connected ? "ok" : ""}`}>{c.platform === "X" ? (c.connected ? "By hand" : "Not added") : c.connected ? "Connected" : "Not connected"}</span>
                </span>
                <span className="rc-card-num">{show(c.followers)}<small>followers</small></span>
                <small>{c.name ? `${c.name} · ` : ""}{c.posts} post{c.posts === 1 ? "" : "s"}{c.last_read ? ` · read ${ago(c.last_read)}` : ""}</small>
              </button>
              <span className="rc-card-acts">
                {c.platform === "X" ? <button type="button" className="btn small" onClick={() => setXOpen(true)}>Add a post</button>
                  : !c.connected && c.platform === "LinkedIn" ? <button type="button" className="btn small primary" onClick={() => setLiOpen(true)}>Connect</button>
                  : !c.connected ? <Link className="btn small primary" href="/settings">Connect</Link>
                  : <button type="button" className="btn small" disabled={busy} onClick={() => read(c.platform)}>{busy ? "Reading…" : "Read now"}</button>}
                {c.platform === "LinkedIn" && c.connected ? <button type="button" className="btn small ghost" onClick={() => setLiOpen(true)}>Change page</button> : null}
              </span>
            </div>
          );
        })}
        <div className={`rc-card ${platform === "All" ? "on" : ""}`}>
          <button type="button" className="rc-card-main" onClick={() => setPlatform("All")} aria-pressed={platform === "All"}>
            <span className="rc-card-top"><b>All channels</b></span>
            <span className="rc-card-num">{show(d.channels.reduce((a, c) => a + (c.followers || 0), 0) || null)}<small>followers together</small></span>
            <small>{all.length} posts · side by side</small>
          </button>
        </div>
      </div>

      {channel ? <p className={`small ${channel.error ? "rc-err" : "muted"}`} style={{ margin: 0 }}>{channel.error ? `Last read failed: ${channel.error} ` : ""}{channel.note}</p> : null}

      {!mine.length ? (
        <Empty title={platform === "X" ? "No posts from X yet" : `No ${platform} posts read yet`}
          hint={platform === "X" ? "Press Add a post, paste the link to a post on X and type its numbers from the post's analytics."
            : channel?.connected ? (reading.includes(platform) ? "Reading now. This takes a minute or two; the charts appear here by themselves." : "Press Read now on its card. The charts appear as soon as the posts are in.")
            : "Connect it from its card above. Nothing is made up in the meantime."} />
      ) : (
        <>
          {/* ---------------- period, number, export ---------------- */}
          <div className="rc-bar">
            <h3 className="rc-title">{platform === "All" ? "All channels" : platform}<small>{cur.length ? `${fmtDay(cur[cur.length - 1].posted_at)} to ${fmtDay(cur[0].posted_at)}` : "no posts in this period"}</small></h3>
            <span className="rc-bar-acts no-print">
              <select className="input" aria-label="Period" value={usePeriod} onChange={(e) => setPeriod(e.target.value)}>
                {PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
              <button type="button" className="btn small" onClick={copy}>Copy summary</button>
              <button type="button" className="btn small" onClick={download} disabled={!cur.length}>Download CSV</button>
              <button type="button" className="btn small" onClick={() => window.print()}>Print or save PDF</button>
            </span>
          </div>

          {!cur.length ? (
            <Empty title="Nothing was posted in this period" hint={`The last post went out on ${fmtDay(mine[0].posted_at)}. Pick a longer period.`} />
          ) : (
            <>
              <div className="rc-kpis">
                <div><strong>{cur.length}</strong><span>posts</span><Moved now={cur.length} before={prev ? prev.length : null} label={prev ? "none in the stretch before" : "since the first post"} /></div>
                <div><strong>{show(total(cur, "views"))}</strong><span>people {seenWord}</span><Moved now={total(cur, "views")} before={prev ? total(prev, "views") : null} label={`${show(mean(cur, "views"))} a post`} /></div>
                <div><strong>{show(total(cur, "interactions"))}</strong><span>interactions</span><Moved now={total(cur, "interactions")} before={prev ? total(prev, "interactions") : null} label={`${show(mean(cur, "interactions"))} a post`} /></div>
                <div><strong>{show(total(cur, "engagement"), "engagement")}</strong><span>engagement rate</span><Moved now={total(cur, "engagement")} before={prev ? total(prev, "engagement") : null} label="interactions over reach" /></div>
                <div><strong>{show(followNow)}</strong><span>followers</span>
                  {follow.length > 1 ? <Moved now={follow[follow.length - 1].followers} before={follow[0].followers} label="" /> : <small className="rc-move">{followNow ? "counted from today on" : "not given"}</small>}</div>
              </div>

              {words.length ? (
                <section className="panel rc-words">
                  <h3>What this says</h3>
                  <ul>{words.map((w) => <li key={w}>{w}</li>)}</ul>
                </section>
              ) : null}

              <div className="seg rc-metrics no-print" role="group" aria-label="Which number the charts show">
                {metrics.map((x) => <button key={x.key} type="button" className={`seg-btn ${m.key === x.key ? "on" : ""}`} aria-pressed={m.key === x.key} title={x.hint || undefined} onClick={() => setMetric(x.key)}>{x.label}</button>)}
              </div>

              {/* ---------------- over time ---------------- */}
              <section className="panel stack">
                <div className="panel-head" style={{ marginBottom: 0 }}>
                  <h3>{m.label}, {time.by} by {time.by}</h3>
                  <span className="small muted">{m.key === "engagement" ? "Interactions over reach" : `Added up for each ${time.by}`}. A break in the line is a {time.by} with no posts.</span>
                </div>
                {time.rows.length > 1 ? (
                  <LineChart unit={m.label.toLowerCase()} height={220} points={time.rows.map((b): Point => {
                    const v = total(b.posts, m.key);
                    return { label: b.label, value: v || 0, empty: !b.posts.length || v === null, thin: m.key === "engagement" && b.posts.length < 3, note: `${b.posts.length} post${b.posts.length === 1 ? "" : "s"}` };
                  })} />
                ) : <p className="small muted">Everything here was posted in one {time.by}, so there is no line to draw yet.</p>}
              </section>

              {platform === "All" ? (
                <section className="panel stack">
                  <div className="panel-head" style={{ marginBottom: 0 }}><h3>Channel against channel</h3><span className="small muted">Same period, same numbers.</span></div>
                  <div className="table-wrap">
                    <table className="data">
                      <thead><tr><th>Channel</th><th className="num">Followers</th><th className="num">Posts</th><th className="num">Reach</th><th className="num">Reach a post</th><th className="num">Interactions</th><th className="num">Engagement</th></tr></thead>
                      <tbody>
                        {d.channels.map((c) => {
                          const set = cur.filter((p) => p.platform === c.platform);
                          return (
                            <tr key={c.platform}>
                              <td className="strong"><button type="button" className="rpm-link" onClick={() => setPlatform(c.platform)}>{c.platform}</button></td>
                              <td className="num">{show(c.followers)}</td><td className="num">{set.length || "—"}</td>
                              <td className="num">{show(total(set, "views"))}</td><td className="num">{show(mean(set, "views"))}</td>
                              <td className="num">{show(total(set, "interactions"))}</td><td className="num">{show(total(set, "engagement"), "engagement")}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <Rows metric={m.key} groups={d.channels.map((c) => { const set = cur.filter((p) => p.platform === c.platform); return { label: c.platform, posts: set.length, value: mean(set, m.key) }; })} />
                  <p className="small muted" style={{ margin: 0 }}>The bars are the average post on each channel, by {m.label.toLowerCase()}.</p>
                </section>
              ) : null}

              {/* ---------------- post by post ---------------- */}
              <section className="panel stack">
                <div className="panel-head" style={{ marginBottom: 0 }}>
                  <h3>{m.label}, post by post</h3>
                  <span className="small muted">Oldest on the left{cur.length > 60 ? ", the latest 60" : ""}. Click a bar to open the post.</span>
                </div>
                <Bars metric={m.key} onPick={setOpenId} rows={perPost.map((p) => ({ key: p.id, label: fmtDay(p.posted_at), value: val(p, m.key), note: `${platform === "All" ? `${p.platform} · ` : ""}${p.format} · ${first(p.caption, 60)}` }))} />
              </section>

              <div className="rc-two">
                {/* ---------------- what the interactions are ---------------- */}
                <section className="panel stack">
                  <div className="panel-head" style={{ marginBottom: 0 }}><h3>What the interactions are</h3></div>
                  {parts.length ? (
                    <>
                      <div className="rc-mix" role="img" aria-label={parts.map((p) => `${p.label} ${Math.round((p.value / partsSum) * 100)}%`).join(", ")}>
                        {parts.map((p) => <i key={p.key} className={`is-${p.key}`} style={{ width: `${(p.value / partsSum) * 100}%` }} />)}
                      </div>
                      <div className="rc-legend">
                        {parts.map((p) => <span key={p.key}><i className={`is-${p.key}`} /><b>{p.label}</b> {show(p.value)} <small>{Math.round((p.value / partsSum) * 100)}%</small></span>)}
                      </div>
                    </>
                  ) : <p className="small muted">No interactions counted in this period.</p>}
                </section>

                <section className="panel stack">
                  <div className="panel-head" style={{ marginBottom: 0 }}><h3>By format</h3><span className="small muted">Average {m.label.toLowerCase()} a post</span></div>
                  <Rows metric={m.key} groups={byFormat(cur, m.key)} />
                </section>

                <section className="panel stack">
                  <div className="panel-head" style={{ marginBottom: 0 }}><h3>By day of the week</h3><span className="small muted">Average {m.label.toLowerCase()} a post</span></div>
                  <Rows metric={m.key} groups={byWeekday(cur, m.key)} />
                </section>

                <section className="panel stack">
                  <div className="panel-head" style={{ marginBottom: 0 }}><h3>By time of day</h3><span className="small muted">Your local time</span></div>
                  <Rows metric={m.key} groups={byTime(cur, m.key)} />
                </section>
              </div>
              <p className="small muted" style={{ margin: 0 }}>The best group is marked only when at least two groups have three posts or more to compare.</p>

              {/* ---------------- followers ---------------- */}
              {platform !== "All" ? (
                <section className="panel stack">
                  <div className="panel-head" style={{ marginBottom: 0 }}><h3>Followers</h3><span className="small muted">{show(followNow)} now</span></div>
                  {follow.length > 1
                    ? <LineChart unit="followers" points={follow.map((f): Point => ({ label: fmtDay(f.day), value: f.followers || 0 }))} />
                    : <p className="small muted" style={{ margin: 0 }}>{followNow ? "Traction notes the count each day it reads the channel, starting today. The line appears from the second day." : platform === "X" ? "Type the follower count when you add a post and it is noted for that day." : "The count is noted each day the channel is read."}</p>}
                </section>
              ) : null}

              {/* ---------------- best and worst ---------------- */}
              <section className="panel stack">
                <div className="panel-head" style={{ marginBottom: 0 }}><h3>Posts by {m.label.toLowerCase()}</h3><span className="small muted">Best first{top.length < cur.length ? ` · ${cur.length - top.length} without this number` : ""}</span></div>
                <div className="table-wrap">
                  <table className="data rc-posts">
                    <thead><tr><th>#</th><th>Post</th><th className="num">Reach</th><th className="num">Likes</th><th className="num">Comments</th><th className="num">Shares</th><th className="num">Engagement</th></tr></thead>
                    <tbody>
                      {top.slice(0, 10).map((r, i) => (
                        <tr key={r.post.id} onClick={() => setOpenId(r.post.id)} className="rc-click">
                          <td className="muted">{i + 1}</td>
                          <td className="strong">{first(r.post.caption, 70)}<span className="sub">{platform === "All" ? `${r.post.platform} · ` : ""}{r.post.format} · {fmtDay(r.post.posted_at)}</span></td>
                          <td className="num">{show(val(r.post, "views"))}</td><td className="num">{show(r.post.likes)}</td><td className="num">{show(r.post.comments)}</td>
                          <td className="num">{show(r.post.shares)}</td><td className="num">{show(val(r.post, "engagement"), "engagement")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {top.length > 13 ? <p className="small muted" style={{ margin: 0 }}>Lowest: {top.slice(-3).reverse().map((r) => `${first(r.post.caption, 40)} (${show(r.value, m.key)})`).join(" · ")}</p> : null}
              </section>
            </>
          )}
        </>
      )}

      {open ? (
        <Modal title={`${open.platform} · ${open.format} · ${fmtDay(open.posted_at)}`} onClose={() => setOpenId(null)}>
          <div className="rc-open">
            {open.file_id ? <img src={fileUrl(open.file_id)} alt="" /> : null}
            <p>{open.caption || "No caption"}</p>
            <div className="rc-open-nums">
              {CMETRICS.map((x) => <div key={x.key}><b>{show(val(open, x.key), x.key)}</b><small>{x.label}</small></div>)}
            </div>
            <span className="actions">
              {open.permalink ? <a className="btn small" href={open.permalink} target="_blank" rel="noreferrer">Open the post ↗</a> : null}
              {open.platform === "X" ? <button type="button" className="btn small ghost" onClick={async () => { await postJson("/api/reports/channels", { action: "remove", id: open.id }).catch(() => null); setOpenId(null); load(); }}>Remove</button> : null}
            </span>
          </div>
        </Modal>
      ) : null}

      {xOpen ? <XForm onClose={() => setXOpen(false)} onDone={() => { setXOpen(false); setPlatform("X"); load(); push("Post added.", "ok"); }} /> : null}
      {liOpen ? <LinkedInPages current={d.channels.find((c) => c.platform === "LinkedIn")?.name || ""} onClose={() => setLiOpen(false)}
        onDone={async () => { setLiOpen(false); await load(); setPlatform("LinkedIn"); read("LinkedIn"); }} /> : null}
    </div>
  );
}

/* A post on X, by its link, with the numbers from its own analytics. */
function XForm({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState<Record<string, string>>({ url: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const num = (k: string) => (f[k] === undefined || f[k] === "" ? null : Number(f[k]));
  const save = async () => {
    setBusy(true); setErr("");
    try {
      await postJson("/api/reports/channels", { action: "x", url: f.url, impressions: num("impressions"), likes: num("likes"), replies: num("replies"), reposts: num("reposts"), bookmarks: num("bookmarks"), followers: num("followers") });
      onDone();
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const field = (k: string, label: string) => (
    <label className="rc-field"><span>{label}</span>
      <input className="input" inputMode="numeric" value={f[k] || ""} onChange={(e) => setF({ ...f, [k]: e.target.value.replace(/[^\d]/g, "") })} /></label>
  );
  return (
    <Modal title="Add a post from X" onClose={onClose}>
      <div className="stack" style={{ gap: 12 }}>
        <p className="small muted" style={{ margin: 0 }}>X gives its numbers to nobody without a paid plan, so they are typed in. Open the post on X, press <b>View post analytics</b>, and copy what it shows. Add the same link again later to bring the numbers up to date.</p>
        <label className="rc-field"><span>Link to the post</span>
          <input className="input" placeholder="https://x.com/name/status/…" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} autoFocus /></label>
        <div className="rc-fields">
          {field("impressions", "Impressions")}{field("likes", "Likes")}{field("replies", "Replies")}{field("reposts", "Reposts")}{field("bookmarks", "Bookmarks")}{field("followers", "Followers today")}
        </div>
        {err ? <div className="note bad small">{err}</div> : null}
        <span className="actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn primary" disabled={busy || !f.url.trim()} onClick={save}>{busy ? "Adding…" : "Add the post"}</button></span>
      </div>
    </Modal>
  );
}

/* Which LinkedIn page belongs to this brand, out of the ones this login may speak for. */
function LinkedInPages({ current, onClose, onDone }: { current: string; onClose: () => void; onDone: () => void }) {
  const [pages, setPages] = useState<{ id: string; name: string }[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    postJson<{ pages: { id: string; name: string }[] }>("/api/reports/channels", { action: "linkedin_pages" }).then((r) => setPages(r.pages)).catch((e: Error) => setErr(e.message));
  }, []);
  const pick = async (p: { id: string; name: string }) => {
    try { await postJson("/api/reports/channels", { action: "linkedin_choose", id: p.id, name: p.name }); onDone(); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <Modal title="Which LinkedIn page?" onClose={onClose}>
      <div className="stack" style={{ gap: 10 }}>
        <p className="small muted" style={{ margin: 0 }}>These are the pages the LinkedIn login on this computer manages. Pick the one for this brand; its posts are read straight after.</p>
        {err ? <div className="note bad small">{err}</div> : null}
        {!pages && !err ? <p className="muted">Asking LinkedIn. This takes about a minute…</p> : null}
        {pages && !pages.length ? <p className="muted">LinkedIn shows no pages for this login.</p> : null}
        {(pages || []).map((p) => (
          <button key={p.id} type="button" className="btn rc-page" onClick={() => pick(p)}>{p.name}{p.name === current ? <span className="pill ok">Now</span> : null}</button>
        ))}
      </div>
    </Modal>
  );
}
