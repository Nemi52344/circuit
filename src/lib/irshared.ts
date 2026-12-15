/* The PR & IR tracker's words and shapes.

   On its own, with no imports, so the page (a client component) and the server module can both
   read the same lists. Anything that opens the database lives in ir.ts instead. */

export const RELEASE_STAGES = [
  { key: "idea", label: "Idea" },
  { key: "drafting", label: "Drafting" },
  { key: "review", label: "Legal / Review" },
  { key: "approved", label: "Approved" },
  { key: "filed", label: "Filed / Wired" },
  { key: "published", label: "Published" },
] as const;

export const INVESTOR_TYPES = ["Strategic", "Institutional", "Family office", "HNI / Angel", "Retail", "Analyst / Media"] as const;

export const INVESTOR_STAGES = [
  { key: "research", label: "To research" },
  { key: "to_contact", label: "To contact" },
  { key: "contacted", label: "Contacted" },
  { key: "conversation", label: "In conversation" },
  { key: "meeting", label: "Meeting held" },
  { key: "committed", label: "Committed" },
  { key: "passed", label: "Passed" },
] as const;

export const TOUCH_KINDS = [
  { key: "email", label: "Email" },
  { key: "call", label: "Call" },
  { key: "meeting", label: "Meeting" },
  { key: "other", label: "Other" },
] as const;

export const EVENT_KINDS = ["SEC filing", "Earnings", "Shareholder communication", "Board / AGM", "Exchange notice", "Other"] as const;

export const EVENT_STATUS = [
  { key: "upcoming", label: "Upcoming" },
  { key: "in_progress", label: "In progress" },
  { key: "filed", label: "Filed" },
  { key: "done", label: "Done" },
] as const;

export type Coverage = { outlet: string; url: string };

export type Release = {
  id: string; title: string; summary: string; target_date: string; status: string;
  outlet: string; link: string; owner: string; notes: string; coverage: Coverage[];
  created_at: string; updated_at: string;
};

export type Touch = { id: string; investor_id: string; date: string; kind: string; note: string; by_name: string; created_at: string };

export type Investor = {
  id: string; name: string; firm: string; type: string; stage: string; contact: string;
  last_contact: string; next_step: string; next_step_date: string; owner: string; notes: string;
  touches: Touch[]; created_at: string; updated_at: string;
};

export type IrEvent = {
  id: string; title: string; kind: string; due_date: string; status: string;
  owner: string; link: string; notes: string; created_at: string; updated_at: string;
};

export type IrTask = {
  id: string; title: string; notes: string; owner: string; status: string;
  start_date: string; end_date: string; progress: number; teams: boolean;
};

export const labelOf = (list: readonly { key: string; label: string }[], key: string): string =>
  list.find((x) => x.key === key)?.label || key;

/* Is this piece of work about press or investors?

   The short ones (PR, IR, SEC, S-4) are matched as capitals only: lower-case "pr" and "ir" turn
   up inside ordinary words and "30 sec" is a video length. The long ones are matched in any
   case, on a word boundary. */
const SHORT = /(^|[^A-Za-z0-9])(PRs?|IR|SEC|S-?4|8-?K|10-?[KQ]|NOBO|SPAC|IPO|AGM)(?![A-Za-z0-9])/;
const LONG = /\b(press|investors?|filings?|shareholders?|stockholders?|decks?|nobo|stocktwits|dealmaker|earnings|media coverage|journalists?|newswire|proxy|prospectus|roadshow|analysts?)\b/i;

export const isPrIrText = (text: string): boolean => SHORT.test(text) || LONG.test(text);

/* Past its date and not finished. Dates are plain YYYY-MM-DD, which compare as text. */
export const isPast = (date: string, today: string): boolean => Boolean(date) && date < today;

/* One CSV cell. Quoted when it has to be; a leading = + - @ is defused so a spreadsheet does
   not run a cell as a formula. */
export const csvCell = (v: unknown): string => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const toCsv = (head: string[], rows: unknown[][]): string =>
  [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
