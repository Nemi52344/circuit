"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, fmtDay, fileUrl } from "@/lib/api";
import { Empty } from "@/components/ui";
import { Sheet } from "./parts";
import {
  METRICS, averages, against, rank, bestAndWorst, periods, inPeriod, valueOf, showValue,
  type MediaPost, type MetricKey, type Averages,
} from "@/lib/mediamath";

/* Media ↔ Metrics: the same posts, read from either end.

   Media → metrics starts from the picture: every post we published, and behind each one every
   number we have for it, set against what our average post does.

   Metrics → media starts from the number: pick one, pick a period, and the posts line up best
   first, with the worst five underneath — so a figure in a report leads back to the pictures
   that made it.

   Nothing is estimated. A number Instagram did not give us shows as a dash and that post is
   left out of that ranking, not placed at the bottom of it. */

type Data = { posts: MediaPost[]; from: string; to: string };
type Way = "media" | "metrics";

const TYPES: { key: string; label: string }[] = [
  { key: "", label: "All" }, { key: "REEL", label: "Reels" }, { key: "CAROUSEL_ALBUM", label: "Carousels" }, { key: "IMAGE", label: "Stills" },
];

const firstLine = (caption: string, n = 90) => {
  const t = caption.replace(/\s+/g, " ").trim();
  return t ? (t.length > n ? `${t.slice(0, n).trimEnd()}…` : t) : "No caption";
};

const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

/* The picture, or an honest box where it should be. A row can outlive its file, and an image
   that fails to load says so rather than leaving a broken square. */
function Thumb({ post, className = "" }: { post: MediaPost; className?: string }) {
  const [gone, setGone] = useState(false);
  return post.file_id && !gone
    ? <img className={`rpm-pic ${className}`} src={fileUrl(post.file_id)} alt="" loading="lazy" onError={() => setGone(true)} />
    : <span className={`rpm-pic rpm-nopic ${className}`}>picture not kept</span>;
}

/* ↑ 42% above our average — or a dash, when there is nothing to compare with. */
function Against({ value, avg }: { value: number | null; avg: number | null }) {
  const d = against(value, avg);
  if (d === null) return <span className="rpm-vs">—</span>;
  if (d === 0) return <span className="rpm-vs">→ same as our average</span>;
  return <span className={`rpm-vs ${d > 0 ? "is-up" : "is-down"}`}>{d > 0 ? "↑" : "↓"} {Math.abs(d)}% {d > 0 ? "above" : "below"}</span>;
}

/* One row of a ranking: position, picture, what it is, the number, and how that sits against
   the average for the same period. */
function RankRow({ n, post, value, metric, avg, onOpen }: {
  n: number; post: MediaPost; value: number; metric: MetricKey; avg: number | null; onOpen: (id: string) => void;
}) {
  return (
    <li>
      <button type="button" className="rpm-rank" onClick={() => onOpen(post.id)} aria-label={`Number ${n}: ${firstLine(post.caption, 60)}. Open its numbers`}>
        <span className="rpm-pos">{n}</span>
        <Thumb post={post} />
        <span className="rpm-rank-text">
          <b>{firstLine(post.caption)}</b>
          <small>{post.platform ? `${post.platform} · ` : ""}{post.format} · {fmtDay(post.posted_at)}{post.aside ? " · set aside" : ""}</small>
        </span>
        <span className="rpm-rank-num">
          <b>{showValue(value, metric)}</b>
          <Against value={value} avg={avg} />
        </span>
      </button>
    </li>
  );
}

export default function MediaTab() {
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [way, setWayState] = useState<Way>("media");
  const [type, setType] = useState("");
  const [metric, setMetric] = useState<MetricKey>("reach");
  const [period, setPeriod] = useState("all");
  const [all, setAll] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [chan, setChan] = useState("");

  useEffect(() => { api<Data>("/api/reports/media").then(setD).catch((e: Error) => setError(e.message)); }, []);

  /* Which way round is in the address (?way=metrics), so either view can be linked to. */
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("way") === "metrics") setWayState("metrics");
    const m = q.get("metric");
    if (m && METRICS.some((x) => x.key === m)) setMetric(m as MetricKey);
  }, []);
  const setWay = useCallback((w: Way) => {
    setWayState(w);
    const u = new URL(window.location.href);
    u.searchParams.set("way", w);
    window.history.replaceState(null, "", u.toString());
  }, []);
  const close = useCallback(() => setOpenId(null), []);

  const everyPost = useMemo(() => d?.posts || [], [d]);
  const chans = useMemo(() => [...new Set(everyPost.map((p) => p.platform || "Instagram"))], [everyPost]);
  const posts = useMemo(() => (chan ? everyPost.filter((p) => (p.platform || "Instagram") === chan) : everyPost), [everyPost, chan]);
  const avgAll = useMemo(() => averages(posts), [posts]);
  const scoped = useMemo(() => inPeriod(posts, period), [posts, period]);
  const avgScoped = useMemo(() => averages(scoped), [scoped]);
  const ranking = useMemo(() => rank(scoped, metric), [scoped, metric]);

  if (error) return <div className="note bad">Could not load the posts — {error}</div>;
  if (!d) return <p className="muted">Loading…</p>;
  if (!everyPost.length) {
    return <Empty title="No published posts to show yet" hint="Connect Instagram in Settings. Once Traction has read the account, every post and its numbers line up here. Nothing is made up in the meantime." />;
  }

  const m = METRICS.find((x) => x.key === metric) || METRICS[0];
  const shownGallery = type ? posts.filter((p) => p.type === type) : posts;
  const split = bestAndWorst(ranking.ranked);
  const bestRows = all ? ranking.ranked : split.best;
  const open = openId ? posts.find((p) => p.id === openId) || null : null;

  return (
    <div className="stack rpm">
      <div className="rpm-bar">
        <div className="seg" role="group" aria-label="Which way round">
          <button type="button" className={`seg-btn ${way === "media" ? "on" : ""}`} aria-pressed={way === "media"} onClick={() => setWay("media")}>Media → metrics</button>
          <button type="button" className={`seg-btn ${way === "metrics" ? "on" : ""}`} aria-pressed={way === "metrics"} onClick={() => setWay("metrics")}>Metrics → media</button>
        </div>
        {chans.length > 1 ? (
          <select className="input" aria-label="Channel" value={chan} onChange={(e) => { setChan(e.target.value); setAll(false); }} style={{ minHeight: 38, width: "auto" }}>
            <option value="">All channels</option>
            {chans.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        ) : null}
        <span className="small muted">
          {way === "media"
            ? `${posts.length} posts, ${fmtDay(d.from)} to ${fmtDay(d.to)}. Click one to see every number we have for it.`
            : "Pick a number and a period. The posts line up by it, best first."}
        </span>
      </div>

      {/* ---------------- media → metrics ---------------- */}
      {way === "media" ? (
        <>
          <div className="seg rpm-types" role="group" aria-label="Kind of post">
            {TYPES.filter((t) => !t.key || posts.some((p) => p.type === t.key)).map((t) => (
              <button key={t.key || "all"} type="button" className={`seg-btn ${type === t.key ? "on" : ""}`} aria-pressed={type === t.key} onClick={() => setType(t.key)}>
                {t.label} <span className="rpm-count">{t.key ? posts.filter((p) => p.type === t.key).length : posts.length}</span>
              </button>
            ))}
          </div>
          <div className="rpm-grid">
            {shownGallery.map((p) => (
              <button key={p.id} type="button" className="rpm-card" onClick={() => setOpenId(p.id)} aria-label={`${p.format}, ${fmtDay(p.posted_at)}: ${firstLine(p.caption, 60)}. Open its numbers`}>
                <Thumb post={p} />
                <span className="rpm-card-body">
                  <span className="rpm-card-meta"><span className="pill">{chans.length > 1 && p.platform ? `${p.platform} · ` : ""}{p.format}</span><small>{fmtDay(p.posted_at)}</small></span>
                  <b>{firstLine(p.caption, 70)}</b>
                  <small>{showValue(p.reach, "reach")} reached · {showValue(p.likes, "likes")} likes</small>
                </span>
              </button>
            ))}
          </div>
        </>
      ) : null}

      {/* ---------------- metrics → media ---------------- */}
      {way === "metrics" ? (
        <>
          <div className="rpm-pick">
            <div className="seg rpm-metrics" role="group" aria-label="Which number">
              {METRICS.map((x) => (
                <button key={x.key} type="button" className={`seg-btn ${metric === x.key ? "on" : ""}`} aria-pressed={metric === x.key} title={x.hint || undefined} onClick={() => { setMetric(x.key); setAll(false); }}>{x.label}</button>
              ))}
            </div>
            <select className="input" aria-label="Period" value={period} onChange={(e) => { setPeriod(e.target.value); setAll(false); }} style={{ minHeight: 38, width: "auto" }}>
              {periods(posts).map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </div>

          {!scoped.length ? (
            <Empty title="Nothing was posted in this period" hint={`The last post went out on ${fmtDay(d.to)}. Pick a longer period, or All time.`} />
          ) : !ranking.ranked.length ? (
            <Empty title={`No ${m.label.toLowerCase()} figures for this period`} hint="Instagram did not give us this number for these posts, so there is nothing to rank." />
          ) : (
            <>
              <div className="stat-row">
                <div className="stat"><b>{ranking.ranked.length}</b><span>posts with this number{ranking.missing ? ` · ${ranking.missing} without` : ""}</span></div>
                <div className="stat"><b>{showValue(avgScoped[metric].avg, metric)}</b><span>average {m.label.toLowerCase()} in this period</span></div>
                <div className="stat"><b>{showValue(ranking.ranked[0].value, metric)}</b><span>best</span></div>
                <div className="stat"><b>{showValue(ranking.ranked[ranking.ranked.length - 1].value, metric)}</b><span>lowest</span></div>
              </div>

              <section className="panel stack">
                <div className="panel-head" style={{ marginBottom: 0 }}>
                  <h3>{all ? `All ${ranking.ranked.length}, best first` : split.worst.length ? `Best ${split.best.length} by ${m.label.toLowerCase()}` : `By ${m.label.toLowerCase()}, best first`}</h3>
                  {m.hint ? <span className="small muted">{m.hint}</span> : null}
                </div>
                <ol className="rpm-list">
                  {bestRows.map((r, i) => <RankRow key={r.post.id} n={i + 1} post={r.post} value={r.value} metric={metric} avg={avgScoped[metric].avg} onOpen={setOpenId} />)}
                </ol>
                {ranking.ranked.length > split.best.length + split.worst.length || all ? (
                  <button type="button" className="btn small rpm-all" onClick={() => setAll(!all)}>{all ? "Show only the best and the worst" : `Show all ${ranking.ranked.length}`}</button>
                ) : null}
              </section>

              {!all && split.worst.length ? (
                <section className="panel stack">
                  <div className="panel-head" style={{ marginBottom: 0 }}>
                    <h3>Worst {split.worst.length} by {m.label.toLowerCase()}</h3>
                    <span className="small muted">Lowest first</span>
                  </div>
                  <ol className="rpm-list">
                    {split.worst.map((r, i) => <RankRow key={r.post.id} n={ranking.ranked.length - i} post={r.post} value={r.value} metric={metric} avg={avgScoped[metric].avg} onOpen={setOpenId} />)}
                  </ol>
                </section>
              ) : null}
              {!split.worst.length ? <p className="small muted">Only {ranking.ranked.length} post{ranking.ranked.length === 1 ? "" : "s"} in this period, so there is no separate worst five — they are all above.</p> : null}
            </>
          )}
        </>
      ) : null}

      {/* ---------------- one post, every number ---------------- */}
      {open ? (
        <Sheet title={`${open.platform ? `${open.platform} · ` : ""}${open.format} · ${fmtDay(open.posted_at)}`} onClose={close}
          sub={open.aside ? "Set aside — still counted in the averages here." : "Every number we have for this post, against what our average post does."}>
          <div className="rpm-detail">
            <Thumb post={open} className="is-big" />
            <div className="stack" style={{ gap: 10 }}>
              <p className="rpm-caption">{open.caption || "No caption"}</p>
              {open.permalink ? <a className="btn small" href={open.permalink} target="_blank" rel="noreferrer" style={{ justifySelf: "start" }}>Open on {open.platform || "Instagram"}</a> : null}
            </div>
          </div>
          <PostNumbers post={open} posts={posts} avg={avgAll} onPick={(k) => { setMetric(k); setPeriod("all"); setAll(false); setWay("metrics"); close(); }} />
        </Sheet>
      ) : null}
    </div>
  );
}

function PostNumbers({ post, posts, avg, onPick }: { post: MediaPost; posts: MediaPost[]; avg: Averages; onPick: (k: MetricKey) => void }) {
  return (
    <>
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>Number</th><th className="num">This post</th><th className="num">Our average</th><th>Against our average</th><th className="num">Place</th></tr></thead>
          <tbody>
            {METRICS.map((m) => {
              const v = valueOf(post, m.key);
              const r = rank(posts, m.key).ranked;
              const at = v === null ? -1 : r.findIndex((x) => x.post.id === post.id);
              return (
                <tr key={m.key}>
                  <td className="strong">
                    <button type="button" className="rpm-link" onClick={() => onPick(m.key)} title={`See every post ranked by ${m.label.toLowerCase()}`}>{m.label}</button>
                    {m.hint ? <span className="sub">{m.hint}</span> : null}
                  </td>
                  <td className="num strong">{showValue(v, m.key)}</td>
                  <td className="num muted">{showValue(avg[m.key].avg, m.key)}</td>
                  <td><Against value={v} avg={avg[m.key].avg} /></td>
                  <td className="num muted">{at >= 0 ? `${ordinal(at + 1)} of ${r.length}` : "—"}</td>
                </tr>
              );
            })}
            <tr>
              <td className="strong">Plays<span className="sub">Traction does not read plays from Instagram yet</span></td>
              <td className="num">—</td><td className="num muted">—</td><td><span className="rpm-vs">—</span></td><td className="num muted">—</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        The average is across all {posts.length} posts on the account. A dash means Instagram did not give us that number — it is
        not a zero. Click a number&rsquo;s name to see every post ranked by it.
      </p>
    </>
  );
}
