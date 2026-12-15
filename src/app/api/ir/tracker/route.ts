import { handleUser, handleCan, ok, bad, readJson } from "@/lib/http";
import { can } from "@/lib/auth";
import {
  getTracker, saveRow, removeRow, moveRow, orderRows, restoreSets, getLayout, saveLayout, updatePrices, pricesState,
} from "@/lib/irtracker";
import type { Layout } from "@/lib/irtrackershared";

export const runtime = "nodejs";

/* The PR & IR reception tracker: ideas, drafts, what is live, the BHAV prices and the reasons
   typed for heavy days. Anybody signed in can read it; an Admin or a Marketing Manager changes it. */
export const GET = handleUser(async (_req, user) => ok({ ...getTracker(), layout: getLayout(), prices_state: pricesState(), can_edit: !user || can(user, "manage") }));

type Body = {
  action?: string; set?: string; id?: string; to?: string; values?: Record<string, unknown>;
  ids?: string[]; sets?: Record<string, unknown>; patch?: Partial<Layout>;
};

export const POST = handleCan("manage", async (req) => {
  const b = await readJson<Body>(req);
  const set = String(b.set || ""), id = String(b.id || "");
  if (b.action === "save") return ok({ row: saveRow(set, id, b.values || {}) });
  if (b.action === "delete") { removeRow(set, id); return ok({ ok: true }); }
  if (b.action === "move") return ok({ row: moveRow(set, id, String(b.to || ""), b.values || {}) });
  if (b.action === "order") { orderRows(set, Array.isArray(b.ids) ? b.ids.map(String) : []); return ok({ ok: true }); }
  if (b.action === "restore") { restoreSets(b.sets || {}); return ok({ ok: true }); }
  if (b.action === "layout") return ok({ layout: saveLayout(b.patch || {}) });
  if (b.action === "prices") {
    try { return ok(await updatePrices()); } catch (e) { return bad(`Could not get the prices from Nasdaq: ${(e as Error).message}`); }
  }
  return bad("Nothing to do");
});
