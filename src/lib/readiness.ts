/* Getting one post ready, and filling empty days: the rules, with nothing else attached.

   A post used to need a person at every one of eight steps, and between the steps it simply sat.
   Here the machine does the steps that are work (research, angle, captions, picture) and a person
   does the one that is a decision (is this good enough to go out). The worker asks nextAuto what
   to do next for a post; the approval screen asks approveProblems what is still in the way.

   No imports, so a test can read this file and a page can use it. */

export type Caption = { caption: string; hashtags?: string; title?: string; label?: string };

/* "[check spec sheet]" is how the writer marks a fact it could not confirm. It must never go out. */
export const hasOpenCheck = (text: string): boolean => /\[\s*check/i.test(text);

/* X counts every character, hashtags included. The other limits are never reached in practice. */
const LIMIT: Record<string, number> = { X: 280, Instagram: 2200, LinkedIn: 3000 };
export const fullCaption = (c: Caption): string => [c.caption, c.hashtags].filter(Boolean).join("\n\n");
export const tooLong = (platform: string, c: Caption): boolean => fullCaption(c).length > (LIMIT[platform] ?? Infinity);

/* The first version that could go out as it is: every fact settled, and short enough. With none
   like that, the first one, which the approval screen then holds back until it is fixed. */
export function pickCaption(platform: string, options: Caption[] | Caption | undefined): Caption | null {
  const list = (Array.isArray(options) ? options : options ? [options] : []).filter((o) => o && String(o.caption || "").trim());
  if (!list.length) return null;
  const clean = (o: Caption) => !hasOpenCheck(`${o.caption} ${o.title || ""}`);
  const fits = (o: Caption) => !tooLong(platform, o);
  const short = (o: Caption) => !tooLong(platform, { caption: o.caption });
  const best = list.find((o) => clean(o) && fits(o));
  if (best) return best;
  // words that fit once the hashtags are left off beat words that do not fit at all
  const bare = list.find((o) => clean(o) && short(o));
  if (bare) return { ...bare, hashtags: "" };
  return list.find(clean) || list[0];
}

/* ---- the next thing to do for a post being made by itself ---- */

export type JobStatus = "" | "queued" | "running" | "done" | "failed" | "cancelled";
export type AutoFacts = {
  topic: string; format: string; platforms: string[];
  analysed: boolean; angles: number; has_angle: boolean; research: JobStatus;
  copy: JobStatus; drafted: string[]; saved: string[];
  drafts: number; renders_open: number; render: JobStatus;
  posts: number;
};
export type AutoAction = "research" | "angle" | "copy" | "save_copy" | "pictures";
export type AutoPlan = { state: "working" | "ready" | "stuck" | "done"; actions: AutoAction[]; why: string };

const open = (s: JobStatus) => s === "queued" || s === "running";

export function nextAuto(f: AutoFacts): AutoPlan {
  if (f.posts) return { state: "done", actions: [], why: "Approved and on the calendar" };
  if (!f.topic.trim()) return { state: "stuck", actions: [], why: "Choose a topic first" };
  if (!f.platforms.length) return { state: "stuck", actions: [], why: "Choose where it goes first" };

  if (!f.has_angle) {
    if (open(f.research)) return { state: "working", actions: [], why: "Researching the topic" };
    if (f.analysed && f.angles) return { state: "working", actions: ["angle"], why: "Choosing the angle" };
    if (f.research === "failed") return { state: "stuck", actions: [], why: "The research did not finish" };
    if (f.analysed) return { state: "stuck", actions: [], why: "The research came back without an angle" };
    return { state: "working", actions: ["research"], why: "Researching the topic" };
  }

  /* Words and picture do not wait for each other. */
  const actions: AutoAction[] = [];
  const doing: string[] = [];
  const stuck: string[] = [];
  const unsaved = f.platforms.filter((p) => !f.saved.includes(p));
  if (unsaved.length) {
    if (open(f.copy)) doing.push("writing the captions");
    else if (unsaved.some((p) => f.drafted.includes(p))) { actions.push("save_copy"); doing.push("writing the captions"); }
    else if (f.copy === "failed") stuck.push("The captions did not finish");
    else if (f.copy === "done") stuck.push(`No caption came back for ${unsaved.join(" and ")}`);
    else { actions.push("copy"); doing.push("writing the captions"); }
  }
  if (f.format !== "text") {
    if (f.renders_open) doing.push("making the picture");
    else if (!f.drafts) {
      if (f.format === "video") stuck.push("A video needs your own footage. Add it, or change this post to a picture");
      else if (f.render === "failed") stuck.push("The picture did not finish");
      else { actions.push("pictures"); doing.push("making the picture"); }
    }
  }
  if (doing.length) return { state: "working", actions, why: sentence(doing.join(" and ")) };
  if (stuck.length) return { state: "stuck", actions: [], why: stuck.join(". ") };
  return { state: "ready", actions: [], why: "Ready for you to approve" };
}
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/* Which machine a post is about, from its own words. Nothing is guessed: with no name in the
   text there is no match, and the usual default photo is used. */
export type Product = { id: string; name: string; color?: string; path?: string };
export function matchProduct(text: string, products: Product[]): Product | null {
  const t = text.toLowerCase();
  const named = products.filter((p) => {
    const first = p.name.trim().split(/\s+/)[0]?.toLowerCase() || "";
    /* As a whole word. "Etrol" sits inside "petrol", so every post about petrol bills was
       taken to be about the Etrol battery and got a picture of it. */
    return first.length > 2 && new RegExp(`(^|[^a-z0-9])${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(t);
  });
  if (!named.length) return null;
  const colour = named.find((p) => p.color && new RegExp(`\\b${p.color.toLowerCase()}\\b`).test(t));
  // a clean picture of the whole machine makes a better poster than one in use
  return colour || named.find((p) => /side|front/i.test(p.path || "")) || named[0];
}

/* The machine to show when a post names none.

   It used to be whichever photograph was added last, which here was the Etrol battery pack: a
   Christmas post about a smaller petrol bill came back with a battery wearing a ribbon. A post
   that names nothing is about what the company mainly sells, and that is the machine with the
   most photographs. Among its clean side and front shots the choice follows the post's own
   words, so the same colour does not turn up on every post and the same post always gets the
   same one. */
export function defaultProduct(products: (Product & { tags?: string })[], seed = ""): Product | null {
  const named = products.filter((p) => p.name.trim());
  if (!named.length) return products[0] || null;
  const groups = new Map<string, (Product & { tags?: string })[]>();
  for (const p of named) { const k = p.name.trim().toLowerCase(); groups.set(k, [...(groups.get(k) || []), p]); }
  const main = [...groups.values()].sort((a, b) => b.length - a.length)[0];
  const clean = main.filter((p) => /side|front/i.test(`${p.path || ""} ${p.tags || ""}`));
  const pool = clean.length ? clean : main;
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return pool[h % pool.length];
}

/* ---- what stands between a post and its approval ---- */

export type ApproveFacts = {
  format: string; has_picture: boolean; checks_left: string[];
  captions: { platform: string; caption: string; hashtags?: string; title?: string }[];
  date: string; today: string;
};
export function approveProblems(f: ApproveFacts): string[] {
  const out: string[] = [];
  if (f.format !== "text" && !f.has_picture) out.push("Choose a picture");
  if (f.format !== "text" && f.has_picture && f.checks_left.length) out.push(`Look at the picture and tick: ${f.checks_left.join("; ").toLowerCase()}`);
  if (!f.captions.length) out.push("There are no captions yet");
  for (const c of f.captions) {
    if (!c.caption.trim()) out.push(`The ${c.platform} caption is empty`);
    else if (hasOpenCheck(`${c.caption} ${c.title || ""}`)) out.push(`The ${c.platform} caption still says [check …]. Put in the right fact or take it out`);
    if (tooLong(c.platform, c)) out.push(`The ${c.platform} caption is too long (${fullCaption(c).length} of ${LIMIT[c.platform]} characters)`);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) out.push("Choose a day");
  else if (f.date < f.today) out.push("That day has passed. Choose a new one");
  return out;
}

/* ---- topics for the empty days ---- */

export type Idea = { topic?: string; format?: string; hook?: string; why?: string; conversation?: string; keywords?: string[] };
export type EmptyDay = { slot_id: string; date: string; ideas: Idea[] };

const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 3));
/* Two topics are the same story when most of the shorter one's words are in the other. */
export function sameStory(a: string, b: string): boolean {
  const x = words(a);
  const y = words(b);
  const small = Math.min(x.size, y.size);
  if (!small) return false;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / small >= 0.6;
}

/* One suggestion a day: the first idea that does not repeat something already on the calendar or
   already suggested for an earlier day. -1 where no ideas have arrived yet. */
export function suggestTopics(days: EmptyDay[], taken: string[]): Record<string, number> {
  const used = taken.filter((t) => t.trim());
  const out: Record<string, number> = {};
  for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
    const fresh = d.ideas.findIndex((i) => i.topic && !used.some((u) => sameStory(u, i.topic!)));
    const at = fresh >= 0 ? fresh : d.ideas.length ? 0 : -1;
    out[d.slot_id] = at;
    if (at >= 0) used.push(String(d.ideas[at].topic || ""));
  }
  return out;
}

/* The frame Instagram will take a picture in, when it will not take the picture as it is: between
   4:5 upright and 1.91:1 across. Null when the picture is already fine. */
export function instagramBox(width: number, height: number): { w: number; h: number } | null {
  if (!width || !height) return null;
  const r = width / height;
  if (r < 0.795) return { w: 1080, h: 1350 };
  if (r > 1.915) return { w: 1080, h: 566 };
  return null;
}

/* Nexus can draw a picture; it cannot film. So a post made by itself is a picture or words. */
export const makeable = (format: string | undefined): "image" | "text" => (format === "text" ? "text" : "image");
