import { handleCan, ok, bad, readJson } from "@/lib/http";
import { listDeals, saveDeal, removeDeal, isDealKind, DEAL_STAGES, type Deal } from "@/lib/deals";
import { profiles } from "@/lib/inbox";

export const runtime = "nodejs";

/* Sales and leasing are management records: the people who run the team see and change them. */
export const GET = handleCan("manage", async (req) => {
  const kind = new URL(req.url).searchParams.get("kind");
  if (!isDealKind(kind)) return bad("Say which list: sales or leasing");
  return ok({ deals: listDeals(kind), stages: DEAL_STAGES[kind], team: profiles().filter((p) => p.takes_work).map((p) => p.name) });
});

export const POST = handleCan("manage", async (req) => {
  const b = await readJson<Partial<Deal> & { kind?: string }>(req);
  if (!isDealKind(b.kind)) return bad("Say which list: sales or leasing");
  return ok(saveDeal(b.kind, b), b.id ? 200 : 201);
});

export const DELETE = handleCan("manage", async (req) => {
  const u = new URL(req.url).searchParams;
  const kind = u.get("kind");
  const id = u.get("id");
  if (!isDealKind(kind) || !id) return bad("kind and id required");
  removeDeal(kind, id);
  return ok({ removed: id });
});
