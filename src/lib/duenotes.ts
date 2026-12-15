/* What the bell says about work that is due or late.

   A late task used to be announced again every morning for as long as it stayed late, one line
   each: twelve old tasks were twelve new lines a day, and a bell with 800 unread lines is a bell
   nobody opens. Now a task is named when it falls due and once when it becomes late; after that
   the day gets one line with the count. No imports, so a test can read it. */

export type DueTask = { id: string; title: string; end_date: string };
export type DueNote = { rule: "task_due" | "task_late" | ""; title: string; body: string; dedupe: string };

const plus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export const named = (titles: string[]) => `${titles.slice(0, 3).join(" · ")}${titles.length > 3 ? ` · and ${titles.length - 3} more` : ""}`;

export function dueNotes(tasks: DueTask[], today: string): DueNote[] {
  const out: DueNote[] = [];
  const yesterday = plus(today, -1);
  const old: DueTask[] = [];
  for (const t of tasks) {
    if (!t.end_date || t.end_date > plus(today, 1)) continue;
    if (t.end_date >= today) {
      const now = t.end_date === today;
      out.push({ rule: now ? "task_due" : "", title: `${now ? "Due today" : "Due tomorrow"}: ${t.title}`, body: "", dedupe: `due:${t.id}:${t.end_date}${now ? ":today" : ""}` });
    } else if (t.end_date === yesterday) {
      out.push({ rule: "task_late", title: `Late: ${t.title}`, body: "It was due yesterday.", dedupe: `late:${t.id}:${t.end_date}` });
    } else old.push(t);
  }
  if (old.length) {
    out.push({ rule: "task_late", title: old.length === 1 ? `Still late: ${old[0].title}` : `${old.length} tasks are still late`, body: old.length === 1 ? `It was due ${old[0].end_date}.` : named(old.map((t) => t.title)), dedupe: `late:all:${today}` });
  }
  return out;
}

/* "alert:nothing_scheduled:2026-12-15" and the one from the day before are the same notice said
   on two days. The new one replaces the old, so the part before the date is what they share. */
export const sameNotice = (dedupe: string): string => /^(.+:)\d{4}-\d{2}-\d{2}$/.exec(dedupe)?.[1] || "";
