"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { api, postJson } from "@/lib/api";
import { useToast } from "@/components/ui";
import "./onboarding.css";

/* Onboarding a brand: four screens for the owner, and the agents working behind them.

   The look here is deliberately its own — light, quiet, one strong navy — because this is the
   first thing a new brand sees, before it has a colour of its own to theme the app with. */

type Step = "brand" | "samples" | "studying" | "choose" | "done";
type About = { name: string; website: string; sells: string; audience: string; market: string; instagram: string };
type Competitor = { name: string; website: string; instagram: string; pinterest: string; kind: string; why: string; on?: boolean };
type Pillar = { name: string; description: string; weight: number; platforms: string[]; examples: string[]; on?: boolean };
type Suggestion = { tagline: string; tone: string; audience: string; look: { colours: { name: string; hex: string }[]; fonts: string[]; style: string[]; notes: string }; competitors: Competitor[]; pillars: Pillar[] };
type State = {
  brand: { slug: string; name: string; home: boolean };
  onboarding: { step: Step; about: About; suggestion: Suggestion | null; filled: { slots: number; tasks: number; months: string[] } | null; started_at: string };
  job: { status: string; error: string; created_at: string } | null;
  samples: number;
  progress: { slots: number; with_topic: number; tasks: number; competitors: number; pillars: number; ideas_jobs: { status: string; error: string }[] } | null;
};

const STEPS: { key: Step; label: string }[] = [
  { key: "brand", label: "The brand" },
  { key: "samples", label: "Samples" },
  { key: "studying", label: "Study" },
  { key: "choose", label: "Choose" },
  { key: "done", label: "Calendar" },
];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const EMPTY: About = { name: "", website: "", sells: "", audience: "", market: "India", instagram: "" };

/* The fine-tick gauge: how far along the whole onboarding is. */
function Gauge({ value, label, unit }: { value: number; label: string; unit: string }) {
  const ticks = 41;
  const lit = Math.round((Math.max(0, Math.min(100, value)) / 100) * (ticks - 1));
  return (
    <div className="ob-gauge">
      <svg viewBox="0 0 220 120" aria-hidden="true">
        {Array.from({ length: ticks }, (_, i) => {
          const a = Math.PI - (i / (ticks - 1)) * Math.PI;
          const long = i === lit;
          const r1 = long ? 78 : 86;
          const x1 = 110 + r1 * Math.cos(a), y1 = 110 - r1 * Math.sin(a);
          const x2 = 110 + 98 * Math.cos(a), y2 = 110 - 98 * Math.sin(a);
          return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className={i <= lit ? "on" : ""} strokeWidth={long ? 2 : 1} />;
        })}
      </svg>
      <div className="ob-gauge-num">{label}</div>
      <div className="ob-gauge-unit">{unit}</div>
    </div>
  );
}

export default function OnboardingPage() {
  const { push, view } = useToast();
  const [st, setSt] = useState<State | null>(null);
  const [busy, setBusy] = useState("");
  const [fresh, setFresh] = useState(false); // the owner asked to add another brand
  const [about, setAbout] = useState<About>(EMPTY);
  const [comps, setComps] = useState<Competitor[]>([]);
  const [pillars, setPillars] = useState<Pillar[]>([]);
  const [brandLine, setBrandLine] = useState({ tagline: "", tone: "", audience: "", accent: "" });
  const [days, setDays] = useState<number[]>([1, 3, 5, 0]);
  const [uploaded, setUploaded] = useState<string[]>([]);
  const seeded = useRef("");
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try { setSt(await api<State>("/api/onboarding")); } catch (e) { push((e as Error).message, "bad"); }
  }, [push]);
  useEffect(() => { void load(); }, [load]);

  const home = st?.brand.home ?? true;
  const step: Step = !st || home || fresh ? "brand" : st.onboarding.step;

  /* While the agents are working, look again every few seconds. */
  useEffect(() => {
    if (step !== "studying" && step !== "done") return;
    const t = setInterval(() => { void load(); }, step === "studying" ? 8000 : 15000);
    return () => clearInterval(t);
  }, [step, load]);

  /* The suggestions become the owner's working copy once, when they arrive. */
  useEffect(() => {
    const s = st?.onboarding.suggestion;
    if (!s || step !== "choose") return;
    const mark = `${st?.brand.slug}:${s.competitors.length}:${s.pillars.length}`;
    if (seeded.current === mark) return;
    seeded.current = mark;
    setComps(s.competitors.map((c) => ({ ...c, on: true })));
    setPillars(s.pillars.map((p) => ({ ...p, on: true })));
    setBrandLine({ tagline: s.tagline, tone: s.tone, audience: s.audience || st?.onboarding.about.audience || "", accent: "" });
  }, [st, step]);

  const act = async (name: string, fn: () => Promise<void>) => {
    setBusy(name);
    try { await fn(); } catch (e) { push((e as Error).message, "bad"); } finally { setBusy(""); }
  };

  const start = () => act("start", async () => {
    await postJson("/api/onboarding", { action: "start", about });
    /* Every other screen in the app is holding the previous brand's data; a reload is the
       unambiguous way to put the new one in front. */
    window.location.href = "/onboarding";
  });

  const upload = (files: FileList | null) => act("upload", async () => {
    if (!files || !files.length) return;
    const form = new FormData();
    Array.from(files).forEach((f) => form.append("files", f));
    form.append("kind", "upload");
    form.append("tags", "sample");
    form.append("brand", "1");
    form.append("rights", "The brand's own work, supplied at onboarding.");
    const r = await fetch("/api/files", { method: "POST", body: form });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `Upload failed (${r.status})`);
    setUploaded((u) => [...u, ...Array.from(files).map((f) => f.name)]);
    push(`${data.saved ?? files.length} saved${data.already?.length ? `, ${data.already.length} already here` : ""}.`, "ok");
    await load();
  });

  const study = () => act("study", async () => { await postJson("/api/onboarding", { action: "study" }); await load(); });

  const finish = () => act("finish", async () => {
    const choice = {
      ...brandLine,
      colours: (st?.onboarding.suggestion?.look.colours || []).map((c) => `${c.name} ${c.hex}`).join(", "),
      competitors: comps.filter((c) => c.on && c.name.trim()),
      pillars: pillars.filter((p) => p.on && p.name.trim()),
      days,
    };
    await postJson("/api/onboarding", { action: "finish", choice });
    await load();
  });

  const percent = useMemo(() => {
    if (!st || home || fresh) return 0;
    if (step === "samples") return 20;
    if (step === "studying") return 45;
    if (step === "choose") return 70;
    if (step === "done") {
      const p = st.progress;
      return p && p.slots ? 80 + Math.round((p.with_topic / p.slots) * 20) : 85;
    }
    return 0;
  }, [st, step, home, fresh]);

  const name = !home && !fresh ? st?.brand.name || "" : about.name;
  const look = st?.onboarding.suggestion?.look;
  const p = st?.progress;
  const stepIndex = STEPS.findIndex((s) => s.key === step);
  const ideasFailed = p?.ideas_jobs.find((j) => j.status === "failed");

  return (
    <div className="ob">
      {view}
      <div className="ob-top">
        <nav className="ob-tabs" aria-label="Onboarding steps">
          {STEPS.map((s, i) => (
            <span key={s.key} className={`ob-tab ${i === stepIndex ? "on" : ""} ${i < stepIndex ? "past" : ""}`}>{s.label}</span>
          ))}
        </nav>
        {!home && !fresh ? <button type="button" className="ob-ghost" onClick={() => { setFresh(true); setAbout(EMPTY); }}>Add another brand</button> : null}
      </div>

      <div className="ob-grid">
        <section className="ob-main">
          <header className="ob-hello">
            <h1>{step === "brand" ? "A new brand" : name}</h1>
            <p>
              {step === "brand" && "Tell Traction who the brand is. It starts with an empty calendar and library of its own; nothing is shared with any other brand."}
              {step === "samples" && "Add what the brand has already made — past posts, brochures, the brand book, logos. The agents study these to learn its look."}
              {step === "studying" && "An agent is reading the website and the samples, and searching for the competitors. This usually takes five to fifteen minutes; you can leave this page."}
              {step === "choose" && "This is what the agent found. Keep what is right, switch off what is not, and add anything missing."}
              {step === "done" && "The brand is set up. The agents are putting a topic on every post on the calendar in the background."}
            </p>
          </header>

          {step === "brand" ? (
            <form className="ob-card ob-form" onSubmit={(e) => { e.preventDefault(); start(); }}>
              <label className="wide"><span>Brand name</span><input value={about.name} onChange={(e) => setAbout({ ...about, name: e.target.value })} placeholder="The name customers know it by" required /></label>
              <label><span>Website</span><input value={about.website} onChange={(e) => setAbout({ ...about, website: e.target.value })} placeholder="brand.com" /></label>
              <label><span>Instagram name <em>optional</em></span><input value={about.instagram} onChange={(e) => setAbout({ ...about, instagram: e.target.value })} placeholder="brandname" /></label>
              <label className="wide"><span>What it sells</span><input value={about.sells} onChange={(e) => setAbout({ ...about, sells: e.target.value })} placeholder="One line, in plain words" /></label>
              <label><span>Who buys it</span><input value={about.audience} onChange={(e) => setAbout({ ...about, audience: e.target.value })} placeholder="Parents of children under 10 in metros" /></label>
              <label><span>Where it sells</span><input value={about.market} onChange={(e) => setAbout({ ...about, market: e.target.value })} placeholder="India" /></label>
              <div className="ob-actions wide">
                {fresh ? <button type="button" className="ob-ghost" onClick={() => setFresh(false)}>Back</button> : null}
                <button className="ob-btn" type="submit" disabled={busy === "start" || !about.name.trim()}>{busy === "start" ? "Creating…" : "Create the brand"}</button>
              </div>
            </form>
          ) : null}

          {step === "samples" ? (
            <div className="ob-card">
              <div
                className="ob-drop"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); upload(e.dataTransfer.files); }}
                onClick={() => fileInput.current?.click()}
                role="button" tabIndex={0}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") fileInput.current?.click(); }}
              >
                <svg viewBox="0 0 120 60" aria-hidden="true"><path d="M10 50 L10 22 Q10 12 20 12 L100 8 Q110 8 110 18 L110 50" /><ellipse cx="78" cy="38" rx="14" ry="5" /></svg>
                <strong>{busy === "upload" ? "Saving…" : "Drop files here, or click to choose"}</strong>
                <small>Pictures and PDFs. Past posts, posters, brochures, the brand book, logos.</small>
                <input ref={fileInput} type="file" multiple hidden accept="image/*,application/pdf" onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
              </div>
              {uploaded.length ? <ul className="ob-files">{uploaded.slice(-8).map((n, i) => <li key={`${n}-${i}`}><i />{n}</li>)}</ul> : null}
              <div className="ob-actions">
                <span className="ob-hint">{st?.samples ? `${st.samples} sample${st.samples === 1 ? "" : "s"} saved to this brand's library.` : "No samples yet. You can carry on without them, but the look will be a guess."}</span>
                <button className="ob-btn" type="button" onClick={study} disabled={busy === "study"}>{busy === "study" ? "Starting…" : "Study my brand"}</button>
              </div>
            </div>
          ) : null}

          {step === "studying" ? (
            <div className="ob-card">
              <ul className="ob-checks">
                <li className="done"><i />Website read</li>
                <li className="done"><i />{st?.samples || 0} sample{st?.samples === 1 ? "" : "s"} handed over</li>
                <li className={st?.job?.status === "running" ? "now" : st?.job?.status === "failed" ? "bad" : ""}><i />
                  {st?.job?.status === "queued" && "Waiting for an agent to pick it up"}
                  {st?.job?.status === "running" && "Agent is studying the brand and finding competitors"}
                  {st?.job?.status === "failed" && `It stopped: ${st.job.error || "no reason given"}`}
                  {st?.job?.status === "done" && "Finished"}
                </li>
              </ul>
              {st?.job?.status === "failed" ? <div className="ob-actions"><button className="ob-btn" type="button" onClick={study} disabled={busy === "study"}>Try again</button></div> : null}
            </div>
          ) : null}

          {step === "choose" ? (
            <>
              <div className="ob-card">
                <div className="ob-card-head"><h3>Competitors</h3><span>Inspiration will be collected from the ones you keep</span></div>
                <div className="ob-rows">
                  {comps.map((c, i) => (
                    <div key={i} className={`ob-row ${c.on ? "" : "off"}`}>
                      <button type="button" className={`ob-tick ${c.on ? "on" : ""}`} aria-pressed={!!c.on} aria-label={`Keep ${c.name || "this competitor"}`} onClick={() => setComps(comps.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))} />
                      <div className="ob-row-main">
                        <input className="ob-name" value={c.name} placeholder="Competitor name" onChange={(e) => setComps(comps.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                        <small>{c.kind === "aspirational" ? "To learn from · " : ""}{c.why || c.website}</small>
                      </div>
                      <label className="ob-mini"><span>Instagram</span><input value={c.instagram} placeholder="name" onChange={(e) => setComps(comps.map((x, j) => (j === i ? { ...x, instagram: e.target.value } : x)))} /></label>
                      <label className="ob-mini"><span>Pinterest</span><input value={c.pinterest} placeholder="address" onChange={(e) => setComps(comps.map((x, j) => (j === i ? { ...x, pinterest: e.target.value } : x)))} /></label>
                    </div>
                  ))}
                </div>
                <button type="button" className="ob-ghost" onClick={() => setComps([...comps, { name: "", website: "", instagram: "", pinterest: "", kind: "direct", why: "Added by you", on: true }])}>Add a competitor</button>
              </div>

              <div className="ob-card">
                <div className="ob-card-head"><h3>What the brand posts about</h3><span>Each kept pillar gets its own days on the calendar</span></div>
                <div className="ob-rows">
                  {pillars.map((x, i) => (
                    <div key={i} className={`ob-row ${x.on ? "" : "off"}`}>
                      <button type="button" className={`ob-tick ${x.on ? "on" : ""}`} aria-pressed={!!x.on} aria-label={`Keep ${x.name}`} onClick={() => setPillars(pillars.map((y, j) => (j === i ? { ...y, on: !y.on } : y)))} />
                      <div className="ob-row-main">
                        <input className="ob-name" value={x.name} onChange={(e) => setPillars(pillars.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} />
                        <small>{x.description}</small>
                        {x.examples.length ? <small className="ob-eg">e.g. {x.examples.slice(0, 2).join(" · ")}</small> : null}
                      </div>
                      <div className="ob-weight"><b>{x.weight}</b><span>%</span></div>
                    </div>
                  ))}
                </div>
                <div className="ob-days">
                  <span>Posting days</span>
                  {DAYS.map((d, i) => (
                    <button key={d} type="button" className={`ob-day ${days.includes(i) ? "on" : ""}`} aria-pressed={days.includes(i)} onClick={() => setDays(days.includes(i) ? days.filter((x) => x !== i) : [...days, i])}>{d}</button>
                  ))}
                </div>
              </div>

              <div className="ob-card ob-form">
                <div className="ob-card-head wide"><h3>How the brand sounds and looks</h3><span>From the website and your samples</span></div>
                <label className="wide"><span>Tagline</span><input value={brandLine.tagline} onChange={(e) => setBrandLine({ ...brandLine, tagline: e.target.value })} /></label>
                <label className="wide"><span>Tone of voice</span><textarea rows={3} value={brandLine.tone} onChange={(e) => setBrandLine({ ...brandLine, tone: e.target.value })} /></label>
                <label className="wide"><span>Who it is for</span><input value={brandLine.audience} onChange={(e) => setBrandLine({ ...brandLine, audience: e.target.value })} /></label>
                {look?.colours.length ? (
                  <div className="wide">
                    <span className="ob-label">Colours found <em>click one to make it the app&apos;s colour for this brand</em></span>
                    <div className="ob-swatches">
                      {look.colours.map((c) => (
                        <button key={c.hex + c.name} type="button" className={`ob-swatch ${brandLine.accent === c.hex ? "on" : ""}`} onClick={() => setBrandLine({ ...brandLine, accent: brandLine.accent === c.hex ? "" : c.hex })}>
                          <i style={{ background: c.hex }} /><b>{c.name || c.hex}</b><small>{c.hex}</small>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                {look && (look.fonts.length || look.style.length) ? (
                  <div className="wide ob-notes">
                    {look.fonts.length ? <p><b>Type</b> {look.fonts.join(", ")}</p> : null}
                    {look.style.map((s, i) => <p key={i}>{s}</p>)}
                    {look.notes ? <p className="ob-eg">{look.notes}</p> : null}
                  </div>
                ) : null}
                <div className="ob-actions wide">
                  <span className="ob-hint">{comps.filter((c) => c.on).length} competitors · {pillars.filter((x) => x.on).length} pillars · {days.length} posts a week</span>
                  <button className="ob-btn" type="button" onClick={finish} disabled={busy === "finish"}>{busy === "finish" ? "Setting up…" : "Finish and fill the calendar"}</button>
                </div>
              </div>
            </>
          ) : null}

          {step === "done" ? (
            <div className="ob-card">
              <ul className="ob-checks">
                <li className="done"><i />{p?.competitors || 0} competitors saved</li>
                <li className="done"><i />{p?.pillars || 0} pillars and {p?.slots || 0} posts laid out on the calendar</li>
                <li className={ideasFailed ? "bad" : p && p.slots && p.with_topic >= p.slots ? "done" : "now"}><i />
                  {ideasFailed ? `Topics stopped: ${ideasFailed.error || "no reason given"}` : `${p?.with_topic || 0} of ${p?.slots || 0} posts have a topic`}
                </li>
                <li className="done"><i />{p?.tasks || 0} things for you on the Work page</li>
              </ul>
              <div className="ob-actions">
                <Link className="ob-ghost" href="/work">Open Work</Link>
                <Link className="ob-ghost" href="/library">Open Library</Link>
                <Link className="ob-btn" href="/">Open the calendar</Link>
              </div>
            </div>
          ) : null}
        </section>

        <aside className="ob-side">
          <div className="ob-side-head"><b>Onboarding</b><small>{name || "No brand yet"}</small></div>
          <Gauge value={percent} label={`${percent}`} unit="% set up" />
          <div className="ob-stats">
            <div><small>Samples</small><b>{home || fresh ? 0 : st?.samples || 0}</b><span>files</span></div>
            <div><small>Competitors</small><b>{step === "choose" ? comps.filter((c) => c.on).length : p?.competitors || 0}</b><span>chosen</span></div>
            <div><small>Pillars</small><b>{step === "choose" ? pillars.filter((x) => x.on).length : p?.pillars || 0}</b><span>kept</span></div>
            <div><small>Calendar</small><b>{p?.with_topic || 0}</b><span>of {p?.slots || 0} posts</span></div>
          </div>
          <div className="ob-side-foot">
            {step === "brand" && "Four short screens. The agents do the rest."}
            {step === "samples" && "Next: an agent studies the brand."}
            {step === "studying" && "The agent team is working."}
            {step === "choose" && "Next: the agents fill the calendar."}
            {step === "done" && "Agents are working in the background."}
          </div>
        </aside>
      </div>
    </div>
  );
}
