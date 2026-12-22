import { getDb, isHomeBrand, now } from "@/lib/db";
import { SKILLS, USE_LABEL, originalFor, playbookText, skillByKey, skillsAsked, skillsFor, tidySkill, type Skill, type SkillGroup } from "@/lib/skillbook";

/* The skills as this brand has them: the original, unless somebody has rewritten it. Only the
   rewritten ones are stored, in the brand's own database, so an improved original still reaches
   every brand that never touched it. */

type Edit = { key: string; body: string; by: string; updated_at: string };
export type SkillView = { key: string; name: string; what: string; group: SkillGroup; used_for: string[]; body: string; edited: boolean; by: string; updated_at: string };

const ready = new WeakSet<object>();
function table() {
  const db = getDb();
  if (!ready.has(db)) {
    db.exec("CREATE TABLE IF NOT EXISTS skill_edits (key TEXT PRIMARY KEY, body TEXT NOT NULL, by TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL)");
    ready.add(db);
  }
  return db;
}
const edits = () => new Map((table().prepare("SELECT * FROM skill_edits").all() as Edit[]).map((e) => [e.key, e]));

function bodies(list: Skill[]): { name: string; body: string }[] {
  const mine = edits();
  const home = isHomeBrand();
  return list.map((s) => ({ name: s.name, body: mine.get(s.key)?.body || originalFor(s, home) || "" })).filter((s) => s.body);
}

/* What goes in front of a job of this kind. Empty for work that has no skill. */
export const playbook = (use: string): string => playbookText(bodies(skillsFor(use, isHomeBrand())), use);
/* The Home box also brings in the specialists its question asks for. */
export const playbookForQuestion = (question: string): string => playbookText(bodies([...skillsFor("ask", isHomeBrand()), ...skillsAsked(question)]), "ask");

export function listSkills(): SkillView[] {
  const mine = edits();
  const home = isHomeBrand();
  return SKILLS.filter((s) => originalFor(s, home) !== undefined).map((s) => {
    const e = mine.get(s.key);
    return {
      key: s.key, name: s.name, what: s.what, group: s.group, used_for: s.uses.length ? s.uses.map((u) => USE_LABEL[u]) : ["Questions on Home that ask for it"],
      body: e?.body || (originalFor(s, home) as string), edited: Boolean(e), by: e?.by || "", updated_at: e?.updated_at || "",
    };
  });
}

/* Returns a message for the person when it cannot be saved, and nothing when it was. */
export function saveSkill(key: string, raw: unknown, by: string): string {
  const s = skillByKey(key);
  const original = s && originalFor(s, isHomeBrand());
  if (!s || original === undefined) return "That skill is not here any more.";
  const { text, error } = tidySkill(raw);
  if (error) return error;
  if (text === original) { resetSkill(key); return ""; }
  table().prepare(`INSERT INTO skill_edits (key, body, by, updated_at) VALUES (?, ?, ?, ?)
                   ON CONFLICT(key) DO UPDATE SET body = excluded.body, by = excluded.by, updated_at = excluded.updated_at`).run(key, text, by, now());
  return "";
}
export function resetSkill(key: string) { table().prepare("DELETE FROM skill_edits WHERE key = ?").run(key); }
