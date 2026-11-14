import type { NextStep } from "@/lib/nextstep";
export type { NextStep } from "@/lib/nextstep";
export type Slot = {
  id: string; date: string; time: string; platforms: string[]; pillar_id: string | null; pillar_name: string | null;
  topic: string; format: string; stage: number; status: string; source: string; reason: string;
  research: Record<string, string>; iterations: number; product_id: string | null; model: string;
  final_creation_id: string | null; final_file_id?: string | null; draft_count?: number; created_at: string; updated_at: string;
  next?: NextStep;
};
export type Pillar = { id: string; name: string; description: string; weight: number; platforms: string[]; examples: string[]; slot_count?: number };
export type ContentPlan = { per_week: number; days: number[]; time: string; platform_per_week: Record<string, number>; blog_per_month: number; basis: { label: string; url: string }[]; notes: string; day_pillars: Record<string, string[]> };
export type Suggestion = { date: string; time: string; platforms: string[]; pillar_id: string | null; pillar_name: string | null; reason: string };

/* Words that say nothing to a picture search. Besides the ordinary ones, the format words are
   in here on purpose: searching a stock library for "poster" or "carousel" returns pictures of
   posters, not pictures of the thing the post is about. */
const QUERY_STOP = new Set([
  "the", "and", "for", "you", "your", "with", "from", "that", "this", "what", "how", "why", "are",
  "into", "about", "before", "after", "actually", "really", "more", "most", "when", "which",
  "post", "poster", "posts", "carousel", "reel", "video", "image", "picture", "photo", "story",
  "day", "days", "week", "month", "year", "new", "our", "its", "their", "has", "have",
  /* Comparison and connective words. A topic is often phrased as a comparison - "petrol versus
     electric", "planned versus available" - and those joining words match nothing useful in a
     stock library while using up the handful of words the query gets. */
  "versus", "vs", "than", "but", "not", "yet", "too", "any", "all", "own", "per", "both",
  /* Verbs. A topic is usually phrased as an instruction - "check the service", "turn a charge
     log into", "see the storage layout" - and a stock library has no pictures of checking or
     turning. The nouns either side are what can actually be photographed. */
  "check", "turn", "see", "meet", "make", "take", "get", "know", "show", "read", "ask", "bring",
  "keep", "give", "put", "use", "find", "look", "going", "need", "want", "says", "said", "was",
  "were", "being", "become", "really", "actually", "covers", "cover",
]);

const queryWords = (s: string | null | undefined) =>
  String(s || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !QUERY_STOP.has(w));

/* The phrase the picture search opens with on the references step.

   It used to be the first three keywords ChatGPT happened to return, in the order it returned
   them. For a Children's Day post whose keywords began "diyas, warm light, challenger" that
   searched for Diwali lamps - a reasonable list of words, a nonsense image search, and nothing
   on screen resembling the post being made.

   The topic is what the post is about, so the topic leads. Keywords only add what the topic
   does not already say, and a keyword that is a near-repeat of a word already there ("children"
   after "childrens") is dropped, because a stock library gains nothing from being told twice. */
export function pictureQuery(slot: { topic?: string; research?: Record<string, unknown> | null; pillar_name?: string | null }): string {
  const research = (slot.research || {}) as Record<string, unknown>;
  const keywords = Array.isArray(research.keywords) ? (research.keywords as string[]) : [];
  const angle = typeof research.angle === "string"
    ? research.angle
    : String((research.angle as { angle?: string } | undefined)?.angle || "");

  const chosen = queryWords(slot.topic).slice(0, 4);

  /* Keywords are only trusted where the angle or the topic backs them up.

     They are written once, when the research runs, and the topic can be changed afterwards -
     at which point they describe the post that was going to be made, not the one being made.
     The 14 November post is exactly that: its keywords open "diyas, warm light, rangoli", which
     were right for a Diwali post and are wrong for the Children's Day one it became. Nothing in
     the words themselves says which, so a keyword is used only when the angle or topic says the
     same thing, and an uncorroborated keyword is left out rather than guessed at. */
  const context = `${slot.topic || ""} ${angle} ${slot.pillar_name || ""}`.toLowerCase();
  const near = (w: string, list: string[]) => list.some((c) => c.slice(0, 5) === w.slice(0, 5));

  const extra: string[] = [];
  for (const k of keywords.flatMap(queryWords)) {
    if (extra.length >= 2) break;
    if (!context.includes(k.slice(0, 5))) continue;       // the angle does not mention it
    if (near(k, chosen) || near(k, extra)) continue;       // already said
    extra.push(k);
  }

  const out = [...chosen, ...extra];

  /* One word is a poor search. Where the topic is short and nothing was corroborated, the
     pillar is what the post is for, and it is never stale. */
  if (out.length && out.length < 2) {
    for (const w of queryWords(slot.pillar_name)) {
      if (!near(w, out)) { out.push(w); break; }
    }
  }
  if (out.length) return out.join(" ");

  /* no topic yet: the pillar is the only thing that says what this post is for */
  return queryWords(slot.pillar_name).slice(0, 3).join(" ");
}

/* The stretch of last year to look at when choosing references for a post on `date`.

   A fortnight either side of the anniversary rather than the day itself: a fixed date like
   14 November falls on a different weekday each year, and a festival like Diwali or Pongal
   moves by weeks, so the exact day would miss the post worth seeing.

   29 February is the one date with no anniversary. Stepping the year back lands on 1 March,
   which is the right neighbourhood and the window covers it either way - worth knowing rather
   than worth special-casing. */
export function lastYearWindow(date: string, days = 14): { anniversary: string; from: string; to: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}/.test(String(date || ""))) return null;
  const d = new Date(`${String(date).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCFullYear(d.getUTCFullYear() - 1);
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  return { anniversary: iso(d.getTime()), from: iso(d.getTime() - days * 86400000), to: iso(d.getTime() + days * 86400000) };
}

export const STAGE_LABELS = ["Topic", "Research", "References", "Drafts", "Refine", "Approve", "Captions", "Schedule"];
export const SLOT_PLATFORMS = ["Instagram", "Facebook", "LinkedIn", "X", "Blog"];
export const PLATFORM_SHORT: Record<string, string> = { Instagram: "IG", Facebook: "FB", LinkedIn: "in", X: "X", Blog: "Blog" };
export const FORMAT_LABEL: Record<string, string> = { image: "Static post", carousel: "Carousel", video: "Reel", text: "Text only" };
export const STATUS_LABEL: Record<string, string> = { planned: "Planned", in_progress: "In progress", approved: "Approved", scheduled: "Scheduled", posted: "Posted" };

export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
export const niceDate = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
};

/* "Today", "Tomorrow", "2 days late", or a short date */
export const relDay = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const diff = Math.round((new Date(y, m - 1, d).getTime() - t.getTime()) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  if (diff < 0) return `${-diff} days ago`;
  if (diff < 7) return new Date(y, m - 1, d).toLocaleDateString("en-IN", { weekday: "long" });
  /* Further out than a week, "in 12 days" says more than repeating the date that is already
     next to it on every row that shows both. */
  return `in ${diff} days`;
};
