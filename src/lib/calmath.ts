/* Small pure rules shared by the Calendar and Listening pages. No imports, so the tests can run
   them on their own. */

export type PlanSlot = { id: string; date: string; time: string; topic: string; status: string };

/* The planned pieces the calendar should draw beside the real posts.

   A piece that already has a post is left out: the post is the thing on the calendar then. A day
   that has passed without ever getting a topic is left out too, because nothing was planned on it
   and a month of grey "to plan" boxes behind you is noise. */
export function planChips<T extends PlanSlot>(slots: T[], takenSlotIds: Iterable<string>, today: string): T[] {
  const taken = new Set(takenSlotIds);
  return slots.filter((s) => {
    if (taken.has(s.id)) return false;
    if (s.status === "skipped" || s.status === "posted") return false;
    if (!(s.topic || "").trim() && s.date < today) return false;
    return true;
  });
}

export const planLabel = (s: PlanSlot) => (s.topic || "").trim() || "To plan";

export const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

type Said = { id: string; platform: string; author: string; text: string; draft: string };

/* One person pasting the same complaint under a dozen posts is one complaint. The copies are
   folded under the first, the one with a reply already drafted going on top. Short remarks
   ("Nice", "Price?") are never folded: two people can say those. */
export function foldSame<T extends Said>(list: T[]): { lead: T; copies: T[] }[] {
  const groups = new Map<string, T[]>();
  const order: string[] = [];
  for (const c of list) {
    const text = (c.text || "").toLowerCase().replace(/\s+/g, " ").trim();
    const key = text.length >= 40 ? `${c.platform}|${(c.author || "").toLowerCase().trim()}|${text}` : `one|${c.id}`;
    if (!groups.has(key)) { groups.set(key, []); order.push(key); }
    groups.get(key)!.push(c);
  }
  return order.map((k) => {
    const g = groups.get(k)!;
    const lead = g.find((c) => (c.draft || "").trim()) || g[0];
    return { lead, copies: g.filter((c) => c !== lead) };
  });
}
