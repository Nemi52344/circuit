import { handleCan, ok, bad, readJson } from "@/lib/http";
import { listSkills, resetSkill, saveSkill } from "@/lib/skills";

export const runtime = "nodejs";

/* The playbooks the AI reads before each kind of work, for the brand in front. */
export const GET = handleCan("manage", async () => ok({ skills: listSkills() }));

export const POST = handleCan("manage", async (req, user) => {
  const b = await readJson<{ key?: string; body?: string; reset?: boolean }>(req);
  if (!b.key) return bad("Which skill?");
  if (b.reset) resetSkill(b.key);
  else {
    const error = saveSkill(b.key, b.body, user?.name || "");
    if (error) return bad(error);
  }
  return ok({ skills: listSkills() });
});
