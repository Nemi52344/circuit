import type Database from "better-sqlite3";
import { getDb, currentBrand, newId, now } from "@/lib/db";
import { listTasks } from "@/lib/books";
import { people } from "@/lib/inbox";
import { readQuestion, askScore, askExcerpt, type AskIntent } from "@/lib/askparse";

/* The box at the top of Home: ask Traction anything.

   A question is answered twice. First, at once, with what Traction itself holds: the tasks on
   the Work board, the calendar, the posts, what we know, the documents and the library. Those
   are looked up in the database and cost nothing. Then, when it is ready, with an answer
   written by Claude on this computer's own sign-in (or by the agent team's assistant when the
   team is the chosen engine), which is handed the question and a short summary of those
   matches so it talks about this company's real work rather than marketing in general.

   The written answer can take a minute or more, so it is never waited for inside the request.
   The question is saved, the matches go back straight away, and the page asks again every few
   seconds until the answer has landed. If no AI is connected the matches still stand, and the
   message says so in plain words.

   The written answer is a conversation with the model itself, not with a character: it is told
   to answer as it would in its own chat, and it is handed the whole workspace (see briefing)
   so that it knows the company it is talking about.

   Money is deliberately not searched: salaries, opex and the P&L are for the Admin only, and
   this box is on everybody's front page. The briefing adds them when the Admin is asking. */

export type AskMatch = {
  kind: "task" | "slot" | "post" | "knowledge" | "document" | "file";
  title: string;
  /* One short line under the title: who, when, what state. */
  meta: string;
  href: string;
};
export type AskStatus = "thinking" | "done" | "failed" | "none";
export type AskMessage = {
  id: string; thread_id: string; question: string; matches: AskMatch[];
  answer: string; status: AskStatus; note: string; by: string; created_at: string;
};
type Row = Omit<AskMessage, "matches"> & { matches: string; user_id: string; context: string; updated_at: string };

/* The table is made here rather than in the migrations, once for each brand's database. */
const ready = new WeakSet<Database.Database>();
function table(db: Database.Database = getDb()): Database.Database {
  if (ready.has(db)) return db;
  db.exec(`
    CREATE TABLE IF NOT EXISTS ask_messages (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      user_id TEXT NOT NULL DEFAULT '',
      question TEXT NOT NULL,
      matches TEXT NOT NULL DEFAULT '[]',
      context TEXT NOT NULL DEFAULT '',
      answer TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'thinking',
      note TEXT NOT NULL DEFAULT '',
      by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ask_messages_thread ON ask_messages (thread_id, created_at);
  `);
  ready.add(db);
  return db;
}

/* Answers being written right now, in this process. A question still marked "thinking" that is
   not in here was cut off by a restart, and is told so instead of spinning for ever. */
declare global {
  // eslint-disable-next-line no-var
  var __circuitAsking: Set<string> | undefined;
}
const asking = (): Set<string> => (global.__circuitAsking ??= new Set<string>());

const dayLabel = (iso: string) => {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400_000);
const list = (raw: string): string[] => { try { const v = JSON.parse(raw || "[]"); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
const like = (words: string[], cols: string[]) => ({
  sql: words.map(() => `(${cols.map((c) => `LOWER(${c}) LIKE ?`).join(" OR ")})`).join(" OR "),
  args: words.flatMap((w) => cols.map(() => `%${w}%`)),
});

/* Rows that pass the question's filters (a date, lateness, a platform), narrowed to the ones
   that also hold its words whenever any of them do. With a filter and no word hit the filter
   stands on its own — "What is planned for December?" has no word worth searching for. */
function pick<T>(rows: T[], filtered: boolean, score: (r: T) => number, max: number): T[] {
  const scored = rows.map((r) => ({ r, s: score(r) }));
  const hits = scored.filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  if (hits.length) return hits.slice(0, max).map((x) => x.r);
  return filtered ? rows.slice(0, max) : [];
}

type Found = { matches: AskMatch[]; context: string };

/* What Traction holds that bears on a question. Everything is read, nothing is written. */
export function searchCircuit(question: string, db: Database.Database = getDb()): Found {
  const today = new Date().toISOString().slice(0, 10);
  const q: AskIntent = readQuestion(question, today);
  const { words, range, late } = q;
  const matches: AskMatch[] = [];
  const lines: string[] = [];
  const add = (m: AskMatch, detail = "") => {
    matches.push(m);
    lines.push(`- [${m.kind}] ${m.title}${m.meta ? ` (${m.meta})` : ""}${detail ? ` — ${detail}` : ""}`);
  };

  /* ---- the Work board ---- */
  const tasks = listTasks();
  const open = tasks.filter((t) => t.status !== "done");
  const names = new Map(people().map((p) => [p.id, p.name]));
  const who = (t: (typeof tasks)[number]) => (t.assignee_id ? names.get(t.assignee_id) || (t.assignee_id.startsWith("member:") ? t.assignee_id.slice(7) : t.owner || "") : t.owner || "");
  const taskFiltered = late || Boolean(range);
  const taskPool = late
    /* Late is late whenever it was due; a week named alongside adds what falls due in it. The
       most recently due come first: those are the ones somebody can still do something about. */
    ? open.filter((t) => t.end_date && (t.end_date < today || (range ? t.end_date >= range.from && t.end_date <= range.to : false)))
        .sort((a, b) => b.end_date.localeCompare(a.end_date))
    : range
      ? tasks.filter((t) => t.end_date >= range.from && t.end_date <= range.to).sort((a, b) => a.end_date.localeCompare(b.end_date))
      : tasks.slice().sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || b.end_date.localeCompare(a.end_date));
  for (const t of pick(taskPool, taskFiltered, (t) => askScore(`${t.title} ${t.notes} ${who(t)} ${t.kind || ""} ${t.area}`, words), 8)) {
    const state = t.status === "done" ? "done"
      : t.end_date && t.end_date < today ? `${daysBetween(t.end_date, today)} day${daysBetween(t.end_date, today) === 1 ? "" : "s"} late`
      : t.end_date === today ? "due today" : `due ${dayLabel(t.end_date)}`;
    add({ kind: "task", title: t.title, meta: [who(t), state, t.priority === "high" ? "urgent" : ""].filter(Boolean).join(" · "), href: "/work" },
      askExcerpt(t.notes || "", words, 140));
  }

  /* ---- the calendar ---- */
  const slotSql = range
    ? db.prepare("SELECT id, date, topic, platforms, format, status, reason FROM slots WHERE date >= ? AND date <= ? ORDER BY date, time").all(range.from, range.to)
    : late
      ? db.prepare("SELECT id, date, topic, platforms, format, status, reason FROM slots WHERE date < ? AND status != 'posted' ORDER BY date DESC LIMIT 200").all(today)
      : db.prepare("SELECT id, date, topic, platforms, format, status, reason FROM slots ORDER BY ABS(julianday(date) - julianday(?)) LIMIT 600").all(today);
  type Slot = { id: string; date: string; topic: string; platforms: string; format: string; status: string; reason: string };
  let slots = slotSql as Slot[];
  if (late && range) slots = slots.filter((s) => s.date < today && s.status !== "posted");
  if (q.platforms.length) slots = slots.filter((s) => list(s.platforms).some((p) => q.platforms.includes(p)));
  for (const s of pick(slots, Boolean(range) || late, (s) => askScore(`${s.topic} ${s.reason} ${s.format}`, words), 8)) {
    add({ kind: "slot", title: s.topic || "No topic yet", meta: [dayLabel(s.date), list(s.platforms).slice(0, 3).join(", "), s.format, s.status].filter(Boolean).join(" · "), href: `/slot/${s.id}` });
  }

  /* ---- posts ---- */
  if (words.length || range) {
    const w = like(words, ["caption", "notes"]);
    const where = [range ? "substr(scheduled_at, 1, 10) >= ? AND substr(scheduled_at, 1, 10) <= ?" : "", words.length && !range ? `(${w.sql})` : ""].filter(Boolean).join(" AND ");
    type Post = { id: string; platform: string; caption: string; notes: string; scheduled_at: string; status: string; slot_id?: string | null };
    let posts: Post[] = [];
    try {
      posts = db.prepare(`SELECT * FROM posts WHERE ${where} ORDER BY scheduled_at DESC LIMIT 200`)
        .all(...(range ? [range.from, range.to] : []), ...(words.length && !range ? w.args : [])) as Post[];
    } catch { posts = []; }
    if (q.platforms.length) posts = posts.filter((p) => q.platforms.includes(p.platform));
    /* A slot already listed says the same thing as its posts. */
    const seen = new Set(matches.filter((m) => m.kind === "slot").map((m) => m.href));
    posts = posts.filter((p) => !(p.slot_id && seen.has(`/slot/${p.slot_id}`)));
    for (const p of pick(posts, Boolean(range) && !matches.some((m) => m.kind === "slot"), (p) => askScore(`${p.caption} ${p.notes}`, words), 5)) {
      add({ kind: "post", title: askExcerpt(p.caption || "A post with no caption yet", words, 90), meta: [p.platform, dayLabel(p.scheduled_at), p.status].filter(Boolean).join(" · "), href: p.slot_id ? `/slot/${p.slot_id}` : "/content" });
    }
  }

  /* ---- what we know, the documents, the library: found by their words alone ---- */
  if (words.length) {
    const k = like(words, ["title", "body", "why", "tags", "kind", "source_name"]);
    type Fact = { id: string; kind: string; title: string; body: string; why: string; tags: string; source_name: string; dated: string; found_at: string };
    const facts = db.prepare(`SELECT id, kind, title, body, why, tags, source_name, dated, found_at FROM knowledge WHERE status = 'live' AND (${k.sql}) ORDER BY found_at DESC LIMIT 300`).all(...k.args) as Fact[];
    for (const f of pick(facts, false, (f) => askScore(`${f.title} ${f.body} ${f.why} ${f.tags} ${f.kind}`, words) + askScore(f.title, words), 6)) {
      add({ kind: "knowledge", title: f.title, meta: [f.kind, f.source_name, f.dated || dayLabel(f.found_at)].filter(Boolean).join(" · "), href: "/knowledge" }, askExcerpt(f.body, words, 220));
    }

    const d = like(words, ["title", "tags", "notes", "kind", "text"]);
    type Doc = { id: string; title: string; kind: string; tags: string; notes: string; text: string; updated_at: string };
    const docs = db.prepare(`SELECT id, title, kind, tags, notes, text, updated_at FROM documents WHERE ${d.sql} ORDER BY updated_at DESC LIMIT 100`).all(...d.args) as Doc[];
    for (const x of pick(docs, false, (x) => askScore(`${x.title} ${x.tags} ${x.notes} ${x.kind} ${x.text}`, words) + askScore(x.title, words), 5)) {
      add({ kind: "document", title: x.title, meta: [x.kind, x.tags].filter(Boolean).join(" · "), href: "/library?tab=brochures" }, askExcerpt(x.text || x.notes, words, 260));
    }

    const f = like(words, ["name"]);
    type Held = { id: string; name: string; mime: string; kind: string; created_at: string };
    const files = db.prepare(`SELECT id, name, mime, kind, created_at FROM files WHERE ${f.sql} ORDER BY created_at DESC LIMIT 100`).all(...f.args) as Held[];
    for (const x of pick(files, false, (x) => askScore(x.name, words), 5)) {
      add({ kind: "file", title: x.name, meta: [x.mime.startsWith("video") ? "video" : x.mime.startsWith("image") ? "picture" : "file", dayLabel(x.created_at)].join(" · "), href: "/library" });
    }
  }

  /* The few figures any answer about "how are we doing" needs, whatever was matched. */
  const week = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
  const ahead = (db.prepare("SELECT COUNT(*) n FROM slots WHERE date >= ? AND date <= ?").get(today, week) as { n: number }).n;
  const head = [
    `Work board: ${open.length} open task${open.length === 1 ? "" : "s"}, ${open.filter((t) => t.end_date && t.end_date < today).length} late, ${open.filter((t) => t.end_date === today).length} due today.`,
    `Calendar: ${ahead} post${ahead === 1 ? "" : "s"} planned in the next seven days.`,
    range ? `The question is about ${range.label} (${range.from} to ${range.to}).` : "",
  ].filter(Boolean).join("\n");
  const context = `${head}\n\n${lines.length ? `Matches:\n${lines.join("\n")}` : "Nothing in Traction matched the words of the question."}`;
  return { matches, context: context.slice(0, 9000) };
}

const toMessage = (r: Row): AskMessage => ({
  id: r.id, thread_id: r.thread_id, question: r.question,
  matches: (() => { try { return JSON.parse(r.matches) as AskMatch[]; } catch { return []; } })(),
  answer: r.answer, status: r.status, note: r.note, by: r.by, created_at: r.created_at,
});

/* A question whose answer was being written when Traction stopped. */
function settle(db: Database.Database, r: Row): Row {
  if (r.status !== "thinking" || asking().has(r.id) || Date.now() - Date.parse(r.created_at) < 5000) return r;
  const note = "Traction was restarted before the answer was finished. Ask again.";
  db.prepare("UPDATE ask_messages SET status = 'failed', note = ?, updated_at = ? WHERE id = ? AND status = 'thinking'").run(note, now(), r.id);
  return { ...r, status: "failed", note };
}

export function getAsk(id: string, userId: string): AskMessage | null {
  const db = table();
  const r = db.prepare("SELECT * FROM ask_messages WHERE id = ? AND user_id = ?").get(id, userId) as Row | undefined;
  return r ? toMessage(settle(db, r)) : null;
}

export function askThread(threadId: string, userId: string): AskMessage[] {
  const db = table();
  const rows = db.prepare("SELECT * FROM ask_messages WHERE thread_id = ? AND user_id = ? ORDER BY created_at LIMIT 60").all(threadId, userId) as Row[];
  return rows.map((r) => toMessage(settle(db, r)));
}

/* Everything Traction holds, written out for the model in one read: the company, the team, the
   Work board, the calendar, what was posted and how it did, the PR and IR tracker, what we
   know, the documents, the daily briefings and what runs by itself. The model is handed this
   with every message, so a conversation can go anywhere in the workspace without the person
   having to name the right words first. Each part stands alone: a table a brand does not have
   yet is simply left out. Money is added for an Admin and for nobody else. */
export function briefing(db: Database.Database, admin: boolean): string {
  const today = new Date().toISOString().slice(0, 10);
  const out: string[] = [];
  const cut = (s: unknown, n: number) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
  const sec = (title: string, fn: () => string[]) => {
    try { const lines = fn().filter(Boolean); if (lines.length) out.push(`## ${title}`, ...lines, ""); } catch { /* this brand has no such table yet */ }
  };
  const all = <T,>(sql: string, ...args: unknown[]) => db.prepare(sql).all(...args) as T[];
  const setting = (key: string) => (db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined)?.value || "";
  const json = <T,>(raw: string, fallback: T): T => { try { return JSON.parse(raw) as T; } catch { return fallback; } };
  const flat = (v: unknown): string => (Array.isArray(v) ? v.map(flat).join("; ") : v && typeof v === "object" ? Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k}: ${flat(x)}`).join("; ") : String(v ?? ""));

  sec("The company", () => {
    const profile = json<Record<string, unknown>>(setting("brand_profile"), {});
    const site = json<{ website?: string }>(setting("brand"), {}).website || "";
    const rivals = json<{ name: string; website?: string }[]>(setting("competitors"), []);
    const plan = setting("content_plan");
    return [
      site ? `Website: ${site}` : "",
      ...Object.entries(profile).map(([k, v]) => `${k}: ${cut(flat(v), 700)}`),
      rivals.length ? `Competitors we watch: ${rivals.map((r) => r.name).join(", ")}` : "",
      plan ? `Posting plan: ${cut(flat(json<unknown>(plan, plan)), 900)}` : "",
    ];
  });
  sec("Content pillars", () => all<{ name: string; description: string; weight: number }>("SELECT name, description, weight FROM pillars ORDER BY weight DESC").map((p) => `- ${p.name}: ${cut(p.description, 200)}`));
  sec("Products", () => all<{ name: string; tags: string }>("SELECT name, tags FROM products ORDER BY name").map((p) => `- ${p.name}${p.tags ? ` (${cut(p.tags, 80)})` : ""}`));

  const names = new Map<string, string>();
  sec("The team", () => people().map((p) => { names.set(p.id, p.name); return `- ${p.name}${p.kinds?.length ? `: takes ${[p.kinds].flat().join(", ")}` : ""}${p.takes_work ? "" : " (not taking work)"}`; }));

  sec("Work board", () => {
    type T = { title: string; notes: string; owner: string; area: string; start_date: string; end_date: string; status: string; progress: number; priority: string; kind: string; assignee_id: string; updated_at: string };
    const rows = all<T>("SELECT title, notes, owner, area, start_date, end_date, status, progress, priority, kind, assignee_id, updated_at FROM tasks ORDER BY end_date");
    const who = (t: T) => names.get(t.assignee_id) || (t.assignee_id?.startsWith("member:") ? t.assignee_id.slice(7) : t.owner) || "nobody yet";
    const line = (t: T) => `- [${t.status}${t.status !== "done" && t.end_date && t.end_date < today ? ", LATE" : ""}] ${cut(t.title, 140)} — ${who(t)}${t.end_date ? `, due ${t.end_date}` : ""}${t.priority === "high" ? ", urgent" : ""}${t.area ? `, ${t.area}` : ""}${t.kind ? `, ${t.kind}` : ""}${t.progress ? `, ${t.progress}% done` : ""}${t.notes ? `. ${cut(t.notes, 160)}` : ""}`;
    const open = rows.filter((t) => t.status !== "done"), done = rows.filter((t) => t.status === "done");
    return [`${open.length} open, ${done.length} done. Today is ${today}.`, ...open.slice(0, 120).map(line), ...(done.length ? ["Done most recently:", ...done.sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 15).map(line)] : [])];
  });

  sec("Content calendar", () => {
    const from = new Date(Date.now() - 21 * 86400_000).toISOString().slice(0, 10);
    return all<{ date: string; time: string; topic: string; platforms: string; format: string; stage: string; status: string; reason: string }>(
      "SELECT date, time, topic, platforms, format, stage, status, reason FROM slots WHERE date >= ? ORDER BY date, time LIMIT 150", from)
      .map((s) => `- ${s.date} ${s.time || ""} · ${cut(s.topic || "no topic yet", 140)} · ${json<string[]>(s.platforms, []).join(", ")} · ${s.format || ""} · ${s.status}${s.stage ? ` (${s.stage})` : ""}${s.reason ? ` · why: ${cut(s.reason, 120)}` : ""}`);
  });

  sec("Our own posts and how they did (Instagram, newest first)", () =>
    all<{ posted_at: string; type: string; caption: string; likes: number; comments: number; reach: number; saved: number; shares: number; verdict: string; verdict_why: string }>(
      "SELECT posted_at, type, caption, likes, comments, reach, saved, shares, verdict, verdict_why FROM own_posts ORDER BY posted_at DESC LIMIT 30")
      .map((p) => `- ${String(p.posted_at).slice(0, 10)} ${p.type}: "${cut(p.caption, 110)}" — reach ${p.reach ?? "?"}, likes ${p.likes ?? "?"}, comments ${p.comments ?? "?"}, saves ${p.saved ?? "?"}, shares ${p.shares ?? "?"}${p.verdict ? `. Verdict: ${p.verdict}${p.verdict_why ? ` (${cut(p.verdict_why, 120)})` : ""}` : ""}`));

  sec("PR & IR tracker (NEMI and the BHAV deal; drafts and ideas are not public)", () => {
    type R = { set_name: string; id: string; data: string };
    const rows = all<R>("SELECT set_name, id, data FROM ir_tracker ORDER BY set_name, pos");
    const of = (set: string) => rows.filter((r) => r.set_name === set).map((r) => ({ id: r.id, ...json<Record<string, string>>(r.data, {}) }) as Record<string, string>);
    const prices = of("prices"), last = prices[prices.length - 1];
    return [
      ...of("facts").map((f) => `- Fact: ${f.id} = ${f.value}${f.as_of ? ` (as of ${f.as_of})` : ""}`),
      last ? `BHAV price history: ${prices.length} trading days, ${prices[0].id} to ${last.id}. Last ten closes: ${prices.slice(-10).map((p) => `${p.id} $${p.close} vol ${p.volume}`).join("; ")}` : "",
      "Posted (live):",
      ...of("events").map((e) => `- ${e.id} ${e.date} ${e.kind}/${e.category}: ${cut(e.title, 160)} — ${cut(e.channel, 60)}; scores retail ${e.retail || "—"}, algo ${e.algo || "—"}, arb ${e.arb || "—"}; stage ${e.stage || "—"}${e.note ? `. Why: ${cut(e.note, 220)}` : ""}`),
      "Drafts in progress:",
      ...of("drafts").map((e) => `- ${e.id} ${e.kind}/${e.category}: ${cut(e.writing, 140)} — status ${e.status || "—"}, owner ${e.owner || "—"}${e.publish_date ? `, publish by ${e.publish_date}` : ""}${e.publish_with ? `, with ${e.publish_with}` : ""}${e.takeaway ? `. Takeaway: ${cut(e.takeaway, 160)}` : ""}${e.note ? `. Notes: ${cut(e.note, 160)}` : ""}`),
      "Ideas not started:",
      ...of("ideas").map((e) => `- ${e.id} ${e.kind}/${e.category}: ${cut(e.writing, 140)}${e.takeaway ? `. Takeaway: ${cut(e.takeaway, 140)}` : ""}${e.note ? `. Needs: ${cut(e.note, 140)}` : ""}`),
      ...of("volume_notes").filter((v) => v.reason).map((v) => `- Heavy volume on ${v.id}: ${cut(v.reason, 160)}`),
    ];
  });

  sec("What we know (research findings)", () => {
    const kinds = all<{ kind: string; n: number }>("SELECT kind, COUNT(*) n FROM knowledge WHERE status = 'live' GROUP BY kind ORDER BY n DESC");
    const latest = all<{ kind: string; title: string; body: string; dated: string; found_at: string; source_name: string }>(
      "SELECT kind, title, body, dated, found_at, source_name FROM knowledge WHERE status = 'live' ORDER BY found_at DESC LIMIT 70");
    return [
      `${kinds.reduce((a, k) => a + k.n, 0)} findings: ${kinds.map((k) => `${k.n} ${k.kind}`).join(", ")}. The newest are below; the ones closest to this message are in the matches above.`,
      ...latest.map((f, i) => `- [${f.kind}] ${cut(f.title, 150)} (${f.dated || String(f.found_at).slice(0, 10)}${f.source_name ? `, ${cut(f.source_name, 40)}` : ""})${i < 25 ? `: ${cut(f.body, 220)}` : ""}`),
    ];
  });

  sec("Documents", () => all<{ title: string; kind: string; tags: string; notes: string }>("SELECT title, kind, tags, notes FROM documents ORDER BY updated_at DESC LIMIT 60")
    .map((d) => `- ${cut(d.title, 120)}${d.kind ? ` (${d.kind})` : ""}${d.tags ? ` · ${cut(d.tags, 60)}` : ""}${d.notes ? ` · ${cut(d.notes, 140)}` : ""}`));

  sec("Daily intelligence briefings", () => all<{ date: string; theme: string; items: string }>("SELECT date, theme, items FROM intel_pdfs ORDER BY date DESC LIMIT 10")
    .map((b) => `- ${b.date}: ${cut(b.theme, 260)}${b.items ? ` (${cut(b.items, 20)} items)` : ""}`));

  sec("Inspiration library", () => {
    const by = all<{ competitor: string; n: number }>("SELECT COALESCE(NULLIF(competitor, ''), 'unnamed') competitor, COUNT(*) n FROM inspirations GROUP BY 1 ORDER BY n DESC LIMIT 12");
    const files = (db.prepare("SELECT COUNT(*) n FROM files").get() as { n: number }).n;
    return [`${by.reduce((a, r) => a + r.n, 0)}+ saved competitor posts: ${by.map((r) => `${r.competitor} ${r.n}`).join(", ")}.`, `${files} files in the library.`];
  });

  sec("What runs by itself", () => [
    ...all<{ name: string; purpose: string; trigger: string; active: number; last_run_at: string | null }>("SELECT name, purpose, trigger, active, last_run_at FROM workflows ORDER BY name")
      .map((w) => `- Workflow "${w.name}" (${w.trigger}${w.active ? "" : ", off"}): ${cut(w.purpose, 140)}${w.last_run_at ? `; last ran ${w.last_run_at.slice(0, 16).replace("T", " ")}` : "; never ran"}`),
    ...all<{ name: string; purpose: string; active: number; last_run: string; last_ok: number | null }>("SELECT name, purpose, active, last_run, last_ok FROM agents ORDER BY name")
      .map((a) => `- Agent "${a.name}"${a.active ? "" : " (off)"}: ${cut(a.purpose, 140)}${a.last_run ? `; last ran ${a.last_run.slice(0, 16).replace("T", " ")}${a.last_ok === 0 ? " and failed" : ""}` : "; never ran"}`),
  ]);

  if (admin) {
    sec("Money (the person asking is the Admin; nobody else is shown this)", () => [
      ...all<{ tool: string; plan: string; monthly_cost: number; currency: string; status: string; billing_day: number; owner: string; used_for: string; ends_on: string }>(
        "SELECT tool, plan, monthly_cost, currency, status, billing_day, owner, used_for, ends_on FROM subscriptions ORDER BY monthly_cost DESC")
        .map((s) => `- Subscription ${s.tool}${s.plan ? ` (${s.plan})` : ""}: ${s.monthly_cost} ${s.currency || ""} a month, ${s.status}${s.billing_day ? `, billed on day ${s.billing_day}` : ""}${s.owner ? `, owner ${s.owner}` : ""}${s.used_for ? `, for ${cut(s.used_for, 80)}` : ""}${s.ends_on ? `, ends ${s.ends_on}` : ""}`),
      ...all<{ name: string; role: string; department: string; monthly_cost: number; kind: string }>("SELECT name, role, department, monthly_cost, kind FROM people ORDER BY name")
        .map((p) => `- ${p.kind || "Person"} ${p.name}${p.role ? `, ${p.role}` : ""}${p.department ? `, ${p.department}` : ""}: ${p.monthly_cost} a month`),
    ]);
  }
  return out.join("\n").slice(0, 70000);
}

function prompt(brand: string, question: string, context: string, earlier: Row[], asJson: boolean): string {
  const today = new Date();
  return [
    "This is a chat. A person is talking to you through the prompt bar of Traction, the workspace their company runs on. Behind that bar there is no character and no script: there is you, the model you actually are.",
    "",
    "So be yourself. Answer exactly as you would in your own chat app: the same judgement, the same range, the same honesty, the same way of talking. Any subject is fine, whether it is their work, a piece of writing, code, a plan, a number, an opinion, or small talk. Think properly, say what you really think, disagree when you disagree, and ask a question back when one is genuinely needed. If you are asked what you are, say truthfully which model you are and that you are answering inside Traction.",
    "",
    `What makes this better than a blank chat is that you know their workspace. Everything below "The workspace" is a live snapshot of what Traction holds for ${brand} right now. Treat it as things you simply know about this person's company, and use it whenever it bears on what they say, without being asked and without announcing where it came from. The company's facts come only from there: do not invent a task, a date, a figure or a name. When the snapshot does not hold something, say so plainly and carry on with what you do know. When the message has nothing to do with the company, just answer it.`,
    "",
    "A few practical things:",
    "- Write in Markdown when it helps: lists, bold, headings, tables and code blocks all show properly. A short reply to a short message is right; a long one when the question deserves it. There is no word limit.",
    "- You may search the web when the question is about the outside world and you need current facts.",
    "- You are only talking. Do not change anything in Traction or on this computer, and do not open or read other files: everything you need is in this brief.",
    `- Today is ${today.toISOString().slice(0, 10)}, a ${today.toLocaleDateString("en-IN", { weekday: "long" })}.`,
    "",
    ...(earlier.length ? ["# The conversation so far", "", ...earlier.flatMap((e) => [`**They said:** ${e.question}`, "", `**You said:** ${e.answer.slice(0, 4000) || "(your answer did not arrive)"}`, ""])] : []),
    "# The workspace",
    "",
    context,
    "",
    "# Their message now",
    "",
    question,
    "",
    asJson ? 'Reply with exactly one JSON object and nothing else: {"answer": "your whole reply, as Markdown, with \\n for new lines"}' : "Reply with your message to them and nothing else.",
  ].join("\n");
}

/* Writes the answer, after the request that asked has already gone back. The database handle
   is the one the question was saved in, so a brand switched in the meantime cannot move it. */
async function write(db: Database.Database, row: Row, brand: string): Promise<void> {
  const set = (status: AskStatus, fields: { answer?: string; note?: string; by?: string }) =>
    db.prepare("UPDATE ask_messages SET status = ?, answer = ?, note = ?, by = ?, updated_at = ? WHERE id = ?")
      .run(status, fields.answer || "", fields.note || "", fields.by || "", now(), row.id);
  try {
    const earlier = (db.prepare("SELECT * FROM ask_messages WHERE thread_id = ? AND id != ? AND status = 'done' ORDER BY created_at DESC LIMIT 10").all(row.thread_id, row.id) as Row[]).reverse();
    /* Claude answers, with the house playbook and a web search and nothing else: it is given no
       way to open a file or run anything, so the workspace snapshot is all it can see. The agent
       team's assistant answers instead when the team is the chosen engine and its app is up. */
    const own = async () => {
      const { claude } = await import("@/lib/linkedin");
      const { playbookForQuestion } = await import("@/lib/skills");
      const said = await claude(playbookForQuestion(row.question) + prompt(brand, row.question, row.context, earlier, false), "WebSearch", 5 * 60 * 1000, ["--tools", "WebSearch", "--strict-mcp-config", "--no-session-persistence"]);
      set("done", { answer: said.trim().slice(0, 12000), by: "Claude" });
    };
    const { textEngine } = await import("@/lib/agentteamengine");
    if (textEngine() !== "agentteam") { await own(); return; }
    const text = prompt(brand, row.question, row.context, earlier, true);
    const { runAgentTeamJson, agentFor, TeamUnreachable } = await import("@/lib/agentteamengine");
    let raw: unknown = null;
    let by = "";
    try {
      const r = await runAgentTeamJson({ id: row.id, kind: "ask" }, text, "A question from the home page", { timeoutMs: 8 * 60 * 1000, pollMs: 3000 });
      raw = r.answer;
      by = r.agent;
    } catch (e) {
      const msg = (e as Error).message || "";
      console.warn(`[ask] the agent team did not answer ${row.id}: ${msg}`);
      if (e instanceof TeamUnreachable) { await own(); return; }
      set("failed", { note: /has no "/.test(msg) ? `The agent team has no ${agentFor("ask")} yet, so nobody could write an answer. What Traction found is above.`
        : /did not answer within/.test(msg) ? `${agentFor("ask")} took too long and the question was withdrawn. What Traction found is above. Ask again, or make the question shorter.`
        : `${agentFor("ask")} could not answer this one. What Traction found is above. The reason is on its task in the agent app.` });
      return;
    }
    const answer = typeof raw === "string" ? raw : typeof (raw as { answer?: unknown } | null)?.answer === "string" ? (raw as { answer: string }).answer : "";
    if (!answer.trim()) throw new Error("the answer came back empty");
    set("done", { answer: answer.trim().slice(0, 12000), by });
  } catch (e) {
    const msg = (e as Error).message || "";
    console.warn(`[ask] no answer for ${row.id}: ${msg}`);
    set("failed", { note: /logged in|log ?in|signed in|not installed/i.test(msg) ? "Claude is not signed in on this computer. Sign in from Settings, then ask again."
      : /took (too long|longer)/i.test(msg) ? "The AI took too long and was stopped. What Traction found is above. Ask again, or make the question shorter."
      : "The AI could not answer this time. What Traction found is above. Ask again in a minute." });
  } finally {
    asking().delete(row.id);
  }
}

/* Save a question, return what Traction holds on it, and start the written answer. */
export function ask(question: string, threadId: string, userId: string, admin = false): AskMessage {
  const db = table();
  const text = question.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 4000);
  if (text.length < 2) throw new Error("Type a question first");
  /* A follow-up belongs to a thread only if that thread is this person's. */
  const mine = threadId && db.prepare("SELECT 1 FROM ask_messages WHERE thread_id = ? AND user_id = ?").get(threadId, userId);
  const thread = mine ? threadId : newId();
  /* "And next week?" means nothing alone, so a follow-up is searched together with the question
     before it when it finds nothing by itself. */
  let found = searchCircuit(text, db);
  if (!found.matches.length && mine) {
    const last = db.prepare("SELECT question FROM ask_messages WHERE thread_id = ? ORDER BY created_at DESC LIMIT 1").get(thread) as { question: string } | undefined;
    if (last) { const wider = searchCircuit(`${last.question} ${text}`, db); if (wider.matches.length) found = wider; }
  }
  const at = now();
  const row: Row = {
    id: newId(), thread_id: thread, user_id: userId, question: text, matches: JSON.stringify(found.matches),
    context: `## Closest to this message\n${found.context}\n\n${briefing(db, admin)}`, answer: "", status: "thinking", note: "", by: "", created_at: at, updated_at: at,
  };
  db.prepare(`INSERT INTO ask_messages (id, thread_id, user_id, question, matches, context, answer, status, note, by, created_at, updated_at)
    VALUES (@id, @thread_id, @user_id, @question, @matches, @context, @answer, @status, @note, @by, @created_at, @updated_at)`).run(row);
  asking().add(row.id);
  const brand = currentBrand().name;
  /* Not awaited: the matches go back now, the answer is collected by the page when it is ready. */
  void write(db, row, brand);
  return toMessage(row);
}
