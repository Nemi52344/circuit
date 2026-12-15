"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, fmtDate, fileUrl } from "@/lib/api";
import { Empty } from "@/components/ui";
import { LineChart, type Point } from "@/components/Chart";
import type { IgSummary } from "@/lib/learn";

/* The Instagram report: how the account is actually doing, read from its own history.

   It used to sit on Home. It is a report, so it lives here — the same numbers, the same chart,
   nothing rounded up for effect. If the account has gone quiet the first thing it says is how
   old these numbers are. */

/* Big numbers are read at a glance, so they are shortened — but only above ten thousand, below
   which "5,266" is both shorter and exact. */
const big = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : v >= 10000 ? `${(v / 1000).toFixed(v >= 100000 ? 0 : 1)}k` : v.toLocaleString("en-IN");

const day = (iso: string) => fmtDate(iso).replace(/,.*/, "");

export default function InstagramTab() {
  const [d, setD] = useState<IgSummary | null>(null);
  const [error, setError] = useState("");
  const [noPic, setNoPic] = useState(false);
  /* Which line the chart is showing. Reach and interactions answer different questions — how
     far it travelled, and whether anybody cared — so they are not drawn on one axis. */
  const [line, setLine] = useState<"reach" | "interactions">("reach");

  useEffect(() => { api<IgSummary>("/api/reports/instagram").then(setD).catch((e: Error) => setError(e.message)); }, []);

  if (error) return <div className="note bad">Could not load the Instagram report — {error}</div>;
  if (!d) return <p className="muted">Loading…</p>;
  if (!d.posts) {
    return <Empty title="No Instagram history yet" hint="Connect Instagram in Settings and Traction reads what the account has already published. Nothing is shown here until there are real numbers." />;
  }

  const best = d.best;
  return (
    <section className="panel stack rpi">
      <div className="panel-head">
        <h3>Instagram</h3>
        <span className="muted small">
          {d.posts} posts, {day(d.from)} to {day(d.to)} ·{" "}
          <Link href="/reports?tab=media" style={{ textDecoration: "underline" }}>every post and its numbers</Link> ·{" "}
          <Link href="/analytics" style={{ textDecoration: "underline" }}>the whole picture</Link>
        </span>
      </div>

      {/* The most important thing on this panel is how old it is, so it is at the top and
          not inferred from a date somebody has to do arithmetic on. */}
      {d.note ? <div className="note warn small">{d.note}</div> : null}

      <div className="rpi-nums">
        <div><strong>{big(d.reach)}</strong><small>people reached, all time</small></div>
        <div><strong>{big(d.average_reach)}</strong><small>reached by the average post</small></div>
        <div><strong>{big(d.interactions)}</strong><small>likes, comments and saves</small></div>
        <div>
          <strong>{d.trend ? `${d.trend.change > 0 ? "+" : ""}${d.trend.change}%` : "—"}</strong>
          <small>{d.trend ? "recent half against the half before" : "not enough history to compare"}</small>
        </div>
      </div>

      {/* ---- how reach has moved, month by month ---- */}
      {d.months.length > 1 ? (
        <div className="ig-chart">
          <div className="ig-chart-head">
            <span className="eyebrow">{line === "reach" ? "Reach per post, by month" : "Interactions, by month"}</span>
            <div className="seg">
              <button className={`seg-btn ${line === "reach" ? "on" : ""}`} type="button" aria-pressed={line === "reach"} onClick={() => setLine("reach")}>Reach</button>
              <button className={`seg-btn ${line === "interactions" ? "on" : ""}`} type="button" aria-pressed={line === "interactions"} onClick={() => setLine("interactions")}>Interactions</button>
            </div>
          </div>
          <LineChart
            unit={line === "reach" ? "reached by the average post" : "likes, comments and saves"}
            points={d.months.map((m): Point => ({
              label: m.label,
              value: line === "reach" ? m.avg_reach : m.interactions,
              note: m.posts ? `${m.posts} post${m.posts === 1 ? "" : "s"}${line === "reach" && m.best_reach ? ` · best ${m.best_reach.toLocaleString("en-IN")}` : ""}` : "",
              thin: m.thin,
              empty: m.posts === 0,
            }))}
          />
          <p className="small muted">
            A hollow point is a month with fewer than three posts — its average is one good post wearing a
            trend&rsquo;s clothes. A break in the line is a month with nothing posted at all.
          </p>
        </div>
      ) : null}

      <div className="rpi-split">
        {/* ---- the post that went furthest ---- */}
        {best ? (
          <a className="rpi-best" href={best.permalink} target="_blank" rel="noreferrer">
            {/* A row can outlive its file — a picture deleted from the library, or a sync that
                stored the post and never got the image. Rather than a blank square, the box
                says so and the numbers beside it still stand. */}
            {best.file_id && !noPic
              ? <img src={fileUrl(best.file_id)} alt="" onError={() => setNoPic(true)} />
              : <span className="rpi-nopic">picture not kept</span>}
            <div>
              <span className="eyebrow">Most viewed{best.times ? ` · ${best.times}× the average` : ""}</span>
              <strong>{big(best.reach)} reached</strong>
              <p>{best.caption}{best.caption.length >= 150 ? "…" : ""}</p>
              <small>
                {best.type} · {fmtDate(best.posted_at)} · {best.likes} likes · {best.comments} comments
                {best.saved ? ` · ${best.saved} saved` : ""}
              </small>
            </div>
          </a>
        ) : null}

        {/* ---- which format is earning its place ---- */}
        {d.formats.length ? (
          <div className="rpi-formats">
            <span className="eyebrow">What reaches furthest</span>
            {d.formats.map((f) => {
              const top = d.formats[0].reach || 1;
              return (
                <div key={f.label} className="rpi-bar">
                  <span className="rpi-bar-top"><b>{f.label}</b><i>{big(f.reach)}</i></span>
                  <span className="rpi-bar-track"><i style={{ width: `${Math.max(4, ((f.reach || 0) / top) * 100)}%` }} /></span>
                  <small>{f.posts} posts · {f.engagement} interactions each</small>
                </div>
              );
            })}
            {/* The comparison is only worth making if it is big enough to act on. */}
            {(() => {
              const first = d.formats[0];
              const last = d.formats[d.formats.length - 1];
              if (d.formats.length < 2 || !first.reach || !last.reach) return null;
              const times = Math.round((first.reach / last.reach) * 10) / 10;
              return times >= 1.3
                ? <p className="small muted">A {first.label.toLowerCase()} reaches {times}× what a {last.label.toLowerCase()} does. Worth more of them.</p>
                : null;
            })()}
          </div>
        ) : null}
      </div>
    </section>
  );
}
