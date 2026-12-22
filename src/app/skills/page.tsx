"use client";
import { useEffect, useState } from "react";
import { api, postJson, fmtDay } from "@/lib/api";
import { Empty, Pill, useToast } from "@/components/ui";
import { SKILL_GROUPS, SKILL_MAX } from "@/lib/skillbook";
import type { SkillView } from "@/lib/skills";
import "./skills.css";

/* Every playbook the AI works by, readable and editable. A change counts from the next job. */
export default function SkillsPage() {
  const [list, setList] = useState<SkillView[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { push, view } = useToast();

  useEffect(() => { api<{ skills: SkillView[] }>("/api/skills").then((r) => setList(r.skills)).catch((e: Error) => setError(e.message)); }, []);

  const current = list?.find((s) => s.key === open);
  const changed = current !== undefined && draft !== null && draft.trim() !== current.body.trim();
  const pick = (key: string) => {
    if (changed && !confirm("Leave without saving your changes?")) return;
    setDraft(null);
    setOpen(open === key ? "" : key);
  };
  const send = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    try {
      setList((await postJson<{ skills: SkillView[] }>("/api/skills", body)).skills);
      setDraft(null);
      push(done, "ok");
    } catch (e) { push((e as Error).message, "bad"); } finally { setBusy(false); }
  };

  if (error) return <Empty title="The skills could not be opened" hint={error} />;
  if (!list) return <p className="muted">Loading…</p>;

  return (
    <div className="stack sk">
      {view}
      <div className="page-head">
        <div>
          <h1>Skills</h1>
          <p className="lede">How the AI does each kind of work here. It reads the matching skills before every job. Change one and the next job follows it.</p>
        </div>
      </div>
      {SKILL_GROUPS.map((g) => {
        const mine = list.filter((s) => s.group === g);
        return mine.length ? (
          <section key={g} className="sk-group">
            <h2>{g}</h2>
            {mine.map((s) => {
              const on = s.key === open;
              return (
                <article key={s.key} className={`sk-item ${on ? "on" : ""}`}>
                  <button type="button" className="sk-head" aria-expanded={on} onClick={() => pick(s.key)}>
                    <span><strong>{s.name}</strong><small>{s.what}</small></span>
                    {s.edited ? <Pill tone="ok">Changed</Pill> : null}
                    <span className="sk-arrow" aria-hidden="true">{on ? "−" : "+"}</span>
                  </button>
                  {on ? (
                    <div className="sk-body">
                      <p className="small muted">Used for: {s.used_for.join(", ")}.{s.edited ? ` Changed${s.by ? ` by ${s.by}` : ""} on ${fmtDay(s.updated_at)}.` : ""}</p>
                      {draft === null ? <div className="sk-text">{s.body}</div> : (
                        <textarea className="textarea sk-edit" aria-label={s.name} value={draft} maxLength={SKILL_MAX} onChange={(e) => setDraft(e.target.value)} />
                      )}
                      <div className="actions">
                        {draft === null ? <button type="button" className="btn small primary" onClick={() => setDraft(s.body)}>Edit</button> : (
                          <>
                            <button type="button" className="btn small primary" disabled={busy || !changed} onClick={() => send({ key: s.key, body: draft }, "Saved. The next job follows it")}>{busy ? "Saving…" : "Save"}</button>
                            <button type="button" className="btn small" disabled={busy} onClick={() => setDraft(null)}>Cancel</button>
                          </>
                        )}
                        {s.edited && draft === null ? <button type="button" className="btn small" disabled={busy} onClick={() => { if (confirm(`Put "${s.name}" back to the original? Your changes to it are removed.`)) send({ key: s.key, reset: true }, "Back to the original"); }}>Back to the original</button> : null}
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </section>
        ) : null;
      })}
      <p className="small muted">Publishing is not a skill. Nothing goes out until a person signs a post off and presses Publish, and no wording here can change that.</p>
    </div>
  );
}
