import { getDb, now, newId } from "@/lib/db";
import { listUsers, type User } from "@/lib/auth";
import { can, type Can } from "@/lib/roles";
import { dueNotes, sameNotice, type DueTask } from "@/lib/duenotes";

/* Telling a person something needs them.

   A notification is a row: who it is for, what happened, and where to go about it. The page
   asks for new ones every few seconds and shows each as a pop-up — inside Traction always, and
   as a desktop or phone notification when the person has allowed it.

   Two ways in. Things that happen at a moment — work assigned to you — notify as they happen.
   Things that are true for a while — a routine waiting on someone, work due tomorrow — are
   found by the worker's sweep, and the dedupe key makes sure each is said once, not every
   twenty seconds for as long as it stays true. */

export type Note = { id: string; user_id: string; kind: string; title: string; body: string; link: string; created_at: string; read_at: string };

/* To one person, several, or everyone holding a grant. Returns how many were actually new. */
export function notify(to: string | string[] | { can: Can }, n: { kind: string; title: string; body?: string; link?: string; dedupe?: string }): number {
  const users = listUsers().filter((u) => u.active);
  const ids = typeof to === "string" ? [to] : Array.isArray(to) ? to : users.filter((u) => can(u, to.can)).map((u) => u.id);
  const ins = getDb().prepare(`INSERT OR IGNORE INTO notifications (id, user_id, kind, title, body, link, dedupe, created_at)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  /* Yesterday's copy of the same daily notice is out of date once today's is here. */
  const family = sameNotice(n.dedupe || "");
  const replace = getDb().prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at = '' AND dedupe <> ? AND substr(dedupe, 1, ?) = ?");
  let made = 0;
  for (const id of new Set(ids.filter(Boolean))) {
    const added = ins.run(newId(), id, n.kind, n.title.slice(0, 160), (n.body || "").slice(0, 600), n.link || "", n.dedupe || "", now()).changes;
    if (added && family) replace.run(now(), id, n.dedupe, family.length, family);
    made += added;
  }
  return made;
}

export function myNotes(user: Pick<User, "id">, opts: { since?: string; limit?: number } = {}): { notes: Note[]; unread: number } {
  const db = getDb();
  const notes = (opts.since
    ? db.prepare("SELECT * FROM notifications WHERE user_id = ? AND created_at > ? ORDER BY created_at DESC LIMIT ?").all(user.id, opts.since, opts.limit ?? 30)
    // a reminder from an earlier day that has been read, or replaced, has nothing left to say
    : db.prepare("SELECT * FROM notifications WHERE user_id = ? AND NOT (kind IN ('due', 'alert') AND read_at <> '' AND created_at < ?) ORDER BY read_at <> '', created_at DESC LIMIT ?").all(user.id, now().slice(0, 10), opts.limit ?? 30)) as Note[];
  const unread = (db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at = ''").get(user.id) as { n: number }).n;
  return { notes, unread };
}

export function markRead(user: Pick<User, "id">, ids?: string[]): number {
  const db = getDb();
  if (!ids) return db.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at = ''").run(now(), user.id).changes;
  const st = db.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND id = ? AND read_at = ''");
  return ids.reduce((n, id) => n + st.run(now(), user.id, id).changes, 0);
}

/* The Alerts tab has a switch for "due today" and for "late" (see alerts.ts, which keeps them
   as alert_<key> = "off"). Read straight from settings so this file does not import that one. */
const alertOff = (db: ReturnType<typeof getDb>, key: string): boolean =>
  Boolean(key) && (db.prepare("SELECT value FROM settings WHERE key = ?").get(`alert_${key}`) as { value: string } | undefined)?.value === "off";

/* Notices that have stopped being true are marked read, never deleted: a reminder about an earlier
   day, a routine that is no longer waiting, a failure from more than two days ago, and work that has
   since been finished. What is left unread is what still needs somebody. */
function tidy(db: ReturnType<typeof getDb>, today: string) {
  const recent = new Date(Date.now() - 2 * 86400000).toISOString();
  db.prepare("UPDATE notifications SET read_at = ? WHERE read_at = '' AND kind IN ('due', 'alert') AND created_at < ?").run(now(), today); // said again today if still true
  db.prepare("UPDATE notifications SET read_at = ? WHERE read_at = '' AND dedupe LIKE 'wait:%' AND substr(dedupe, 6) NOT IN (SELECT id FROM workflow_runs WHERE status = 'waiting')").run(now());
  db.prepare("UPDATE notifications SET read_at = ? WHERE read_at = '' AND dedupe LIKE 'fail:%' AND created_at < ?").run(now(), recent);
  db.prepare("UPDATE notifications SET read_at = ? WHERE read_at = '' AND dedupe LIKE 'triage:%' AND substr(dedupe, 8) NOT IN (SELECT id FROM tasks WHERE status NOT IN ('done', 'dropped'))").run(now());
}

/* The sweep: things that have become true, each said once. Run by the worker. */
export function sweepNotifications(): number {
  const db = getDb();
  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  let made = 0;

  // a routine has stopped and is waiting for a person
  for (const r of db.prepare(`SELECT r.id, w.name FROM workflow_runs r JOIN workflows w ON w.id = r.workflow_id WHERE r.status = 'waiting'`).all() as { id: string; name: string }[]) {
    made += notify({ can: "manage" }, { kind: "routine", title: `${r.name} is waiting for you`, body: "A step needs a person before the routine can carry on.", link: "/automation?tab=workflows", dedupe: `wait:${r.id}` });
  }
  // a routine failed in the last day
  for (const r of db.prepare(`SELECT r.id, w.name FROM workflow_runs r JOIN workflows w ON w.id = r.workflow_id
                              WHERE r.status = 'failed' AND r.started_at > ?`).all(new Date(Date.now() - 86400000).toISOString()) as { id: string; name: string }[]) {
    made += notify({ can: "manage" }, { kind: "routine", title: `${r.name} failed`, body: "Open Workflows to see which step and why.", link: "/automation?tab=workflows", dedupe: `fail:${r.id}` });
  }
  // work due tomorrow, and work that is late, to whoever has it
  const logins = new Set(listUsers().filter((u) => u.active).map((u) => u.id));
  const theirs = new Map<string, DueTask[]>();
  for (const t of db.prepare(`SELECT id, title, assignee_id, end_date FROM tasks
                              WHERE assignee_id <> '' AND status NOT IN ('done', 'dropped') AND end_date <> '' AND end_date <= ? ORDER BY end_date`).all(tomorrow) as (DueTask & { assignee_id: string })[]) {
    // somebody without a login has no bell; alerts.ts tells whoever hands the work out
    if (logins.has(t.assignee_id)) theirs.set(t.assignee_id, [...(theirs.get(t.assignee_id) || []), t]);
  }
  for (const [who, tasks] of theirs) {
    for (const n of dueNotes(tasks, today)) {
      if (alertOff(db, n.rule)) continue; // switched off on the Alerts tab
      made += notify(who, { kind: "due", title: n.title, body: n.body, link: "/work", dedupe: n.dedupe });
    }
  }
  tidy(db, today);
  // the online copy stopped updating
  try {
    const last = JSON.parse((db.prepare("SELECT value FROM settings WHERE key = 'turso_last'").get() as { value: string } | undefined)?.value || "null") as { ok: boolean; at: string; error?: string } | null;
    if (last && !last.ok) made += notify({ can: "manage" }, { kind: "system", title: "The online copy couldn't update", body: last.error || "", link: "/settings", dedupe: `mirror:${today}` });
  } catch { /* nothing to say */ }
  return made;
}
