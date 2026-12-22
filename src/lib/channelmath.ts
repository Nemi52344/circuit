/* The arithmetic behind Reports → Channels. Imports nothing, so the page and the tests share it.

   A number a platform did not give stays null: it is left out of sums and averages, and a chart
   point with nothing behind it is drawn as a gap, not as a zero. */

export type CPost = {
  id: string; platform: string; permalink: string; type: string; format: string; caption: string; posted_at: string;
  impressions: number | null; reach: number | null; likes: number | null; comments: number | null;
  shares: number | null; clicks: number | null; saved: number | null; file_id: string | null;
};

export type CMetric = "views" | "likes" | "comments" | "shares" | "saved" | "clicks" | "interactions" | "engagement";

export const CMETRICS: { key: CMetric; label: string; hint: string }[] = [
  { key: "views", label: "Reach", hint: "People who saw it. Where a platform gives only impressions, those are used." },
  { key: "interactions", label: "Interactions", hint: "Likes, comments, shares and saves together" },
  { key: "engagement", label: "Engagement rate", hint: "Interactions as a share of the people reached" },
  { key: "likes", label: "Likes", hint: "" },
  { key: "comments", label: "Comments", hint: "" },
  { key: "shares", label: "Shares", hint: "" },
  { key: "saved", label: "Saves", hint: "" },
  { key: "clicks", label: "Clicks", hint: "" },
];

const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function val(p: CPost, k: CMetric): number | null {
  if (k === "views") return n(p.reach) ?? n(p.impressions);
  if (k === "interactions" || k === "engagement") {
    const parts = [p.likes, p.comments, p.shares, p.saved].map(n).filter((v): v is number => v !== null);
    if (!parts.length) return null;
    const sum = parts.reduce((a, b) => a + b, 0);
    if (k === "interactions") return sum;
    const seen = val(p, "views");
    return seen ? Math.round((sum / seen) * 1000) / 10 : null;
  }
  return n(p[k]);
}

/* A total for a set of posts. Engagement is interactions over reach across the set, counting
   only posts that have both, so one viral post does not get averaged with ten quiet ones. */
export function total(posts: CPost[], k: CMetric): number | null {
  if (k === "engagement") {
    let seen = 0, acts = 0;
    for (const p of posts) {
      const s = val(p, "views"), a = val(p, "interactions");
      if (s && a !== null) { seen += s; acts += a; }
    }
    return seen ? Math.round((acts / seen) * 1000) / 10 : null;
  }
  const vs = posts.map((p) => val(p, k)).filter((v): v is number => v !== null);
  return vs.length ? vs.reduce((a, b) => a + b, 0) : null;
}

export function mean(posts: CPost[], k: CMetric): number | null {
  if (k === "engagement") return total(posts, k);
  const vs = posts.map((p) => val(p, k)).filter((v): v is number => v !== null);
  return vs.length ? Math.round(vs.reduce((a, b) => a + b, 0) / vs.length) : null;
}

export const show = (v: number | null | undefined, k?: CMetric): string =>
  v === null || v === undefined ? "—" : k === "engagement" ? `${v}%` : v >= 100000 ? `${Math.round(v / 1000)}k` : v.toLocaleString("en-IN");

export const change = (now: number | null, before: number | null): number | null =>
  now === null || before === null || before === 0 ? null : Math.round(((now - before) / Math.abs(before)) * 1000) / 10;

/* ---------------- periods ---------------- */
export const PERIODS: { key: string; label: string; days: number }[] = [
  { key: "30d", label: "Last 30 days", days: 30 },
  { key: "90d", label: "Last 90 days", days: 90 },
  { key: "6m", label: "Last 6 months", days: 183 },
  { key: "12m", label: "Last 12 months", days: 365 },
  { key: "all", label: "All time", days: 0 },
];

/* The posts inside a period, and the same length of time just before it to compare with. */
export function slice(posts: CPost[], key: string, now = Date.now()): { cur: CPost[]; prev: CPost[] | null } {
  const days = PERIODS.find((p) => p.key === key)?.days || 0;
  if (!days) return { cur: posts, prev: null };
  const from = now - days * 86400_000, before = from - days * 86400_000;
  const t = (p: CPost) => Date.parse(p.posted_at);
  return { cur: posts.filter((p) => t(p) >= from), prev: posts.filter((p) => t(p) >= before && t(p) < from) };
}

/* The shortest period that has enough in it to be worth charting. An account that has been
   quiet for months should not open on an empty "last 30 days". */
export function bestPeriod(posts: CPost[], now = Date.now()): string {
  for (const k of ["90d", "6m", "12m"]) if (slice(posts, k, now).cur.length >= 8) return k;
  return "all";
}

/* The last so many months, and the same stretch just before it. */
export function stretch(posts: CPost[], months: number, now = Date.now()): { from: number; before: number; cur: CPost[]; prev: CPost[] } {
  const back = (n: number) => { const d = new Date(now); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() - n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return d.getTime(); };
  const from = back(months), before = back(months * 2);
  const t = (p: CPost) => Date.parse(p.posted_at);
  return { from, before, cur: posts.filter((p) => t(p) >= from && t(p) <= now), prev: posts.filter((p) => t(p) >= before && t(p) < from) };
}

/* Whether a channel was read far enough back for the stretch before to be whole. Comparing with
   a stretch that is only partly held shows growth that never happened. */
export const comparable = (c: { since: string; complete: boolean }, before: number): boolean =>
  c.complete || (Boolean(c.since) && Date.parse(c.since) <= before);

/* Days since the latest post, or null when there is none. */
export function quietDays(posts: CPost[], now = Date.now()): number | null {
  const last = Math.max(...posts.map((p) => Date.parse(p.posted_at)).filter(Number.isFinite));
  return Number.isFinite(last) ? Math.max(0, Math.floor((now - last) / 86400_000)) : null;
}

/* LinkedIn's post numbers cover the last twelve months only. A post made more than a year before
   Traction first read the page had lost part of its count by then, so its reach is not whole. */
const wholeSince = (posted_at: string, firstRead: string, days: number): boolean => {
  const first = firstRead ? Date.parse(firstRead) : Date.now();
  return Date.parse(posted_at) >= first - days * 86400_000;
};
export const linkedinWhole = (posted_at: string, firstRead: string) => wholeSince(posted_at, firstRead, 365);

/* Instagram does the same at about two years: posts older than that came back with fewer people
   reached than likes, which cannot be, and the gap closes only for posts inside the two years. */
export const instagramWhole = (posted_at: string, firstRead: string) => wholeSince(posted_at, firstRead, 731);

/* ---------------- over time ---------------- */
export type Bucket = { key: string; label: string; posts: CPost[] };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/* Weeks for a short stretch, months for a long one — with the empty ones kept, so a gap in
   posting shows as a gap. */
export function buckets(posts: CPost[], from?: number, to = Date.now()): { by: "week" | "month"; rows: Bucket[] } {
  const times = posts.map((p) => Date.parse(p.posted_at)).filter(Number.isFinite);
  const start = from ?? (times.length ? Math.min(...times) : to);
  const end = from ? to : (times.length ? Math.max(...times) : to);
  const by: "week" | "month" = end - start > 130 * 86400_000 ? "month" : "week";
  const rows: Bucket[] = [];
  if (by === "month") {
    const d = new Date(start); d.setDate(1); d.setHours(0, 0, 0, 0);
    while (d.getTime() <= end && rows.length < 60) {
      rows.push({ key: `${d.getFullYear()}-${d.getMonth()}`, label: `${MON[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, posts: [] });
      d.setMonth(d.getMonth() + 1);
    }
    for (const p of posts) { const t = new Date(p.posted_at); rows.find((r) => r.key === `${t.getFullYear()}-${t.getMonth()}`)?.posts.push(p); }
  } else {
    const d = new Date(start); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    while (d.getTime() <= end && rows.length < 60) {
      rows.push({ key: String(d.getTime()), label: `${d.getDate()} ${MON[d.getMonth()]}`, posts: [] });
      d.setDate(d.getDate() + 7);
    }
    for (const p of posts) {
      const t = Date.parse(p.posted_at);
      for (let i = rows.length - 1; i >= 0; i--) if (t >= Number(rows[i].key)) { rows[i].posts.push(p); break; }
    }
  }
  return { by, rows };
}

/* ---------------- what works ---------------- */
export type Group = { label: string; posts: number; value: number | null };

export function byFormat(posts: CPost[], k: CMetric): Group[] {
  const names = [...new Set(posts.map((p) => p.format))];
  return names.map((label) => { const set = posts.filter((p) => p.format === label); return { label, posts: set.length, value: mean(set, k) }; })
    .sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
}

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export function byWeekday(posts: CPost[], k: CMetric): Group[] {
  return DAYS.map((label, i) => { const set = posts.filter((p) => (new Date(p.posted_at).getDay() + 6) % 7 === i); return { label, posts: set.length, value: mean(set, k) }; });
}

export const SLOTS = [
  { label: "Morning", hint: "6 to 11", from: 6, to: 11 },
  { label: "Midday", hint: "11 to 3", from: 11, to: 15 },
  { label: "Afternoon", hint: "3 to 6", from: 15, to: 18 },
  { label: "Evening", hint: "6 to 10", from: 18, to: 22 },
  { label: "Night", hint: "10 to 6", from: 22, to: 30 },
];
export function byTime(posts: CPost[], k: CMetric): Group[] {
  return SLOTS.map((s) => {
    const set = posts.filter((p) => { let h = new Date(p.posted_at).getHours(); if (h < 6) h += 24; return h >= s.from && h < s.to; });
    return { label: s.label, posts: set.length, value: mean(set, k) };
  });
}

/* What the interactions are made of. */
export function mix(posts: CPost[]): { key: CMetric; label: string; value: number }[] {
  return (["likes", "comments", "shares", "saved"] as CMetric[])
    .map((key) => ({ key, label: CMETRICS.find((m) => m.key === key)!.label, value: total(posts, key) || 0 }))
    .filter((m) => m.value > 0);
}

export function ranked(posts: CPost[], k: CMetric): { post: CPost; value: number }[] {
  return posts.map((post) => ({ post, value: val(post, k) })).filter((r): r is { post: CPost; value: number } => r.value !== null)
    .sort((a, b) => b.value - a.value);
}

/* ---------------- in words ---------------- */
/* A handful of plain sentences, each one resting on numbers shown elsewhere on the page. A
   comparison is only made when both sides have at least three posts behind them. */
export function findings(cur: CPost[], prev: CPost[] | null, period: string): string[] {
  const out: string[] = [];
  if (!cur.length) return out;
  const views = total(cur, "views");
  if (prev && prev.length) {
    const c = change(cur.length, prev.length);
    if (c !== null && Math.abs(c) >= 15) out.push(`${cur.length} posts went out, ${c > 0 ? "up" : "down"} from ${prev.length} in the stretch before.`);
    const r = change(mean(cur, "views"), mean(prev, "views"));
    if (r !== null && Math.abs(r) >= 10 && cur.length >= 3 && prev.length >= 3) out.push(`The average post reached ${show(mean(cur, "views"))} people, ${Math.abs(r)}% ${r > 0 ? "more" : "fewer"} than before.`);
  } else if (prev && !prev.length && period !== "all") {
    out.push(`Nothing was posted in the stretch before this one, so there is nothing to compare with.`);
  }
  const f = byFormat(cur, "views").filter((g) => g.posts >= 3 && g.value);
  if (f.length >= 2) {
    const times = Math.round((f[0].value! / f[f.length - 1].value!) * 10) / 10;
    if (times >= 1.3) out.push(`A ${f[0].label.toLowerCase()} reaches ${times}× what a ${f[f.length - 1].label.toLowerCase()} does (${show(f[0].value)} against ${show(f[f.length - 1].value)}).`);
  }
  const d = byWeekday(cur, "interactions").filter((g) => g.posts >= 3 && g.value !== null).sort((a, b) => b.value! - a.value!);
  if (d.length >= 2 && d[0].value! >= d[d.length - 1].value! * 1.3) out.push(`${d[0].label} posts earn the most interactions (${show(d[0].value)} each); ${d[d.length - 1].label} the fewest (${show(d[d.length - 1].value)}).`);
  const t = byTime(cur, "interactions").filter((g) => g.posts >= 3 && g.value !== null).sort((a, b) => b.value! - a.value!);
  if (t.length >= 2 && t[0].value! >= t[t.length - 1].value! * 1.3) out.push(`${t[0].label} posts do better than ${t[t.length - 1].label.toLowerCase()} ones (${show(t[0].value)} interactions against ${show(t[t.length - 1].value)}).`);
  const top = ranked(cur, "views")[0], avg = mean(cur, "views");
  if (top && avg && cur.length >= 4 && top.value >= avg * 2) out.push(`One post carried a lot of it: ${show(top.value)} reached, ${Math.round((top.value / avg) * 10) / 10}× the average.`);
  const e = total(cur, "engagement");
  if (e !== null && views) out.push(`${e}% of the people reached did something: liked, commented, shared or saved.`);
  const last = Math.max(...cur.map((p) => Date.parse(p.posted_at)));
  const quiet = Math.floor((Date.now() - last) / 86400_000);
  if (quiet >= 21) out.push(`The last post went out ${quiet} days ago. Reach falls when an account goes quiet.`);
  return out;
}

export function toCsv(posts: CPost[]): string {
  const q = (s: unknown) => `"${String(s ?? "").replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;
  const head = ["Channel", "Posted", "Format", "Caption", "Reach", "Impressions", "Likes", "Comments", "Shares", "Saves", "Clicks", "Interactions", "Engagement %", "Link"];
  const rows = posts.map((p) => [p.platform, p.posted_at.slice(0, 10), p.format, p.caption.slice(0, 300), p.reach, p.impressions, p.likes, p.comments, p.shares, p.saved, p.clicks, val(p, "interactions"), val(p, "engagement"), p.permalink].map(q).join(","));
  return [head.map(q).join(","), ...rows].join("\r\n");
}
