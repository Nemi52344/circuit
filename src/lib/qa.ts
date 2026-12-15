/* The four things somebody has to have actually looked at before a picture can be approved.

   Four, and no more. A longer list gets ticked without being read, and the point of the list
   is that it is read. Each one is here because getting it wrong is expensive after the fact:
   the wrong model in a product shot, a stretched logo, a headline nobody can read on a phone,
   or an image we had no right to use.

   This file holds the list and the pure helpers only - no database, no filesystem - so the
   screen that shows the checkboxes and the route that enforces them work from the same
   definition. They used to not: the approve step listed four different things, decoratively,
   with nothing to tick, and then refused the approval naming the four real ones. */

export const QA_CHECKS = [
  { key: "product", label: "The product is right", hint: "Correct model, correct colour, nothing from an older version." },
  { key: "logo", label: "The logo is right", hint: "Current mark, right colourway, not stretched." },
  { key: "legible", label: "The words can be read", hint: "Check it at the size it will actually be seen — on a phone, in a feed." },
  { key: "rights", label: "We are allowed to use this", hint: "Our own photography, or something licensed for this use. A competitor's image never is." },
] as const;

export type QaKey = (typeof QA_CHECKS)[number]["key"];
export type Qa = Partial<Record<QaKey, boolean>>;

export function readQa(raw: string | null | undefined): Qa {
  if (!raw) return {};
  try {
    const o = JSON.parse(raw) as Qa;
    return o && typeof o === "object" && !Array.isArray(o) ? o : {};
  } catch {
    return {};
  }
}

export const qaComplete = (q: Qa): boolean => QA_CHECKS.every((c) => q[c.key] === true);

export const qaOutstanding = (q: Qa): string[] =>
  QA_CHECKS.filter((c) => q[c.key] !== true).map((c) => c.label);
