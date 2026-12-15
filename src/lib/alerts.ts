import { getDb, getSetting, setSetting, now } from "@/lib/db";
import { listUsers } from "@/lib/auth";
import { can, type Can } from "@/lib/roles";
import { notify } from "@/lib/notify";
import { humanQueue, waitedWords, type HumanItem } from "@/lib/humanqueue";

/* Basic alerts: a short, fixed list of things worth being told about, each with one switch.

   They are raised through the bell that already exists — the same pop-up, the same list — so
   there is nothing new to learn and nowhere new to look. Every alert carries a dedupe key with
   the day in it: one item is said once a day for as long as it stays true, not on every pass.

   The switches are kept per brand in settings, and a rule with nothing saved is on. */

export type AlertKey = "task_due" | "task_late" | "signoff_waiting" | "failed" | "connection" | "nothing_scheduled" | "waiting_long";
export type AlertRule = { key: AlertKey; name: string; what: string; to: string };

export const ALERT_RULES: AlertRule[] = [
  { key: "task_due", name: "A task is due today", what: "On the morning it is due.", to: "Whoever has the task" },
  { key: "task_late", name: "A task has gone late", what: "Once a day, for as long as it stays late.", to: "Whoever has the task" },
  { key: "signoff_waiting", name: "A post has waited more than a day for sign-off", what: "So nothing sits unread in the sign-off column.", to: "People who can sign off" },
  { key: "failed", name: "A job or a publish failed", what: "Writing, a picture, a work request, or a post that did not go out.", to: "Managers" },
  { key: "connection", name: "A connection needs attention", what: "A sign-in that dropped, a token about to run out, a backup that stopped.", to: "Managers" },
  { key: "nothing_scheduled", name: "Nothing is scheduled for the next 3 days", what: "Before the calendar runs dry, not after.", to: "Managers" },
  { key: "waiting_long", name: "Something has waited on a person for more than 2 days", what: "Anything on the Needs a person list that nobody has dealt with.", to: "Managers" },
];

const settingKey = (key: string) => `alert_${key}`;
const isRule = (key: string): key is AlertKey => ALERT_RULES.some((r) => r.key === key);
export const alertOn = (key: AlertKey): boolean => getSetting(settingKey(key)) !== "off";
export function setAlert(key: string, on: boolean) {
  if (!isRule(key)) throw new Error("There is no alert by that name");
  setSetting(settingKey(key), on ? "on" : "off");
}

/* ---- when to look ---- */

const EVERY_MS = 30 * 60 * 1000;
const LAST = "alerts_last";
type Last = { at: string; raised: number; error?: string };
export function lastAlertRun(): Last | null {
  try { return JSON.parse(getSetting(LAST) || "null") as Last | null; } catch { return null; }
}
export const alertsDue = (): boolean => {
  const last = lastAlertRun();
  return !last || Date.now() - new Date(last.at).getTime() > EVERY_MS;
};

/* ---- raising them ---- */

/* More than this many of one kind for one person and they get a single line with the count
   instead: forty pop-ups saying "late" teach somebody to ignore the bell. */
const MANY = 5;

type One = { title: string; body?: string; link: string; dedupe: string };
type Batch = { kind: string; link: string; digest: (n: number) => { title: string; body: string }; digestKey: string };

function raise(to: string | { can: Can }, items: One[], batch: Batch, many = MANY): number {
  if (!items.length) return 0;
  if (items.length > many) {
    const d = batch.digest(items.length);
    return notify(to, { kind: batch.kind, title: d.title, body: d.body, link: batch.link, dedupe: batch.digestKey });
  }
  return items.reduce((n, i) => n + notify(to, { kind: batch.kind, title: i.title, body: i.body || "", link: i.link, dedupe: i.dedupe }), 0);
}

const names = (items: One[]) => `${items.slice(0, 3).map((i) => i.title.replace(/^(Late|Due today): /, "")).join(" · ")}${items.length > 3 ? ` · and ${items.length - 3} more` : ""}`;

function taskAlerts(today: string): Record<"task_due" | "task_late", number> {
  const out = { task_due: 0, task_late: 0 };
  const dueOn = alertOn("task_due");
  const lateOn = alertOn("task_late");
  if (!dueOn && !lateOn) return out;
  const logins = new Set(listUsers().filter((u) => u.active).map((u) => u.id));
  const rows = getDb().prepare(`SELECT id, title, assignee_id, end_date FROM tasks
    WHERE status NOT IN ('done', 'dropped') AND end_date <> '' AND end_date <= ? ORDER BY end_date`).all(today) as { id: string; title: string; assignee_id: string; end_date: string }[];

  /* A task goes to whoever has it when they can sign in. One held by a team member without a
     login, or by nobody, has no bell to ring — so it goes to the people who hand work out. */
  const theirs = { task_due: [] as One[], task_late: [] as One[] };
  for (const t of rows) {
    // whoever can sign in is told by the bell's own sweep (notify.ts), in the same words
    if (logins.has(t.assignee_id)) continue;
    const late = t.end_date < today;
    const rule = late ? "task_late" : "task_due";
    if (late ? !lateOn : !dueOn) continue;
    const one: One = late
      ? { title: `Late: ${t.title}`, body: `It was due ${t.end_date}.`, link: "/work", dedupe: `late:${t.id}:${today}` }
      : { title: `Due today: ${t.title}`, link: "/work", dedupe: `due:${t.id}:${t.end_date}` };
    theirs[rule].push({ ...one, body: `${one.body ? `${one.body} ` : ""}${t.assignee_id ? `With ${t.assignee_id.replace(/^member:/, "")}, who has no login.` : "Nobody has it."}` });
  }
  for (const rule of ["task_due", "task_late"] as const) {
    out[rule] += raise({ can: "manage" }, theirs[rule], {
      kind: "due", link: "/work", digestKey: `alert:${rule}:many:${today}`,
      digest: (n) => ({
        title: rule === "task_late" ? `${n} tasks are late` : `${n} tasks are due today`,
        body: `Their owners have no login, or nobody has them: ${names(theirs[rule])}`,
      }),
    }, rule === "task_late" ? 1 : MANY);
  }
  return out;
}

function nothingScheduled(today: string): number {
  const until = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const n = (getDb().prepare("SELECT COUNT(*) AS n FROM posts WHERE status != 'posted' AND substr(scheduled_at, 1, 10) BETWEEN ? AND ?").get(today, until) as { n: number }).n;
  if (n) return 0;
  return notify({ can: "manage" }, {
    kind: "alert", title: "Nothing is scheduled to post in the next 3 days",
    body: "No post is lined up between today and three days from now.", link: "/content", dedupe: `alert:nothing_scheduled:${today}`,
  });
}

const asOne = (i: HumanItem, rule: string, today: string): One => ({
  title: i.title, body: [i.waited_minutes !== null ? `Waiting ${waitedWords(i.waited_minutes)}.` : "", i.detail].filter(Boolean).join(" "),
  /* A link into the team's app cannot be opened from the bell, so the bell goes to the list. */
  link: i.external ? "/automation?tab=human" : i.link, dedupe: `alert:${rule}:${i.id}:${today}`,
});

export type AlertRun = { at: string; raised: number; by_rule: Record<string, number> };

/* Look at everything once and say what is new. Safe to call as often as you like: the dedupe
   keys make a second call on the same day raise nothing. */
export async function runAlerts(): Promise<AlertRun> {
  const today = new Date().toISOString().slice(0, 10);
  const by: Record<string, number> = {};
  const count = (rule: AlertKey, n: number) => { by[rule] = (by[rule] || 0) + n; };

  const tasks = taskAlerts(today);
  count("task_due", tasks.task_due);
  count("task_late", tasks.task_late);
  if (alertOn("nothing_scheduled")) count("nothing_scheduled", nothingScheduled(today));

  const wantQueue = alertOn("signoff_waiting") || alertOn("failed") || alertOn("connection") || alertOn("waiting_long");
  if (wantQueue) {
    /* The connection checks go out to ChatGPT and Meta; they are only run when somebody wants
       to hear about them. */
    const q = await humanQueue({ outside: alertOn("connection") || alertOn("waiting_long") });
    const many = (rule: AlertKey, list: HumanItem[], words: (n: number) => string): Batch => ({
      kind: "alert", link: "/automation?tab=human", digestKey: `alert:${rule}:many:${today}`,
      digest: (n) => ({ title: words(n), body: names(list.map((i) => asOne(i, rule, today))) }),
    });
    const told = new Set<string>();
    const send = (rule: AlertKey, to: { can: Can }, list: HumanItem[], words: (n: number) => string) => {
      if (!alertOn(rule)) return;
      /* An item said under one rule is not said again under a broader one. */
      const fresh = list.filter((i) => !told.has(i.id));
      fresh.forEach((i) => told.add(i.id));
      count(rule, raise(to, fresh.map((i) => asOne(i, rule, today)), many(rule, fresh, words)));
    };
    const over = (i: HumanItem, days: number) => i.waited_minutes !== null && i.waited_minutes > days * 1440;

    send("signoff_waiting", { can: "approve" }, q.items.filter((i) => i.kind === "signoff" && over(i, 1)), (n) => `${n} posts have waited more than a day for sign-off`);
    /* A failed routine is left out: the bell's own sweep already says so the moment it fails. */
    send("failed", { can: "manage" }, q.items.filter((i) => i.kind === "job_failed" || i.kind === "publish_failed" || i.kind === "request_failed"), (n) => `${n} jobs failed`);
    send("connection", { can: "manage" }, q.items.filter((i) => i.kind === "connection"), (n) => `${n} connections need attention`);
    send("waiting_long", { can: "manage" }, q.items.filter((i) => over(i, 2) && i.kind !== "routine_failed"), (n) => `${n} things have waited on a person for more than 2 days`);
  }

  const raised = Object.values(by).reduce((a, b) => a + b, 0);
  const run = { at: now(), raised, by_rule: by };
  setSetting(LAST, JSON.stringify({ at: run.at, raised }));
  return run;
}

/* Called by the worker. The time is written first, so a pass that throws waits its half hour
   like any other instead of trying again every twenty seconds. */
export async function alertsPass(): Promise<AlertRun | null> {
  if (!alertsDue()) return null;
  setSetting(LAST, JSON.stringify({ at: now(), raised: 0 }));
  try {
    return await runAlerts();
  } catch (e) {
    setSetting(LAST, JSON.stringify({ at: now(), raised: 0, error: (e as Error).message.slice(0, 200) }));
    console.warn(`[alerts] ${(e as Error).message}`);
    return null;
  }
}

/* ---- the panel ---- */

export type RaisedAlert = { title: string; body: string; link: string; at: string; to: string[] };

/* The last alerts raised, one line each however many people were told. */
export function recentAlerts(limit = 20): RaisedAlert[] {
  const rows = getDb().prepare(`
    SELECT title, body, link, MAX(created_at) AS at, GROUP_CONCAT(user_id) AS users
    FROM notifications WHERE kind IN ('alert', 'due')
    GROUP BY CASE WHEN dedupe <> '' THEN dedupe ELSE id END
    ORDER BY at DESC LIMIT ?`).all(limit) as { title: string; body: string; link: string; at: string; users: string }[];
  const nameOf = new Map(listUsers().map((u) => [u.id, u.name]));
  return rows.map((r) => ({
    title: r.title, body: r.body, link: r.link, at: r.at,
    to: [...new Set((r.users || "").split(","))].map((id) => nameOf.get(id) || id.replace(/^member:/, "")).filter(Boolean),
  }));
}

export function alertsPicture() {
  return {
    rules: ALERT_RULES.map((r) => ({ ...r, on: alertOn(r.key) })),
    recent: recentAlerts(20),
    last: lastAlertRun(),
    managers: listUsers().filter((u) => u.active && can(u, "manage")).map((u) => u.name),
  };
}
