"use client";
import { useEffect, useMemo, useState } from "react";
import { api, fmtDay } from "@/lib/api";
import { Empty } from "@/components/ui";
import { LineChart, type Point } from "@/components/Chart";
import { total, mean, show, type CPost } from "@/lib/channelmath";

/* Social media, account by account.

   The top table sets every account side by side. Pick one and everything under it — the
   headline numbers, the chart and the month-by-month table — is that account alone; "All
   accounts" adds them up and shows how many posts each one put out in a month.

   A number a platform did not give is a dash and is left out of the sums. */

type Channel = { platform: string; connected: boolean; posts: number; followers: number | null; name: string; last_read: string };
type Data = { channels: Channel[]; posts: CPost[] };
type Line = "posts" | "reach" | "engagement";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SHORT: Record<string, string> = { Instagram: "IG", Facebook: "FB", LinkedIn: "LI", X: "X" };

/* Every month from the first post to this one, the empty ones kept. */
function months(posts: CPost[]) {
  if (!posts.length) return [];
  const first = new Date(Math.min(...posts.map((p) => Date.parse(p.posted_at))));
  const d = new Date(first.getFullYear(), first.getMonth(), 1), end = new Date();
  const rows: { key: string; label: string; posts: CPost[] }[] = [];
  while (d <= end && rows.length < 120) {
    rows.push({ key: `${d.getFullYear()}-${d.getMonth()}`, label: `${MON[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, posts: [] });
    d.setMonth(d.getMonth() + 1);
  }
  for (const p of posts) { const t = new Date(p.posted_at); rows.find((r) => r.key === `${t.getFullYear()}-${t.getMonth()}`)?.posts.push(p); }
  return rows;
}

export default function SocialBreakdown({ line, setLine }: { line: Line; setLine: (l: Line) => void }) {
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [account, setAccount] = useState("All");

  useEffect(() => { api<Data>("/api/reports/channels").then(setD).catch((e: Error) => setError(e.message)); }, []);

  const all = useMemo(() => d?.posts || [], [d]);
  const mine = useMemo(() => (account === "All" ? all : all.filter((p) => p.platform === account)), [all, account]);
  const rows = useMemo(() => months(mine), [mine]);

  if (error) return <div className="note bad">Could not load the accounts: {error}</div>;
  if (!d) return <p className="muted">Loading…</p>;
  if (!all.length) return <Empty title="No posts read yet" hint="Connect an account under Reports → Channels and its posts line up here, account by account." />;

  const busiest = [...rows].sort((a, b) => b.posts.length - a.posts.length)[0];
  const withPosts = d.channels.filter((c) => all.some((p) => p.platform === c.platform));

  return (
    <>
      {/* ---------------- every account side by side ---------------- */}
      <div className="table-wrap">
        <table className="data">
          <thead><tr>
            <th>Account</th><th className="num">Followers</th><th className="num">Posts</th><th className="num">Reach</th>
            <th className="num">Avg reach</th><th className="num">Interactions</th><th className="num">Engagement</th><th>Last post</th>
          </tr></thead>
          <tbody>
            {d.channels.map((c) => {
              const set = all.filter((p) => p.platform === c.platform);
              return (
                <tr key={c.platform} className={`rc-click ${account === c.platform ? "rs-on" : ""} ${set.length ? "" : "set-aside"}`} onClick={() => setAccount(c.platform)}>
                  <td className="strong">{c.platform}<span className="sub">{c.name || (c.connected ? "connected" : c.platform === "X" ? "added by hand" : "not connected")}</span></td>
                  <td className="num">{show(c.followers)}</td>
                  <td className="num">{set.length || "—"}</td>
                  <td className="num">{show(total(set, "views"))}</td>
                  <td className="num muted">{show(mean(set, "views"))}</td>
                  <td className="num">{show(total(set, "interactions"))}</td>
                  <td className="num">{show(total(set, "engagement"), "engagement")}</td>
                  <td className="muted">{set.length ? fmtDay(set[0].posted_at) : "—"}</td>
                </tr>
              );
            })}
            <tr className={`rc-click ${account === "All" ? "rs-on" : ""}`} onClick={() => setAccount("All")}>
              <td className="strong">All accounts</td>
              <td className="num">{show(d.channels.reduce((a, c) => a + (c.followers || 0), 0) || null)}</td>
              <td className="num">{all.length}</td>
              <td className="num">{show(total(all, "views"))}</td>
              <td className="num muted">{show(mean(all, "views"))}</td>
              <td className="num">{show(total(all, "interactions"))}</td>
              <td className="num">{show(total(all, "engagement"), "engagement")}</td>
              <td className="muted">{fmtDay(all[0].posted_at)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="seg rs-pick" role="group" aria-label="Which account">
        {["All", ...d.channels.map((c) => c.platform)].map((a) => (
          <button key={a} type="button" className={`seg-btn ${account === a ? "on" : ""}`} aria-pressed={account === a} onClick={() => setAccount(a)}>{a === "All" ? "All accounts" : a}</button>
        ))}
      </div>

      {!mine.length ? (
        <Empty title={`Nothing from ${account} yet`} hint={account === "X" ? "Add a post by its link under Reports → Channels." : "Connect it or read it under Reports → Channels."} />
      ) : (
        <>
          <div className="stat-row">
            <div className="stat"><b>{mine.length}</b><span>posts published</span></div>
            <div className="stat"><b>{show(total(mine, "views"))}</b><span>reach, post by post</span></div>
            <div className="stat"><b>{show(total(mine, "interactions"))}</b><span>likes, comments, shares and saves</span></div>
            <div className="stat"><b>{busiest?.posts.length || "—"}</b><span>most in one month{busiest ? ` · ${busiest.label}` : ""}</span></div>
          </div>

          <div className="ig-chart">
            <div className="ig-chart-head">
              <span className="eyebrow">{account === "All" ? "All accounts" : account} · {line === "posts" ? "posts published each month" : line === "reach" ? "people reached each month" : "engagement rate each month"}</span>
              <div className="seg">
                {(["posts", "reach", "engagement"] as const).map((k) => (
                  <button key={k} type="button" className={`seg-btn ${line === k ? "on" : ""}`} aria-pressed={line === k} onClick={() => setLine(k)}>{k === "posts" ? "Posts" : k === "reach" ? "Reach" : "Engagement"}</button>
                ))}
              </div>
            </div>
            {rows.length > 1 ? (
              <LineChart unit={line === "posts" ? "posts" : line === "reach" ? "reached" : "% of reach"} points={rows.map((m): Point => {
                const v = line === "posts" ? m.posts.length : total(m.posts, line === "reach" ? "views" : "engagement");
                return {
                  label: m.label, value: v || 0, thin: line !== "posts" && m.posts.length > 0 && m.posts.length < 3,
                  empty: line !== "posts" && (!m.posts.length || v === null),
                  note: account === "All" && m.posts.length ? withPosts.map((c) => `${SHORT[c.platform]} ${m.posts.filter((p) => p.platform === c.platform).length}`).join(" · ") : `${m.posts.length} post${m.posts.length === 1 ? "" : "s"}`,
                };
              })} />
            ) : <p className="small muted">Everything was posted in one month, so there is no line to draw yet.</p>}
          </div>

          <div className="table-wrap">
            <table className="data">
              <thead><tr>
                <th>Month</th><th className="num">Posts</th>
                {account === "All" ? withPosts.map((c) => <th key={c.platform} className="num">{c.platform}</th>) : null}
                <th className="num">Reach</th><th className="num">Avg reach</th><th className="num">Likes</th><th className="num">Comments</th>
                <th className="num">Shares</th><th className="num">Interactions</th><th className="num">Engagement</th>
              </tr></thead>
              <tbody>
                {[...rows].reverse().map((m) => (
                  <tr key={m.key} className={m.posts.length ? "" : "set-aside"}>
                    <td className="strong">{m.label}</td>
                    <td className="num">{m.posts.length || "—"}</td>
                    {account === "All" ? withPosts.map((c) => <td key={c.platform} className="num muted">{m.posts.filter((p) => p.platform === c.platform).length || "—"}</td>) : null}
                    <td className="num">{show(total(m.posts, "views"))}</td>
                    <td className="num muted">{show(mean(m.posts, "views"))}</td>
                    <td className="num muted">{show(total(m.posts, "likes"))}</td>
                    <td className="num muted">{show(total(m.posts, "comments"))}</td>
                    <td className="num muted">{show(total(m.posts, "shares"))}</td>
                    <td className="num">{show(total(m.posts, "interactions"))}</td>
                    <td className="num">{show(total(m.posts, "engagement"), "engagement")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            A dash is a number the platform did not give, not a zero. Facebook gives no reach yet, and LinkedIn gives it for some posts only.{" "}
            <a href={`/reports?tab=channels&channel=${account}`} style={{ textDecoration: "underline" }}>Open the full charts for {account === "All" ? "all accounts" : account}</a>
          </p>
        </>
      )}
    </>
  );
}
