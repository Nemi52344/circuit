import { getDb, newId, now } from "@/lib/db";
import { approvalSummary } from "@/lib/approvals";
import { setMedia, CAROUSEL_MAX } from "@/lib/publish";

type Slot = { id: string; date: string; time: string; format: string; final_creation_id: string | null };
type Content = { id: string; platform: string; caption: string; meta: string; scheduled_at: string; post_id: string | null };
export type Scheduled = { ok: true; scheduled: number; created: number; post_ids: string[] } | { ok: false; error: string; status: number };

/* Every platform's copy becomes a post on the calendar, bound to the approved picture. One
   function for the post page and the approval screen, so the two can never schedule differently. */
export function scheduleSlot(id: string): Scheduled {
  const no = (error: string, status = 400): Scheduled => ({ ok: false, error, status });
  const db = getDb();
  const slot = db.prepare("SELECT * FROM slots WHERE id = ?").get(id) as Slot | undefined;
  if (!slot) return no("Slot not found", 404);
  const final = slot.final_creation_id ? (db.prepare("SELECT id, file_id FROM creations WHERE id = ?").get(slot.final_creation_id) as { id: string; file_id: string } | undefined) : undefined;
  if (!final && slot.format !== "text") return no("Approve a final image in stage 6 first");
  const content = db.prepare("SELECT * FROM slot_content WHERE slot_id = ?").all(id) as Content[];
  if (!content.length) return no("Write copy for at least one platform in stage 7");
  // nothing goes on the calendar until every required person has signed off this exact version
  const sign = approvalSummary(id);
  if (!sign.ready) return no(`Waiting for sign-off from ${sign.missing.join(", ")}`, 409);

  /* A carousel goes out as its slides. Scheduling used to keep only the cover. */
  const slides = slot.format !== "carousel" ? [] : (db.prepare("SELECT file_id FROM slot_slides WHERE slot_id = ? AND file_id IS NOT NULL ORDER BY position, created_at").all(id) as { file_id: string }[]).map((s) => s.file_id).slice(0, CAROUSEL_MAX);

  const post_ids: string[] = [];
  let created = 0;
  for (const c of content) {
    let meta: Record<string, string> = {};
    try { meta = JSON.parse(c.meta || "{}"); } catch { meta = {}; }
    const caption = [c.caption, meta.hashtags].filter(Boolean).join("\n\n");
    const when = c.scheduled_at || new Date(`${slot.date}T${slot.time || "10:00"}:00`).toISOString();
    let pid = c.post_id && db.prepare("SELECT id FROM posts WHERE id = ?").get(c.post_id) ? c.post_id : "";
    if (pid) {
      db.prepare("UPDATE posts SET caption = ?, file_id = ?, creation_id = ?, scheduled_at = ?, updated_at = ? WHERE id = ? AND status != 'posted'")
        .run(caption, final?.file_id ?? null, final?.id ?? null, when, now(), pid);
    } else {
      pid = newId();
      db.prepare(
        `INSERT INTO posts (id, platform, caption, file_id, creation_id, scheduled_at, status, posted_url, notes, slot_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'scheduled', '', ?, ?, ?, ?)`,
      ).run(pid, c.platform, caption, final?.file_id ?? null, final?.id ?? null, when, meta.link ? `Link: ${meta.link}` : "", id, now(), now());
      db.prepare("UPDATE slot_content SET post_id = ?, updated_at = ? WHERE id = ?").run(pid, now(), c.id);
      created++;
    }
    const posted = (db.prepare("SELECT status FROM posts WHERE id = ?").get(pid) as { status: string }).status === "posted";
    if (slides.length > 1 && !posted) setMedia(pid, slides);
    post_ids.push(pid);
  }
  if (final) db.prepare("UPDATE creations SET status = 'approved' WHERE id = ?").run(final.id);
  db.prepare("UPDATE slots SET stage = 8, status = 'scheduled', updated_at = ? WHERE id = ?").run(now(), id);
  return { ok: true, scheduled: content.length, created, post_ids };
}
