import { getDb, now } from "@/lib/db";
import { handle, handleCan, ok, bad, readJson } from "@/lib/http";
import { ideasJob, queueMonthIdeas } from "@/lib/conversation";
import { startAuto } from "@/lib/autopilot";
import { suggestTopics, type Idea } from "@/lib/readiness";
import { FORMATS } from "@/lib/slots";
import { startWorker, kickWorker } from "@/lib/worker";

export const runtime = "nodejs";
startWorker();
export const maxDuration = 120;

/* Filling a month's empty days in one go: every post from today on with no topic, the ideas
   already written for it, and which one is suggested. A person looks down the list, changes what
   they like and presses once. */

const local = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };
const parse = (raw: string): Record<string, unknown> => { try { return JSON.parse(raw || "{}") || {}; } catch { return {}; } };
type Row = { id: string; date: string; platforms: string; pillar: string | null; research: string };

export const GET = handle(async (req) => {
  const month = new URL(req.url).searchParams.get("month") || "";
  if (!/^\d{4}-\d{2}$/.test(month)) return bad("month must look like 2026-10");
  const db = getDb();
  const rows = db.prepare(`SELECT s.id, s.date, s.platforms, s.research, p.name AS pillar FROM slots s LEFT JOIN pillars p ON p.id = s.pillar_id
    WHERE s.date LIKE ? AND s.date >= ? AND TRIM(s.topic) = '' AND s.status != 'posted' ORDER BY s.date, s.time`).all(`${month}-%`, local()) as Row[];
  const days = rows.map((r) => ({
    slot_id: r.id, date: r.date, pillar: r.pillar || "", platforms: JSON.parse(r.platforms || "[]") as string[],
    ideas: ((parse(r.research).topic_ideas || []) as Idea[]).filter((i) => i?.topic),
  }));
  const taken = (db.prepare("SELECT topic FROM slots WHERE TRIM(topic) != ''").all() as { topic: string }[]).map((t) => t.topic);
  const pick = suggestTopics(days, taken);
  const job = ideasJob(month);
  return ok({ days: days.map((d) => ({ ...d, pick: pick[d.slot_id] })), waiting: job?.status === "queued" || job?.status === "running" });
});

type Pick = { slot_id?: string; topic?: string; format?: string };
export const POST = handleCan("create", async (req, user) => {
  const b = await readJson<{ month?: string; ask?: boolean; picks?: Pick[]; prepare?: boolean }>(req);
  if (b.ask) {
    if (!/^\d{4}-\d{2}$/.test(b.month || "")) return bad("month must look like 2026-10");
    const r = await queueMonthIdeas(b.month!, false);
    kickWorker();
    return ok(r);
  }
  const picks = (b.picks || []).filter((p) => p.slot_id && p.topic?.trim());
  if (!picks.length) return bad("Choose at least one topic");
  const db = getDb();
  let filled = 0;
  for (const p of picks) {
    const row = db.prepare("SELECT topic, research FROM slots WHERE id = ?").get(p.slot_id) as { topic: string; research: string } | undefined;
    if (!row || row.topic.trim()) continue; // somebody chose one meanwhile
    const topic = p.topic!.trim().slice(0, 120);
    const research = parse(row.research);
    const idea = ((research.topic_ideas || []) as Idea[]).find((i) => i.topic === topic);
    const format = FORMATS.includes(p.format as (typeof FORMATS)[number]) ? p.format! : "image";
    db.prepare("UPDATE slots SET topic = ?, format = ?, status = 'in_progress', research = ?, updated_at = ? WHERE id = ?")
      .run(topic, format, JSON.stringify({ ...research, ...(idea ? { chosen_idea: idea, keywords: idea.keywords || [] } : {}) }), now(), p.slot_id);
    if (b.prepare) startAuto(p.slot_id!, user?.name || "");
    filled++;
  }
  if (b.prepare) kickWorker();
  return ok({ filled });
});
