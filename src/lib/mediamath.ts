/* Media and metrics, both ways round.

   A published post and the numbers it came back with are the same row read from two ends: start
   from the picture and ask what it did, or start from a number and ask which pictures made it.
   The arithmetic for both lives here and imports nothing, so the page and the tests can share it.

   A number Instagram never gave us stays null all the way to the screen. It is not zero, it is
   left out of every average, and a post without it is left out of that ranking rather than
   placed last — last would be a claim, and there is nothing behind it. */

export type MediaPost = {
  id: string;
  /* Which channel it went out on. */
  platform?: string;
  permalink: string;
  /* Instagram's own word (IMAGE, CAROUSEL_ALBUM, REEL) and ours for it. */
  type: string;
  format: string;
  caption: string;
  posted_at: string;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  saved: number | null;
  shares: number | null;
  /* Null when no picture was kept, or the file has since gone from the library. */
  file_id: string | null;
  /* Set aside by the owner: still part of what the account did, so still shown. */
  aside: boolean;
};

export type MetricKey = "reach" | "likes" | "comments" | "saved" | "shares" | "interactions" | "engagement";

export const METRICS: { key: MetricKey; label: string; unit: string; hint: string }[] = [
  { key: "reach", label: "Reach", unit: "reached", hint: "People who saw it" },
  { key: "likes", label: "Likes", unit: "likes", hint: "" },
  { key: "comments", label: "Comments", unit: "comments", hint: "" },
  { key: "saved", label: "Saves", unit: "saves", hint: "People who kept it for later" },
  { key: "shares", label: "Shares", unit: "shares", hint: "People who sent it on" },
  { key: "interactions", label: "Interactions", unit: "interactions", hint: "Likes, comments, saves and shares together" },
  { key: "engagement", label: "Engagement rate", unit: "% of reach", hint: "Interactions as a share of the people reached" },
];

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function valueOf(p: MediaPost, k: MetricKey): number | null {
  if (k === "interactions" || k === "engagement") {
    const parts = [p.likes, p.comments, p.saved, p.shares].map(num).filter((v): v is number => v !== null);
    if (!parts.length) return null;
    const sum = parts.reduce((a, b) => a + b, 0);
    if (k === "interactions") return sum;
    const reach = num(p.reach);
    return reach ? Math.round((sum / reach) * 1000) / 10 : null;
  }
  return num(p[k]);
}

export type Averages = Record<MetricKey, { avg: number | null; posts: number }>;

/* What the average post does, per number — over the posts that have that number. */
export function averages(posts: MediaPost[]): Averages {
  const out = {} as Averages;
  for (const m of METRICS) {
    const vs = posts.map((p) => valueOf(p, m.key)).filter((v): v is number => v !== null);
    const mean = vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null;
    out[m.key] = { avg: mean === null ? null : m.key === "engagement" ? Math.round(mean * 10) / 10 : Math.round(mean), posts: vs.length };
  }
  return out;
}

/* How far above or below the average, in percent. Null when there is nothing to compare — no
   value, no average, or an average of zero, against which every percentage is meaningless. */
export function against(value: number | null, avg: number | null): number | null {
  if (value === null || avg === null || avg === 0) return null;
  return Math.round(((value - avg) / avg) * 100);
}

/* Best first. Posts without the number are not ranked; they are counted so the page can say so. */
export function rank(posts: MediaPost[], k: MetricKey): { ranked: { post: MediaPost; value: number }[]; missing: number } {
  const ranked = posts
    .map((post) => ({ post, value: valueOf(post, k) }))
    .filter((r): r is { post: MediaPost; value: number } => r.value !== null)
    .sort((a, b) => b.value - a.value || b.post.posted_at.localeCompare(a.post.posted_at));
  return { ranked, missing: posts.length - ranked.length };
}

/* Best ten and worst five without the same post appearing in both: the worst five come off the
   bottom first, and "best" is whatever is left above them, up to ten. */
export function bestAndWorst<T>(ranked: T[], best = 10, worst = 5): { best: T[]; worst: T[] } {
  if (ranked.length <= worst) return { best: ranked, worst: [] };
  return { best: ranked.slice(0, Math.min(best, ranked.length - worst)), worst: ranked.slice(-worst).reverse() };
}

export type Period = { key: string; label: string };

/* All time, a few rolling windows, and each calendar year the account posted in. */
export function periods(posts: MediaPost[]): Period[] {
  const years = [...new Set(posts.map((p) => p.posted_at.slice(0, 4)).filter((y) => /^\d{4}$/.test(y)))].sort().reverse();
  return [
    { key: "all", label: "All time" },
    { key: "90d", label: "Last 90 days" },
    { key: "6m", label: "Last 6 months" },
    { key: "12m", label: "Last 12 months" },
    ...years.map((y) => ({ key: `y${y}`, label: y })),
  ];
}

export function inPeriod(posts: MediaPost[], key: string, now = Date.now()): MediaPost[] {
  if (key === "all") return posts;
  if (key.startsWith("y")) return posts.filter((p) => p.posted_at.slice(0, 4) === key.slice(1));
  const days = key === "90d" ? 90 : key === "6m" ? 183 : key === "12m" ? 365 : 0;
  if (!days) return posts;
  const from = now - days * 86400_000;
  return posts.filter((p) => { const t = Date.parse(p.posted_at); return Number.isFinite(t) && t >= from; });
}

export const showValue = (v: number | null, k: MetricKey): string =>
  v === null ? "—" : k === "engagement" ? `${v}%` : v.toLocaleString("en-IN");
