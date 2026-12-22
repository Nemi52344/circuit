import { getDb } from "@/lib/db";
import { listUsers } from "@/lib/auth";
import { can, type Can } from "@/lib/roles";
import { waitingForSignoff, signedOff } from "@/lib/signoff";
import { readyToApprove } from "@/lib/autopilot";
import { approvalSummary } from "@/lib/approvals";
import { publishWaiting } from "@/lib/agentpublish";
import { teamPicture } from "@/lib/agentteam";
import { textEngine } from "@/lib/agentteamengine";
import { workSteps } from "@/lib/company";
import type { RunStep, Step } from "@/lib/workflows";

/* Everything that has stopped and is waiting for a person, in one list.

   Traction does most of its work by itself, and each place it stops has its own screen: a post
   waits on Content status, a routine on Workflows, an agent's question in the team's app, a
   dead token in Settings. Nobody opens six pages to find out whether they are the hold-up. So
   this reads every one of those places and answers one question — what is waiting for a
   person, for how long, on whom, and where do they go to deal with it.

   It only reads. Each source is gathered on its own, so one that cannot be read (a brand whose
   table is not there yet, the team's app switched off) leaves a note and the rest of the list
   still stands. */

export type HumanKind =
  | "signoff" | "sent_back" | "review" | "publish" | "publish_failed"
  | "routine_waiting" | "routine_failed" | "routine_stuck"
  | "job_failed" | "request_failed" | "unassigned" | "agent" | "connection";

export type HumanItem = {
  id: string;
  kind: HumanKind;
  /* The heading it is counted under on the page. */
  group: string;
  title: string;
  detail: string;
  /* When it started waiting. Empty when the place it came from does not record that. */
  since: string;
  waited_minutes: number | null;
  /* Who it is waiting on, in words. */
  who: string;
  link: string;
  action: string;
  /* The link leaves Traction (the agent team's own app). */
  external: boolean;
  tone: "bad" | "warn";
};

export type AlwaysHuman = { label: string; what: string; who: string; why: string };
export type ManualStep = { routine: string; step: string; note: string };

export type HumanQueue = {
  checked_at: string;
  count: number;
  oldest_minutes: number | null;
  groups: { group: string; count: number }[];
  items: HumanItem[];
  /* Steps that are a person's by design, whatever the queue says today. */
  always: AlwaysHuman[];
  manual_steps: ManualStep[];
  /* What could not be read, said plainly. */
  notes: string[];
};

export const GROUP: Record<HumanKind, string> = {
  signoff: "Sign-off", sent_back: "Sign-off", review: "Sign-off",
  publish: "Publishing", publish_failed: "Publishing",
  routine_waiting: "Routines", routine_failed: "Routines", routine_stuck: "Routines",
  job_failed: "Failed jobs", request_failed: "Work coming in", unassigned: "Work coming in",
  agent: "Agent team", connection: "Connections",
};

/* The wait, in the words somebody would say out loud. */
export function waitedWords(minutes: number | null): string {
  if (minutes === null) return "";
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

const minutesSince = (iso: string): number | null => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? Math.max(0, Math.round((Date.now() - t) / 60000)) : null;
};
const short = (s: string, n = 70) => { const t = (s || "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const parse = <T,>(s: string, fallback: T): T => { try { return JSON.parse(s) as T; } catch { return fallback; } };

/* The people holding a grant, by name: "Gowtham" reads better than "an approver" when there
   are only one or two of them. */
function holders(what: Can, fallback: string): string {
  const names = listUsers().filter((u) => u.active && can(u, what)).map((u) => u.name.split(" ")[0]);
  if (!names.length || names.length > 3) return fallback;
  return names.join(" or ");
}

type Add = (i: Omit<HumanItem, "group" | "waited_minutes" | "external"> & { external?: boolean }) => void;

/* ---- posts: sign-off, review links, the Publish button ---- */

function fromPosts(add: Add) {
  const db = getDb();
  const stamps = new Map((db.prepare("SELECT id, slot_id, created_at, updated_at FROM posts WHERE status != 'posted'").all() as { id: string; slot_id: string | null; created_at: string; updated_at: string }[]).map((r) => [r.id, r]));
  const name = (p: { platform: string; caption: string }) => `${p.platform} post${p.caption ? ` — ${short(p.caption, 60)}` : ""}`;
  /* Sign-off only means something once somebody can give it; with nobody who can approve,
     Traction lets posts through, so nothing is waiting on an approver who does not exist. */
  const anyApprover = listUsers().some((u) => u.active && can(u, "approve"));
  const approver = holders("approve", "An approver");

  if (anyApprover) {
    /* Made by itself and finished: the picture and the words are waiting to be looked at. */
    for (const s of readyToApprove()) {
      add({
        id: `approve:${s.id}`, kind: "signoff", tone: "warn", title: `Ready to approve: ${short(s.topic, 70)}`,
        detail: `Planned for ${s.date}.`, since: s.updated_at, who: approver, link: "/approve", action: "Approve it",
      });
    }
    for (const p of waitingForSignoff()) {
      const st = stamps.get(p.id);
      if (p.signoff?.decision === "rejected") {
        add({
          id: `sent_back:${p.id}`, kind: "sent_back", tone: "warn", title: `Sent back: ${name(p)}`,
          detail: p.blocked_reason, since: p.signoff.decided_at, who: "Whoever made it, to change it",
          link: st?.slot_id ? `/slot/${st.slot_id}` : "/content", action: "Open the post",
        });
        continue;
      }
      add({
        id: `signoff:${p.id}`, kind: "signoff", tone: "warn", title: `Needs sign-off: ${name(p)}`,
        detail: p.stale ? "It was signed off, then edited. It needs another look." : `Planned for ${p.scheduled_at.slice(0, 10)}.`,
        since: p.stale ? (st?.updated_at || p.signoff?.decided_at || "") : (st?.created_at || ""),
        who: approver, link: "/approve", action: "Sign it off",
      });
    }
  }

  /* Signed off, not out. Publishing is a button a person presses, so an approved post whose day
     has come is waiting on that press and on nothing else. */
  const today = new Date().toISOString().slice(0, 10);
  const errors = new Map((db.prepare("SELECT key, value FROM settings WHERE key LIKE 'publish_error_%' AND value <> ''").all() as { key: string; value: string }[]).map((r) => [r.key.slice("publish_error_".length), r.value]));
  for (const p of signedOff()) {
    const st = stamps.get(p.id);
    const failed = errors.get(p.id);
    if (failed) {
      add({
        id: `publish_failed:${p.id}`, kind: "publish_failed", tone: "bad", title: `Did not publish: ${name(p)}`,
        detail: short(failed, 160), since: st?.updated_at || p.signoff?.decided_at || "", who: holders("manage", "A manager"),
        link: "/content", action: "Publish it again",
      });
      continue;
    }
    if (publishWaiting(p.id)) continue; // on its way to LinkedIn: waiting on that, not on a person
    if (p.scheduled_at.slice(0, 10) > today) continue; // its day has not come
    add({
      id: `publish:${p.id}`, kind: "publish", tone: "warn", title: `Ready to publish: ${name(p)}`,
      detail: p.scheduled_at.slice(0, 10) < today ? `Signed off. Its day was ${p.scheduled_at.slice(0, 10)}.` : "Signed off and due today. It goes out when somebody presses Publish.",
      since: p.scheduled_at.slice(0, 10) < today ? p.scheduled_at : (p.signoff?.decided_at || ""), who: holders("manage", "A manager"),
      link: "/approve", action: "Publish it",
    });
  }
}

/* Review links sent to named approvers outside Traction, for the version that is current now. */
function fromReviews(add: Add) {
  const db = getDb();
  const slots = db.prepare("SELECT DISTINCT a.slot_id AS id, s.topic, s.date FROM approvals a JOIN slots s ON s.id = a.slot_id WHERE s.status != 'posted'").all() as { id: string; topic: string; date: string }[];
  for (const s of slots) {
    const sum = approvalSummary(s.id);
    const label = s.topic ? short(s.topic, 60) : `the post for ${s.date}`;
    for (const i of sum.items) {
      if (!i.id || i.stale) continue;
      if (i.status === "pending") {
        add({
          id: `review:${i.id}`, kind: "review", tone: "warn", title: `${i.name} has not answered the review link: ${label}`,
          detail: i.required ? "Their approval is required before this can be scheduled." : "Their approval is optional.",
          since: i.requested_at, who: i.name, link: `/slot/${s.id}`, action: "Open the post",
        });
      } else if (i.status === "changes") {
        add({
          id: `review:${i.id}`, kind: "sent_back", tone: "warn", title: `${i.name} asked for changes: ${label}`,
          detail: short(i.comment, 160), since: i.decided_at, who: "Whoever made it, to change it", link: `/slot/${s.id}`, action: "Open the post",
        });
      }
    }
  }
}

/* ---- routines: stopped for a person, failed, or hung ---- */

function fromRoutines(add: Add) {
  const db = getDb();
  type Row = { id: string; workflow_id: string; status: string; steps: string; started_at: string; finished_at: string | null; name: string };
  const manager = holders("manage", "A manager");

  for (const r of db.prepare(`SELECT r.*, w.name FROM workflow_runs r JOIN workflows w ON w.id = r.workflow_id WHERE r.status = 'waiting' ORDER BY r.started_at`).all() as Row[]) {
    const step = parse<RunStep[]>(r.steps, []).find((s) => s.status === "waiting");
    add({
      id: `routine_waiting:${r.id}`, kind: "routine_waiting", tone: "warn", title: `${r.name} stopped at “${step?.title || "a step for you"}”`,
      detail: "The routine carries on when you say this step is done.", since: step?.waiting_since || r.started_at, who: "You",
      link: "/automation?tab=workflows", action: "Carry on",
    });
  }

  /* A failure matters while it is the last thing that happened. Once the routine has run
     cleanly again the old failure is history, not something waiting for anybody. */
  for (const r of db.prepare(`
    SELECT r.*, w.name FROM workflow_runs r JOIN workflows w ON w.id = r.workflow_id
    WHERE w.active = 1 AND r.status = 'failed'
      AND r.started_at = (SELECT MAX(x.started_at) FROM workflow_runs x WHERE x.workflow_id = r.workflow_id)`).all() as Row[]) {
    const step = parse<RunStep[]>(r.steps, []).find((s) => s.status === "failed");
    add({
      id: `routine_failed:${r.id}`, kind: "routine_failed", tone: "bad", title: `${r.name} failed${step ? ` at “${step.title}”` : ""}`,
      detail: short(step?.error || "Open Workflows to see which step and why.", 160), since: r.finished_at || r.started_at, who: manager,
      link: "/automation?tab=workflows", action: "See what happened",
    });
  }

  const cut = new Date(Date.now() - 20 * 60000).toISOString();
  for (const r of db.prepare(`SELECT r.*, w.name FROM workflow_runs r JOIN workflows w ON w.id = r.workflow_id WHERE r.status = 'running' AND r.started_at < ?`).all(cut) as Row[]) {
    add({
      id: `routine_stuck:${r.id}`, kind: "routine_stuck", tone: "warn", title: `${r.name} has been running a long time`,
      detail: "It may be stuck. After an hour Traction calls it failed by itself.", since: r.started_at, who: manager,
      link: "/automation?tab=workflows", action: "Look at it",
    });
  }
}

/* ---- the queue: writing and pictures that failed ---- */

const JOB_WORDS: Record<string, string> = {
  research: "Research for a post", ideas: "Post ideas", topics: "Topic choices", copy: "Captions", slides: "Carousel slides",
  postercopy: "Poster wording", brand: "Brand profile", onboard: "Study of a new brand",
};

function fromJobs(add: Add) {
  const db = getDb();
  const manager = holders("manage", "A manager");
  const since = new Date(Date.now() - 60 * 86400000).toISOString();
  /* A failed job that was asked for again and then worked is not waiting for anybody. */
  const text = db.prepare(`
    SELECT j.id, j.slot_id, j.kind, j.error, j.updated_at, s.topic FROM research_jobs j LEFT JOIN slots s ON s.id = j.slot_id
    WHERE j.status = 'failed' AND j.updated_at > ?
      AND NOT EXISTS (SELECT 1 FROM research_jobs n WHERE n.kind = j.kind AND n.slot_id = j.slot_id AND n.status != 'failed' AND n.created_at > j.created_at)
    ORDER BY j.updated_at`).all(since) as { id: string; slot_id: string; kind: string; error: string; updated_at: string; topic: string | null }[];
  for (const j of text) {
    add({
      id: `job_failed:text:${j.id}`, kind: "job_failed", tone: "bad", title: `${JOB_WORDS[j.kind] || "A writing job"} failed${j.topic ? `: ${short(j.topic, 50)}` : ""}`,
      detail: short(j.error || "No reason was recorded.", 160), since: j.updated_at, who: manager,
      link: j.slot_id ? `/slot/${j.slot_id}` : "/slots", action: "Try it again",
    });
  }
  const pics = db.prepare(`
    SELECT j.id, j.slot_id, j.error, j.updated_at, s.topic FROM render_jobs j LEFT JOIN slots s ON s.id = j.slot_id
    WHERE j.status IN ('failed', 'error') AND j.updated_at > ?
      AND NOT EXISTS (SELECT 1 FROM render_jobs n WHERE COALESCE(n.slot_id, '') = COALESCE(j.slot_id, '') AND COALESCE(n.slide_id, '') = COALESCE(j.slide_id, '')
                        AND n.status NOT IN ('failed', 'error') AND n.created_at > j.created_at)
    ORDER BY j.updated_at`).all(since) as { id: string; slot_id: string | null; error: string; updated_at: string; topic: string | null }[];
  for (const j of pics) {
    add({
      id: `job_failed:picture:${j.id}`, kind: "job_failed", tone: "bad", title: `A picture failed${j.topic ? `: ${short(j.topic, 50)}` : ""}`,
      detail: short(j.error || "No reason was recorded.", 160), since: j.updated_at, who: manager,
      link: j.slot_id ? `/slot/${j.slot_id}` : "/studio", action: "Draw it again",
    });
  }
}

/* ---- work coming in: messages that could not be read, tasks nobody has ---- */

function fromWork(add: Add) {
  const db = getDb();
  const manager = holders("manage", "A manager");
  for (const r of db.prepare("SELECT id, sender, subject, body, error, updated_at FROM requests WHERE status = 'failed' ORDER BY updated_at").all() as { id: string; sender: string; subject: string; body: string; error: string; updated_at: string }[]) {
    add({
      id: `request_failed:${r.id}`, kind: "request_failed", tone: "bad", title: `Could not read a work request${r.sender ? ` from ${r.sender}` : ""}: ${short(r.subject || r.body, 50)}`,
      detail: short(r.error || "It was not turned into tasks.", 160), since: r.updated_at, who: manager, link: "/work", action: "Read it yourself",
    });
  }
  for (const t of db.prepare("SELECT id, title, end_date, created_at FROM tasks WHERE assignee_id = '' AND status NOT IN ('done', 'dropped') ORDER BY created_at").all() as { id: string; title: string; end_date: string; created_at: string }[]) {
    add({
      id: `unassigned:${t.id}`, kind: "unassigned", tone: "warn", title: `Nobody has this task: ${short(t.title, 70)}`,
      detail: t.end_date ? `Due ${t.end_date}.` : "No due date.", since: t.created_at, who: `${manager}, to give it to someone`, link: "/work", action: "Give it to someone",
    });
  }
}

/* ---- the agent team: tasks blocked or handed back, and approvals it has asked for ---- */

async function fromTeam(add: Add, notes: string[]) {
  const team = await teamPicture();
  if (!team.online) {
    // Traction does the work itself unless the team is chosen, so a closed app is only news then
    if (textEngine() === "agentteam") notes.push("The agent team's app is not running on this computer, so anything its agents are waiting on is not shown here.");
    return;
  }
  for (const a of team.approvals) {
    add({
      id: `agent:approval:${a.id}`, kind: "agent", tone: "warn", title: `The agent team asks for approval: ${short(a.title, 70)}`,
      detail: short(a.summary, 160), since: a.asked, who: "You", link: a.link, action: "Answer in the team's app", external: true,
    });
  }
  for (const t of team.waiting) {
    add({
      id: `agent:task:${t.id}`, kind: "agent", tone: t.status === "blocked" ? "bad" : "warn",
      title: `${t.owner || "An agent"} is ${t.status === "blocked" ? "blocked" : "waiting for your review"}: ${short(t.title, 70)}`,
      detail: t.ref ? `Task ${t.ref} in the team's app.` : "", since: t.updated, who: "You", link: t.link, action: "Open the task", external: true,
    });
  }
}

/* ---- connections: what Health already says a person has to fix ---- */

async function fromHealth(add: Add) {
  /* Loaded here, not at the top: health starts the worker, and the worker is what calls this. */
  const { healthReport } = await import("@/lib/health");
  const h = await healthReport();
  const manager = holders("manage", "A manager");
  /* Broken things always; a warning only where waiting makes it worse (a sign-in or a token
     about to run out). A missing optional connection is not something stopped. */
  const urgent = new Set(["chatgpt", "meta"]);
  for (const c of h.checks) {
    if (c.key === "jobs") continue; // the queue is listed job by job above
    if (c.state !== "bad" && !(c.state === "warn" && urgent.has(c.key))) continue;
    add({
      id: `connection:${c.key}`, kind: "connection", tone: c.state === "bad" ? "bad" : "warn", title: `${c.label} needs attention`,
      detail: c.detail, since: "", who: manager, link: c.fix?.href || "/automation", action: c.fix?.label || "Open Health",
    });
  }
}

/* ---- what is a person's job by design ---- */

const WHY: Record<string, string> = {
  people: "Always a person. Traction will not do this by itself.",
  ask: "Only happens when somebody gives the agent the task.",
};

export function alwaysHuman(): AlwaysHuman[] {
  return workSteps().filter((s) => s.mode === "people" || s.mode === "ask")
    .map((s) => ({ label: s.label, what: s.what, who: s.who, why: WHY[s.mode] || "" }));
}

/* Steps drawn into a routine as "you": the routine stops there every time, on purpose. */
export function manualSteps(): ManualStep[] {
  const rows = getDb().prepare("SELECT name, steps FROM workflows WHERE active = 1 ORDER BY name").all() as { name: string; steps: string }[];
  return rows.flatMap((w) => parse<Step[]>(w.steps, []).filter((s) => s.kind === "you").map((s) => ({ routine: w.name, step: s.title, note: s.note || "" })));
}

/* `outside: false` leaves out the two sources that leave this process (the team's app and the
   live connection checks), for a caller that only wants what the database says. */
export async function humanQueue(opts: { outside?: boolean } = {}): Promise<HumanQueue> {
  const items: HumanItem[] = [];
  const notes: string[] = [];
  const add: Add = (i) => {
    items.push({ ...i, external: Boolean(i.external), group: GROUP[i.kind], waited_minutes: minutesSince(i.since) });
  };
  const safe = (what: string, fn: () => void) => {
    try { fn(); } catch (e) { console.warn(`[humanqueue] ${what}: ${(e as Error).message}`); notes.push(`${what} could not be read just now.`); }
  };
  safe("Sign-off and publishing", () => fromPosts(add));
  safe("Review links", () => fromReviews(add));
  safe("Routines", () => fromRoutines(add));
  safe("Failed jobs", () => fromJobs(add));
  safe("Work coming in", () => fromWork(add));
  if (opts.outside !== false) {
    await fromTeam(add, notes).catch(() => { notes.push("The agent team's app did not answer, so its waiting tasks are not shown here."); });
    await fromHealth(add).catch((e: Error) => { console.warn(`[humanqueue] health: ${e.message}`); notes.push("The connection checks could not be run just now."); });
  }

  /* Longest wait first; things with no recorded start go last, broken before merely waiting. */
  items.sort((a, b) => {
    if (a.waited_minutes === null && b.waited_minutes === null) return a.tone === b.tone ? 0 : a.tone === "bad" ? -1 : 1;
    if (a.waited_minutes === null) return 1;
    if (b.waited_minutes === null) return -1;
    return b.waited_minutes - a.waited_minutes;
  });

  const counts = new Map<string, number>();
  for (const i of items) counts.set(i.group, (counts.get(i.group) || 0) + 1);
  const waits = items.map((i) => i.waited_minutes).filter((m): m is number => m !== null);
  let always: AlwaysHuman[] = [];
  let manual: ManualStep[] = [];
  safe("The list of steps that are always a person's", () => { always = alwaysHuman(); manual = manualSteps(); });
  return {
    checked_at: new Date().toISOString(),
    count: items.length,
    oldest_minutes: waits.length ? Math.max(...waits) : null,
    groups: [...counts.entries()].map(([group, count]) => ({ group, count })),
    items, always, manual_steps: manual, notes,
  };
}
