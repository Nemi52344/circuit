import { getDb, now } from "@/lib/db";
import { userError } from "@/lib/http";
import { can } from "@/lib/roles";
import type { User } from "@/lib/auth";
import { approveProblems } from "@/lib/readiness";
import { setQa, readQa, qaOutstanding } from "@/lib/creation";
import { scheduleSlot } from "@/lib/schedule";
import { decide } from "@/lib/signoff";

/* One approval, wherever it was pressed: the Approve screen, or the link in the daily message.
   The picture is checked and chosen, the posts go on the calendar, and they are signed off, all
   or nothing. Both ways in run this, so neither can approve something the other would refuse. */

const parse = (raw: string): Record<string, unknown> => { try { return JSON.parse(raw || "{}") || {}; } catch { return {}; } };
export const localDay = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };

export type SavedCaption = { platform: string; caption: string; hashtags: string; title: string };
export function captionsOf(id: string): SavedCaption[] {
  return (getDb().prepare("SELECT platform, caption, meta FROM slot_content WHERE slot_id = ? ORDER BY created_at").all(id) as { platform: string; caption: string; meta: string }[])
    .map((c) => { const m = parse(c.meta) as Record<string, string>; return { platform: c.platform, caption: c.caption, hashtags: m.hashtags || "", title: m.title || "" }; });
}
export const picturesOf = (id: string) => getDb().prepare("SELECT c.id, c.file_id, c.qa FROM creations c JOIN files f ON f.id = c.file_id WHERE c.slot_id = ? AND c.status != 'rejected' AND f.mime LIKE 'image/%' ORDER BY c.round DESC, c.created_at DESC").all(id) as { id: string; file_id: string; qa: string }[];

export type ApproveAsk = {
  creation_id?: string; checks?: string[]; date?: string; time?: string;
  captions?: { platform: string; caption: string; hashtags?: string; title?: string }[];
};

export function approveSlot(slotId: string, user: User, b: ApproveAsk): { posts: number; date: string; time: string } {
  const db = getDb();
  const slot = db.prepare("SELECT id, format, time, final_creation_id, status FROM slots WHERE id = ?").get(slotId) as { id: string; format: string; time: string; final_creation_id: string | null; status: string } | undefined;
  if (!slot) throw userError("That post is not here any more", 404);
  if (slot.status === "posted") throw userError("That one has already gone out");
  if (!can(user, "approve")) throw userError("Your account cannot sign work off. Ask an approver", 403);

  const picture = b.creation_id ? picturesOf(slot.id).find((c) => c.id === b.creation_id) : undefined;
  if (b.creation_id && !picture) throw userError("That picture does not belong to this post");
  const ticked = Object.fromEntries((b.checks || []).map((k) => [k, true]));
  /* The words exactly as they were on the approver's screen, so what is saved is what they read. */
  const saved = captionsOf(slot.id);
  const captions = saved.map((s) => ({ ...s, ...(b.captions || []).find((c) => c.platform === s.platform), platform: s.platform }));
  const problems = approveProblems({
    format: slot.format, has_picture: Boolean(picture), checks_left: picture ? qaOutstanding({ ...readQa(picture.qa), ...ticked }) : [],
    captions, date: b.date || "", today: localDay(),
  });
  if (problems.length) throw userError(problems.join(". "));
  const date = b.date as string;
  const time = /^\d{2}:\d{2}$/.test(b.time || "") ? b.time! : slot.time || "18:00";

  const done = db.transaction(() => {
    if (picture && slot.format !== "text") setQa(picture.id, ticked);
    for (const c of captions) {
      db.prepare("UPDATE slot_content SET caption = ?, meta = json_set(CASE WHEN json_valid(meta) THEN meta ELSE '{}' END, '$.hashtags', ?, '$.title', ?), scheduled_at = '', updated_at = ? WHERE slot_id = ? AND platform = ?")
        .run(c.caption.trim(), String(c.hashtags || "").trim(), String(c.title || "").trim(), now(), slot.id, c.platform);
    }
    db.prepare("UPDATE slots SET final_creation_id = ?, date = ?, time = ?, updated_at = ? WHERE id = ?")
      .run(slot.format === "text" ? null : picture!.id, date, time, now(), slot.id);
    const s = scheduleSlot(slot.id);
    if (!s.ok) throw new Error(s.error);
    for (const id of s.post_ids) decide(id, user, "approved");
    return s;
  })();
  return { posts: done.post_ids.length, date, time };
}
