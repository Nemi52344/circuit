import { handle, handleCan, ok, bad, readJson } from "@/lib/http";
import { autoStatus, saveAutoSettings, autoSettings, autoPlanPass } from "@/lib/autorun";
import { startWorker, kickWorker } from "@/lib/worker";

export const runtime = "nodejs";
startWorker();

/* The two switches for what Nexus does by itself, and what it last did. */
export const GET = handle(async () => ok(autoStatus()));

export const POST = handleCan("manage", async (req) => {
  const b = await readJson<{ plan?: boolean; publish?: boolean; look?: boolean }>(req);
  /* "Look now": the same pass the worker makes twice an hour, for somebody who does not want to wait. */
  if (b.look) {
    if (!autoSettings().plan) return bad("Switch planning on first");
    const did = autoPlanPass();
    kickWorker();
    return ok({ ...autoStatus(), did });
  }
  saveAutoSettings({ ...(typeof b.plan === "boolean" ? { plan: b.plan } : {}), ...(typeof b.publish === "boolean" ? { publish: b.publish } : {}) });
  kickWorker();
  return ok(autoStatus());
});
