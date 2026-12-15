import { handle, ok, bad } from "@/lib/http";
import { scheduleSlot } from "@/lib/schedule";

export const runtime = "nodejs";

/* Stage 8: every platform's copy becomes a scheduled post on the calendar. Nothing is posted here;
   publishing is its own button, behind sign-off. */
export const POST = handle(async (_req, { params }) => {
  const { id } = await params;
  const r = scheduleSlot(id);
  return r.ok ? ok({ scheduled: r.scheduled, created: r.created }) : bad(r.error, r.status);
});
