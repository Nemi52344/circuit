import { handleCan, handle, ok, readJson } from "@/lib/http";
import { workerState, setWorkerEnabled, startWorker, kickWorker } from "@/lib/worker";
import { setTextEngine } from "@/lib/agentteamengine";

export const runtime = "nodejs";

export const GET = handle(async () => {
  startWorker();
  return ok(workerState());
});

export const POST = handleCan("manage", async (req) => {
  const b = await readJson<{ enabled?: boolean; run?: boolean; engine?: string }>(req);
  startWorker();
  if (typeof b.enabled === "boolean") setWorkerEnabled(b.enabled);
  if (b.engine === "chatgpt" || b.engine === "agentteam") setTextEngine(b.engine);
  if (b.run) kickWorker();
  return ok(workerState());
});
