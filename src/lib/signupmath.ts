/* Asking for an account from the sign-in page.

   Nexus is reachable from the internet now, and the people who should use it are not at the
   Admin's desk. So a visitor may ask for an account — and that is all they may do. The request
   sits switched off until the Admin approves it and chooses its role; nothing behind the door
   opens for somebody merely because they filled in a form.

   No imports, so the rules can be tested without a database. */

export const WAITING_MAX = 25;          // requests that may sit unanswered at once
export const ASKS_PER_WINDOW = 5;       // from one address
export const ASK_WINDOW_MS = 15 * 60 * 1000;

export function requestProblem(r: { name?: string; email?: string; password?: string }): string | null {
  const name = (r.name || "").trim();
  const email = (r.email || "").trim();
  if (name.length < 2) return "Type your name, so the Admin knows who is asking";
  if (name.length > 80) return "That name is too long";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 160) return "That does not look like an email address";
  const p = r.password || "";
  if (p.length < 10) return "Use at least 10 characters for the password";
  if (/^\d+$/.test(p)) return "Digits alone are too easy to guess";
  return null;
}

/* One address may ask a few times in a quarter of an hour, and no more: each request costs a
   slow password hash and a row the Admin has to look at. */
export function mayAsk(log: Map<string, number[]>, who: string, at: number): boolean {
  const recent = (log.get(who) || []).filter((t) => at - t < ASK_WINDOW_MS);
  if (recent.length >= ASKS_PER_WINDOW) { log.set(who, recent); return false; }
  recent.push(at);
  log.set(who, recent);
  return true;
}
