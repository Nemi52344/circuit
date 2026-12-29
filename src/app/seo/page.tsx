"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, postJson, fmtDate } from "@/lib/api";
import { Empty, Pill, useToast } from "@/components/ui";
import { AREAS, type Area, type Finding, type SeoPlan } from "@/lib/seomath";
import "./seo.css";

type Audit = {
  id: string; url: string; status: "reading" | "thinking" | "ready" | "failed"; pages: number;
  findings: Finding[]; scores: { area: string; score: number }[]; plan: SeoPlan | null;
  read: { url: string; title: string; words: number; ms: number }[];
  error: string; plan_error: string; by: string; created_at: string;
};
type Answer = { audits: Audit[]; open: Audit | null; website: string };

const STATUS: Record<Audit["status"], { label: string; tone: string }> = {
  reading: { label: "Reading the site", tone: "info" }, thinking: { label: "SEO agent working", tone: "info" },
  ready: { label: "Done", tone: "ok" }, failed: { label: "Did not finish", tone: "bad" },
};
const PRIORITY: Record<number, { label: string; tone: string }> = { 1: { label: "Fix first", tone: "bad" }, 2: { label: "Fix next", tone: "warn" }, 3: { label: "When there is time", tone: "" } };
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
const band = (n: number) => (n < 50 ? "low" : n < 80 ? "mid" : "high");

/* Website SEO: type an address, get the list of what to fix for search engines and for AI
   assistants, and the blog articles the site is missing. */
export default function SeoPage() {
  const [data, setData] = useState<Answer | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState("");
  const [url, setUrl] = useState("");
  const [area, setArea] = useState<Area | "All">("All");
  const [busy, setBusy] = useState(false);
  const { push, view } = useToast();

  const load = useCallback((id: string) => api<Answer>(`/api/seo${id ? `?id=${id}` : ""}`).then((a) => { setData(a); setUrl((u) => u || a.website); }).catch((e: Error) => setError(e.message)), []);
  useEffect(() => { load(open); }, [load, open]);

  const audit = data?.open && data.open.id === open ? data.open : null;
  const waiting = !!data && data.audits.some((a) => a.status === "reading" || a.status === "thinking");
  /* Reading a site takes a minute and the agent several: ask again while either is under way. */
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => load(open), 5000);
    return () => clearInterval(t);
  }, [waiting, load, open]);

  const act = async (body: Record<string, unknown>, done = "") => {
    setBusy(true);
    try {
      const a = await postJson<Answer>("/api/seo", body);
      setData(a);
      setOpen(a.open?.id || "");
      if (done) push(done, "ok");
    } catch (e) { push((e as Error).message, "bad"); }
    finally { setBusy(false); }
  };

  if (error) return <div className="stack seo"><Empty title="The website check could not load" hint={error} /></div>;
  if (!data) return null;
  const shown = audit ? audit.findings.filter((f) => area === "All" || f.area === area) : [];

  return (
    <div className="stack seo">
      {view}
      <div className="page-head">
        <div>
          <h1>Website SEO</h1>
          <p className="lede">Type a website address. Nexus lists what to fix so Google and AI assistants can find it, and which blogs to write next.</p>
        </div>
      </div>

      <section className="seo-card">
        <h2>Check a website</h2>
        <p className="small muted">Nexus reads up to 20 pages the way a search engine does, lists what to fix for Google and for AI assistants like ChatGPT, and its SEO agent suggests the blog articles the site is missing.</p>
        <form className="seo-ask" onSubmit={(e) => { e.preventDefault(); if (url.trim()) act({ action: "check", url }, "Reading the site. The list appears in about a minute."); }}>
          <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="bncmotors.in" aria-label="Website address" />
          <button className="btn" type="submit" disabled={busy || !url.trim()}>Check this site</button>
        </form>
        {data.audits.length ? (
          <div className="seo-past">
            <h3>Checked before</h3>
            {data.audits.map((a) => (
              <button key={a.id} type="button" className={`seo-row${a.id === open ? " on" : ""}`} onClick={() => { setArea("All"); setOpen(a.id); }}>
                <span><strong>{host(a.url)}</strong><small>{fmtDate(a.created_at)}{a.pages ? ` · ${a.pages} pages` : ""}{a.status === "ready" || a.scores[0]?.score < 100 ? ` · ${a.scores[0]?.score} out of 100` : ""}</small></span>
                <Pill tone={STATUS[a.status].tone}>{STATUS[a.status].label}</Pill>
              </button>
            ))}
          </div>
        ) : null}
      </section>

      {open && !audit ? <p className="small muted">Opening…</p> : null}

      {audit ? (<>
        <section className="seo-card">
          <div className="panel-head" style={{ marginBottom: 0 }}>
            <h2>{host(audit.url)}</h2>
            <Pill tone={STATUS[audit.status].tone}>{STATUS[audit.status].label}</Pill>
          </div>
          {audit.status === "reading" ? <p className="small muted">Reading the pages now. This takes about a minute.</p> : null}
          {audit.status === "failed" ? <p className="small" style={{ color: "var(--bad-text)" }}>{audit.error}</p> : null}
          {audit.findings.length || audit.status === "ready" ? (<>
            <div className="seo-scores">
              {audit.scores.map((s) => <div key={s.area} className={`seo-score ${band(s.score)}`}><b>{s.score}</b><span>{s.area}</span></div>)}
            </div>
            <p className="small muted">{audit.pages} pages read · {audit.findings.length} things to fix · marks are out of 100 and fall with each open problem. Rankings, traffic and backlinks cannot be seen from outside and are not judged here.</p>
          </>) : null}
          <div><button className="btn small ghost" type="button" disabled={busy} onClick={() => { if (confirm("Remove this check from the list?")) act({ action: "delete", id: audit.id }); }}>Remove this check</button></div>
        </section>

        {audit.plan ? (
          <section className="seo-card">
            <h2>Where to start</h2>
            {audit.plan.summary ? <p>{audit.plan.summary}</p> : null}
            {audit.plan.first_steps.length ? <ol className="seo-steps">{audit.plan.first_steps.map((s, i) => <li key={i}><strong>{s.title}</strong><small>{s.how}</small></li>)}</ol> : null}
          </section>
        ) : audit.status === "thinking" ? (
          <section className="seo-card"><h2>Where to start</h2><p className="small muted">The SEO agent is working out where to start and which blog articles are missing. This takes a few minutes; the list below is already complete.</p></section>
        ) : audit.plan_error ? (
          <section className="seo-card"><h2>Where to start</h2><p className="small" style={{ color: "var(--bad-text)" }}>The SEO agent did not finish: {audit.plan_error}</p></section>
        ) : null}

        {audit.findings.length ? (
          <section className="seo-card">
            <h2>What to fix</h2>
            <div className="seo-tabs">
              {(["All", ...AREAS] as (Area | "All")[]).map((a) => {
                const count = a === "All" ? audit.findings.length : audit.findings.filter((f) => f.area === a).length;
                return <button key={a} type="button" className={`btn small${area === a ? "" : " ghost"}`} onClick={() => setArea(a)}>{a} ({count})</button>;
              })}
            </div>
            {shown.length ? shown.map((f) => (
              <div key={f.key} className={`seo-find p${f.priority}`}>
                <div className="seo-find-head"><strong>{f.title}</strong><Pill tone={PRIORITY[f.priority].tone}>{PRIORITY[f.priority].label}</Pill><Pill>{f.area}</Pill></div>
                <p><b>Why it matters: </b>{f.why}</p>
                <p><b>What to do: </b>{f.how}</p>
                {f.pages.length ? <details><summary className="small muted">{f.pages.length === 1 ? "The page" : `The ${f.pages.length} pages`}</summary><ul className="seo-pages">{f.pages.map((p) => <li key={p}>{p}</li>)}</ul></details> : null}
              </div>
            )) : <p className="small muted">Nothing to fix here.</p>}
          </section>
        ) : audit.status === "ready" ? <section className="seo-card"><h2>What to fix</h2><p className="small muted">None of the checks found a problem.</p></section> : null}

        {audit.plan?.blog_topics.length ? (
          <section className="seo-card">
            <h2>Blogs this site is missing</h2>
            <p className="small muted">Each one answers a question buyers ask that the site does not answer today. Press Write and it is written in Blogs, ready for you to read and approve.</p>
            {audit.plan.blog_topics.map((t, i) => (
              <div key={i} className="seo-topic">
                <div><strong>{t.topic}</strong><small>{[t.keyword ? `Keyword: ${t.keyword}` : "", t.answers ? `Answers: ${t.answers}` : "", t.why].filter(Boolean).join(" · ")}</small></div>
                {t.blog_id ? <Link className="btn small ghost" href="/blogs">In Blogs</Link>
                  : <button className="btn small" type="button" disabled={busy} onClick={() => act({ action: "blog", id: audit.id, index: i }, "Being written in Blogs")}>Write this blog</button>}
              </div>
            ))}
          </section>
        ) : null}

        {audit.plan?.ai_questions.length ? (
          <section className="seo-card">
            <h2>Questions people ask AI that this site should answer</h2>
            <ul className="seo-list">{audit.plan.ai_questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
          </section>
        ) : null}

        {audit.plan?.keywords.length ? (
          <section className="seo-card">
            <h2>Search phrases to be found for</h2>
            <div className="seo-words">{audit.plan.keywords.map((k, i) => <Pill key={i}>{k}</Pill>)}</div>
          </section>
        ) : null}
      </>) : null}
    </div>
  );
}
