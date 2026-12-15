import { handle, ok, bad } from "@/lib/http";
import { slotDetail } from "@/lib/slots";
import { planOf } from "@/lib/autopilot";

export const runtime = "nodejs";

export const GET = handle(async (_req, { params }) => {
  const { id } = await params;
  const d = slotDetail(id);
  return d ? ok({ ...d, ready: planOf(id)?.state === "ready" }) : bad("Slot not found", 404);
});
