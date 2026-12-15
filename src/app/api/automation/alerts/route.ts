import { handle, handleCan, ok, bad, readJson } from "@/lib/http";
import { alertsPicture, setAlert, runAlerts } from "@/lib/alerts";

export const runtime = "nodejs";

/* The basic alerts: the fixed rules with their switches, and the last ones raised. */
export const GET = handle(async () => ok(alertsPicture()));

/* Turning a rule on or off, or checking now instead of waiting for the next half hour. */
export const POST = handleCan("manage", async (req) => {
  const b = await readJson<{ key?: string; on?: boolean; action?: string }>(req);
  if (b.action === "run") {
    const run = await runAlerts();
    return ok({ ...alertsPicture(), ran: run });
  }
  if (!b.key || typeof b.on !== "boolean") return bad("Say which alert, and on or off");
  try { setAlert(b.key, b.on); } catch (e) { return bad((e as Error).message); }
  return ok(alertsPicture());
});
