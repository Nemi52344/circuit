import fs from "node:fs";
import { getDb, getSetting, setSetting, newId, now, createBrand, setActiveBrand, runWithBrand, currentBrand, isHomeBrand, tryFilePath } from "@/lib/db";
import { crawlSite } from "@/lib/brandsite";
import { getBrand, type Brand as BrandInfo } from "@/lib/brand";
import { getCompetitors, setCompetitors, type Competitor } from "@/lib/sources";
import { savePlan, listPillars } from "@/lib/plan";
import { fillMonth } from "@/lib/slots";
import { queueMonthIdeas } from "@/lib/conversation";
import { saveTask, listTasks } from "@/lib/books";
import { textEngine, setTextEngine } from "@/lib/agentteamengine";

/* Onboarding a brand.

   A brand arrives knowing who it is and holding a folder of what it has made before. It leaves
   with a profile, a look written down, the competitors it chose to be measured against, its
   pillars, a calendar with a topic on every day and a list of what is still to do. The owner
   answers four screens; the agents do the reading, the searching and the filling in.

   Everything here is kept in the brand's own database under one setting, so a half-finished
   onboarding survives a closed window and two brands never see each other's answers. */

export type Step = "brand" | "samples" | "studying" | "choose" | "done";
export type About = { name: string; website: string; sells: string; audience: string; market: string; instagram: string };
export type LookColour = { name: string; hex: string };
export type Look = { colours: LookColour[]; fonts: string[]; style: string[]; notes: string };
export type SuggestedCompetitor = { name: string; website: string; instagram: string; pinterest: string; kind: string; why: string };
export type SuggestedPillar = { name: string; description: string; weight: number; platforms: string[]; examples: string[] };
export type Suggestion = { tagline: string; tone: string; audience: string; look: Look; competitors: SuggestedCompetitor[]; pillars: SuggestedPillar[]; at: string };
export type Onboarding = {
  step: Step; about: About; job_id: string; suggestion: Suggestion | null;
  started_at: string; finished_at: string; filled: { slots: number; tasks: number; months: string[] } | null;
};

const BLANK: Onboarding = {
  step: "brand", about: { name: "", website: "", sells: "", audience: "", market: "India", instagram: "" },
  job_id: "", suggestion: null, started_at: "", finished_at: "", filled: null,
};

export function getOnboarding(): Onboarding {
  try { return { ...BLANK, ...(JSON.parse(getSetting("onboarding") || "{}") as Partial<Onboarding>) }; } catch { return BLANK; }
}
function save(patch: Partial<Onboarding>): Onboarding {
  const next = { ...getOnboarding(), ...patch };
  setSetting("onboarding", JSON.stringify(next));
  return next;
}

const text = (v: unknown, max = 400) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const list = (v: unknown, max = 8, each = 160) => (Array.isArray(v) ? v.map((x) => text(x, each)).filter(Boolean).slice(0, max) : []);
const handle = (v: unknown) => text(v, 80).replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/[/?#].*$/, "");
const site = (v: unknown) => { const s = text(v, 200); return !s ? "" : /^https?:\/\//i.test(s) ? s : `https://${s}`; };
const PLATFORMS = ["Instagram", "Facebook", "LinkedIn", "X", "Blog"];

/* Step one: the brand becomes a real place. It is put in front straight away, because the
   screens that follow all save into whichever brand is in front. */
export function startBrand(input: Partial<About>): { slug: string; onboarding: Onboarding } {
  const name = text(input.name, 60);
  if (!name) throw new Error("Give the brand a name");
  /* Who does the writing is chosen per brand. A new brand takes the choice of the brand that was
     in front when it was made, so an owner who put the agent team to work is not quietly handed
     back to ChatGPT. */
  const engine = textEngine();
  const brand = createBrand(name);
  setActiveBrand(brand.slug);
  const about: About = {
    name, website: site(input.website), sells: text(input.sells), audience: text(input.audience),
    market: text(input.market, 80) || "India", instagram: handle(input.instagram),
  };
  const onboarding = runWithBrand(brand.slug, () => {
    const info: Partial<BrandInfo> = { name, website: about.website, audience: about.audience, tagline: "", claims: "", colors: "" };
    setSetting("brand", JSON.stringify(info));
    setTextEngine(engine);
    return save({ step: "samples", about, started_at: now() });
  });
  return { slug: brand.slug, onboarding };
}

/* The brand's own past work, as the agent will be handed it: a name and where the file is on
   this computer. Pictures and PDFs only — those are what a person or an agent can open. */
export function onboardingSamples(): { name: string; kind: string; path: string }[] {
  const rows = getDb().prepare("SELECT id, name, mime FROM files WHERE tags LIKE '%sample%' ORDER BY created_at").all() as { id: string; name: string; mime: string }[];
  return rows.map((r) => ({ name: r.name, kind: r.mime, path: tryFilePath(r.id) || "" })).filter((r) => r.path && fs.existsSync(r.path)).slice(0, 40);
}
export function sampleCount() {
  return (getDb().prepare("SELECT COUNT(*) n FROM files WHERE tags LIKE '%sample%'").get() as { n: number }).n;
}

/* Step two ends here: read the website now, then hand the whole brief to the worker. */
export async function startStudy(): Promise<Onboarding> {
  const ob = getOnboarding();
  if (!ob.started_at) throw new Error("Start with the brand's name first");
  const db = getDb();
  if (ob.about.website) {
    try { setSetting("brand_site", JSON.stringify(await crawlSite(ob.about.website))); }
    catch (e) { setSetting("brand_site", JSON.stringify({ url: ob.about.website, crawled_at: now(), pages: [], errors: [(e as Error).message] })); }
  }
  db.prepare("DELETE FROM research_jobs WHERE kind = 'onboard' AND status = 'queued'").run();
  const id = newId();
  db.prepare("INSERT INTO research_jobs (id, slot_id, kind, status, payload, created_at, updated_at) VALUES (?, '', 'onboard', 'queued', ?, ?, ?)")
    .run(id, JSON.stringify({ about: ob.about }), now(), now());
  return save({ step: "studying", job_id: id, suggestion: null });
}

export function studyJob() {
  const ob = getOnboarding();
  if (!ob.job_id) return null;
  return getDb().prepare("SELECT id, status, error, created_at, updated_at FROM research_jobs WHERE id = ?").get(ob.job_id) as
    { id: string; status: string; error: string; created_at: string; updated_at: string } | undefined || null;
}

/* What the agent sends back, made safe to show and to save. */
export function deliverStudy(b: Record<string, unknown>): Suggestion {
  const look = (b.look || {}) as Record<string, unknown>;
  const colours = (Array.isArray(look.colours) ? look.colours : []).map((c) => {
    const x = (c || {}) as Record<string, unknown>;
    return { name: text(x.name, 40), hex: text(x.hex, 9) };
  }).filter((c) => /^#[0-9a-f]{6}$/i.test(c.hex)).slice(0, 8);
  const competitors = (Array.isArray(b.competitors) ? b.competitors : []).map((c) => {
    const x = (c || {}) as Record<string, unknown>;
    return { name: text(x.name, 60), website: site(x.website), instagram: handle(x.instagram), pinterest: text(x.pinterest, 200), kind: text(x.kind, 20) === "aspirational" ? "aspirational" : "direct", why: text(x.why, 200) };
  }).filter((c) => c.name).slice(0, 12);
  const pillars = (Array.isArray(b.pillars) ? b.pillars : []).map((p) => {
    const x = (p || {}) as Record<string, unknown>;
    const platforms = list(x.platforms, 5, 20).filter((n) => PLATFORMS.includes(n));
    return { name: text(x.name, 50), description: text(x.description, 240), weight: Math.max(5, Math.min(60, Math.round(Number(x.weight) || 20))), platforms: platforms.length ? platforms : ["Instagram", "Facebook"], examples: list(x.examples, 5, 90) };
  }).filter((p) => p.name).slice(0, 7);
  if (!competitors.length && !pillars.length) throw new Error("Deliver at least the competitors or the pillars");
  const suggestion: Suggestion = {
    tagline: text(b.tagline, 120), tone: text(b.tone, 400), audience: text(b.audience, 240),
    look: { colours, fonts: list(look.fonts, 4, 60), style: list(look.style, 8, 160), notes: text(look.notes, 500) },
    competitors, pillars, at: now(),
  };
  const facts = (Array.isArray(b.facts) ? b.facts : []).map((f) => { const x = (f || {}) as Record<string, unknown>; return { fact: text(x.fact, 300), source: text(x.source, 300) }; }).filter((f) => f.fact).slice(0, 20);
  const sources = (Array.isArray(b.sources) ? b.sources : []).map((s) => { const x = (s || {}) as Record<string, unknown>; return { title: text(x.title, 160), url: text(x.url, 400) }; }).filter((s) => s.url).slice(0, 20);
  setSetting("brand_profile", JSON.stringify({
    sells: text(b.sells) || getOnboarding().about.sells, buyers: text(b.buyers) || suggestion.audience, problem: text(b.problem),
    cares: list(b.cares), misunderstands: list(b.misunderstands), complains: list(b.complains), competitors_talk: [],
    competitors: competitors.map((c) => c.name), keywords: list(b.keywords, 10, 80), facts, content_opportunities: list(b.content_opportunities), sources, analysed_at: now(),
  }));
  save({ step: "choose", suggestion });
  return suggestion;
}

export type Choice = {
  tagline?: string; tone?: string; audience?: string; colours?: string; accent?: string;
  competitors?: Partial<SuggestedCompetitor>[]; pillars?: Partial<SuggestedPillar>[]; days?: number[];
};

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

/* The last screen: what the owner chose becomes the brand's settings, its calendar is laid out,
   and the agents are asked for a topic on every day. Nothing here waits for the agents — they
   work in the background and the calendar fills as they answer. */
export async function finishOnboarding(c: Choice): Promise<Onboarding> {
  if (isHomeBrand()) throw new Error("This brand was set up before onboarding existed. Add a new brand to use it.");
  const ob = getOnboarding();
  const db = getDb();

  const competitors: Competitor[] = (c.competitors || []).map((x) => ({
    id: newId(), name: text(x.name, 60), website: site(x.website), instagram: handle(x.instagram), pinterest: text(x.pinterest, 200),
    folder: text(x.name, 60).replace(/[\/:]/g, "-"), notes: text(x.why, 200),
  })).filter((x) => x.name);
  if (!competitors.length) throw new Error("Choose at least one competitor");
  const pillars = (c.pillars || []).map((p) => ({
    name: text(p.name, 50), description: text(p.description, 240), weight: Math.max(5, Math.round(Number(p.weight) || 20)),
    platforms: (p.platforms || []).filter((n) => PLATFORMS.includes(n)), examples: list(p.examples, 5, 90),
  })).filter((p) => p.name);
  if (pillars.length < 2) throw new Error("Choose at least two pillars");

  const current = getBrand();
  const colours = text(c.colours, 200);
  const accent = /^#[0-9a-f]{6}$/i.test(String(c.accent || "")) ? String(c.accent) : current.accent;
  setSetting("brand", JSON.stringify({ ...current, name: ob.about.name || current.name, website: ob.about.website, tagline: text(c.tagline, 120), tone: text(c.tone, 400) || current.tone, audience: text(c.audience, 240) || ob.about.audience, colors: colours, accent }));
  if (ob.about.instagram) setSetting("own_instagram", ob.about.instagram);
  setCompetitors(competitors);

  /* Pillars: this brand has none of its own yet, so anything there is replaced unless a post
     already hangs off it. */
  db.prepare("DELETE FROM pillars WHERE id NOT IN (SELECT pillar_id FROM slots WHERE pillar_id IS NOT NULL)").run();
  const have = new Set(listPillars().map((p) => p.name.toLowerCase()));
  const ins = db.prepare("INSERT INTO pillars (id, name, description, weight, platforms, examples, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
  pillars.forEach((p, i) => {
    if (have.has(p.name.toLowerCase())) return;
    ins.run(newId(), p.name, p.description, p.weight, JSON.stringify(p.platforms.length ? p.platforms : ["Instagram", "Facebook"]), JSON.stringify(p.examples), new Date(Date.now() + i).toISOString());
  });

  /* Posting days, and which pillar each day carries: the heaviest pillars take the days first,
     and when there are more pillars than days the extra ones alternate week by week. */
  const days = (c.days && c.days.length ? c.days : [1, 3, 5, 0]).filter((d) => d >= 0 && d <= 6);
  const ranked = [...pillars].sort((a, b) => b.weight - a.weight);
  const day_pillars: Record<string, string[]> = {};
  for (let d = 0; d <= 6; d++) day_pillars[String(d)] = [];
  ranked.forEach((p, i) => { day_pillars[String(days[i % days.length])].push(p.name); });
  const perPlatform: Record<string, number> = {};
  for (const n of PLATFORMS.filter((x) => x !== "Blog")) {
    const share = pillars.filter((p) => !p.platforms.length || p.platforms.includes(n)).length / pillars.length;
    if (share > 0) perPlatform[n] = Math.max(1, Math.round(days.length * share));
  }
  savePlan({
    per_week: days.length, days, time: "18:30", day_pillars, platform_per_week: perPlatform, blog_per_month: pillars.some((p) => p.platforms.includes("Blog")) ? 2 : 0,
    basis: [], notes: `${days.length} posts a week, set during onboarding. Days and time are a starting spread and are replaced by the brand's own best days once posts have results.`,
  });

  const today = new Date();
  const months = [monthKey(today), monthKey(new Date(today.getFullYear(), today.getMonth() + 1, 1))];
  let slots = 0;
  if (!getSetting("defaults_seeded")) {
    for (const m of months) slots += fillMonth(m);
    setSetting("defaults_seeded", now());
  }
  setSetting("onboarding_auto_topics", "1");
  for (const m of months) { try { await queueMonthIdeas(m); } catch { /* a source being down must not stop the hand-over */ } }

  const tasks = plantTasks(competitors);
  return save({ step: "done", finished_at: now(), filled: { slots, tasks, months } });
}

/* What is still a person's job after the agents have done theirs. Each is recognised again by
   its plan_key, so finishing onboarding twice does not list them twice. */
function plantTasks(competitors: Competitor[]): number {
  const ob = getOnboarding();
  const have = new Set(listTasks().map((t) => (t as { plan_key?: string }).plan_key || ""));
  const noHandle = competitors.filter((x) => !x.instagram).map((x) => x.name);
  const end = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const start = new Date().toISOString().slice(0, 10);
  const want: { key: string; title: string; notes: string; priority?: number }[] = [
    { key: "onboard:meta", title: `Connect ${ob.about.name}'s Instagram and Facebook`, notes: "Settings → Connections. Until this is done Traction cannot read the competitors' Instagram posts or this brand's own results." },
    { key: "onboard:logo", title: `Upload ${ob.about.name}'s logo files`, notes: "Library → upload the logo in white and in colour, PNG with a clear background, so it can be placed on posts." },
    { key: "onboard:topics", title: "Read the topics the agents put on the calendar", notes: "Calendar. Every day gets a topic and two alternatives; swap any that do not fit." },
    { key: "onboard:products", title: "Add product photos", notes: "Library → upload real photos of what the brand sells. Drafts are built on these, never invented." },
  ];
  if (noHandle.length) want.push({ key: "onboard:handles", title: "Add the missing competitor Instagram names", notes: `No Instagram name was found for: ${noHandle.join(", ")}. Library → Inspiration → Competitors.` });
  let added = 0;
  const db = getDb();
  for (const w of want) {
    if (have.has(w.key)) continue;
    const t = saveTask({ title: w.title, notes: w.notes, area: "marketing", status: "planned", progress: 0, start_date: start, end_date: end });
    db.prepare("UPDATE tasks SET plan_key = ?, triaged = 1 WHERE id = ?").run(w.key, t.id);
    added++;
  }
  return added;
}

/* Everything the onboarding screen needs to draw itself. */
export function onboardingState() {
  const ob = getOnboarding();
  const home = isHomeBrand();
  const db = getDb();
  const job = studyJob();
  const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  const ideas = db.prepare("SELECT status, error FROM research_jobs WHERE kind = 'ideas' ORDER BY created_at DESC LIMIT 4").all() as { status: string; error: string }[];
  return {
    brand: { slug: currentBrand().slug, name: currentBrand().name, home },
    onboarding: home ? BLANK : ob,
    job,
    samples: home ? 0 : sampleCount(),
    progress: home ? null : {
      slots: count("SELECT COUNT(*) n FROM slots"),
      with_topic: count("SELECT COUNT(*) n FROM slots WHERE TRIM(topic) != ''"),
      tasks: count("SELECT COUNT(*) n FROM tasks WHERE status != 'done'"),
      competitors: getCompetitors().length,
      pillars: listPillars().length,
      ideas_jobs: ideas,
    },
  };
}
