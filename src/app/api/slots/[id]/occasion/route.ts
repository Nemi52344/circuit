import { getDb, now } from "@/lib/db";
import { handle, handleCan, ok, bad, readJson } from "@/lib/http";
import { getCompetitors } from "@/lib/sources";
import { occasionRefs, lastHistory, historyReady, syncOccasionHistory } from "@/lib/occasions";

export const runtime = "nodejs";

/* For a post that falls on an occasion: what the chosen competitors posted for that same
   occasion in each of the last three years. */
export const GET = handle(async (_req, { params }) => {
  const { id } = await params;
  const slot = getDb().prepare("SELECT date FROM slots WHERE id = ?").get(id) as { date: string } | undefined;
  if (!slot) return bad("Slot not found", 404);
  return ok({
    connected: historyReady(),
    history: lastHistory(),
    competitors: getCompetitors().map((c) => ({ name: c.name, instagram: c.instagram })),
    occasions: occasionRefs(slot.date),
  });
});

export const POST = handleCan("create", async (req, _user, { params }) => {
  const { id } = await params;
  const b = await readJson<{ action?: string; inspiration_ids?: string[] }>(req);
  const db = getDb();
  if (b.action === "collect") {
    if (!historyReady()) return bad("Connect Instagram in Settings first");
    if (lastHistory()?.running) return ok({ started: false, reason: "already_running" });
    /* Three years of several accounts is minutes of reading, so it is started here and left to
       run; the screen watches its progress instead of holding the request open. */
    void syncOccasionHistory().catch((e) => console.warn(`[circuit] occasion history: ${(e as Error).message}`));
    return ok({ started: true });
  }
  if (b.action === "use") {
    const ids = (b.inspiration_ids || []).filter(Boolean);
    if (!ids.length) return bad("Pick at least one post");
    let added = 0;
    for (const insp of ids) {
      if (!db.prepare("SELECT 1 FROM inspirations WHERE id = ?").get(insp)) continue;
      added += db.prepare("INSERT OR IGNORE INTO slot_samples (slot_id, inspiration_id, created_at) VALUES (?, ?, ?)").run(id, insp, now()).changes;
    }
    return ok({ added });
  }
  return bad("Unknown action");
});
