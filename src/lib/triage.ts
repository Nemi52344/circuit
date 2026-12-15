import { getDb, now } from "@/lib/db";
import { runChatGptJson, codexPath } from "@/lib/chatgpt";
import { people, signals, isMember } from "@/lib/inbox";
import { pick, guessKind, isKind, kindLabel, KIND_KEYS, type Person } from "@/lib/allocate";
import { notify } from "@/lib/notify";

/* ChatGPT reading the work somebody typed, and giving it to a person.

   Two boxes on the Work page did very different things with the same words. "Paste a message"
   went to ChatGPT, which found the tasks in it and gave each one to somebody. "Tasks" - the box
   people actually type into - did not: each line became a task titled exactly as typed, with a
   kind guessed from keywords, due today, belonging to nobody. So "Brochures ppts for different
   industry x services" was filed as "Other", due today, unassigned, and sat there.

   This is the second box catching up with the first. The task still appears the instant you
   press Enter, because waiting four minutes for ChatGPT before a card shows up would be a much
   worse thing than a card that improves a moment later. ChatGPT then reads what you typed,
   works out what kind of job it is, when it is really due, how urgent it is, and who on the
   team should do it - and says why, in the task's own reason line.

   It never invents a person. ChatGPT names somebody; this checks that name against the team
   and falls back to the ranking in allocate.ts, which knows who has actually been doing this
   kind of work, when the name does not match anybody. */

export type Triaged = {
  id: string;
  title?: string;
  kind?: string;
  due?: string;
  priority?: string;
  person?: string;
  why?: string;
};

export const WAITING = 0;
export const LOOKED_AT = 1;
export const COULD_NOT = 2;

type Row = { id: string; title: string; notes: string; end_date: string; plan_key: string };

/* Tasks waiting to be read. Oldest first: work typed an hour ago should not wait behind work
   typed a second ago. */
export function pendingTriage(limit = 12): Row[] {
  return getDb()
    .prepare("SELECT id, title, notes, end_date, plan_key FROM tasks WHERE triaged = ? ORDER BY created_at LIMIT ?")
    .all(WAITING, limit) as Row[];
}

export function countPending(): number {
  return (getDb().prepare("SELECT COUNT(*) n FROM tasks WHERE triaged = ?").get(WAITING) as { n: number }).n;
}

/* Who can take work, and what they are known for, in the words the prompt needs. */
export function teamLines(team: Person[]): string[] {
  return team.map((p) => {
    const does = p.kinds.length ? p.kinds.map((k) => kindLabel(k)).join(", ") : "anything";
    return `${p.name} — does: ${does}`;
  });
}

export function triagePrompt(tasks: Row[], team: Person[], today: string): string {
  const lines = teamLines(team);
  return `You are sorting work for the marketing team of BNC Motors (electric two-wheelers, India).

Today is ${today}.

${lines.length ? `The team, and what each person does:\n${lines.join("\n")}` : "Nobody on the team is set up to take work yet, so leave \"person\" empty on every task."}

Somebody typed these straight into the work board, quickly and in their own shorthand. Read each one properly.

${tasks.map((t, i) => `${i + 1}. id=${t.id}\n   typed: ${t.title}${t.notes ? `\n   notes: ${t.notes.slice(0, 400)}` : ""}`).join("\n")}

Return JSON only: {"tasks":[{"id":"…","title":"…","kind":"…","due":"YYYY-MM-DD","priority":"high|normal|low","person":"a name from the team above, or empty","why":"one short clause saying why that person"}]}

Rules:
- One entry per id given, with that exact id. Change nothing else.
- title: what was meant, as a doable instruction starting with a verb. Keep the person's own words and names where they are clear — do not invent a brief they did not ask for. "Brochures ppts for different industry x services" means "Make brochure decks for each industry we serve".
- If you cannot tell what was meant, keep the typed words as the title. Never turn a task into "clarify" or "check what this means" — that is not work, and it loses what was actually written.
- kind: exactly one of ${KIND_KEYS.join(", ")}.
- due: a working date after today unless the text gives one. Judge it by the size of the job — a poster is days, a set of decks is weeks. Never put everything on today.
- If the task names a month, a week or an occasion, the date must fall inside it. "November posts" are due in November, never in December. Work for a date already past is due as soon as it can be done, not a month later.
- priority: high only if the words say urgent, today, ASAP or similar. Most work is normal.
- person: only a name from the team above, and only when that person's work genuinely fits. Empty is a fine answer, and is the right one if the team list is empty or nobody fits.
- why: plain and specific — "does the print work", "asked for by name". Not "best fit".`;
}

/* ChatGPT's answer, kept only where it is usable. Anything it says that is not a real id, a
   real kind or a real date is dropped rather than written — a wrong kind is worse than the
   keyword guess, because it looks considered. */
export function cleanTriage(raw: unknown, ids: string[], today: string): Triaged[] {
  const list = (raw as { tasks?: unknown[] })?.tasks;
  if (!Array.isArray(list)) return [];
  const want = new Set(ids);
  const seen = new Set<string>();
  const out: Triaged[] = [];
  for (const item of list) {
    const t = item as Record<string, unknown>;
    const id = String(t.id || "");
    if (!want.has(id) || seen.has(id)) continue;
    seen.add(id);
    const title = String(t.title || "").trim().slice(0, 140);
    const kind = String(t.kind || "");
    const due = String(t.due || "");
    const priority = String(t.priority || "");
    out.push({
      id,
      title: title.length > 2 ? title : undefined,
      kind: isKind(kind) ? kind : undefined,
      /* a date, and a date that has not already gone */
      due: /^\d{4}-\d{2}-\d{2}$/.test(due) && due >= today ? due : undefined,
      priority: ["high", "normal", "low"].includes(priority) ? priority : undefined,
      person: String(t.person || "").trim().slice(0, 80) || undefined,
      why: String(t.why || "").trim().slice(0, 120) || undefined,
    });
  }
  return out;
}

/* A name ChatGPT gave, matched to a real person. Exact first, then first name, because it will
   say "Gowtham" for "Gowtham Raj". Never a guess at two characters. */
export function matchPerson(name: string, team: Person[]): Person | null {
  const n = name.trim().toLowerCase();
  if (n.length < 2) return null;
  return (
    team.find((p) => p.name.toLowerCase() === n) ||
    team.find((p) => p.name.toLowerCase().split(/\s+/)[0] === n) ||
    team.find((p) => n.split(/\s+/)[0] === p.name.toLowerCase().split(/\s+/)[0]) ||
    null
  );
}

/* One pass. Reads a batch, applies what came back, and marks each task looked at so it is not
   read twice. Returns how many it got through. */
export async function runTriage(limit = 8): Promise<number> {
  const waiting = pendingTriage(limit);
  if (!waiting.length) return 0;
  const db = getDb();
  const mark = (id: string, state: number) => db.prepare("UPDATE tasks SET triaged = ? WHERE id = ?").run(state, id);

  if (!codexPath()) {
    /* No ChatGPT on this computer. The tasks keep what the keyword rule gave them; marking
       them stops a queue building up for a reader that is never going to come. */
    for (const t of waiting) mark(t.id, COULD_NOT);
    return 0;
  }

  const today = new Date().toISOString().slice(0, 10);
  const team = people();
  let answer: Triaged[];
  try {
    const raw = await runChatGptJson(triagePrompt(waiting, team, today), { search: false, timeoutMs: 4 * 60 * 1000, retryOnTimeout: false });
    answer = cleanTriage(raw, waiting.map((t) => t.id), today);
  } catch (e) {
    console.warn(`[triage] ChatGPT could not read ${waiting.length} task(s): ${(e as Error).message}`);
    /* Left waiting, not failed: a timeout now is not a reason to leave the work mis-sorted for
       good. The next pass tries again. */
    return 0;
  }

  const sig = signals();
  let changed = 0;
  for (const t of waiting) {
    const a = answer.find((x) => x.id === t.id);
    if (!a) { mark(t.id, COULD_NOT); continue; }

    const kind = a.kind || guessKind(`${a.title || t.title} ${t.notes}`);
    /* ChatGPT names somebody; the team list decides whether that is a person. When it is not -
       or when it named nobody - the ranking picks, because it knows who has actually been
       doing this kind of work. */
    const named = a.person ? matchPerson(a.person, team) : null;
    const chosen = named
      ? { id: named.id, name: named.name }
      : pick(kind, team, sig, []).choice;
    const why = named && a.why
      ? `ChatGPT: ${a.why}`
      : named
        ? `ChatGPT chose ${named.name}`
        : chosen
          ? `${pick(kind, team, sig, []).reason} · ChatGPT read the task`
          : team.length
            ? "ChatGPT read this; nobody on the team fits it yet"
            : "ChatGPT read this; nobody is set up to take work yet";

    const sets: string[] = ["triaged = ?", "kind = ?", "assign_reason = ?", "updated_at = ?"];
    const vals: unknown[] = [LOOKED_AT, kind, why, now()];
    /* Not the title of a task the content plan owns. Two other places match those rows by
       their wording: fillWork rebuilds the month from the calendar, and syncWork closes work
       Traction raised once it is no longer suggested - and that one marks a task done. A title
       this rewrote could drift out of the first net and into the second, so the plan keeps its
       own wording and ChatGPT sets everything else. */
    if (a.title && !t.plan_key) { sets.push("title = ?"); vals.push(a.title); }
    if (a.due) { sets.push("end_date = ?"); vals.push(a.due); }
    if (a.priority) { sets.push("priority = ?"); vals.push(a.priority); }
    sets.push("assignee_id = ?", "owner = ?");
    vals.push(chosen?.id || "", chosen?.name || "");
    db.prepare(`UPDATE tasks SET ${sets.join(", ")} WHERE id = ?`).run(...vals, t.id);
    changed += 1;

    if (chosen && !isMember(chosen.id)) {
      notify(chosen.id, {
        kind: "assigned",
        title: `New work for you: ${(a.title || t.title).slice(0, 100)}`,
        body: `${kindLabel(kind)}${a.due ? ` · due ${a.due}` : ""}${a.priority === "high" ? " · urgent" : ""}`,
        link: "/work",
        dedupe: `triage:${t.id}`,
      });
    }
  }
  return changed;
}
