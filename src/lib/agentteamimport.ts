import { getDb, newId, now, saveFileBuffer, findByHash, hashBuffer } from "@/lib/db";
import { userError } from "@/lib/http";
import { FORMATS, SLOT_PLATFORMS } from "@/lib/slots";
import { taskWork, imageBytes, draftType } from "@/lib/agentteam";

/* Where an agent's finished work lands in Traction:

   - what it wrote becomes a draft (Drafts), marked with the task it came from;
   - its pictures go into the Library, tagged with the task number;
   - and, only when a day is given, a planned post goes onto the Calendar pointing at both.

   Nothing arrives approved. It comes in as a draft and a planned post, the same as if somebody
   on the team had typed it, and goes through the same sign-off as everything else. Bringing the
   same task in again updates the draft rather than making a second one. */

export type BroughtIn = {
  ref: string; title: string;
  draft: { id: string; type: string; created: boolean } | null;
  pictures: { saved: number; already: number; failed: string[] };
  slot: { id: string; date: string } | null;
  note: string;
};

const MAX_PICTURE = 25 * 1024 * 1024;

export async function bringIn(taskId: string, opts: { date?: string; platforms?: string[] } = {}): Promise<BroughtIn> {
  const date = (opts.date || "").trim();
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw userError("The day needs to look like 2027-01-15.");
  const platforms = (opts.platforms || []).filter((p) => (SLOT_PLATFORMS as readonly string[]).includes(p));

  const work = await taskWork(taskId);
  if (work.text.from === "nothing" && !work.images.length) {
    throw userError(`${work.ref || "That task"} has nothing to bring in yet — no document, no answer from an agent and no pictures.`);
  }
  const db = getDb();
  const t = now();
  const label = `${work.ref} ${work.title}`.trim();

  // ---- pictures -> Library
  const pictures = { saved: 0, already: 0, failed: [] as string[] };
  const fileIds: string[] = [];
  for (const img of work.images) {
    try {
      const buf = await imageBytes(img);
      if (buf.length > MAX_PICTURE) { pictures.failed.push(`${img.name} (too large)`); continue; }
      const had = findByHash(hashBuffer(buf));
      if (had) { pictures.already += 1; fileIds.push(had.id); continue; }
      const row = saveFileBuffer(buf, img.name, img.mime, "upload");
      /* A title and a tag, so it can be found again as the team's work and not as one more upload. */
      try {
        db.prepare("UPDATE files SET tags = ?, title = ? WHERE id = ?")
          .run(`agent team, ${work.ref}`.replace(/, $/, ""), img.name.replace(/\.[^.]+$/, ""), row.id);
      } catch { /* an older database without those columns still has the file */ }
      pictures.saved += 1;
      fileIds.push(row.id);
    } catch (e) {
      pictures.failed.push(`${img.name} (${e instanceof Error ? e.message : "could not be read"})`);
    }
  }

  // ---- writing -> Drafts
  let draft: BroughtIn["draft"] = null;
  if (work.text.body) {
    const type = draftType(work.title);
    const meta = {
      source: "agent-team", agent_task_id: work.id, agent_task_ref: work.ref, agent: work.owner,
      agent_task_link: work.link, taken_from: work.text.from, file_ids: fileIds, brought_in_at: t,
    };
    const had = db.prepare("SELECT id, type FROM drafts WHERE meta LIKE ? LIMIT 1").get(`%"agent_task_id":"${work.id}"%`) as { id: string; type: string } | undefined;
    if (had) {
      db.prepare("UPDATE drafts SET title = ?, body = ?, meta = ?, updated_at = ? WHERE id = ?").run(label, work.text.body, JSON.stringify(meta), t, had.id);
      draft = { id: had.id, type: had.type, created: false };
    } else {
      const id = newId();
      db.prepare("INSERT INTO drafts (id, type, title, body, meta, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?)")
        .run(id, type, label, work.text.body, JSON.stringify(meta), t, t);
      draft = { id, type, created: true };
    }
  }

  // ---- a day -> Calendar
  let slot: BroughtIn["slot"] = null;
  if (date) {
    const format = fileIds.length ? "image" : "text";
    if (!(FORMATS as readonly string[]).includes(format)) throw userError(`Unknown format ${format}`);
    const reason = [
      `From the agent team: ${label}${work.owner ? ` (${work.owner})` : ""}.`,
      draft ? "The writing is in Drafts." : "",
      fileIds.length ? `${fileIds.length} picture${fileIds.length === 1 ? "" : "s"} in the Library, tagged ${work.ref}.` : "",
      work.link,
    ].filter(Boolean).join(" ");
    const same = db.prepare("SELECT id FROM slots WHERE source = 'agent-team' AND date = ? AND topic = ? LIMIT 1").get(date, work.title) as { id: string } | undefined;
    if (same) slot = { id: same.id, date };
    else {
      const id = newId();
      db.prepare(
        `INSERT INTO slots (id, date, time, platforms, pillar_id, topic, format, stage, status, source, reason, created_at, updated_at)
         VALUES (?, ?, '10:00', ?, NULL, ?, ?, 1, 'planned', 'agent-team', ?, ?, ?)`,
      ).run(id, date, JSON.stringify(platforms), work.title, format, reason, t, t);
      slot = { id, date };
    }
  }

  const parts = [
    draft ? (draft.created ? "Saved to Drafts" : "Draft updated") : "No writing to save",
    pictures.saved ? `${pictures.saved} picture${pictures.saved === 1 ? "" : "s"} added to the Library` : "",
    pictures.already ? `${pictures.already} already in the Library` : "",
    slot ? `planned on the Calendar for ${slot.date}` : "",
    pictures.failed.length ? `could not bring in: ${pictures.failed.join(", ")}` : "",
  ].filter(Boolean);
  return { ref: work.ref, title: work.title, draft, pictures, slot, note: parts.join(" · ") };
}
