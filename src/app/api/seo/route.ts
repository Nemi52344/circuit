import { handleUser, ok, bad, readJson } from "@/lib/http";
import { can } from "@/lib/auth";
import { getSetting } from "@/lib/db";
import { listAudits, getAudit, startAudit, deleteAudit, topicToBlog } from "@/lib/seoaudit";

export const runtime = "nodejs";

/* The website check: the list of sites checked, one check in full, and what a person can do
   with it. Starting a check and sending a topic to Blogs need "create". */
export const GET = handleUser(async (req) => {
  const id = new URL(req.url).searchParams.get("id") || "";
  return ok({ audits: listAudits(), open: id ? getAudit(id) : null, website: getSetting("brand_website") || "" });
});

export const POST = handleUser(async (req, user) => {
  const b = await readJson<{ action?: string; url?: string; id?: string; index?: number }>(req);
  if (user && !can(user, "create")) return bad("Checking a website is not part of your role.", 403);
  const by = user?.name || "";
  let open = b.id || "";
  switch (b.action) {
    case "check": open = startAudit(b.url || "", by).id; break;
    case "blog": if (!b.id || typeof b.index !== "number") return bad("Which topic?"); topicToBlog(b.id, b.index, by); break;
    case "delete": if (!b.id) return bad("Which check?"); deleteAudit(b.id); open = ""; break;
    default: return bad("Unknown action");
  }
  return ok({ audits: listAudits(), open: open ? getAudit(open) : null, website: getSetting("brand_website") || "" });
});
