import { handleCan, ok, bad, readJson } from "@/lib/http";
import { teamPicture } from "@/lib/agentteam";
import { bringIn } from "@/lib/agentteamimport";

export const runtime = "nodejs";
export const maxDuration = 120;

/* Read-only: who is on the agent team, what is waiting for a person, what is in hand. */
export const GET = handleCan("manage", async () => ok(await teamPicture()));

/* Bring one task's finished work into Traction: writing to Drafts, pictures to the Library and,
   when a day is given, a planned post on the Calendar. The task itself is left as it is. */
export const POST = handleCan("manage", async (req) => {
  const b = await readJson<{ task_id?: string; date?: string; platforms?: string[] }>(req);
  if (!b.task_id) return bad("task_id required");
  return ok(await bringIn(b.task_id, { date: b.date, platforms: Array.isArray(b.platforms) ? b.platforms : [] }));
});
