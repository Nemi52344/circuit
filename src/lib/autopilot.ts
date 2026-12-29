import { getDb, newId, now } from "@/lib/db";
import { notify } from "@/lib/notify";
import { startResearch, startCopy } from "@/lib/research";
import { retryNow } from "@/lib/autorunmath";
import { nextAuto, pickCaption, matchProduct, defaultProduct, type AutoFacts, type AutoPlan, type Caption, type JobStatus, type Product } from "@/lib/readiness";

/* Posts Nexus is getting ready by itself.

   Switched on for one post at a time, by a person, and kept on the post as research.auto. The
   worker comes round every twenty seconds and does the next thing. It stops at "ready": the
   picture, the words and the day are then approved or sent back by a person, and nothing here can
   approve, schedule or publish anything. */

type Auto = { on?: boolean; since?: string; by?: string; error?: string; retries?: number };
type Row = { id: string; topic: string; format: string; platforms: string; research: string; product_id: string | null };
const parse = (raw: string): Record<string, unknown> => { try { return JSON.parse(raw || "{}") || {}; } catch { return {}; } };
const list = (raw: string): string[] => { try { const v = JSON.parse(raw || "[]"); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };

const rowOf = (id: string) => getDb().prepare("SELECT id, topic, format, platforms, research, product_id FROM slots WHERE id = ?").get(id) as Row | undefined;

function patchResearch(id: string, change: Record<string, unknown>) {
  const r = rowOf(id);
  if (!r) return;
  getDb().prepare("UPDATE slots SET research = ?, updated_at = ? WHERE id = ?").run(JSON.stringify({ ...parse(r.research), ...change }), now(), id);
}

export function autoOf(research: Record<string, unknown>): Auto {
  return research.auto && typeof research.auto === "object" ? research.auto as Auto : {};
}

function factsOf(r: Row): AutoFacts {
  const db = getDb();
  const research = parse(r.research);
  const since = autoOf(research).since || "";
  /* A failure from before the person pressed "Try again" is history, not the state of things. */
  const job = (kind: string): JobStatus => {
    const j = db.prepare("SELECT status, updated_at FROM research_jobs WHERE slot_id = ? AND kind = ? ORDER BY created_at DESC LIMIT 1").get(r.id, kind) as { status: JobStatus; updated_at: string } | undefined;
    return !j || (j.status !== "queued" && j.status !== "running" && j.updated_at < since) ? "" : j.status;
  };
  const render = db.prepare("SELECT status, updated_at FROM render_jobs WHERE slot_id = ? ORDER BY created_at DESC LIMIT 1").get(r.id) as { status: JobStatus; updated_at: string } | undefined;
  const count = (sql: string) => (db.prepare(sql).get(r.id) as { n: number }).n;
  const drafts = (research.copy_drafts || {}) as Record<string, Caption | Caption[]>;
  return {
    topic: r.topic, format: r.format, platforms: list(r.platforms),
    analysed: Boolean(research.analysed_at), angles: Array.isArray(research.angles) ? research.angles.length : 0, has_angle: Boolean(research.angle),
    research: job("research"), copy: job("copy"),
    drafted: Object.keys(drafts).filter((p) => pickCaption(p, drafts[p])),
    saved: (db.prepare("SELECT platform FROM slot_content WHERE slot_id = ? AND TRIM(caption) != ''").all(r.id) as { platform: string }[]).map((c) => c.platform),
    drafts: count("SELECT COUNT(*) n FROM creations WHERE slot_id = ? AND status != 'rejected'"),
    renders_open: count("SELECT COUNT(*) n FROM render_jobs WHERE slot_id = ? AND status IN ('queued','running')"),
    render: !render || render.updated_at < since ? "" : render.status,
    posts: count("SELECT COUNT(*) n FROM posts WHERE slot_id = ?"),
  };
}

export function planOf(id: string): AutoPlan | null {
  const r = rowOf(id);
  if (!r) return null;
  const error = autoOf(parse(r.research)).error;
  const plan = nextAuto(factsOf(r));
  return error && plan.state === "working" ? { state: "stuck", actions: [], why: error } : plan;
}

/* The posts that finished by themselves and now wait for a person. */
export function readyToApprove(): { id: string; topic: string; date: string; updated_at: string }[] {
  return (getDb().prepare(`SELECT id, topic, date, updated_at FROM slots
    WHERE research LIKE '%"auto":{"on":true%' AND status NOT IN ('scheduled','posted') ORDER BY date`).all() as { id: string; topic: string; date: string; updated_at: string }[])
    .filter((s) => planOf(s.id)?.state === "ready");
}

/* Rings the approver's bell when a post finishes, and takes the notice down once it is dealt with. */
export function announceReady(): number {
  const db = getDb();
  const ready = readyToApprove();
  let made = 0;
  for (const s of ready) {
    const since = autoOf(parse(rowOf(s.id)?.research || "")).since || "";
    made += notify({ can: "approve" }, { kind: "approve", title: `Ready to approve: ${s.topic}`, body: "The words and pictures are done.", link: "/approve", dedupe: `ready:${s.id}:${since}` });
  }
  const ids = new Set(ready.map((s) => s.id));
  for (const n of db.prepare("SELECT id, dedupe FROM notifications WHERE read_at = '' AND dedupe LIKE 'ready:%'").all() as { id: string; dedupe: string }[]) {
    if (!ids.has(n.dedupe.split(":")[1])) db.prepare("UPDATE notifications SET read_at = ? WHERE id = ?").run(now(), n.id);
  }
  return made;
}

/* How many posts are waiting on an approver, for the menu and the front page. */
export function approveReady(): string[] {
  const week = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  return (getDb().prepare(`SELECT id, research, date FROM slots s WHERE TRIM(topic) != '' AND status NOT IN ('scheduled','posted')
    AND NOT EXISTS (SELECT 1 FROM posts po WHERE po.slot_id = s.id) AND (date >= ? OR research LIKE '%"auto":{"on":true%')`).all(week) as { id: string }[])
    .filter((s) => planOf(s.id)?.state === "ready").map((s) => s.id);
}

export function startAuto(id: string, by: string) {
  patchResearch(id, { auto: { on: true, since: now(), by } });
  getDb().prepare("UPDATE slots SET status = CASE WHEN status = 'planned' THEN 'in_progress' ELSE status END WHERE id = ?").run(id);
}
export function stopAuto(id: string) {
  const r = rowOf(id);
  if (r) patchResearch(id, { auto: { ...autoOf(parse(r.research)), on: false } });
}

/* The captions are written again, with what the person said was wrong. */
export function redoCaptions(id: string, note: string, by: string) {
  const db = getDb();
  patchResearch(id, { copy_drafts: {}, copy_note: note });
  db.prepare("DELETE FROM slot_content WHERE slot_id = ? AND post_id IS NULL").run(id);
  startAuto(id, by);
  startCopy(id);
}

/* One round: the next step for every post that is switched on. `call` is the worker's own way in
   to Nexus's routes, so a picture is queued by the same code as the button on the post. */
export async function advancePosts(call: (method: string, path: string, body?: unknown) => Promise<unknown>): Promise<number> {
  const rows = getDb().prepare(`SELECT id, topic, format, platforms, research, product_id FROM slots
    WHERE research LIKE '%"auto":{"on":true%' AND status NOT IN ('scheduled','posted') ORDER BY date`).all() as Row[];
  let did = 0;
  for (const r of rows) {
    const research = parse(r.research);
    const auto = autoOf(research);
    if (!auto.on) continue;
    const facts = factsOf(r);
    /* Something failed: research or captions that ChatGPT did not finish, a picture that did not
       come back, or a step that threw. Starting the clock again is what "Try again" does; here it
       is done twice by itself before a person is asked. */
    if (auto.error || facts.research === "failed" || facts.copy === "failed" || facts.render === "failed") {
      const failed = getDb().prepare(`SELECT MAX(at) AS at FROM (
        SELECT MAX(updated_at) AS at FROM research_jobs WHERE slot_id = ? AND status = 'failed'
        UNION ALL SELECT MAX(updated_at) FROM render_jobs WHERE slot_id = ? AND status = 'failed'
        UNION ALL SELECT updated_at FROM slots WHERE id = ? AND ? = 1)`).get(r.id, r.id, r.id, auto.error ? 1 : 0) as { at: string | null };
      if (retryNow(auto.retries || 0, Date.parse(failed.at || ""), Date.now())) {
        patchResearch(r.id, { auto: { on: true, since: now(), by: auto.by || "", retries: (auto.retries || 0) + 1 } });
        did++;
      }
      continue;
    }
    const plan = nextAuto(facts);
    for (const action of plan.actions) {
      try {
        if (action === "research") await startResearch(r.id);
        if (action === "angle") {
          const a = (research.angles as { angle?: string; message?: string }[])[0];
          patchResearch(r.id, { angle: String(a.angle || ""), message: String(a.message || "") });
        }
        if (action === "copy") startCopy(r.id);
        if (action === "save_copy") saveCaptions(r.id);
        if (action === "pictures") {
          const products = getDb().prepare("SELECT id, name, color, tags, source_path AS path FROM products ORDER BY created_at").all() as (Product & { tags?: string })[];
          const match = matchProduct(`${r.topic} ${research.angle || ""} ${research.message || ""}`, products);
          await call("POST", `/api/slots/${r.id}/iterate`, { count: 2, provider: "chatgpt", product_id: r.product_id || match?.id || defaultProduct(products, r.topic)?.id });
        }
        did++;
      } catch (e) {
        // said once on the post, not retried every twenty seconds
        patchResearch(r.id, { auto: { ...autoOf(parse(rowOf(r.id)?.research || "")), error: (e as Error).message.slice(0, 300) } });
        break;
      }
    }
  }
  return did;
}

function saveCaptions(id: string) {
  const db = getDb();
  const r = rowOf(id);
  if (!r) return;
  const drafts = (parse(r.research).copy_drafts || {}) as Record<string, Caption | Caption[]>;
  for (const p of list(r.platforms)) {
    if (db.prepare("SELECT id FROM slot_content WHERE slot_id = ? AND platform = ? AND TRIM(caption) != ''").get(id, p)) continue;
    const c = pickCaption(p, drafts[p]);
    if (!c) continue;
    db.prepare("DELETE FROM slot_content WHERE slot_id = ? AND platform = ? AND post_id IS NULL").run(id, p);
    db.prepare("INSERT INTO slot_content (id, slot_id, platform, caption, meta, scheduled_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, '', ?, ?)")
      .run(newId(), id, p, c.caption, JSON.stringify({ hashtags: c.hashtags || "", title: c.title || "" }), now(), now());
  }
}
