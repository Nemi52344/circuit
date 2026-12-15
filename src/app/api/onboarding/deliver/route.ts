import { getDb, now } from "@/lib/db";
import { handle, ok, bad, readJson } from "@/lib/http";
import { deliverStudy } from "@/lib/onboarding";

export const runtime = "nodejs";

/* The agent's study of a new brand: its profile, its look, the competitors and pillars to
   choose from. Nothing is switched on here — the owner picks on the next screen. */
export const POST = handle(async (req) => {
  const b = await readJson<Record<string, unknown> & { job_id?: string }>(req);
  if (!b.job_id) return bad("job_id required");
  const db = getDb();
  const job = db.prepare("SELECT kind FROM research_jobs WHERE id = ?").get(b.job_id) as { kind: string } | undefined;
  if (!job || job.kind !== "onboard") return bad("Onboarding job not found", 404);
  try {
    const s = deliverStudy(b);
    db.prepare("UPDATE research_jobs SET status = 'done', error = '', updated_at = ? WHERE id = ?").run(now(), b.job_id);
    return ok({ saved: true, competitors: s.competitors.length, pillars: s.pillars.length });
  } catch (e) {
    return bad((e as Error).message);
  }
});
