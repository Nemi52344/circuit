import { getDb, getSetting } from "@/lib/db";
import { listTasks, adminSummary } from "@/lib/books";
import { approveReady } from "@/lib/autopilot";
import { waitingForSignoff } from "@/lib/signoff";
import { slotVerdict, type Column } from "@/lib/contentstatus";
import { allPosts, channels } from "@/lib/social";
import { byFormat, quietDays, stretch } from "@/lib/channelmath";
import { renewalCredentials } from "@/lib/meta";
import type { StepFacts } from "@/lib/reportsteps";

/* The facts behind the dashboard's next steps and its content list, each counted from the place
   that owns it. The wording is reportsteps.ts. */

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const plats = (raw: string) => { try { return (JSON.parse(raw || "[]") as string[]).slice(0, 4); } catch { return []; } };

export type Upcoming = { id: string; date: string; topic: string; platforms: string[]; column: Column; line: string; late: boolean };
export type Pipeline = { counts: Record<Column, number>; list: Upcoming[]; empty: number; waiting: number };

/* Everything with a topic, from a fortnight back (what slipped) to two months ahead. */
export function pipeline(): Pipeline {
  const db = getDb();
  const today = iso(Date.now());
  const ready = new Set(approveReady());
  const rows = db.prepare(`SELECT s.id, s.date, s.topic, s.platforms, s.stage, s.status,
      (SELECT COUNT(*) FROM posts p WHERE p.slot_id = s.id) posts,
      (SELECT COUNT(*) FROM posts p WHERE p.slot_id = s.id AND p.status = 'posted') live
    FROM slots s WHERE s.date >= ? AND s.date <= ? AND TRIM(s.topic) <> '' ORDER BY s.date, s.time`)
    .all(iso(Date.now() - 14 * 86400_000), iso(Date.now() + 62 * 86400_000)) as { id: string; date: string; topic: string; platforms: string; stage: number; status: string; posts: number; live: number }[];
  const waiting = waitingForSignoff();
  const slotOf = db.prepare("SELECT slot_id FROM posts WHERE id = ?");
  const waitingSlots = new Set(waiting.map((p) => (slotOf.get(p.id) as { slot_id: string | null } | undefined)?.slot_id).filter(Boolean));
  const counts: Record<Column, number> = { idea: 0, making: 0, signoff: 0, scheduled: 0, posted: 0 };
  const all = rows.map((r): Upcoming => {
    const v = r.posts
      ? r.live === r.posts ? { column: "posted" as Column, line: "Live" }
        : waitingSlots.has(r.id) ? { column: "signoff" as Column, line: "Waiting for sign-off" }
        : { column: "scheduled" as Column, line: "Approved, waiting to be published" }
      : slotVerdict({ stage: r.stage, status: r.status, ready: ready.has(r.id) });
    counts[v.column] += 1;
    return { id: r.id, date: r.date, topic: r.topic, platforms: plats(r.platforms), column: v.column, line: v.line, late: r.date < today && v.column !== "posted" };
  });
  const planned = new Set(rows.map((r) => r.date));
  let empty = 0;
  for (let i = 0; i < 14; i += 1) if (!planned.has(iso(Date.now() + i * 86400_000))) empty += 1;
  return { counts, list: all.filter((x) => x.column !== "posted").slice(0, 8), empty, waiting: waiting.length + ready.size };
}

export function stepFacts(p: Pipeline, who: { approve: boolean; manage: boolean }): StepFacts {
  const db = getDb();
  const today = iso(Date.now());
  const tasks = listTasks().filter((t) => t.status !== "done");
  const late = tasks.filter((t) => t.end_date && t.end_date < today).sort((a, b) => a.end_date.localeCompare(b.end_date));
  const open = db.prepare("SELECT platform, kind, status, posted_at, source FROM comments WHERE status IN ('new','drafted')").all() as { platform: string; kind: string; status: string; posted_at: string; source: string }[];
  const complaints = open.filter((c) => c.kind === "complaint");
  const ready = approveReady();
  const first = ready.length ? (db.prepare(`SELECT topic, date FROM slots WHERE id IN (${ready.map(() => "?").join(",")}) ORDER BY date LIMIT 1`).get(...ready) as { topic: string; date: string }) : null;
  const posts = allPosts();
  const quiet = channels().filter((c) => c.platform !== "X").flatMap((c) => {
    const d = quietDays(posts.filter((x) => x.platform === c.platform));
    return d === null ? [] : [{ platform: c.platform as string, days: d }];
  });
  /* Formats are compared on Instagram, the one channel that gives reach for every post, over
     the last two years, and only where each side has three posts or more. */
  const ig = stretch(posts.filter((x) => x.platform === "Instagram"), 24).cur;
  const f = byFormat(ig, "views").filter((g) => g.posts >= 3 && g.value);
  const until = getSetting("meta_token_until") || "";
  return {
    today,
    complaints: {
      n: complaints.length, drafted: complaints.filter((c) => c.status === "drafted").length,
      oldest: complaints.map((c) => c.posted_at).filter(Boolean).sort()[0] || "", linkedin: complaints.every((c) => c.platform === "LinkedIn" && c.source === "linkedin"),
    },
    comments: open.length - complaints.length,
    approve: who.approve && first ? { n: ready.length, topic: first.topic, date: first.date } : null,
    late: late.length ? { n: late.length, title: late[0].title, date: late[0].end_date } : null,
    unowned: tasks.filter((t) => !t.assignee_id).length,
    quiet, empty: p.empty,
    meta_days: who.manage && until && !renewalCredentials() ? Math.round((Date.parse(until) - Date.parse(today)) / 86400_000) : null,
    facebook_reach_missing: who.manage && getSetting("facebook_reach") === "no",
    best: f.length >= 2 ? { platform: "Instagram", format: f[0].label, value: f[0].value!, worst: f[f.length - 1].label, worst_value: f[f.length - 1].value!, posts: f[0].posts + f[f.length - 1].posts } : null,
    overdue_bills: who.manage ? adminSummary().overdue : 0,
  };
}
