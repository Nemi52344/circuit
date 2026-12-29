import { getDb, getSetting, setSetting, now } from "@/lib/db";
import { notify } from "@/lib/notify";
import { queueTopicIdeas } from "@/lib/research";
import { startAuto, autoOf, planOf } from "@/lib/autopilot";
import { suggestTopics, makeable, type Idea } from "@/lib/readiness";
import { fillMonth } from "@/lib/slots";
import { publishPost } from "@/lib/publish";
import { publishAllowed } from "@/lib/signoff";
import { publishWaiting } from "@/lib/agentpublish";
import { digestSettings } from "@/lib/quick";
import { duePosts, toStart, dayKey, addDays, type PlanSlot } from "@/lib/autorunmath";

/* What Nexus does with nobody pressing anything. Two switches, both off until somebody with the
   right to manage turns them on in Settings.

   Planning: the coming fortnight is kept full. Empty days get topic ideas, the suggested idea is
   taken, and the post is switched on so the worker researches it, writes it and draws it. It
   stops at "ready to approve". Nothing here approves anything.

   Publishing: a post a person approved goes out at the time it was approved for. Once. If the
   attempt fails or cannot be confirmed it is never tried again by itself; the reason is put on
   the post and the approvers are told. */

export type AutoSettings = { plan: boolean; publish: boolean };
export const autoSettings = (): AutoSettings => ({ plan: getSetting("auto_plan") === "1", publish: getSetting("auto_publish") === "1" });
export function saveAutoSettings(p: Partial<AutoSettings>): AutoSettings {
  if (p.plan !== undefined) setSetting("auto_plan", p.plan ? "1" : "0");
  if (p.publish !== undefined) setSetting("auto_publish", p.publish ? "1" : "0");
  return autoSettings();
}

const parse = (raw: string): Record<string, unknown> => { try { return JSON.parse(raw || "{}") || {}; } catch { return {}; } };
const BY = "Nexus";

export type PlanPass = { months: number; asked: number; topics: number; started: number };
export const lastPlanPass = (): (PlanPass & { at: string }) | null => { try { return JSON.parse(getSetting("auto_plan_last") || "null"); } catch { return null; } };

/* Twice an hour is plenty: ideas take minutes to come back and a post takes longer to make. */
export function autoPlanDue(): boolean {
  if (!autoSettings().plan) return false;
  const at = Date.parse(lastPlanPass()?.at || "");
  return !(at > 0) || Date.now() - at > 30 * 60 * 1000;
}

export function autoPlanPass(): PlanPass {
  const db = getDb();
  const today = dayKey(new Date());
  const until = addDays(today, 14);
  const out: PlanPass = { months: 0, asked: 0, topics: 0, started: 0 };

  /* A month nobody has opened has no days on it at all, so the fortnight can run off the end of
     the calendar. Only a month with nothing in it is filled: one with posts is somebody's plan. */
  for (const month of new Set([today.slice(0, 7), until.slice(0, 7)])) {
    const n = (db.prepare("SELECT COUNT(*) n FROM slots WHERE date LIKE ?").get(`${month}-%`) as { n: number }).n;
    if (!n && fillMonth(month)) out.months += 1;
  }

  out.asked = queueTopicIdeas(14).queued;

  /* Days whose ideas have arrived: take the suggested one, exactly as "take the first idea on
     all of them" does on the All posts page. */
  const empty = db.prepare(`SELECT id, date, research FROM slots WHERE date BETWEEN ? AND ? AND TRIM(topic) = '' AND status != 'posted' ORDER BY date, time`).all(today, until) as { id: string; date: string; research: string }[];
  const days = empty.map((r) => ({ slot_id: r.id, date: r.date, ideas: ((parse(r.research).topic_ideas || []) as Idea[]).filter((i) => i?.topic) }));
  const taken = (db.prepare("SELECT topic FROM slots WHERE TRIM(topic) != ''").all() as { topic: string }[]).map((t) => t.topic);
  const pick = suggestTopics(days, taken);
  for (const d of days) {
    const idea = d.ideas[pick[d.slot_id]];
    if (!idea?.topic) continue;
    const row = db.prepare("SELECT topic, research FROM slots WHERE id = ?").get(d.slot_id) as { topic: string; research: string } | undefined;
    if (!row || row.topic.trim()) continue; // somebody chose one meanwhile
    db.prepare("UPDATE slots SET topic = ?, format = ?, status = 'in_progress', research = ?, updated_at = ? WHERE id = ?")
      .run(String(idea.topic).trim().slice(0, 120), makeable(idea.format), JSON.stringify({ ...parse(row.research), chosen_idea: idea, keywords: idea.keywords || [], chosen_by: BY }), now(), d.slot_id);
    out.topics += 1;
  }

  const rows = db.prepare(`SELECT s.id, s.date, s.topic, s.status, s.research, (SELECT COUNT(*) FROM posts p WHERE p.slot_id = s.id) AS posts
    FROM slots s WHERE s.date BETWEEN ? AND ? OR s.research LIKE '%"auto":{"on":true%'`).all(today, until) as { id: string; date: string; topic: string; status: string; research: string; posts: number }[];
  const slots: PlanSlot[] = rows.map((r) => {
    const research = parse(r.research);
    const auto = autoOf(research);
    const on = Boolean(auto.on);
    return {
      id: r.id, date: r.date, topic: r.topic, status: r.status, posts: r.posts,
      auto: research.auto === undefined ? "never" : on ? "on" : "off",
      working: on && !auto.error && planOf(r.id)?.state === "working",
    };
  });
  for (const id of toStart(slots, today)) { startAuto(id, BY); out.started += 1; }

  setSetting("auto_plan_last", JSON.stringify({ ...out, at: now() }));
  return out;
}

/* ---------------- publishing ---------------- */
const triedKey = (id: string) => `auto_publish_tried_${id}`;
export type PublishPass = { posted: string[]; pending: string[]; failed: string[] };

export async function autoPublishPass(): Promise<PublishPass> {
  const out: PublishPass = { posted: [], pending: [], failed: [] };
  if (!autoSettings().publish) return out;
  const db = getDb();
  const rows = db.prepare(`SELECT p.id, p.platform, p.status, p.scheduled_at, substr(p.caption, 1, 60) AS head,
      EXISTS (SELECT 1 FROM signoffs g WHERE g.post_id = p.id AND g.decision = 'approved') AS signed
    FROM posts p WHERE p.status != 'posted' AND p.scheduled_at != ''`).all() as { id: string; platform: string; status: string; scheduled_at: string; head: string; signed: number }[];
  if (!rows.length) return out;
  /* Approved by a person, and still approved: the sign-off gate is asked as well, so a caption
     edited after approval does not slip out on the strength of the old signature. */
  const posts = rows.map((r) => ({ id: r.id, status: r.status, scheduled_at: r.scheduled_at, approved: Boolean(r.signed) && publishAllowed(r.id).ok && !publishWaiting(r.id) }));
  const tried = rows.filter((r) => getSetting(triedKey(r.id))).map((r) => r.id);
  /* One a pass. The worker comes round every twenty seconds, and a slow upload should not hold
     three posts in one breath. */
  const id = duePosts(posts, Date.now(), tried)[0];
  if (!id) return out;
  const row = rows.find((r) => r.id === id)!;
  setSetting(triedKey(id), now()); // before the attempt, so a crash halfway can never mean a second copy
  const label = `${row.platform}: ${row.head}`;
  try {
    const r = await publishPost(id);
    if (r.ok && r.pending) out.pending.push(label);
    else if (r.ok) out.posted.push(label);
    else {
      setSetting(`publish_error_${id}`, r.error);
      out.failed.push(`${label} (${r.error})`);
      notify({ can: "approve" }, { kind: "publish", title: `Did not publish to ${row.platform}`, body: `${r.error}. It will not be tried again by itself.`, link: "/approve", dedupe: `autopublish:${id}` });
    }
  } catch (e) {
    const why = (e as Error).message;
    setSetting(`publish_error_${id}`, why);
    out.failed.push(`${label} (${why})`);
    notify({ can: "approve" }, { kind: "publish", title: `Did not publish to ${row.platform}`, body: `${why}. Look at the page before publishing by hand.`, link: "/approve", dedupe: `autopublish:${id}` });
  }
  return out;
}

/* What the Settings panel shows. */
export function autoStatus() {
  const db = getDb();
  const today = dayKey(new Date());
  const n = (sql: string, ...a: unknown[]) => (db.prepare(sql).get(...a) as { n: number }).n;
  const comments = db.prepare("SELECT active, at_time, last_run_at FROM workflows WHERE name = 'Comment replies' AND builtin = 1").get() as { active: number; at_time: string; last_run_at: string | null } | undefined;
  return {
    ...autoSettings(),
    last_plan: lastPlanPass(),
    being_made: n(`SELECT COUNT(*) n FROM slots WHERE research LIKE '%"auto":{"on":true%' AND status NOT IN ('scheduled','posted')`),
    coming: n("SELECT COUNT(*) n FROM slots WHERE date BETWEEN ? AND ?", today, addDays(today, 14)),
    waiting_to_go: n("SELECT COUNT(*) n FROM posts WHERE status != 'posted' AND scheduled_at >= ?", new Date().toISOString()),
    digest: digestSettings(),
    comments: comments ? { active: Boolean(comments.active), at: comments.at_time, last: comments.last_run_at || "" } : null,
  };
}
