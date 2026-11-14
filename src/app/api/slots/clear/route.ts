import { handleCan, ok, bad } from "@/lib/http";
import { getDb, now } from "@/lib/db";
import { safetyCopy } from "@/lib/backup";

export const runtime = "nodejs";
export const maxDuration = 60;

/* Clearing the calendar, at three depths.

   posters   the picture comes off the date. The picture itself stays in the Library, because a
             poster costs a render and usually an edit after it.
   content   the work comes off the post - topic, research, angles, drafts - and the empty slot
             stays on its date with its pillar and platforms. This is "start this month again"
             without replanning the dates.
   calendar  the posts go entirely. This is the one that loses the plan itself.

   Three rules hold at every depth:

   A post that has already been published is never touched. What went out is a record, not a
   draft to tidy away, and no bulk action should be able to rewrite history.

   Finished creations and scheduled posts are unlinked, never deleted. They are real work and
   they live in the Library and the schedule in their own right; the slot is just where they
   were being used.

   Anything beyond posters takes a copy of the database first. The daily backup can be twenty
   hours old, and that is a long way to fall back when the mistake was one click. */

type What = "posters" | "content" | "calendar";

const SCOPES: Record<string, { where: string; args: (today: string) => unknown[]; label: string }> = {
  all: { where: "1 = 1", args: () => [], label: "every post" },
  future: { where: "date >= ?", args: (t) => [t], label: "today onwards" },
};

function scopeFor(url: URL) {
  const id = url.searchParams.get("id");
  if (id) return { where: "id = ?", args: [id], label: "this post" };

  const month = url.searchParams.get("month");
  if (month) {
    if (!/^\d{4}-\d{2}$/.test(month)) return null;
    return { where: "date LIKE ?", args: [`${month}-%`], label: month };
  }

  const s = SCOPES[url.searchParams.get("scope") || "all"];
  if (!s) return null;
  return { where: s.where, args: s.args(new Date().toISOString().slice(0, 10)), label: s.label };
}

/* published posts are out of reach at every depth */
const NOT_POSTED = "status != 'posted'";

const HAS = {
  posters: "final_creation_id IS NOT NULL",
  /* "has something on it" - a topic, an analysis, or a picture */
  content: "(TRIM(topic) != '' OR (research IS NOT NULL AND TRIM(research) NOT IN ('', '{}')) OR final_creation_id IS NOT NULL OR stage > 1)",
  calendar: "1 = 1",
} as const;

function parse(url: URL) {
  const what = (url.searchParams.get("what") || "posters") as What;
  if (!["posters", "content", "calendar"].includes(what)) return null;
  const scope = scopeFor(url);
  if (!scope) return null;
  return { what, scope, where: `${scope.where} AND ${NOT_POSTED} AND ${HAS[what]}` };
}

export const GET = handleCan("create", async (req) => {
  const p = parse(new URL(req.url));
  if (!p) return bad("Unknown scope");
  const db = getDb();
  const count = (db.prepare(`SELECT COUNT(*) n FROM slots WHERE ${p.where}`).get(...p.scope.args) as { n: number }).n;
  /* how many are being left alone, so the screen can say so rather than quietly skipping them */
  const posted = (db.prepare(`SELECT COUNT(*) n FROM slots WHERE ${p.scope.where} AND status = 'posted'`).get(...p.scope.args) as { n: number }).n;
  return ok({ what: p.what, scope: p.scope.label, count, posted });
});

export const DELETE = handleCan("create", async (req) => {
  const p = parse(new URL(req.url));
  if (!p) return bad("Unknown scope");
  const db = getDb();

  const slots = db.prepare(`SELECT id FROM slots WHERE ${p.where}`).all(...p.scope.args) as { id: string }[];
  if (!slots.length) return ok({ cleared: 0, what: p.what, scope: p.scope.label, backup: null });

  /* before anything irreversible */
  let backup: string | null = null;
  if (p.what !== "posters") {
    try {
      backup = (await safetyCopy(`clear-${p.what}`)).file;
    } catch (e) {
      return bad(`Could not take a copy of the database first, so nothing was cleared: ${(e as Error).message}`);
    }
  }

  const run = db.transaction((ids: string[]) => {
    for (const id of ids) {
      if (p.what === "posters") {
        db.prepare("UPDATE slots SET final_creation_id = NULL, updated_at = ? WHERE id = ?").run(now(), id);
        continue;
      }

      /* everything made for this slot, detached or removed */
      db.prepare("DELETE FROM slot_samples WHERE slot_id = ?").run(id);
      db.prepare("DELETE FROM slot_content WHERE slot_id = ?").run(id);
      db.prepare("DELETE FROM slot_slides WHERE slot_id = ?").run(id);
      db.prepare("DELETE FROM research_jobs WHERE slot_id = ?").run(id);
      db.prepare("DELETE FROM render_jobs WHERE slot_id = ? AND status = 'queued'").run(id);
      db.prepare("UPDATE creations SET slot_id = NULL WHERE slot_id = ?").run(id);
      db.prepare("UPDATE posts SET slot_id = NULL WHERE slot_id = ?").run(id);

      if (p.what === "calendar") {
        db.prepare("DELETE FROM slots WHERE id = ?").run(id);
      } else {
        /* back to an empty slot on the same date, with its pillar and platforms kept: the plan
           survives, the work on it does not */
        db.prepare(
          `UPDATE slots SET topic = '', format = 'image', research = '', stage = 1, status = 'planned',
             product_id = NULL, model = '', final_creation_id = NULL, iterations = 0, updated_at = ?
           WHERE id = ?`,
        ).run(now(), id);
      }
    }
  });
  run(slots.map((s) => s.id));

  return ok({ cleared: slots.length, what: p.what, scope: p.scope.label, backup });
});
