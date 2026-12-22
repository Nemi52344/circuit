"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { fmtDay } from "@/lib/api";
import { LineChart, type Point } from "@/components/Chart";
import { total, mean, show, change, stretch, comparable, quietDays, ranked, byFormat, byWeekday, val, type CPost, type CMetric } from "@/lib/channelmath";
import type { Step } from "@/lib/reportsteps";
import type { Pipeline } from "@/lib/reportfacts";

/* The top of Reports: how the accounts are doing, what to do about it, and what is coming.

   Every figure is added up here from the posts themselves, over the stretch chosen at the top,
   and compared only with a stretch that was read in full. What a platform did not give is a
   dash. How complete each source is, is written at the bottom rather than assumed. */

export type DChannel = { platform: string; connected: boolean; posts: number; followers: number | null; last_read: string; error: string; note: string; name: string; since: string; complete: boolean };
export type DPage = { platform: string; day: string; followers: number | null };
export type ChannelData = { channels: DChannel[]; posts: CPost[]; pages: DPage[] };

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const long = (ms: number | string) => { const d = new Date(ms); return `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`; };
const first = (s: string, n = 90) => { const t = s.replace(/\s+/g, " ").trim(); return t ? (t.length > n ? `${t.slice(0, n).trimEnd()}…` : t) : "No caption"; };
const agoWords = (iso: string) => {
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  return !Number.isFinite(m) ? "never" : m < 60 ? `${Math.max(1, m)} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} days ago`;
};

function Change({ now, before, ok }: { now: number | null; before: number | null; ok: boolean }) {
  if (!ok) return null;
  const c = change(now, before);
  if (c === null) return <small className="rc-move">{before === null || before === 0 ? "none in the stretch before" : "not given"}</small>;
  return <small className={`rc-move ${c > 0 ? "is-up" : c < 0 ? "is-down" : ""}`}>{c > 0 ? "↑" : c < 0 ? "↓" : "→"} {Math.abs(c)}% from {show(before)}</small>;
}

/* ---------------- what to do next ---------------- */
function Steps({ steps }: { steps: Step[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? steps : steps.slice(0, 5);
  return (
    <section className="panel stack rd-steps-panel">
      <div className="panel-head" style={{ marginBottom: 0 }}>
        <h3>What to do next</h3>
        <span className="small muted">{steps.length ? `${steps.length} thing${steps.length === 1 ? "" : "s"}, most urgent first. Each goes away once it is done.` : ""}</span>
      </div>
      {!steps.length ? <p className="muted" style={{ margin: 0 }}>Nothing needs doing. Posts are going out, comments are answered and no task is late.</p> : (
        <ol className="rd-steps">
          {shown.map((x, i) => (
            <li key={x.key}>
              <span className="rd-num" aria-hidden="true">{i + 1}</span>
              <div className="rd-step">
                <div className="rd-step-top"><strong>{x.title}</strong><span className={`pill ${x.when === "Now" ? "warn" : ""}`}>{x.when}</span></div>
                <p>{x.why}</p>
                <ol className="rd-how">{x.how.map((h) => <li key={h}>{h}</li>)}</ol>
              </div>
              <Link className={`btn small ${x.when === "Now" ? "primary" : ""} no-print`} href={x.href}>{x.button}</Link>
            </li>
          ))}
        </ol>
      )}
      {steps.length > 5 ? <button type="button" className="btn small no-print rd-more" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${steps.length - 5} more`}</button> : null}
    </section>
  );
}

const LINES: { key: "posts" | CMetric; label: string; unit: string }[] = [
  { key: "posts", label: "Posts", unit: "posts" },
  { key: "views", label: "Reach", unit: "reach" },
  { key: "interactions", label: "Interactions", unit: "interactions" },
];

export default function Dashboard({ c, steps, pipeline, months, onMonths }: {
  c: ChannelData; steps: Step[]; pipeline: Pipeline; months: number; onMonths: () => void;
}) {
  const [line, setLine] = useState<"posts" | CMetric>("posts");
  const { from, before, cur, prev } = useMemo(() => stretch(c.posts, months), [c.posts, months]);

  const live = c.channels.filter((x) => c.posts.some((p) => p.platform === x.platform));
  const of = (set: CPost[], platform: string) => set.filter((p) => p.platform === platform);
  const short = live.filter((x) => !comparable(x, before));
  const whole = live.length > 0 && !short.length;
  const and = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  /* Said once, above the numbers, when some of the stretch or the one before it is not held. */
  const partial = live.filter((x) => !comparable(x, from));
  const caveat = [
    partial.length ? `This stretch starts before the oldest post held for ${and(partial.map((x) => `${x.platform} (${long(x.since)})`))}, so its totals are short.` : "",
    short.length ? `There is no comparison with the ${months} months before, because ${and(short.map((x) => x.platform))} ${short.length === 1 ? "is" : "are"} not held that far back.${short.length < live.length ? " The table below compares the accounts that are." : ""}` : "",
  ].filter(Boolean).join(" ");
  const thisMonth = cur.filter((p) => { const d = new Date(p.posted_at), n = new Date(); return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth(); });
  const followers = c.channels.reduce((a, x) => a + (x.followers || 0), 0) || null;
  const withReach = cur.filter((p) => val(p, "views") !== null).length;
  const top = ranked(cur, "interactions").slice(0, 5);
  const last = c.posts[0];
  const quiet = quietDays(c.posts);

  /* Month by month across the stretch, this month included and the empty ones kept. The first
     month starts on the stretch's own first day, so the months add up to the totals above. */
  const rows = useMemo(() => {
    const now = new Date();
    return Array.from({ length: months + 1 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (months - i), 1);
      return { label: `${MON[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, posts: cur.filter((p) => { const t = new Date(p.posted_at); return t.getFullYear() === d.getFullYear() && t.getMonth() === d.getMonth(); }) };
    });
  }, [cur, months]);

  /* What works, channel by channel, over two years: the stretch above is often too thin to say. */
  const works = live.map((x) => {
    const set = stretch(of(c.posts, x.platform), 24).cur;
    const best = (g: { label: string; posts: number; value: number | null }[]) => {
      const fair = g.filter((y) => y.posts >= 3 && y.value !== null).sort((a, b) => b.value! - a.value!);
      return fair.length >= 2 ? fair[0] : null;
    };
    return { platform: x.platform, posts: set.length, format: best(byFormat(set, "interactions")), day: best(byWeekday(set, "interactions")), avg: mean(set, "interactions") };
  }).filter((x) => x.posts);

  const counts = pipeline.counts;

  return (
    <>
      {/* ---------------- the headline numbers ---------------- */}
      <section className="stack rd-block">
        <div className="rc-bar">
          <h3 className="rc-title">All accounts<small>{long(from)} to today</small></h3>
          <button type="button" className="btn small no-print" onClick={onMonths}>Month by month</button>
        </div>
        {caveat ? <p className="small muted" style={{ margin: 0 }}>{caveat}</p> : null}
        <div className="rc-kpis">
          <div><strong>{cur.length}</strong><span>posts published</span><Change now={cur.length} before={prev.length} ok={whole} /><small className="rc-move">{thisMonth.length} this month</small></div>
          <div><strong>{show(total(cur, "views"))}</strong><span>reach</span><Change now={total(cur, "views")} before={total(prev, "views")} ok={whole} /><small className="rc-move">known for {withReach} of {cur.length} posts</small></div>
          <div><strong>{show(total(cur, "interactions"))}</strong><span>likes, comments, shares and saves</span><Change now={total(cur, "interactions")} before={total(prev, "interactions")} ok={whole} /><small className="rc-move">{show(mean(cur, "interactions"))} a post</small></div>
          <div><strong>{show(total(cur, "engagement"), "engagement")}</strong><span>engagement rate</span><Change now={total(cur, "engagement")} before={total(prev, "engagement")} ok={whole} /><small className="rc-move">only posts with a known reach</small></div>
          <div><strong>{show(followers)}</strong><span>followers now</span><small className="rc-move">{c.channels.filter((x) => x.followers).map((x) => `${x.platform} ${show(x.followers)}`).join(" · ") || "not given"}</small></div>
          <div><strong>{quiet === null ? "—" : quiet}</strong><span>day{quiet === 1 ? "" : "s"} since the last post</span><small className="rc-move">{last ? `${last.platform}, ${long(last.posted_at)}` : "nothing read yet"}</small></div>
        </div>
      </section>

      <Steps steps={steps} />

      {/* ---------------- account by account ---------------- */}
      <section className="panel stack">
        <div className="panel-head" style={{ marginBottom: 0 }}><h3>Account by account</h3><span className="small muted">{long(from)} to today. Click a name for its charts.</span></div>
        <div className="table-wrap">
          <table className="data">
            <thead><tr>
              <th>Account</th><th className="num">Followers</th><th className="num">Posts</th><th className="num">This month</th><th className="num">Reach</th><th className="num">Reach a post</th>
              <th className="num">Interactions</th><th className="num">Engagement</th><th>Last post</th>
            </tr></thead>
            <tbody>
              {c.channels.map((x) => {
                const set = of(cur, x.platform), old = of(prev, x.platform), every = of(c.posts, x.platform);
                const ok = comparable(x, before), q = quietDays(every);
                const noted = c.pages.filter((p) => p.platform === x.platform && p.followers !== null);
                const grew = noted.length > 1 ? noted[noted.length - 1].followers! - noted[0].followers! : null;
                const arrow = (now: number | null, then: number | null) => {
                  const m = ok ? change(now, then) : null;
                  return m === null ? null : <span className="sub">{m > 0 ? "↑" : m < 0 ? "↓" : "→"} from {show(then)}</span>;
                };
                return (
                  <tr key={x.platform} className={every.length ? "" : "set-aside"}>
                    <td className="strong"><a className="rpm-link" href={`/reports?tab=channels&channel=${x.platform}`}>{x.platform}</a><span className="sub">{x.name || (x.platform === "X" ? "added by hand" : x.connected ? "connected" : "not connected")}</span></td>
                    <td className="num">{show(x.followers)}{grew !== null ? <span className="sub">{grew > 0 ? "+" : ""}{grew} since {fmtDay(noted[0].day)}</span> : null}</td>
                    <td className="num">{every.length ? set.length : "—"}{arrow(set.length, old.length)}</td>
                    <td className="num">{every.length ? of(thisMonth, x.platform).length : "—"}</td>
                    <td className="num">{show(total(set, "views"))}{arrow(total(set, "views"), total(old, "views"))}</td>
                    <td className="num muted">{show(mean(set, "views"))}</td>
                    <td className="num">{show(total(set, "interactions"))}{arrow(total(set, "interactions"), total(old, "interactions"))}</td>
                    <td className="num">{show(total(set, "engagement"), "engagement")}</td>
                    <td>{every.length ? <>{long(every[0].posted_at)}<span className="sub">{q} days ago</span></> : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* ---------------- over the months ---------------- */}
      <section className="panel stack">
        <div className="panel-head" style={{ marginBottom: 0 }}>
          <h3>Month by month, all accounts</h3>
          <div className="seg no-print">
            {LINES.map((l) => <button key={l.key} type="button" className={`seg-btn ${line === l.key ? "on" : ""}`} aria-pressed={line === l.key} onClick={() => setLine(l.key)}>{l.label}</button>)}
          </div>
        </div>
        <LineChart height={200} unit={LINES.find((l) => l.key === line)!.unit} points={rows.map((r): Point => {
          const v = line === "posts" ? r.posts.length : total(r.posts, line);
          return { label: r.label, value: v || 0, empty: line !== "posts" && v === null, note: r.posts.length ? live.map((x) => `${x.platform} ${of(r.posts, x.platform).length}`).join(" · ") : "nothing posted" };
        })} />
      </section>

      {/* ---------------- what is coming ---------------- */}
      <section className="panel stack">
        <div className="panel-head" style={{ marginBottom: 0 }}><h3>Posts being made</h3><Link className="small" href="/content">Open Content status →</Link></div>
        <div className="stat-row">
          <div className="stat"><b>{counts.idea}</b><span>ideas</span></div>
          <div className="stat"><b>{counts.making}</b><span>being made</span></div>
          <div className="stat"><b>{pipeline.waiting}</b><span>waiting for approval</span></div>
          <div className="stat"><b>{counts.scheduled}</b><span>approved, not out yet</span></div>
          <div className="stat"><b>{pipeline.empty} of 14</b><span>days ahead with nothing planned</span></div>
        </div>
        {pipeline.list.length ? (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Day</th><th>Post</th><th>Where</th><th>Waiting on</th></tr></thead>
              <tbody>
                {pipeline.list.map((x) => (
                  <tr key={x.id}>
                    <td className="strong">{fmtDay(x.date)}{x.late ? <span className="sub">day has passed</span> : null}</td>
                    <td><Link className="rpm-link" href={`/slot/${x.id}`}>{x.topic}</Link></td>
                    <td className="muted">{x.platforms.join(", ") || "—"}</td>
                    <td>{x.line}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="muted" style={{ margin: 0 }}>Nothing has a topic yet. Open the Calendar and fill the empty days.</p>}
      </section>

      {/* ---------------- what works ---------------- */}
      {top.length ? (
        <section className="panel stack">
          <div className="panel-head" style={{ marginBottom: 0 }}><h3>Best posts</h3><span className="small muted">By likes, comments, shares and saves, {long(from)} to today.</span></div>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>#</th><th>Post</th><th className="num">Interactions</th><th className="num">Reach</th><th className="num">Engagement</th></tr></thead>
              <tbody>
                {top.map((r, i) => (
                  <tr key={r.post.id}>
                    <td className="muted">{i + 1}</td>
                    <td className="strong">{r.post.permalink ? <a className="rpm-link" href={r.post.permalink} target="_blank" rel="noreferrer">{first(r.post.caption)}</a> : first(r.post.caption)}<span className="sub">{r.post.platform} · {r.post.format} · {long(r.post.posted_at)}</span></td>
                    <td className="num">{show(r.value)}</td><td className="num">{show(val(r.post, "views"))}</td><td className="num">{show(val(r.post, "engagement"), "engagement")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {works.length ? (
        <section className="panel stack">
          <div className="panel-head" style={{ marginBottom: 0 }}><h3>What works on each account</h3><span className="small muted">Average likes, comments, shares and saves a post, last two years.</span></div>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Account</th><th className="num">Average post</th><th>Best format</th><th>Best day</th><th className="num">Posts counted</th></tr></thead>
              <tbody>
                {works.map((w) => (
                  <tr key={w.platform}>
                    <td className="strong">{w.platform}</td><td className="num">{show(w.avg)}</td>
                    <td>{w.format ? <>{w.format.label}<span className="sub">{show(w.format.value)} a post, {w.format.posts} posts</span></> : "Too few to say"}</td>
                    <td>{w.day ? <>{w.day.label}<span className="sub">{show(w.day.value)} a post, {w.day.posts} posts</span></> : "Too few to say"}</td>
                    <td className="num muted">{w.posts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted" style={{ margin: 0 }}>A format or a day is named only when at least two of them have three posts or more.</p>
        </section>
      ) : null}
    </>
  );
}

/* How far each source can be trusted, in one place. */
export function Sources({ c }: { c: ChannelData }) {
  return (
    <section className="panel stack">
      <div className="panel-head" style={{ marginBottom: 0 }}><h3>Where these numbers come from</h3></div>
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>Source</th><th>Last read</th><th>What is held</th><th>What is missing</th></tr></thead>
          <tbody>
            {c.channels.map((x) => {
              const set = c.posts.filter((p) => p.platform === x.platform), blank = set.filter((p) => val(p, "views") === null).length;
              return (
                <tr key={x.platform}>
                  <td className="strong">{x.platform}</td>
                  <td>{x.error ? <span className="bad-text">Failed: {x.error.slice(0, 90)}</span> : x.last_read ? agoWords(x.last_read) : "Never"}</td>
                  <td>{set.length ? <>{set.length} posts<span className="sub">{x.complete ? "every post since " : "back to "}{long(x.since)}</span></> : "Nothing yet"}</td>
                  <td className="muted">{x.platform === "X" ? "X gives its numbers only to paid plans, so posts are added by hand." : [
                    !set.length ? "" : blank === set.length ? "Reach, for every post." : blank ? `Reach, for ${blank} of ${set.length} posts.` : "",
                    x.platform === "Instagram" && blank ? "Instagram's own count is too low for posts more than two years old, so it is left blank." : "",
                    x.platform === "LinkedIn" && blank ? "LinkedIn gives it for some posts only, and counts it over twelve months, so older posts are left blank." : "",
                    set.length && !x.complete ? "Older posts are not held." : "",
                  ].filter(Boolean).join(" ") || "Nothing"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Reach is added up post by post, so one person who saw three posts counts three times. A dash is a number the platform did not give, never a zero. Work, bills and the calendar are counted live from Traction.</p>
    </section>
  );
}
