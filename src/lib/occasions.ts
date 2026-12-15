import { getDb, getSetting, setSetting, now } from "@/lib/db";
import { keyDatesFor, type KeyDate } from "@/lib/dates";
import { igCompetitorHistory, getMetaToken } from "@/lib/meta";
import { getCompetitors, importItems } from "@/lib/sources";

/* What competitors posted for an occasion, year after year.

   The best brief for this year's Children's Day post is the last three Children's Day posts of
   the brands this one is measured against. So each competitor post is kept with the day it
   went out and the occasion it was made for, and a post on the calendar that falls on an
   occasion is shown those — by competitor, by year — and nothing else.

   A post counts for an occasion only when it went out in the days around it AND its caption
   names it. Being posted that week is not enough: a brand posts other things on Diwali week
   too, and a reference that is merely nearby is the imprecise kind this exists to avoid. */

const KINDS = new Set(["festival", "national", "awareness"]);
const BEFORE = 7; // brands start a festival early
const AFTER = 1;

/* Other spellings a caption may use. Everything is compared with spaces and punctuation
   removed, so "Children's Day", "Childrens Day" and "#ChildrensDay" are one thing. */
const ALSO: Record<string, string[]> = {
  "Diwali": ["deepavali", "dipavali", "festivaloflights"],
  "Dussehra": ["dasara", "dussera", "dashami", "vijayadashami"],
  "Navratri begins": ["navratri", "navaratri"],
  "Eid ul-Fitr": ["eid", "ramzan", "ramadan"],
  "Holi": ["holi", "festivalofcolours", "festivalofcolors"],
  "Ganesh Chaturthi": ["ganeshchaturthi", "ganeshotsav", "ganpati", "ganapati"],
  "Janmashtami": ["janmashtami", "gokulashtami"],
  "New Year": ["newyear", "happy20"],
  "New Year's Eve": ["newyearseve", "newyear"],
  "Christmas": ["christmas", "xmas"],
  "Independence Day": ["independenceday", "15august", "august15"],
  "Republic Day": ["republicday", "26january", "january26"],
  "International Women's Day": ["womensday", "iwd20"],
  "Children's Day": ["childrensday", "childrenday", "baldiwas"],
  "Teachers' Day": ["teachersday", "teacherday"],
  "Mother's Day": ["mothersday", "motherday"],
  "Father's Day": ["fathersday", "fatherday"],
  "Karwa Chauth": ["karwachauth", "karvachauth"],
  "Akshaya Tritiya": ["akshayatritiya", "akshayatrithiya", "akhateej"],
  "Earth Day": ["earthday"],
  "World Environment Day": ["environmentday"],
  "Gandhi Jayanti": ["gandhijayanti"],
  "Friendship Day": ["friendshipday"],
  "Onam": ["onam"],
  "Dhanteras": ["dhanteras", "dhantrayodashi"],
  "Govardhan Puja": ["govardhan"],
};
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const needles = (name: string) => Array.from(new Set([squash(name.replace(/\bbegins\b/i, "")), ...(ALSO[name] || [])])).filter((n) => n.length >= 4);
export const mentions = (caption: string, name: string) => { const hay = squash(caption); return needles(name).some((n) => hay.includes(n)); };

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a.slice(0, 10)}T00:00:00Z`) - Date.parse(`${b.slice(0, 10)}T00:00:00Z`)) / 86400000);

/* The occasion a post was made for, or "" when it was not made for one. */
export function occasionFor(caption: string, postedAt: string): string {
  if (!postedAt || !caption) return "";
  const year = Number(postedAt.slice(0, 4));
  if (!year) return "";
  const hits = keyDatesFor(year).filter((k) => KINDS.has(k.kind)).filter((k) => {
    const d = dayDiff(postedAt, k.date);
    return d >= -BEFORE && d <= AFTER && mentions(caption, k.name);
  });
  // two occasions in one week (Dhanteras, Diwali): the one posted nearest to wins
  hits.sort((a, b) => Math.abs(dayDiff(postedAt, a.date)) - Math.abs(dayDiff(postedAt, b.date)));
  return hits[0]?.name || "";
}

/* The occasions a calendar day falls on or just before. */
export function occasionsNear(date: string): KeyDate[] {
  const year = Number(date.slice(0, 4));
  return keyDatesFor(year).filter((k) => KINDS.has(k.kind)).filter((k) => { const d = dayDiff(k.date, date); return d >= -1 && d <= 3; });
}

export type OccasionPost = { id: string; title: string; competitor: string; platform: string; format: string; source_url: string; notes: string; file_id: string | null; posted_at: string };
export type OccasionYear = { year: number; date: string; posts: OccasionPost[] };
export type OccasionRefs = { name: string; date: string; note: string; years: OccasionYear[]; total: number };

/* For a calendar day: each occasion near it, and what the chosen competitors posted for that
   occasion in each of the last `years` years. */
export function occasionRefs(date: string, years = 3): OccasionRefs[] {
  const db = getDb();
  const thisYear = Number(date.slice(0, 4));
  return occasionsNear(date).map((k) => {
    const out: OccasionYear[] = [];
    for (let y = thisYear - 1; y >= thisYear - years; y--) {
      const then = keyDatesFor(y).find((x) => x.name === k.name);
      const posts = db.prepare(
        `SELECT id, title, competitor, platform, format, source_url, notes, file_id, posted_at FROM inspirations
         WHERE occasion = ? AND substr(posted_at, 1, 4) = ? AND TRIM(competitor) != '' AND file_id IS NOT NULL
         ORDER BY competitor, posted_at`,
      ).all(k.name, String(y)) as OccasionPost[];
      out.push({ year: y, date: then?.date || "", posts });
    }
    return { name: k.name, date: k.date, note: k.note, years: out, total: out.reduce((a, b) => a + b.posts.length, 0) };
  });
}

/* ---- going back through the competitors' Instagram for the last three years ---- */

export type HistoryRun = {
  at: string; running: boolean; years: number; saved: number; tagged: number;
  accounts: { competitor: string; handle: string; looked: number; kept: number; oldest: string; complete: boolean; error?: string }[];
};
export const lastHistory = (): HistoryRun | null => { try { return JSON.parse(getSetting("occasion_history") || "null"); } catch { return null; } };
export const historyReady = () => Boolean(getMetaToken() && getSetting("ig_user_id"));

/* Reads back through each chosen competitor's Instagram and keeps only the posts made for an
   occasion. A brand that posts daily has a thousand posts in three years; the forty that were
   for a festival are the ones worth the disk. */
export async function syncOccasionHistory(years = 3): Promise<HistoryRun> {
  if (!historyReady()) throw new Error("Connect Instagram in Settings first");
  const since = Date.now() - years * 366 * 86400000;
  const run: HistoryRun = { at: now(), running: true, years, saved: 0, tagged: 0, accounts: [] };
  setSetting("occasion_history", JSON.stringify(run));
  const db = getDb();
  const tag = db.prepare("UPDATE inspirations SET occasion = ?, posted_at = ? WHERE origin = ?");
  for (const c of getCompetitors().filter((x) => x.instagram)) {
    const acc: HistoryRun["accounts"][number] = { competitor: c.name, handle: c.instagram, looked: 0, kept: 0, oldest: "", complete: false };
    try {
      const h = await igCompetitorHistory(c.instagram, since);
      acc.looked = h.posts.length; acc.oldest = h.oldest.slice(0, 10); acc.complete = h.complete;
      const made = h.posts.map((p) => ({ p, occasion: occasionFor(p.caption, p.timestamp) })).filter((x) => x.occasion && x.p.media_url);
      acc.kept = made.length;
      /* a post the weekly read already saved only needs its occasion written on it */
      for (const { p, occasion } of made) run.tagged += tag.run(occasion, p.timestamp, `ig:${p.permalink}`).changes;
      for (let i = 0; i < made.length; i += 100) {
        const r = await importItems(made.slice(i, i + 100).map(({ p, occasion }) => ({
          origin: `ig:${p.permalink}`,
          title: (p.caption || `${c.name} post`).replace(/\s+/g, " ").slice(0, 90),
          image: p.media_url, link: p.permalink, source: "Instagram", competitor: c.name, format: p.type,
          notes: `${occasion} ${p.timestamp.slice(0, 4)} · ${p.likes} likes · ${p.comments} comments · posted ${p.timestamp.slice(0, 10)}`,
          posted_at: p.timestamp, occasion,
        })));
        run.saved += r.created.length;
      }
    } catch (e) {
      acc.error = (e as Error).message;
    }
    run.accounts.push(acc);
    setSetting("occasion_history", JSON.stringify(run));
  }
  run.running = false;
  run.at = now();
  setSetting("occasion_history", JSON.stringify(run));
  return run;
}
