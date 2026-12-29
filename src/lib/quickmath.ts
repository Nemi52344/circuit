/* The daily approval message, and the links in it: the parts that are plain arithmetic and
   words, kept away from the database so they can be tested. */

export const LINK_DAYS = 7;
export const linkFresh = (createdAt: string, nowMs: number): boolean => {
  const at = Date.parse(createdAt);
  return at > 0 && nowMs - at < LINK_DAYS * 86400000;
};

/* A post whose day has passed is approved for today, at its own time. */
export const approveDay = (date: string, today: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(date) && date >= today ? date : today);

/* Once a day, from the hour chosen, and only on a day it has not gone out yet. */
export function digestDue(lastDay: string, today: string, hourNow: number, hour = 9): boolean {
  return lastDay !== today && hourNow >= hour;
}

export const mailAddress = (raw: string): string => {
  const v = (raw || "").trim();
  return /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(v) && v.length <= 200 ? v : "";
};

export type DigestItem = { topic: string; date: string; platforms: string[]; link: string; late: boolean };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const day = (d: string) => { const t = new Date(`${d}T12:00:00Z`); return Number.isNaN(t.getTime()) ? d : t.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }); };

export function digestMail(items: DigestItem[], brand: string, all: string): { subject: string; text: string; html: string } {
  const n = items.length;
  const subject = `${n} post${n === 1 ? "" : "s"} waiting for your approval`;
  const line = (i: DigestItem) => `${day(i.date)}${i.late ? " (day passed, goes out today if approved)" : ""}: ${i.topic} [${i.platforms.join(", ")}]`;
  const text = [
    `${brand}: ${subject}.`, "",
    ...items.flatMap((i) => [line(i), `Open: ${i.link}`, ""]),
    "Each link shows the picture and the words, with Approve and Send back. Links work for 7 days.",
    all ? `Everything in one place: ${all}` : "",
    "Sent by Nexus.",
  ].filter((l, k, a) => l !== "" || a[k - 1] !== "").join("\n");
  const html = [
    `<div style="font-family:Arial,sans-serif;font-size:15px;color:#0B1F3F;max-width:560px">`,
    `<p><strong>${esc(brand)}</strong>: ${esc(subject)}.</p>`,
    ...items.map((i) => `<p style="margin:0 0 14px;padding:12px;border:1px solid #d6dde8;border-radius:8px"><strong>${esc(i.topic)}</strong><br><span style="color:#45536A">${esc(day(i.date))}${i.late ? " · day passed, goes out today if approved" : ""} · ${esc(i.platforms.join(", "))}</span><br><a href="${esc(i.link)}" style="display:inline-block;margin-top:8px;padding:8px 14px;background:#0B1F3F;color:#ffffff;text-decoration:none;border-radius:6px">Look and approve</a></p>`),
    `<p style="color:#45536A;font-size:13px">Each button shows the picture and the words, with Approve and Send back. Links work for 7 days.${all ? ` <a href="${esc(all)}">Everything in one place</a>.` : ""}<br>Sent by Nexus.</p>`,
    `</div>`,
  ].join("");
  return { subject, text, html };
}

/* The address Nexus can be reached at from outside, read from the note the link keeper writes. */
export const linkInNote = (note: string): string => (note.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/gi) || []).pop() || "";
