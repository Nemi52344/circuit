import { getDb, now } from "@/lib/db";
import { handleUser, ok, bad, readJson } from "@/lib/http";
import { can } from "@/lib/roles";
import { planOf, startAuto, stopAuto, redoCaptions, approveReady } from "@/lib/autopilot";
import { approveSlot, captionsOf, picturesOf, localDay } from "@/lib/approveslot";
import { QA_CHECKS } from "@/lib/creation";
import { waitingForSignoff, signedOff } from "@/lib/signoff";
import { publishable } from "@/lib/publish";
import { publishWaiting } from "@/lib/agentpublish";
import { reviewBases } from "@/lib/approvals";
import { startWorker, kickWorker } from "@/lib/worker";

export const runtime = "nodejs";
startWorker();

/* The one approval screen: what is ready, what is still being made, what is approved and waiting
   for its Publish button. One Approve here does what used to be four steps in three places: the
   picture is checked and chosen, the posts go on the calendar, and they are signed off. */

const local = localDay;
const weekAgo = () => new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
const parse = (raw: string): Record<string, unknown> => { try { return JSON.parse(raw || "{}") || {}; } catch { return {}; } };
const list = (raw: string): string[] => { try { return JSON.parse(raw || "[]"); } catch { return []; } };
type Slot = { id: string; date: string; time: string; topic: string; format: string; platforms: string; research: string; pillar: string | null; final_creation_id: string | null };
type Content = { platform: string; caption: string; meta: string };


/* What the post was written from, so the approver can check a claim without leaving the card. */
function sourcesOf(research: Record<string, unknown>): { title: string; url: string }[] {
  return (Array.isArray(research.sources) ? research.sources as { title?: unknown; url?: unknown }[] : [])
    .map((x) => ({ title: String(x?.title || x?.url || ""), url: String(x?.url || "") }))
    .filter((x) => /^https?:\/\//i.test(x.url)).slice(0, 8);
}

export const GET = handleUser(async (req, user) => {
  const db = getDb();
  // the number on the menu: everything that needs an approver
  if (new URL(req.url).searchParams.get("count")) return ok({ n: approveReady().length + waitingForSignoff().length });
  const slots = db.prepare(`SELECT s.id, s.date, s.time, s.topic, s.format, s.platforms, s.research, s.final_creation_id, p.name AS pillar
    FROM slots s LEFT JOIN pillars p ON p.id = s.pillar_id
    WHERE TRIM(s.topic) != '' AND s.status NOT IN ('scheduled','posted') AND NOT EXISTS (SELECT 1 FROM posts po WHERE po.slot_id = s.id)
    ORDER BY s.date, s.time`).all() as Slot[];
  const items = slots.map((s) => {
    const plan = planOf(s.id)!;
    const research = parse(s.research);
    const auto = (research.auto || {}) as { on?: boolean };
    return {
      id: s.id, date: s.date, time: s.time || "18:00", topic: s.topic, format: s.format, pillar: s.pillar || "", platforms: list(s.platforms),
      state: plan.state, why: plan.why, auto: Boolean(auto.on),
      captions: plan.state === "ready" ? captionsOf(s.id) : [], pictures: plan.state === "ready" ? picturesOf(s.id).map((c) => ({ id: c.id, file_id: c.file_id })) : [],
      chosen: s.final_creation_id, sources: plan.state === "ready" ? sourcesOf(research) : [],
    };
  });
  const topics = new Map((db.prepare("SELECT p.id, s.topic FROM posts p JOIN slots s ON s.id = p.slot_id").all() as { id: string; topic: string }[]).map((r) => [r.id, r.topic]));
  const post = (p: ReturnType<typeof signedOff>[number]) => ({
    id: p.id, platform: p.platform, caption: p.caption, when: p.scheduled_at, file_id: p.image, topic: topics.get(p.id) || "",
    note: p.blocked_reason, sent_back: p.signoff?.decision === "rejected", handed: Boolean(publishWaiting(p.id)),
  });
  return ok({
    today: local(), can_approve: can(user, "approve"), can_create: can(user, "create"), checks: QA_CHECKS,
    // finished long ago and never used is history, not something waiting for an answer
    ready: items.filter((i) => i.state === "ready" && (i.auto || i.date >= weekAgo())),
    making: items.filter((i) => i.state !== "ready" && (i.auto || i.date >= local())),
    waiting: waitingForSignoff().map(post), approved: signedOff().map(post),
    publish: publishable(), phone: can(user, "manage") ? reviewBases().network.map((b) => `${b}/approve`) : [],
  });
});

type Body = {
  action?: "prepare" | "stop" | "approve" | "redo"; slot_id?: string; creation_id?: string; checks?: string[];
  captions?: { platform: string; caption: string; hashtags?: string; title?: string }[]; date?: string; time?: string; what?: "captions"; note?: string; format?: string;
};

export const POST = handleUser(async (req, user) => {
  const b = await readJson<Body>(req);
  const db = getDb();
  const slot = db.prepare("SELECT id, format, time, final_creation_id, status FROM slots WHERE id = ?").get(b.slot_id || "") as { id: string; format: string; time: string; final_creation_id: string | null; status: string } | undefined;
  if (!slot) return bad("That post is not here any more", 404);
  if (slot.status === "posted") return bad("That one has already gone out");
  const by = user?.name || "";

  if (b.action === "prepare") {
    if (!can(user, "create")) return bad("Your account can approve work but not make it", 403);
    if (b.format === "image" || b.format === "text") db.prepare("UPDATE slots SET format = ?, updated_at = ? WHERE id = ?").run(b.format, now(), slot.id);
    startAuto(slot.id, by);
    kickWorker();
    return ok(planOf(slot.id));
  }
  if (b.action === "stop") {
    if (!can(user, "create")) return bad("Your account can approve work but not make it", 403);
    stopAuto(slot.id);
    return ok({ stopped: slot.id });
  }
  if (b.action === "redo") {
    if (!b.note?.trim()) return bad("Say what should change");
    redoCaptions(slot.id, b.note.trim().slice(0, 600), by);
    kickWorker();
    return ok(planOf(slot.id));
  }
  if (b.action !== "approve") return bad("Unknown action");
  return ok(approveSlot(slot.id, user, { creation_id: b.creation_id, checks: b.checks, captions: b.captions, date: b.date, time: b.time }));
});
