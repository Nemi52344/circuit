import { handleCan, ok, bad, readJson } from "@/lib/http";
import { companyPicture, isRoutable } from "@/lib/company";
import { setAgentRoute } from "@/lib/agentteamengine";

export const runtime = "nodejs";

/* The company: its people, its agents, who answers to whom, and who does each kind of work. */
export const GET = handleCan("manage", async () => ok(await companyPicture()));

/* Point one kind of work at a different agent. Only the kinds Traction hands over by itself can
   be moved, and only to an agent that is really on the team right now. */
export const POST = handleCan("manage", async (req) => {
  const b = await readJson<{ kind?: string; agent?: string }>(req);
  if (!b.kind || !isRoutable(b.kind)) return bad("That kind of work cannot be moved.");
  const before = await companyPicture();
  if (!before.online) return bad(before.reason);
  if (!b.agent || !before.names.includes(b.agent)) return bad("That agent is not on the team.");
  setAgentRoute(b.kind, b.agent);
  return ok(await companyPicture());
});
