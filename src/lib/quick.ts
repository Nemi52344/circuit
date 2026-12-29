import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { getDb, getSetting, setSetting, now } from "@/lib/db";
import { userError } from "@/lib/http";
import { getBrand } from "@/lib/brand";
import { listUsers, type User } from "@/lib/auth";
import { can } from "@/lib/roles";
import { planOf, approveReady, redoCaptions } from "@/lib/autopilot";
import { approveSlot, captionsOf, picturesOf, localDay } from "@/lib/approveslot";
import { reviewBases } from "@/lib/approvals";
import { QA_CHECKS } from "@/lib/qa";
import { hookUrl, sendMail } from "@/lib/outbox";
import { graphSettings, sendGraphMail } from "@/lib/graphmail";
import { claude, resultLine } from "@/lib/linkedin";
import { approveDay, digestDue, digestMail, linkFresh, linkInNote, mailAddress, type DigestItem } from "@/lib/quickmath";

/* Approving from a phone, without signing in.

   Once a day Nexus sends one message listing the posts that are ready. Each has its own link.
   The link opens that one post: its picture, its words, and two buttons. Approve does exactly
   what Approve does on the Approve screen, by the same code and with the same refusals. Send
   back has the captions written again with the note.

   A link is a long random word tied to one post and one approver's account. It works for seven
   days, and stops working the moment the post is approved by anyone. It cannot publish: what
   happens after approval is decided by the Publish button or the switch in Settings, as before. */

type Link = { token: string; slot_id: string; user_id: string; created_at: string; used_at: string; result: string };
const ready = new WeakSet<Database.Database>();
function table(): Database.Database {
  const db = getDb();
  if (ready.has(db)) return db;
  db.exec(`CREATE TABLE IF NOT EXISTS quick_links (
    token TEXT PRIMARY KEY, slot_id TEXT NOT NULL, user_id TEXT NOT NULL,
    created_at TEXT NOT NULL, used_at TEXT NOT NULL DEFAULT '', result TEXT NOT NULL DEFAULT ''
  )`);
  ready.add(db);
  return db;
}

const list = (raw: string): string[] => { try { const v = JSON.parse(raw || "[]"); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
const userOf = (id: string): User | undefined => listUsers().find((u) => u.id === id && u.active);

/* One link per post and person, kept until it is used or too old. */
export function linkFor(slotId: string, userId: string): string {
  const db = table();
  const have = db.prepare("SELECT token, created_at FROM quick_links WHERE slot_id = ? AND user_id = ? AND used_at = '' ORDER BY created_at DESC LIMIT 1").get(slotId, userId) as { token: string; created_at: string } | undefined;
  if (have && linkFresh(have.created_at, Date.now() + 2 * 86400000)) return have.token; // at least two days left on it
  const token = crypto.randomBytes(24).toString("base64url");
  db.prepare("INSERT INTO quick_links (token, slot_id, user_id, created_at) VALUES (?, ?, ?, ?)").run(token, slotId, userId, now());
  return token;
}

type Slot = { id: string; date: string; time: string; topic: string; format: string; platforms: string; status: string };
function open(token: string): { link: Link; user: User; slot: Slot } {
  const link = table().prepare("SELECT * FROM quick_links WHERE token = ?").get(String(token || "")) as Link | undefined;
  if (!link) throw userError("This link is not valid", 404);
  const user = userOf(link.user_id);
  if (!user || !can(user, "approve")) throw userError("The account this link was made for can no longer approve", 403);
  const slot = getDb().prepare("SELECT id, date, time, topic, format, platforms, status FROM slots WHERE id = ?").get(link.slot_id) as Slot | undefined;
  if (!slot) throw userError("This post was removed", 404);
  return { link, user, slot };
}

export type QuickView = {
  state: "open" | "approved" | "sent_back" | "expired" | "changed";
  why: string; approver: string;
  post: { topic: string; date: string; time: string; goes: string; format: string; platforms: string[] };
  captions: { platform: string; caption: string; hashtags: string; title: string }[];
  pictures: { id: string; file_id: string }[];
  checks: string[];
};

export function quickView(token: string): QuickView {
  const { link, user, slot } = open(token);
  const today = localDay();
  const scheduled = (getDb().prepare("SELECT COUNT(*) n FROM posts WHERE slot_id = ?").get(slot.id) as { n: number }).n > 0;
  const plan = planOf(slot.id);
  let state: QuickView["state"] = "open", why = "";
  if (link.result === "approved" || scheduled) { state = "approved"; why = scheduled && link.result !== "approved" ? "This post has already been approved." : ""; }
  else if (link.result === "sent_back") { state = "sent_back"; }
  else if (!linkFresh(link.created_at, Date.now())) { state = "expired"; why = "This link is more than 7 days old. Open Approvals in Nexus, or wait for tomorrow's message."; }
  else if (plan?.state !== "ready") { state = "changed"; why = plan?.why ? `This post is not ready to approve right now: ${plan.why}.` : "This post is not ready to approve right now."; }
  const show = state === "open";
  return {
    state, why, approver: user.name,
    post: { topic: slot.topic, date: slot.date, time: slot.time || "18:00", goes: approveDay(slot.date, today), format: slot.format, platforms: list(slot.platforms) },
    captions: show ? captionsOf(slot.id) : [],
    pictures: show && slot.format !== "text" ? picturesOf(slot.id).slice(0, 4).map((p) => ({ id: p.id, file_id: p.file_id })) : [],
    checks: QA_CHECKS.map((c) => c.label),
  };
}

const use = (token: string, result: string) => table().prepare("UPDATE quick_links SET used_at = ?, result = ? WHERE token = ?").run(now(), result, token);

export function quickApprove(token: string, creationId: string): QuickView {
  const v = quickView(token);
  if (v.state !== "open") throw userError(v.why || "This post has already been dealt with");
  const { user, slot } = open(token);
  const picture = slot.format === "text" ? undefined : v.pictures.find((p) => p.id === creationId) || (creationId ? undefined : v.pictures[0]);
  if (slot.format !== "text" && !picture) throw userError("Choose a picture first");
  /* Pressing Approve on this page is the statement that the four things were looked at; the page
     lists them above the button. */
  approveSlot(slot.id, user, { creation_id: picture?.id, checks: QA_CHECKS.map((c) => c.key), date: v.post.goes, time: v.post.time });
  use(token, "approved");
  return quickView(token);
}

export function quickSendBack(token: string, note: string): QuickView {
  const v = quickView(token);
  if (v.state !== "open") throw userError(v.why || "This post has already been dealt with");
  if (!note.trim()) throw userError("Say what should change");
  const { user, slot } = open(token);
  redoCaptions(slot.id, note.trim().slice(0, 600), user.name);
  use(token, "sent_back");
  return quickView(token);
}

/* ---------------- the daily message ---------------- */

export type DigestSettings = { on: boolean; to: string; hour: number; last: string; via: string; base: string; last_result: string };

/* Where Nexus can be reached from a phone: an address somebody saved, else the online link the
   link keeper wrote to the Desktop, else this computer's address on the office network. */
export function publicBase(): string {
  const saved = (getSetting("public_base") || "").trim().replace(/\/+$/, "");
  if (/^https?:\/\//i.test(saved)) return saved;
  try {
    const found = linkInNote(fs.readFileSync(path.join(os.homedir(), "Desktop", "Nexus link.txt"), "utf8"));
    if (found) return found;
  } catch { /* no note: not online */ }
  const b = reviewBases();
  return b.network[0] || b.local;
}

/* How the message leaves: the mail hook or Microsoft if either was set up, else through the
   Zapier connection on this computer's Claude sign-in, the way LinkedIn posts go. */
const route = (): "hook" | "microsoft" | "claude" => (hookUrl() ? "hook" : graphSettings().ready ? "microsoft" : "claude");
const VIA = { hook: "the mail hook", microsoft: "Microsoft 365", claude: "Claude and Zapier on this computer" };

export function digestSettings(): DigestSettings {
  const hour = Number(getSetting("digest_hour") || 9);
  return {
    on: getSetting("auto_digest") === "1", to: getSetting("digest_to") || "", hour: hour >= 0 && hour <= 23 ? hour : 9,
    last: getSetting("digest_last") || "", via: VIA[route()], base: publicBase(), last_result: getSetting("digest_result") || "",
  };
}

export function saveDigestSettings(p: { on?: boolean; to?: string; hour?: number }): DigestSettings {
  if (p.to !== undefined) {
    const to = mailAddress(p.to);
    if (p.to.trim() && !to) throw userError("That does not look like an email address");
    setSetting("digest_to", to);
  }
  if (typeof p.hour === "number" && p.hour >= 0 && p.hour <= 23) setSetting("digest_hour", String(Math.floor(p.hour)));
  if (p.on !== undefined) {
    if (p.on && !mailAddress(getSetting("digest_to") || "")) throw userError("Type the email address first");
    setSetting("auto_digest", p.on ? "1" : "0");
  }
  return digestSettings();
}

/* Whose name goes on an approval made from the message: the approver with that address, else
   whoever runs the accounts, else the first approver. */
function approverFor(to: string): User | undefined {
  const who = listUsers().filter((u) => u.active && can(u, "approve"));
  return who.find((u) => u.email.toLowerCase() === to.toLowerCase()) || who.find((u) => can(u, "people")) || who[0];
}

export function digestItems(to: string): DigestItem[] {
  const user = approverFor(to);
  if (!user) return [];
  const base = publicBase();
  const today = localDay();
  const db = getDb();
  return approveReady().map((id) => {
    const s = db.prepare("SELECT topic, date, platforms FROM slots WHERE id = ?").get(id) as { topic: string; date: string; platforms: string };
    return { topic: s.topic, date: s.date, platforms: list(s.platforms), link: `${base}/quick/${linkFor(id, user.id)}`, late: s.date < today };
  }).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 20);
}

declare global {
  // eslint-disable-next-line no-var
  var __circuitDigest: boolean | undefined;
}

export async function sendDigest(force = false): Promise<{ sent: boolean; posts: number; why: string }> {
  const s = digestSettings();
  const to = mailAddress(s.to);
  if (!to) return { sent: false, posts: 0, why: "No email address saved" };
  if (global.__circuitDigest) return { sent: false, posts: 0, why: "A message is being sent already" };
  const items = digestItems(to);
  if (!items.length) return { sent: false, posts: 0, why: "Nothing is waiting for approval" };
  const mail = digestMail(items, getBrand().name, `${s.base}/approve`);
  global.__circuitDigest = true;
  /* Marked before the attempt: a message that may have gone is not sent a second time today. */
  if (!force) setSetting("digest_last", localDay());
  let error = "";
  try {
    const via = route();
    if (via === "hook") { const r = await sendMail({ to, subject: mail.subject, body: mail.text, html: mail.html, kind: "approve" }); if (r.status !== "sent") error = r.error || "The mail hook did not take it"; }
    else if (via === "microsoft") { const r = await sendGraphMail({ to, subject: mail.subject, html: mail.html, kind: "approve" }) as { status?: string; error?: string }; if (r?.status && r.status !== "sent") error = r.error || "Microsoft did not take it"; }
    else {
      const out = await claude([
        "Send exactly one email with the Zapier email tool that is connected (Gmail or Outlook, whichever is available). Do not ask questions and do not send it twice.",
        `To: ${to}`, `Subject: ${mail.subject}`, "Body, as plain text, exactly as written between the lines:", "-----", mail.text, "-----",
        "Do not add, remove or reword anything in the body, and send it to that one address only.",
        "When done, print one last line: RESULT: sent   or   RESULT: failed <short reason>",
      ].join("\n"), "mcp__claude_ai_Zapier", 5 * 60 * 1000);
      const r = resultLine(out);
      if (!/^sent\b/i.test(r)) error = r.replace(/^failed\s*/i, "") || "Claude did not confirm the email went";
      getDb().prepare("INSERT INTO sent_mail (id, to_address, subject, body, kind, status, error, created_at) VALUES (?, ?, ?, ?, 'approve', ?, ?, ?)")
        .run(crypto.randomUUID(), to, mail.subject, mail.text, error ? "failed" : "sent", error.slice(0, 400), now());
    }
  } catch (e) { error = (e as Error).message.slice(0, 300); }
  finally { global.__circuitDigest = false; }
  setSetting("digest_result", JSON.stringify({ at: now(), ok: !error, posts: items.length, error }));
  return { sent: !error, posts: items.length, why: error };
}

/* The worker's part: once a day, from the chosen hour, when something is waiting. */
export async function digestPass(): Promise<{ sent: boolean; posts: number; why: string } | null> {
  const s = digestSettings();
  if (!s.on || !digestDue(s.last, localDay(), new Date().getHours(), s.hour)) return null;
  if (!approveReady().length) return null; // nothing to say today; look again on the next round
  return sendDigest();
}
