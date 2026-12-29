import { handle, ok, bad, readJson } from "@/lib/http";
import { quickView, quickApprove, quickSendBack } from "@/lib/quick";
import { startWorker, kickWorker } from "@/lib/worker";

export const runtime = "nodejs";
startWorker();

/* One post, opened from the link in the daily message. No sign-in: the link is the key, and it
   opens that one post only. */
export const GET = handle(async (_req, { params }) => {
  const { token } = await params;
  return ok(quickView(token));
});

export const POST = handle(async (req, { params }) => {
  const { token } = await params;
  const b = await readJson<{ action?: string; creation_id?: string; note?: string }>(req);
  if (b.action === "approve") return ok(quickApprove(token, String(b.creation_id || "")));
  if (b.action === "back") { const v = quickSendBack(token, String(b.note || "")); kickWorker(); return ok(v); }
  return bad("Unknown action");
});
