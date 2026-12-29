import fs from "node:fs";
import path from "node:path";
import { getDb, getSetting, setSetting, now, forEachBrand, listBrands, currentBrand, tryFilePath, isHomeBrand } from "@/lib/db";
import { runChatGptJson, runChatGptImage, codexPath } from "@/lib/chatgpt";
import { igSyncDue, syncCompetitorInstagram } from "@/lib/igsync";
import { backupDue, runBackup } from "@/lib/backup";
import { insightsDue, syncOwnInstagram } from "@/lib/insights";
import { autoRenewDue, renewStoredToken } from "@/lib/meta";
import { dueWorkflows, runWorkflow, seedWorkflows, sweepStuckRuns } from "@/lib/workflows";
import { INTERNAL_HEADER, BRAND_HEADER, internalSecret, selfOrigin } from "@/lib/http";
import { pickJobs, type LaneRun } from "@/lib/lanes";
import { textEngine, agentFor, defaultAgentFor, runAgentTeamJson, runAgentTeamImage, TeamUnreachable } from "@/lib/agentteamengine";
import { collectPublished } from "@/lib/agentpublish";
import { advancePosts } from "@/lib/autopilot";
import { playbook } from "@/lib/skills";

/* The automatic worker: while Nexus is running it picks up queued text jobs (brand, ideas,
   topics, research, captions), one at a time for each agent, gets the answer, and delivers it through
   the same endpoints a person or a Claude session would use. Image jobs are not touched. */

type Job = Record<string, unknown> & { id: string; kind: string; status: string };
type Run = { id: string; kind: string; label: string; ok: boolean; error: string; started_at: string; finished_at: string; seconds: number };
type Current = { id: string; kind: string; label: string; started_at: string };
type State = { timer: NodeJS.Timeout | null; busy: boolean; launching: boolean; advancing?: boolean; again: boolean; running: Map<string, { job: LaneRun; now: Current }>; history: Run[]; last_check: string };

declare global {
  // eslint-disable-next-line no-var
  var __circuitWorker: State | undefined;
}
const state: State = (global.__circuitWorker ??= { timer: null, busy: false, launching: false, again: false, running: new Map(), history: [], last_check: "" });

const listBrandsCount = () => listBrands().length;

/* Why a routine failed is recorded on the step that failed, not on the run — the run only
   carries the word "failed". Without reading the steps, the history and the health banner
   both end up saying "failed: failed", which tells whoever reads it nothing at all. */
function stepError(steps: string): string {
  try {
    const list = JSON.parse(steps || "[]") as { status?: string; title?: string; error?: string }[];
    const bad = list.find((x) => x.status === "failed");
    if (!bad) return "";
    return bad.error ? `${bad.title}: ${bad.error}` : String(bad.title || "");
  } catch { return ""; }
}

/* The origin this server answered a real request on, falling back to the configured port only
   until the first one arrives. Guessing 3210 outright meant a second copy on another port
   called the first one instead of itself. */
const base = () => selfOrigin() || `http://127.0.0.1:${process.env.PORT || 3210}`;

export function workerEnabled() {
  return (getSetting("ai_worker") || "chatgpt") === "chatgpt";
}
export function setWorkerEnabled(on: boolean) {
  setSetting("ai_worker", on ? "chatgpt" : "off");
  if (on) kickWorker();
}
export function workerState() {
  const running = [...state.running.values()].map((r) => r.now);
  return { enabled: workerEnabled(), busy: state.busy || running.length > 0, current: running[0] || null, running, history: state.history.slice(0, 10), last_check: state.last_check, provider: "ChatGPT", installed: Boolean(codexPath()), engine: textEngine() };
}

async function api(method: string, p: string, body?: unknown) {
  const r = await fetch(`${base()}${p}`, {
    method,
    /* Nexus calling itself. Without this the gate sees a request with no cookie and turns it
       away, which is what silently stopped the queues the day accounts were added. */
    headers: { "Content-Type": "application/json", [INTERNAL_HEADER]: internalSecret(), [BRAND_HEADER]: currentBrand().slug },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let data: unknown = null;
  try { data = JSON.parse(text); } catch { data = text; }
  if (!r.ok) throw new Error(typeof data === "object" && data && "error" in data ? String((data as { error: string }).error) : `HTTP ${r.status}`);
  return data;
}

const HOME_RULES = [
  "Only state facts you found in the job data or in sources you searched. Never invent product numbers (range, price, battery size, speed, warranty); use only facts given in brand.claims, profile.facts or the brand's own pages, otherwise write [check spec sheet].",
  "Write for Indian buyers. Plain, confident, no hype.",
  "Plain text inside every field: no markdown, no links inside sentences (put URLs only in sources).",
  "\"conversation\" is always the real signal you found (a search people type, a thread title, a headline, a key date), never an instruction to the owner.",
  "Return ONLY one JSON object, no commentary and no code fence.",
  "job.learned_so_far is what Nexus has already found out about this market, each item with its source and date. Use it, prefer it over guessing, and say when something in it is out of date rather than repeating it blindly.",
].join("\n");

/* BNC's rules name its buyers; another brand's jobs are written for whoever that brand sells to. */
const rules = () => (isHomeBrand() ? HOME_RULES : HOME_RULES.replace("Write for Indian buyers.", "Write for the buyers described in job.brand and job.profile, in the market that brand sells in."));
const buyers = () => (isHomeBrand() ? "for Indian electric two-wheeler buyers" : "for this brand's buyers (see job.brand and job.profile)");

function trimJob(job: Job) {
  // keep prompts a sensible size: long site pages and signal notes are cut
  const j = JSON.parse(JSON.stringify(job)) as Record<string, unknown>;
  const site = j.site as { pages?: { text: string }[] } | undefined;
  site?.pages?.forEach((p) => { p.text = p.text.slice(0, 3000); });
  return j;
}

function promptFor(job: Job): { prompt: string; deliver: string; label: string } {
  const data = JSON.stringify(trimJob(job));
  switch (job.kind) {
    case "onboard":
      return {
        label: `Studying ${String((job.brand as { name?: string } | undefined)?.name || "the new brand")} for onboarding`,
        deliver: "/api/onboarding/deliver",
        prompt: `You are the brand strategist setting up a NEW brand inside Nexus, a marketing app. The owner will choose from what you suggest, so be precise and verifiable rather than long.
Do these in order:
1. Read job.about (what the owner typed) and job.site (the brand's own website pages).
2. Open every file in job.samples at the "path" given on this computer. They are the brand's own past designs and documents. Study them and note the real look: colours as hex values, the typefaces or type style, how layouts are built, the photography or illustration style, where the logo sits, the mood. If a file cannot be opened, say so in look.notes and carry on.
3. Search the web for this brand's real competitors in the market named in job.about. Give 6 to 10: mostly direct competitors (same category, same buyers, similar price), plus up to 2 "aspirational" brands whose social media content this brand could learn from. For each give the official website, the Instagram handle without @ and the Pinterest profile address. Only give a handle or address you actually found; leave it empty rather than guess.
4. Propose 4 to 6 content pillars for this brand's social media, with weights that add up to 100, the platforms each suits (from Instagram, Facebook, LinkedIn, X, Blog) and 4 example post topics each.
5. Write the brand profile from the website and what buyers say online.
${rules()}
JSON shape:
{"sells":"1-2 sentences","buyers":"1-2 sentences","problem":"1-2 sentences","cares":["3-6 short points"],"misunderstands":["3-6"],"complains":["3-6"],"keywords":["5-8 short search phrases real buyers type"],"facts":[{"fact":"only facts stated on the brand's own pages or documents","source":"page url or file name"}],"content_opportunities":["3-6"],"tagline":"the brand's own line if it has one, else empty","tone":"2-3 sentences on how this brand should sound","audience":"one line","look":{"colours":[{"name":"","hex":"#RRGGBB"}],"fonts":["typeface or type style seen"],"style":["4-8 short points on layout, photography, logo placement, mood"],"notes":"anything the owner should know, including files you could not open"},"competitors":[{"name":"","website":"","instagram":"","pinterest":"","kind":"direct|aspirational","why":"one line on why they matter"}],"pillars":[{"name":"","description":"","weight":0,"platforms":[""],"examples":[""]}],"sources":[{"title":"","url":""}]}
Job data:
${data}`,
      };
    case "brand":
      return {
        label: "Learning the brand from its website",
        deliver: "/api/brand/deliver",
        prompt: `You are the brand strategist inside Nexus, a marketing app.
Task: read the brand's website pages in the job data and search the web for what Indian buyers say about this brand, its category and its competitors (reviews, Reddit, YouTube, news).
${rules()}
JSON shape:
{"sells":"1-2 sentences","buyers":"1-2 sentences","problem":"1-2 sentences","cares":["3-6 short points"],"misunderstands":["3-6"],"complains":["3-6"],"competitors_talk":["3-6"],"competitors":["names"],"keywords":["5-8 short search phrases real buyers type, not slogans"],"facts":[{"fact":"only facts stated on the brand's own pages","source":"page url"}],"content_opportunities":["3-6"],"sources":[{"title":"","url":""}]}
Job data:
${data}`,
      };
    case "ideas": {
      return {
        label: `Writing topic ideas for ${String(job.month || "the month")}`,
        deliver: "/api/ideas/deliver",
        prompt: `You are the content strategist inside Nexus, a marketing app. Method: world → audience → conversation → idea → content.
Task: for EVERY slot in job.slots write exactly 3 topic ideas. Use job.profile (brand and audience), job.conversation (Google and YouTube searches people type, news, Reddit, Google Trends, competitor ads and Instagram posts), job.key_dates and each slot's key_dates_near. Search the web to cover Instagram reels and comments, LinkedIn conversations and "People also ask" for the niche.
Rules for each idea:
- topic under 60 characters and fits the slot's pillar; Friday (Rider stories) favours customer testimonials.
- if a key date is on or near the slot, at least one idea uses it; vehicle buying days matter most.
- format is one of "image" (static post), "carousel", "video" (reel), "text".
- hook is the first line or on-screen text; why is one sentence.
- conversation names the real signal, e.g. Google search: "why electric scooter catches fire".
- keywords: 3-6 visual words for matching inspiration images.
- never repeat anything in job.used_topics, and don't repeat topics across slots.
${rules()}
JSON shape:
{"slots":[{"slot_id":"<from job.slots>","ideas":[{"topic":"","format":"","hook":"","why":"","conversation":"","keywords":[""]}]}]}
Job data:
${data}`,
      };
    }
    case "topics":
      return {
        label: `Suggesting topics for ${String(job.date || "a post")}`,
        deliver: "/api/topics/deliver",
        prompt: `You are the content strategist inside Nexus, a marketing app.
Task: write exactly 3 topic ideas for this one post. Use job.pillar, job.pillar_description, job.date, job.platforms, job.profile and job.brand. Search the web for anything timely in India around that date (festivals, monsoon, fuel prices, EV policy, competitor launches). Never repeat job.used_topics.
Each idea: topic under 60 characters; format "image" | "carousel" | "video" | "text"; hook (first line); why (one sentence); conversation (the real signal); keywords (3-6 visual words).
${rules()}
JSON shape: {"ideas":[{"topic":"","format":"","hook":"","why":"","conversation":"","keywords":[""]}]}
Job data:
${data}`,
      };
    case "research":
      return {
        label: `Researching "${String(job.topic || "a post")}"`,
        deliver: "/api/research/deliver",
        prompt: `You are the market researcher inside Nexus, a marketing app.
Task: research THIS POST'S TOPIC ONLY, ${buyers()}.
The topic is the whole brief. Everything you write must be about it. Use job.signals (news on the topic, what competitors said about this topic, Reddit threads, and the phrases people actually search about it) and search the web for more ON THIS TOPIC. Discard any signal that is not about the topic, however interesting it is — a general EV headline, a competitor launch, a festival, a country-wide trend all belong in the bin unless they are about this topic. If a section has nothing on-topic to say, say so in one plain line rather than filling it with something else.
${rules()}
JSON shape:
{"competitor":"2-4 sentences on what competitors are doing on this topic","market":"2-4 sentences on what Indian buyers care about here","topic":"2-3 sentences on what riders themselves are saying","trends":"1-3 sentences on what people search about THIS topic and any timely hook for it, or say plainly there is nothing timely on this topic","angles":[{"angle":"","message":"one short line","why":""}],"recommended_format":"image|carousel|video|text","keywords":["4-8 visual words"],"sources":[{"title":"","url":""}]}
Give exactly 3 angles.
Job data:
${data}`,
      };
    case "slides":
      return {
        label: `Planning the carousel for "${String(job.topic || "a post")}"`,
        deliver: "/api/slides/deliver",
        prompt: `You are the content designer inside Nexus, a marketing app.
Task: plan a swipeable carousel for this post from job.topic, job.angle and job.message, for job.platforms.
- 5 to 7 slides. Slide 1 is the hook that stops the scroll; the middle slides carry one idea each; the last slide is a clear call to action.
- headline: at most 8 words, the big words on the slide. body: at most 25 words in plain sentences, or empty when the headline says it all.
- image_idea: one sentence describing the picture for that slide (the product, a detail, a rider, a simple diagram). Write "text only" when the slide is words on a plain background.
${rules()}
JSON shape: {"slides":[{"headline":"","body":"","image_idea":""}]}
Job data:
${data}`,
      };
    case "postercopy":
      return {
        label: `Writing picture text for "${String(job.topic || "a post")}"`,
        deliver: "/api/postercopy/deliver",
        prompt: `You are the art director inside Nexus, a marketing app.
Task: write the words that go ON the picture for this post — the line someone reads in half a second while scrolling. This is not the caption below the post.
Give EXACTLY 8 options, genuinely different from each other, not one line reworded 8 times. Across the set include at least one of each: a plain statement of the benefit, a question the rider is already asking, a number or comparison (only from facts given, never invented), a festive or timely line if the post is near a key date, and a short two-word stamp.
- line: at most 7 words. This is the big text.
- sub: an optional second line, at most 10 words, or empty.
- style: one or two words naming the approach (for example "benefit", "question", "number", "festive", "stamp").
- note: one short line on when to use it.
Write for Indian riders. No hashtags, no emoji, no quotation marks around the line, no full stops on a stamp.
${rules()}
JSON shape: {"lines":[{"line":"","sub":"","style":"","note":""}]}
Job data:
${data}`,
      };
    case "copy":
      return {
        label: `Writing captions for "${String(job.topic || "a post")}"`,
        deliver: "/api/copy/deliver",
        prompt: `You are the copywriter inside Nexus, a marketing app.
Task: write THREE different options for EVERY platform in job.platforms, from job.topic, job.angle and job.message, in the tone in job.brand.tone. Repeat the platform name for each option.
Make the three genuinely different, not reworded: one leads with the practical benefit, one opens with a question or a rider's voice, one is short and punchy. Give each a two or three word label saying what it is, for example "Practical", "Rider voice", "Short and punchy".
If job.note is not empty, an earlier version was sent back with that note: follow it in all three.
- Instagram: a hook line, 3-6 short lines, a call to action; 5-8 hashtags.
- Facebook: 2-4 short paragraphs, plain and friendly; 3-5 hashtags.
- LinkedIn: professional, 3-5 short paragraphs; 3 hashtags.
- X: under 280 characters including hashtags; 1-2 hashtags.
- Blog: a title plus a 500-800 word article in caption; no hashtags.
${rules()}
JSON shape: {"posts":[{"platform":"","label":"","caption":"","hashtags":"","title":""}]}  (three entries per platform)
Job data:
${data}`,
      };
    default:
      throw new Error(`Unknown job kind ${job.kind}`);
  }
}

async function runOne(job: Job) {
  const { prompt, deliver, label } = promptFor(job);
  const started = Date.now();
  showing(job.id, label);
  await api("PATCH", "/api/research", { id: job.id, status: "running" });
  let ok = true;
  let error = "";
  let by = "ChatGPT";
  try {
    /* The agent team does the job when it is the chosen engine. If its app is not running the
       job goes to ChatGPT instead, so a closed window never leaves a post waiting; a job the
       team took and failed is a failure, and says whose. */
    let result: unknown = null;
    if (textEngine() === "agentteam") {
      try {
        const r = await runAgentTeamJson(job, prompt, label, { timeoutMs: (job.kind === "onboard" ? 30 : job.kind === "ideas" || job.kind === "research" ? 25 : 15) * 60 * 1000 });
        result = r.answer;
        by = r.agent;
      } catch (e) {
        if (!(e instanceof TeamUnreachable)) { by = "Agent team"; throw e; }
        console.warn(`[circuit] ${(e as Error).message} Using ChatGPT for this job.`);
      }
    }
    /* Ten minutes was where a copy job died in September and stayed dead. Every kind here
       searches before it writes, so they all get the longer ceiling; the runner retries once
       more on top of that if a run stalls. */
    if (result === null) result = await runChatGptJson(playbook(job.kind) + prompt, { search: true, timeoutMs: (job.kind === "ideas" ? 20 : 15) * 60 * 1000 });
    if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error(`${by}'s answer wasn't a JSON object`);
    await api("POST", deliver, { ...(result as Record<string, unknown>), job_id: job.id });
  } catch (e) {
    ok = false;
    error = (e as Error).message.slice(0, 500);
    await api("PATCH", "/api/research", { id: job.id, status: "failed", error: `${by}: ${error}` }).catch(() => null);
  }
  state.history.unshift({ id: job.id, kind: job.kind, label: by === "ChatGPT" ? label : `${label} · ${by}`, ok, error, started_at: new Date(started).toISOString(), finished_at: now(), seconds: Math.round((Date.now() - started) / 1000) });
  state.history = state.history.slice(0, 30);
}

type RenderJob = { id: string; prompt: string; reference_file_id: string | null; product_file_id: string | null; slot_id: string | null };

function uploadPath(fileId: string | null) {
  if (!fileId) return null;
  const p = tryFilePath(fileId) || null;
  return p && fs.existsSync(p) ? p : null;
}

/* A ChatGPT draft: reference first (image 1), product second (image 2), same prompt Higgsfield gets. */
async function renderOne(job: RenderJob) {
  const viaTeam = textEngine() === "agentteam";
  let label = viaTeam ? "The Image Generator is drawing a draft" : "Creating a draft with ChatGPT";
  let by = viaTeam ? "Image Generator" : "ChatGPT";
  const started = Date.now();
  showing(job.id, label);
  await api("PATCH", "/api/render", { id: job.id, status: "running" });
  let ok = true;
  let error = "";
  try {
    const images = [uploadPath(job.reference_file_id), uploadPath(job.product_file_id)].filter((x): x is string => Boolean(x));
    if (!images.length) throw new Error("The reference and product images are missing");
    /* Same description, same two pictures; with the team as the engine the Image Generator
       draws it. If the team's app is not running the draft is still made, the old way. */
    let file = "";
    if (viaTeam) {
      try { file = (await runAgentTeamImage(job, job.prompt, images)).file; }
      catch (e) { if (!(e instanceof TeamUnreachable)) throw e; by = "ChatGPT"; label = "Creating a draft with ChatGPT (the agent team is not running)"; }
    }
    if (!file) file = await runChatGptImage(playbook("image") + job.prompt, images);
    const form = new FormData();
    form.append("job_id", job.id);
    form.append("model", "chatgpt_image");
    form.append("title", by === "ChatGPT" ? "ChatGPT image" : "Image Generator draft");
    form.append("files", new Blob([fs.readFileSync(file)], { type: file.endsWith(".png") ? "image/png" : "image/jpeg" }), path.basename(file));
    const r = await fetch(`${base()}/api/render/deliver`, {
      method: "POST", body: form, headers: { [INTERNAL_HEADER]: internalSecret(), [BRAND_HEADER]: currentBrand().slug },
    });
    if (!r.ok) throw new Error(`Couldn't save the image: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  } catch (e) {
    ok = false;
    error = (e as Error).message.slice(0, 500);
    await api("PATCH", "/api/render", { id: job.id, status: "failed", error: `${by}: ${error}` }).catch(() => null);
  }
  state.history.unshift({ id: job.id, kind: "image", label, ok, error, started_at: new Date(started).toISOString(), finished_at: now(), seconds: Math.round((Date.now() - started) / 1000) });
  state.history = state.history.slice(0, 30);
}

/* What the Settings page says is being worked on. */
function showing(id: string, label: string) {
  const r = state.running.get(id);
  if (r) r.now.label = label;
}

/* Start whatever may start, for every brand, without waiting for it to finish.

   Each agent takes one job at a time and different agents work side by side; lanes.ts holds the
   rule. This is kept apart from the housekeeping in tick(), so a slow read of LinkedIn or the
   mail never keeps a person's captions waiting. The brand travels with each job on the async
   context it was started in. */
export async function launch() {
  if (!workerEnabled() || !codexPath()) return;
  if (state.launching) { state.again = true; return; }
  state.launching = true;
  try {
    do {
      state.again = false;
      const done = await forEachBrand(async (brand) => { await startJobs(brand.slug); });
      for (const d of done) if (d.error) {
        state.history.unshift({ id: "", kind: "check", label: listBrandsCount() > 1 ? `${d.brand.name}: Couldn't check the queue` : "Couldn't check the queue", ok: false, error: d.error, started_at: now(), finished_at: now(), seconds: 0 });
        state.history = state.history.slice(0, 30);
      }
    } while (state.again);
  } finally {
    state.launching = false;
  }
}

/* The next step for every post a person asked Nexus to get ready by itself. Apart from launch(),
   because gathering research takes seconds and must not hold up work already queued. */
async function advance() {
  if (state.advancing || !workerEnabled()) return;
  state.advancing = true;
  try {
    let did = 0;
    await forEachBrand(async () => { did += await advancePosts(api); });
    if (did) await launch();
  } finally {
    state.advancing = false;
  }
}

async function startJobs(brand: string) {
  const renders = ((await api("GET", "/api/render?status=queued&provider=chatgpt")) as RenderJob[]).reverse();
  const jobs = (await api("GET", "/api/research?status=queued")) as Job[];
  const viaTeam = textEngine() === "agentteam";
  // drafts first: someone is usually watching the page for them. Their slot is left out because a picture waits for no text.
  const queued = [
    ...jobs.map((j) => ({ id: j.id, kind: j.kind, slot_id: String(j.slot_id || ""), brand })),
    ...renders.map((r) => ({ id: r.id, kind: "image", slot_id: "", brand })),
  ];
  /* Without the team the lanes stay: research, captions and pictures run side by side. */
  const laneOf = (kind: string) => (viaTeam ? agentFor(kind) : defaultAgentFor(kind));
  const running = () => [...state.running.values()].map((r) => r.job);
  const start = [
    ...pickJobs(queued.filter((q) => q.kind === "image"), running(), laneOf),
  ];
  start.push(...pickJobs(queued.filter((q) => q.kind !== "image"), [...running(), ...start], laneOf));
  for (const s of start) {
    state.running.set(s.id, { job: s, now: { id: s.id, kind: s.kind, label: "Starting", started_at: now() } });
    const render = renders.find((r) => r.id === s.id);
    const work = render ? renderOne(render) : runOne(jobs.find((j) => j.id === s.id) as Job);
    work.then(() => true, (e: Error) => {
      state.history.unshift({ id: s.id, kind: s.kind, label: "Couldn't start a job", ok: false, error: e.message, started_at: now(), finished_at: now(), seconds: 0 });
      state.history = state.history.slice(0, 30);
      return false;
    }).then((ran) => {
      state.running.delete(s.id);
      // the agent is free again: go straight on, unless the job could not even start, which the next interval retries
      if (ran) setTimeout(() => { launch().catch(() => null); }, 1000);
    });
  }
}

/* One pass, for every brand in turn.

   Each brand has its own calendar, its own queue and its own Instagram, so each needs its own
   round. The brand is carried on the async context rather than by changing the stored choice,
   so a page loading while the worker is partway through BOOMA still shows whoever the person
   actually has selected. */
export async function tick() {
  if (state.busy || !workerEnabled() || !codexPath()) return;
  state.busy = true;
  state.last_check = now();
  try {
    await forEachBrand(async (brand) => { await brandPass(brand.name); });
  } finally {
    state.busy = false;
  }
}

async function brandPass(brandName: string) {
  setSetting("worker_last_tick", now());
  const tag = (label: string) => (listBrandsCount() > 1 ? `${brandName}: ${label}` : label);
  try {
    /* and again while we are up, for a run that hangs rather than dies — a ChatGPT call that
       never comes back leaves a row running with nobody to notice. An hour, per its own rule. */
    sweepStuckRuns();

    // a copy of the database and the pictures, once a day, without being asked
    if (backupDue()) {
      const b = await runBackup().catch((e: Error) => ({ error: e.message, db_bytes: 0 }));
      state.history.unshift({ id: "", kind: "backup", label: "error" in b ? "Backup failed" : "Backed up the database and pictures", ok: !("error" in b), error: "error" in b ? (b.error as string) : "", started_at: now(), finished_at: now(), seconds: 0 });
      state.history = state.history.slice(0, 30);
    }

    // the BHAV prices for the PR & IR tracker, from Nasdaq, a few times a day
    const { pricesDue, updatePrices } = await import("@/lib/irtracker");
    if (pricesDue()) {
      const p = await updatePrices().then((r) => ({ ...r, error: "" }), (e: Error) => ({ added: 0, changed: 0, last: "", error: e.message }));
      if (p.error || p.added) {
        state.history.unshift({ id: "", kind: "prices", label: tag(p.error ? "BHAV prices failed" : `BHAV prices updated to ${p.last}`), ok: !p.error, error: p.error, started_at: now(), finished_at: now(), seconds: 0 });
        state.history = state.history.slice(0, 30);
      }
    }

    // comments on the company's LinkedIn page, read a few times a day so they are waiting when somebody looks
    const { linkedinDue, pullLinkedIn } = await import("@/lib/linkedin");
    if (linkedinDue()) {
      const l = await pullLinkedIn().catch((e: Error) => ({ found: 0, added: 0, errors: [e.message] }));
      if (l.errors.length || l.added) {
        state.history.unshift({ id: "", kind: "linkedin", label: tag(l.errors.length ? "LinkedIn comments failed" : `${l.added} new LinkedIn comment${l.added === 1 ? "" : "s"}`), ok: !l.errors.length, error: l.errors[0] || "", started_at: now(), finished_at: now(), seconds: 0 });
        state.history = state.history.slice(0, 30);
      }
    }

    // the numbers behind Reports → Channels: one channel a turn, each read twice a day
    const { channelDue, readChannel } = await import("@/lib/social");
    const due = channelDue();
    if (due) {
      const c = await readChannel(due).catch((e: Error) => ({ platform: due, read: 0, added: 0, errors: [e.message] }));
      if (c.errors.length || c.added) {
        state.history.unshift({ id: "", kind: "channels", label: tag(c.errors.length ? `${due} numbers failed` : `${c.added} new ${due} post${c.added === 1 ? "" : "s"} read`), ok: !c.errors.length, error: c.errors[0] || "", started_at: now(), finished_at: now(), seconds: 0 });
        state.history = state.history.slice(0, 30);
      }
    }

    // the online copy in Turso, a few minutes behind this computer; a failure is shown, never fatal
    const { mirrorDue, pushMirror } = await import("@/lib/mirror");
    if (mirrorDue()) {
      const r = await pushMirror().catch((e: Error) => ({ ok: false, sent: 0, deleted: 0, error: e.message }));
      if (!r.ok || r.sent || r.deleted) {
        state.history.unshift({ id: "", kind: "mirror", label: r.ok ? `Sent ${r.sent + r.deleted} change${r.sent + r.deleted === 1 ? "" : "s"} to the online copy` : "Couldn't update the online copy", ok: r.ok, error: r.error || "", started_at: now(), finished_at: now(), seconds: 0 });
        state.history = state.history.slice(0, 30);
      }
    }

    // work arriving by email: look at the folder, then read whatever is waiting into tasks
    const { mailWorkDue, checkWorkMail } = await import("@/lib/mailwork");
    if (mailWorkDue()) {
      const r = await checkWorkMail().then((x) => ({ ok: true, found: x.found, error: "" })).catch((e: Error) => ({ ok: false, found: 0, error: e.message }));
      if (!r.ok || r.found) {
        state.history.unshift({ id: "", kind: "mail", label: r.ok ? `${r.found} work email${r.found === 1 ? "" : "s"} arrived` : "Couldn't read the work mail folder", ok: r.ok, error: r.error, started_at: now(), finished_at: now(), seconds: 0 });
        state.history = state.history.slice(0, 30);
      }
    }
    // work kept on the Teams board: a newer copy of the board brings the Work page in line with it
    const { checkTeamsWork } = await import("@/lib/teamswork");
    try {
      const tw = checkTeamsWork();
      if (tw && (tw.added || tw.changed)) {
        state.history.unshift({ id: "", kind: "teams", label: `Teams board: ${tw.added} new, ${tw.changed} updated`, ok: true, error: "", started_at: now(), finished_at: now(), seconds: 0 });
        state.history = state.history.slice(0, 30);
      }
    } catch (e) { console.warn(`[teams] ${(e as Error).message}`); }
    const { unreadRequests, readRequest } = await import("@/lib/inbox");
    for (const req of unreadRequests(2)) await readRequest(req.id).catch(() => null);

    /* Work typed straight onto the board, read by ChatGPT and given to somebody. The card is
       already on the screen; this is what makes it a properly sorted task rather than the line
       as typed. A failure here leaves the tasks waiting for the next pass. */
    const { runTriage } = await import("@/lib/triage");
    const sorted = await runTriage().catch((e: Error) => { console.warn(`[triage] ${e.message}`); return 0; });
    if (sorted) {
      state.history.unshift({ id: "", kind: "triage", label: tag(`ChatGPT sorted ${sorted} new task${sorted === 1 ? "" : "s"}`), ok: true, error: "", started_at: now(), finished_at: now(), seconds: 0 });
      state.history = state.history.slice(0, 30);
    }

    // raw collateral from the watched folder (the synced OneDrive folder), in the background
    const { watchDue, scanWatchFolder } = await import("@/lib/collateral");
    if (watchDue()) scanWatchFolder().catch(() => null);

    // reels waiting in the video studio; the edit carries on in the background
    const { workVideoQueue } = await import("@/lib/videoedit");
    workVideoQueue().catch(() => null);

    // keep the Meta connection alive: swap the token for a fresh one before it runs out
    if (autoRenewDue()) {
      const r = await renewStoredToken().then((x) => ({ ok: true, until: x.until, error: "" })).catch((e: Error) => ({ ok: false, until: "", error: e.message }));
      state.history.unshift({ id: "", kind: "meta", label: r.ok ? `Renewed the Meta token, good until ${r.until}` : "Couldn't renew the Meta token", ok: r.ok, error: r.error, started_at: now(), finished_at: now(), seconds: 0 });
      state.history = state.history.slice(0, 30);
    }

    // competitors' last week on Instagram, kept fresh in the background
    if (igSyncDue()) {
      const r = await syncCompetitorInstagram(7).catch((e: Error) => ({ saved: 0, errors: [e.message] }));
      if (r.saved || r.errors.length) {
        state.history.unshift({ id: "", kind: "instagram", label: r.saved ? `Saved ${r.saved} new competitor post${r.saved === 1 ? "" : "s"} from Instagram` : "Checked competitors' Instagram", ok: !r.errors.length, error: r.errors[0] || "", started_at: now(), finished_at: now(), seconds: 0 });
        state.history = state.history.slice(0, 30);
      }
    }

    // our own numbers, so the results page fills itself
    if (insightsDue()) {
      const r = await syncOwnInstagram().catch((e: Error) => ({ stored: 0, matched: 0, errors: [e.message] }));
      if (r.stored || r.errors.length) {
        state.history.unshift({ id: "", kind: "insights", label: r.stored ? `Read ${r.stored} of our own posts${r.matched ? `, ${r.matched} matched to Nexus` : ""}` : "Checked our own Instagram numbers", ok: !r.errors.length, error: r.errors[0] || "", started_at: now(), finished_at: now(), seconds: 0 });
        state.history = state.history.slice(0, 30);
      }
    }

    // anything dropped in the briefing folder, taken as soon as it appears
    const { waiting, takeFromFolder } = await import("@/lib/intelinbox");
    if (waiting().length) {
      const r = await takeFromFolder().catch((e: Error) => ({ taken: [], errors: [e.message] }));
      if (r.taken.length || r.errors.length) {
        state.history.unshift({ id: "", kind: "intel", label: r.taken.length ? `Took the briefing for ${r.taken.map((t) => t.date).join(", ")}` : "Could not take the briefing from the folder", ok: !r.errors.length, error: r.errors[0] || "", started_at: now(), finished_at: now(), seconds: 0 });
        state.history = state.history.slice(0, 30);
      }
    }

    // pop-ups for what has become true: a routine waiting, work due tomorrow or late
    if (Date.now() - (notesSwept.get(brandName) || 0) > 5 * 60 * 1000) {
      notesSwept.set(brandName, Date.now());
      const { sweepNotifications } = await import("@/lib/notify");
      try { sweepNotifications(); } catch { /* the next pass tries again */ }
    }
    {
      const { announceReady } = await import("@/lib/autopilot");
      try { announceReady(); } catch { /* the next pass tries again */ }
    }

    // the work board follows the calendar and closes what is resolved, once an hour per brand
    if (Date.now() - (boardSynced.get(brandName) || 0) > 3600000) {
      boardSynced.set(brandName, Date.now());
      const { syncWork } = await import("@/lib/workplan");
      try { syncWork(); } catch { /* the next pass tries again */ }
    }

    // routines that are due: the morning check, the weekly review, anything the owner scheduled
    seedWorkflows();
    for (const wf of dueWorkflows()) {
      const r = await runWorkflow(wf.id)
        .then((run) => ({ ok: run.status !== "failed", status: run.status, why: stepError(run.steps) }))
        .catch((e: Error) => ({ ok: false, status: "failed", why: e.message }));
      state.history.unshift({ id: "", kind: "workflow", label: `${wf.name}: ${r.status === "waiting" ? "waiting for you" : r.status}`, ok: r.ok, error: r.ok ? "" : (r.why || String(r.status)), started_at: now(), finished_at: now(), seconds: 0 });
      state.history = state.history.slice(0, 30);
      break; // one routine per pass, so a long one never blocks the rest of the queue
    }

    // the two switches under Settings → Automatic: keep the fortnight planned, and put approved posts out at their time
    {
      const { autoPlanDue, autoPlanPass, autoPublishPass } = await import("@/lib/autorun");
      if (autoPlanDue()) {
        try {
          const r = autoPlanPass();
          if (r.topics || r.started || r.months) {
            state.history.unshift({ id: "", kind: "autoplan", label: tag(`Planned by itself: ${r.topics} topic${r.topics === 1 ? "" : "s"} chosen, ${r.started} post${r.started === 1 ? "" : "s"} started`), ok: true, error: "", started_at: now(), finished_at: now(), seconds: 0 });
            state.history = state.history.slice(0, 30);
          }
        } catch (e) { console.warn(`[autoplan] ${(e as Error).message}`); }
      }
      // the daily approval message: once a day, when something is waiting for a person
      try {
        const { digestPass } = await import("@/lib/quick");
        const d = await digestPass();
        if (d) {
          state.history.unshift({ id: "", kind: "digest", label: tag(d.sent ? `Sent the approval message: ${d.posts} post${d.posts === 1 ? "" : "s"}` : "Could not send the approval message"), ok: d.sent, error: d.sent ? "" : d.why, started_at: now(), finished_at: now(), seconds: 0 });
          state.history = state.history.slice(0, 30);
        }
      } catch (e) { console.warn(`[digest] ${(e as Error).message}`); }
      const pub = await autoPublishPass().catch((e: Error) => ({ posted: [] as string[], pending: [] as string[], failed: [e.message] }));
      for (const [list, label, good] of [[pub.posted, "Published by itself", true], [pub.pending, "Sent to publish by itself", true], [pub.failed, "Could not publish by itself", false]] as [string[], string, boolean][]) {
        if (!list.length) continue;
        state.history.unshift({ id: "", kind: "publish", label: tag(`${label}: ${list[0].slice(0, 80)}`), ok: good, error: good ? "" : list.join(" · "), started_at: now(), finished_at: now(), seconds: 0 });
        state.history = state.history.slice(0, 30);
      }
    }

    // posts handed to the Social Publisher: mark the ones that went out, name the ones that did not
    {
      const r = await collectPublished().catch(() => ({ posted: 0, failed: [] as string[] }));
      if (r.posted || r.failed.length) {
        state.history.unshift({ id: "", kind: "publish", label: r.failed.length ? "The Social Publisher could not publish a post" : `The Social Publisher published ${r.posted} post${r.posted === 1 ? "" : "s"}`, ok: !r.failed.length, error: r.failed.join(" · "), started_at: now(), finished_at: now(), seconds: 0 });
        state.history = state.history.slice(0, 30);
      }
    }

    // basic alerts (due and late work, failures, anything waiting on a person), every half hour
    {
      const { alertsDue, alertsPass } = await import("@/lib/alerts");
      if (alertsDue()) await alertsPass().catch(() => null); // a failure here never breaks the pass
    }
  } catch (e) {
    /* A failed pass is named as one. Calling it "Checking the queue" made ten crashes in a row
       read like ten routine checks, which is how a broken queue went unnoticed for a week.
       With more than one brand it says which brand, because "couldn't check the queue" three
       times over tells you nothing about which books are stuck. */
    state.history.unshift({ id: "", kind: "check", label: tag("Couldn't check the queue"), ok: false, error: (e as Error).message, started_at: now(), finished_at: now(), seconds: 0 });
    state.history = state.history.slice(0, 30);
  }
}

const boardSynced = new Map<string, number>();
const notesSwept = new Map<string, number>();

/* CIRCUIT_WORKER=jobs is for trying the queue on a copy: the jobs a person asks for, and none of
   the routines, emails or channel reading. */
const jobsOnly = () => process.env.CIRCUIT_WORKER === "jobs";
export function kickWorker() {
  if (process.env.CIRCUIT_WORKER === "0") return;
  if (jobsOnly()) { setTimeout(() => { launch().catch(() => null); advance().catch(() => null); }, 500); return; }
  setTimeout(() => { launch().catch(() => null); advance().catch(() => null); tick().catch(() => null); }, 500);
}

/* A job marked "running" belongs to a process that is no longer here.

   The worker remembers what it is doing in memory, so anything still marked
   running when Nexus starts was stranded — the machine was restarted, or a new build went
   out, while ChatGPT was mid-answer. Nothing ever picked those up again: the queue only looks
   for "queued", so a stranded job sat there for good and the post it belonged to quietly never
   got its research. Six went missing that way during one afternoon of deploys.

   Safe because only one copy of Nexus runs at a time — it binds a port, and the scheduled
   task is set to ignore a second start. If that ever changes, this needs a worker id. */
function requeueStranded() {
  try {
    const db = getDb();
    const research = db.prepare("UPDATE research_jobs SET status = 'queued', updated_at = ? WHERE status = 'running'").run(now()).changes;
    const renders = db.prepare("UPDATE render_jobs SET status = 'queued', updated_at = ? WHERE status = 'running'").run(now()).changes;
    const n = research + renders;
    if (n) console.log(`[circuit] put ${n} stranded job${n === 1 ? "" : "s"} back on the queue`);

    /* A workflow run cannot go back on a queue: its steps post, send and publish, and a step
       that may already have run is not one to run again. So a stranded run is closed, not
       retried, which sweepStuckRuns already does well — it was simply never called from here.
       Its only caller was the screen that lists runs, so a run stranded by a restart stayed
       "running" until somebody happened to open that page. One sat for twenty-eight hours.

       No age limit at startup: the worker starts before anything can be running, so every row
       claiming to run belongs to a process that is gone. The hourly rule is for later, when
       the server is up and a run might genuinely still be working. */
    const runs = sweepStuckRuns(0);
    if (runs) console.log(`[circuit] closed ${runs} workflow run${runs === 1 ? "" : "s"} the restart interrupted`);
  } catch {
    /* the database may not be open yet on a cold start; the next start catches them */
  }
}

export function startWorker() {
  /* CIRCUIT_WORKER=0 keeps a copy of Nexus from doing anything on its own — no routines, no
     emails, no ChatGPT runs. A test copy started with it on the real database would otherwise
     send the real morning briefing to the real people. */
  if (process.env.CIRCUIT_WORKER === "0") return;
  if (state.timer) return;
  requeueStranded();
  /* "Get it ready for me" is a job a person asked for too, so its next steps run here as well. */
  if (jobsOnly()) { state.timer = setInterval(() => { launch().catch(() => null); advance().catch(() => null); }, 20000); return; }
  state.timer = setInterval(() => { launch().catch(() => null); advance().catch(() => null); tick().catch(() => null); }, 20000);
  kickWorker();
}
