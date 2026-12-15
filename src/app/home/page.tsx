"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { moneyShort } from "@/lib/money";
import { fmtDate } from "@/lib/api";
import AskBox from "./AskBox";
import "./home.css";

/* Home: ask anything, then what needs you today.

   The page leads with the box (AskBox): type a question and Traction shows what it holds on it,
   then a written answer. Under it, the first screen answers one question — what is waiting on me — with the work that is due or
   late, the posters waiting for sign-off, the next seven days of the calendar and the day's
   comments against the Engager's goal, each with the first rows showing and one click to the
   page that deals with it. How the account is doing and the way into every other part of the
   place sit below.

   The numbers are counted from the database, never rounded up for effect. If the month has no
   revenue in it, it says so rather than showing a hopeful zero. */

type Today = {
  mine: boolean;
  due: { id: string; title: string; end_date: string; late: boolean; priority: string; who: string }[];
  due_total: number; open_total: number;
  signoff: { id: string; platform: string; caption: string; when: string; late: boolean; back: boolean }[];
  signoff_total: number;
  week: { id: string; date: string; topic: string; platforms: string[]; stage: string }[];
  engage: { today: number; goal: number; streak: number };
};

type Data = {
  planned: number; ahead: number; posted: number; assets: number; known: number;
  briefings: number; competitors: number;
  work: { open: number; doing: number; late: number };
  /* Null for anyone without the Finance permission — the server leaves it out. */
  month: { revenue: number; costs: number; net: number } | null;
  last_intel: { at: string; date: string; items: number } | null;
  today?: Today;
};

const dayName = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
const dueWord = (iso: string, late: boolean) => {
  const days = Math.round((Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`) - Date.parse(`${iso}T00:00:00Z`)) / 86400_000);
  return late ? (days === 1 ? "1 day late" : `${days} days late`) : "Due today";
};

const AREAS = [
  { href: "/", label: "Calendar", line: "The month, day by day — plan it, fill it, see what each post is waiting on.", k: "planned", unit: "posts planned" },
  { href: "/slots", label: "The queue", line: "Everything in hand, how far along it is, and what needs you next.", k: "ahead", unit: "booked ahead" },
  { href: "/intel", label: "Daily intel", line: "Ten verticals swept every morning, filed, and emailed out at 09:30.", k: "briefings", unit: "briefings kept" },
  { href: "/knowledge", label: "What we know", line: "What Traction has learned from the market, our own numbers and our posters.", k: "known", unit: "things learned" },
  { href: "/library", label: "Library", line: "Every picture and video the brand owns, named and findable.", k: "assets", unit: "files held" },
  { href: "/inspiration", label: "Inspiration", line: "What competitors published, saved as it goes out.", k: "competitors", unit: "posts saved" },
];

/* The front page is the search bar and nothing else. The "Today" panels that used to sit under
   it are kept in the code, switched off here, so they can come back by changing one word. */
const BAR_ONLY = true;

export default function HomePage() {
  const [d, setD] = useState<Data | null>(null);
  useEffect(() => { if (!BAR_ONLY) api<Data>("/api/home").then(setD).catch(() => setD(null)); }, []);

  const n = (v: number | undefined) => (v === undefined ? "—" : v.toLocaleString("en-IN"));

  return (
    <div className={`stack home ${BAR_ONLY ? "home-bare" : ""}`}>
      {/* ---- ask Traction anything ---- */}
      <AskBox />
      {BAR_ONLY ? null : (<>

      {/* ---- what needs you today ---- */}
      <header className="td-head">
        <h1>Today</h1>
        <p>
          {new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
          {d?.today ? <> · {d.today.due_total ? <b>{d.today.due_total} job{d.today.due_total === 1 ? "" : "s"} due or late</b> : "nothing due"}
            {" · "}{d.today.signoff_total ? `${d.today.signoff_total} poster${d.today.signoff_total === 1 ? "" : "s"} waiting for sign-off` : "no sign-offs waiting"}
            {" · "}{d.today.engage.today} of {d.today.engage.goal} comments</> : null}
        </p>
      </header>

      <div className="td-grid">
        <section className="panel td-block">
          <div className="td-block-head">
            <h2>{d?.today?.mine ? "Your work" : "Work due"}</h2>
            <Link href="/work" className="td-all">{d?.today ? `All ${d.today.open_total} open` : "Open Work"} →</Link>
          </div>
          {d?.today?.due.length ? (
            <ul className="td-list">
              {d.today.due.map((t) => (
                <li key={t.id}>
                  <Link href="/work">
                    <span className="td-title">{t.title}</span>
                    <span className="td-meta">{t.who ? `${t.who} · ` : ""}<span className={t.late ? "td-late" : ""}>{dueWord(t.end_date, t.late)}</span>{t.priority === "high" ? " · urgent" : ""}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="td-empty">{d?.today ? "Nothing due today or late. The rest is on the board." : "Loading…"}</p>}
          {d?.today && d.today.due_total > d.today.due.length ? <Link href="/work" className="td-more">{d.today.due_total - d.today.due.length} more due</Link> : null}
        </section>

        <section className="panel td-block">
          <div className="td-block-head">
            <h2>Waiting for sign-off</h2>
            <Link href="/content" className="td-all">Content status →</Link>
          </div>
          {d?.today?.signoff.length ? (
            <ul className="td-list">
              {d.today.signoff.map((p) => (
                <li key={p.id}>
                  <Link href="/content">
                    <span className="td-title">{p.caption || "A poster with no caption yet"}</span>
                    <span className="td-meta">{p.platform} · <span className={p.late ? "td-late" : ""}>{p.late ? `was due ${dayName(p.when)}` : dayName(p.when)}</span>{p.back ? " · sent back" : ""}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="td-empty">{d?.today ? "Nothing waiting. Every poster is signed off." : "Loading…"}</p>}
          {d?.today && d.today.signoff_total > d.today.signoff.length ? <Link href="/content" className="td-more">{d.today.signoff_total - d.today.signoff.length} more waiting</Link> : null}
        </section>

        <section className="panel td-block">
          <div className="td-block-head">
            <h2>The next seven days</h2>
            <Link href="/" className="td-all">Calendar →</Link>
          </div>
          {d?.today?.week.length ? (
            <ul className="td-list">
              {d.today.week.map((x) => (
                <li key={x.id}>
                  <Link href={`/slot/${x.id}`}>
                    <span className="td-title">{x.topic || "No topic yet"}</span>
                    <span className="td-meta">{dayName(x.date)} · {x.platforms.join(", ")} · {x.stage}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="td-empty">{d?.today ? "Nothing planned this week. Fill the month from the Calendar." : "Loading…"}</p>}
        </section>
      </div>

      {/* The day in four figures, read as type in one divided strip. */}
      <section className="td-strip">
        <Link href="/engage">
          <strong>{d?.today ? `${d.today.engage.today} / ${d.today.engage.goal}` : "—"}</strong>
          <small>comments left today{d?.today?.engage.streak ? ` · ${d.today.engage.streak}-day streak` : ""}</small>
        </Link>
        <Link href="/intel">
          <strong>{d?.last_intel ? `${d.last_intel.items}` : "—"}</strong>
          <small>{d?.last_intel ? `items in the briefing of ${fmtDate(d.last_intel.at)}` : "no briefing yet"}</small>
        </Link>
        <Link href="/">
          <strong>{n(d?.planned)}</strong>
          <small>posts in the plan · {n(d?.ahead)} booked ahead</small>
        </Link>
        <Link href={d?.month ? "/money" : "/reports"}>
          {/* The Admin sees the month's net; everyone else sees how many posts have gone out. */}
          <strong>{d?.month ? (d.month.revenue || d.month.costs ? moneyShort(d.month.net) : "—") : n(d?.posted)}</strong>
          <small>{!d?.month ? "posts gone out" : !d.month.revenue && !d.month.costs ? "no books this month yet" : "marketing net this month"}</small>
        </Link>
      </section>

      {/* The Instagram report lives on Reports now. */}
      <p className="home-ig-link"><Link href="/reports?tab=instagram">Instagram report → Reports</Link></p>

      <h2 className="td-sub">Everywhere else</h2>
      <section className="hw-areas">
        {AREAS.map((a) => (
          <Link key={a.href + a.label} href={a.href} className="hw-area">
            <strong>{a.label}</strong>
            <p>{a.line}</p>
            <span className="hw-count">{n(d?.[a.k as keyof Data] as number)} <i>{a.unit}</i></span>
          </Link>
        ))}
      </section>
      </>)}
    </div>
  );
}
