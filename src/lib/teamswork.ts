import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getDb, getSetting, setSetting, now, isHomeBrand } from "@/lib/db";
import { saveTask } from "@/lib/books";
import { profiles, addMember } from "@/lib/inbox";
import { guessKind } from "@/lib/allocate";

/* Work that lives on the Teams board.

   The marketing team keeps its list in Microsoft Teams (the Planner board in the Marketing
   channel). Traction does not sign in to Microsoft: a copy of the board is written to one file
   on this computer — by the assistant, through the Outlook connection already made in Zapier —
   and each worker pass that finds a newer file brings the Work page in line with it.

   Teams is the truth for these tasks: the title, the person, the due date and how far along it
   is are taken from the board every time. A task is matched on its Teams id (plan_key
   "teams:<id>"), so reading the same board twice never lists anything twice. A task removed
   from the board is left here, marked in its notes, rather than deleted — deleting is a
   person's decision. */

export const TEAMS_FILE = path.join(os.homedir(), "paper-content", "teams", "board.json");

export type TeamsTask = {
  id: string; title: string; bucket: string; percent: number; priority: number;
  due: string | null; created: string; completed: string | null; people: string[];
};
export type TeamsBoard = { plan: string; read_at: string; tasks: TeamsTask[] };

const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : "");
/* Planner counts 0-10 with low numbers urgent: 1 urgent, 3 important, 5 medium, 9 low. */
const priorityOf = (n: number) => (n <= 3 ? "high" : n >= 9 ? "low" : "normal");
/* The board's column, as one of the Tracker's five. */
const stageOf = (bucket: string) => (/backlog/i.test(bucket) ? "backlog" : /plan/i.test(bucket) ? "planning" : /execut|doing|progress/i.test(bucket) ? "executing" : /monitor|control/i.test(bucket) ? "monitoring" : /clos|done|complete/i.test(bucket) ? "closing" : "");
const statusOf = (t: TeamsTask) => (t.percent >= 100 ? "done" : /monitor|block|hold/i.test(t.bucket) ? "blocked" : t.percent > 0 || /execut|doing|progress/i.test(t.bucket) ? "doing" : "planned");

/* The person on the Teams card, found on Traction's team by first name; somebody who is not on
   it yet is added as a member, the same way a name typed on the Work page would be. */
function personFor(name: string): { id: string; name: string } | null {
  const first = name.replace(/[-–(].*$/, "").trim().split(/[\s.]+/)[0]?.toLowerCase();
  if (!first) return null;
  const find = () => profiles().find((p) => p.name.trim().split(/[\s.]+/)[0].toLowerCase() === first);
  let p = find();
  if (!p) {
    try { addMember(name.replace(/\s*[-–(].*$/, "").trim()); } catch { /* already there under another spelling */ }
    p = find();
  }
  return p ? { id: p.user_id, name: p.name } : null;
}

export function importTeamsBoard(board: TeamsBoard): { added: number; changed: number; total: number } {
  const db = getDb();
  let added = 0, changed = 0;
  const seen = new Set<string>();
  for (const t of board.tasks) {
    if (!t.id || !t.title?.trim()) continue;
    const key = `teams:${t.id}`;
    seen.add(key);
    const who = t.people.map(personFor).find(Boolean) || null;
    const start = day(t.created) || now().slice(0, 10);
    /* A card with no due date is not late: it runs to the end of this month, and moves on
       with the month until somebody gives it a date in Teams. */
    const monthEnd = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    const end = day(t.due) || (t.percent >= 100 ? day(t.completed) || start : monthEnd);
    const notes = [
      `From the Teams board "${board.plan}" · column: ${t.bucket || "none"}${t.due ? "" : " · no due date set in Teams"}`,
      t.people.length > 1 ? `Also on it: ${t.people.slice(1).join(", ")}` : "",
    ].filter(Boolean).join("\n");
    const want = {
      title: t.title.trim().slice(0, 140), owner: who?.name || "", start_date: start < end ? start : end, end_date: end,
      status: statusOf(t), progress: Math.max(0, Math.min(100, Math.round(t.percent))), priority: priorityOf(t.priority), stage: stageOf(t.bucket),
    };
    const have = db.prepare("SELECT id, title, owner, start_date, end_date, status, progress, priority, stage, notes FROM tasks WHERE plan_key = ?").get(key) as
      | (typeof want & { id: string; notes: string }) | undefined;
    if (!have) {
      const made = saveTask({ ...want, notes, area: "marketing", doable_by: "person", plan_key: key });
      db.prepare("UPDATE tasks SET assignee_id = ?, kind = ?, assign_reason = ?, priority = ?, stage = ?, triaged = 1 WHERE id = ?")
        .run(who?.id || "", guessKind(want.title), who ? `Assigned to ${who.name} on the Teams board` : "Nobody is on this card in Teams", want.priority, want.stage, made.id);
      added++;
      continue;
    }
    const differs = (Object.keys(want) as (keyof typeof want)[]).some((k) => have[k] !== want[k]);
    /* What a person wrote under the first line of the notes here is theirs and is kept. */
    const kept = have.notes.split("\n").filter((l) => !l.startsWith("From the Teams board") && !l.startsWith("Also on it:") && !l.startsWith("No longer on the Teams board")).join("\n").trim();
    const nextNotes = [notes, kept].filter(Boolean).join("\n");
    if (!differs && nextNotes === have.notes) continue;
    db.prepare("UPDATE tasks SET title = ?, owner = ?, assignee_id = ?, start_date = ?, end_date = ?, status = ?, progress = ?, priority = ?, stage = ?, notes = ?, updated_at = ? WHERE id = ?")
      .run(want.title, want.owner, who?.id || "", want.start_date, want.end_date, want.status, want.progress, want.priority, want.stage, nextNotes, now(), have.id);
    changed++;
  }
  /* Gone from the board: said so on the card, once, and otherwise left alone. */
  for (const r of db.prepare("SELECT id, plan_key, notes FROM tasks WHERE plan_key LIKE 'teams:%' AND status <> 'done'").all() as { id: string; plan_key: string; notes: string }[]) {
    if (seen.has(r.plan_key) || r.notes.includes("No longer on the Teams board")) continue;
    db.prepare("UPDATE tasks SET notes = ?, updated_at = ? WHERE id = ?").run(`No longer on the Teams board (checked ${day(board.read_at)})\n${r.notes}`, now(), r.id);
    changed++;
  }
  return { added, changed, total: board.tasks.length };
}

export type TeamsWork = { plan: string; read_at: string; total: number; file: boolean };

export function teamsWorkStatus(): TeamsWork | null {
  try { return JSON.parse(getSetting("teams_work_last") || "null"); } catch { return null; }
}

/* One look at the file. Only BNC's board is fed from Teams; another brand's Work page is its own. */
export function checkTeamsWork(): { added: number; changed: number; total: number } | null {
  if (!isHomeBrand() || !fs.existsSync(TEAMS_FILE)) return null;
  const stamp = String(fs.statSync(TEAMS_FILE).mtimeMs);
  if (getSetting("teams_work_seen") === stamp) return null;
  const board = JSON.parse(fs.readFileSync(TEAMS_FILE, "utf8").replace(/^﻿/, "")) as TeamsBoard;
  if (!Array.isArray(board.tasks)) throw new Error("The Teams board file has no tasks in it");
  const r = importTeamsBoard(board);
  setSetting("teams_work_seen", stamp);
  setSetting("teams_work_last", JSON.stringify({ plan: board.plan, read_at: board.read_at, total: r.total, file: true }));
  return r;
}
