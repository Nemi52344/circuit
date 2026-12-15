/* Which waiting jobs may start now. Imports nothing, so the rule can be tested on its own.

   A lane is whoever does the work: one agent, or ChatGPT. Each lane takes one job at a time,
   and different lanes run side by side, so captions no longer wait behind somebody else's
   research. What must still happen in order does: nothing starts while the brand itself is
   being read, and a post's captions wait for that same post's research. */

export type LaneJob = { id: string; kind: string; slot_id?: string | null; brand: string };
export type LaneRun = LaneJob & { lane: string };

export const ORDER = ["onboard", "brand", "ideas", "topics", "research", "slides", "postercopy", "copy"];
const FOUNDATION = ["onboard", "brand"];
/* Each running agent is a program of its own on this computer, so there is a ceiling. */
export const MAX_TOGETHER = 3;

const rank = (kind: string) => { const i = ORDER.indexOf(kind); return i < 0 ? ORDER.length : i; };

/* Is there unfinished work this job has to come after? */
function heldBack(job: LaneJob, others: LaneJob[]): boolean {
  return others.some((o) => o.id !== job.id && o.brand === job.brand && rank(o.kind) < rank(job.kind)
    && (FOUNDATION.includes(o.kind) || (Boolean(job.slot_id) && o.slot_id === job.slot_id)));
}

/* `queued` is oldest first. Returns the jobs to start, each with its lane. */
export function pickJobs(queued: LaneJob[], running: LaneRun[], laneOf: (kind: string) => string, max = MAX_TOGETHER): LaneRun[] {
  const waiting = queued.filter((j) => !running.some((r) => r.id === j.id));
  const unfinished = [...waiting, ...running];
  const taken = new Set(running.map((r) => r.lane));
  const start: LaneRun[] = [];
  for (const j of [...waiting].sort((a, b) => rank(a.kind) - rank(b.kind))) {
    if (running.length + start.length >= max) break;
    const lane = laneOf(j.kind);
    if (taken.has(lane) || heldBack(j, unfinished)) continue;
    taken.add(lane);
    start.push({ id: j.id, kind: j.kind, slot_id: j.slot_id, brand: j.brand, lane });
  }
  return start;
}
