import fs from "node:fs";
import path from "node:path";
import { getDb, getSetting, setSetting, now } from "@/lib/db";
import { agentFor, JOBS_DIR, openAgentTask, agentTaskStatus, textEngine } from "@/lib/agentteamengine";
import { claude, linkedinPage } from "@/lib/linkedin";
import { linkedinPrompt, readPublishResult } from "@/lib/linkedinpost";

/* Publishing to LinkedIn.

   Traction does it itself: a person presses Publish on a signed-off post, and this posts that
   post's exact words once, through the Zapier connection on this computer's Claude sign-in. It
   never tries twice. If it cannot tell whether the post went out, it says so and asks for a look
   at LinkedIn, because a second copy of a public post is worse than a late one.

   When the agent team is the chosen engine, its Social Publisher does the last step instead:

   Traction publishes to Instagram and the Facebook page itself. LinkedIn it cannot reach, and
   the Social Publisher agent can, through the Zapier connection on this computer. So a LinkedIn
   post takes the same road as every other post - written, signed off, and published because a
   person pressed Publish on it - and only the last step is done by the agent.

   The safety is a release file. When a person presses Publish on a signed-off post, Traction
   writes that one post's exact words to a file. The agent's publishing command will only post
   what a release file says, once, and only while the release is fresh. No file, no post: a task
   description or a comment cannot make it publish anything. */

const stem = (postId: string) => `publish-${postId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
export const releaseFile = (postId: string) => path.join(JOBS_DIR, `${stem(postId)}.release.json`);
export const resultFile = (postId: string) => path.join(JOBS_DIR, `${stem(postId)}.result.json`);
const slash = (p: string) => p.replace(/\\/g, "/");

export const AGENT_PUBLISH_PLATFORMS = ["LinkedIn"];
/* Which LinkedIn: the company page unless Settings says the personal profile. */
export const linkedinTarget = () => (getSetting("linkedin_target") === "linkedin_personal" ? "linkedin_personal" : "linkedin_company");

type Pending = { post: string; issue: string; ref: string; at: string; photo?: string };
function pending(): Pending[] {
  try { const v = JSON.parse(getSetting("publish_pending") || "[]") as unknown; return Array.isArray(v) ? (v as Pending[]) : []; } catch { return []; }
}
const save = (list: Pending[]) => setSetting("publish_pending", JSON.stringify(list));
/* Posts Traction is putting out itself, as opposed to ones handed to an agent. */
const OWN = "traction";
const UNSURE = "LinkedIn did not confirm this one, so it may already be live. Look at the page before you press Publish again.";
declare global {
  // eslint-disable-next-line no-var
  var __circuitPosting: Set<string> | undefined;
}
const posting = () => (global.__circuitPosting ??= new Set<string>());

async function settle(p: Pending, error: string, url = "") {
  if (error) setSetting(`publish_error_${p.post}`, error);
  else getDb().prepare("UPDATE posts SET status = 'posted', posted_url = ?, updated_at = ? WHERE id = ? AND status != 'posted'").run(url, now(), p.post);
  save(pending().filter((x) => x.post !== p.post));
  if (!p.photo) return;
  const { dropPlaced } = await import("@/lib/publish");
  await dropPlaced(p.photo).catch(() => {}); // hidden and temporary: Facebook clears it by itself if this fails
}

/* Runs after the request that pressed Publish has gone back; the brand travels with it. */
async function postItself(p: Pending, text: string, image: string) {
  try {
    const r = readPublishResult(await claude(linkedinPrompt({ text, image, target: linkedinTarget(), pageId: linkedinPage().id }), "mcp__claude_ai_Zapier", 8 * 60 * 1000));
    await settle(p, r.state === "posted" ? "" : r.state === "failed" ? `LinkedIn: ${r.why}` : UNSURE, r.url);
  } catch (e) {
    const msg = (e as Error).message || "";
    console.warn(`[publish] ${p.post}: ${msg}`);
    await settle(p, /not installed/i.test(msg) ? msg : /^not logged in/i.test(msg) ? "Claude is not signed in on this computer, so nothing was posted. Sign in, then press Publish again." : UNSURE);
  } finally {
    posting().delete(p.post);
  }
}
export const publishWaiting = (postId: string): Pending | undefined => pending().find((p) => p.post === postId);
export const publishError = (postId: string): string => getSetting(`publish_error_${postId}`) || "";

export function publisherTask(postId: string, platform: string): string {
  return [
    `This is a job from **Traction**: publish one ${platform} post. It has already been written, signed off, and released by a person pressing Publish in Traction. That release is the approval for this post, so do not open a board approval and do not ask questions.`,
    "",
    "Run this once in the shell:",
    "",
    `    node "C:/Users/Marketing/paper-images/publish-circuit.mjs" ${postId}`,
    "",
    "- The command reads the released post itself, checks the release is genuine and unused, and posts exactly those words. It can take 1-3 minutes.",
    "- If it prints PUBLISHED, comment with the result line and mark this task done.",
    "- If it prints FAILED, do not run it again and do not publish any other way. Comment with the exact message and mark this task blocked.",
    "",
    `Do not edit \`${slash(releaseFile(postId))}\` and do not write the result file yourself.`,
  ].join("\n");
}

/* A person pressed Publish on a signed-off post for a platform the agent posts to. */
export async function handToPublisher(post: { id: string; platform: string; caption: string }, picture: { url: string; photo: string } | null = null): Promise<{ ok: boolean; error: string; ref: string; who: string }> {
  const own = textEngine() !== "agentteam";
  const who = own ? "Traction" : agentFor("publish");
  const waiting = publishWaiting(post.id);
  if (waiting) return { ok: false, error: waiting.issue === OWN ? "This one is already on its way. It will show as posted when it is live." : `${who} already has this one (${waiting.ref}). It will show as posted when it is live.`, ref: waiting.ref, who };
  const text = (post.caption || "").trim();
  if (!text) return { ok: false, error: "This post has no words to publish", ref: "", who };

  if (own) {
    const p: Pending = { post: post.id, issue: OWN, ref: "", at: now(), photo: picture?.photo || "" };
    setSetting(`publish_error_${post.id}`, "");
    save([...pending(), p]);
    posting().add(post.id);
    void postItself(p, text, picture?.url || "");
    return { ok: true, error: "", ref: "", who };
  }

  fs.mkdirSync(JOBS_DIR, { recursive: true });
  fs.rmSync(resultFile(post.id), { force: true });
  fs.writeFileSync(releaseFile(post.id), JSON.stringify({ post_id: post.id, platform: linkedinTarget(), text, image_url: picture?.url || "", released_at: now() }, null, 2), "utf8");
  let task: { id: string; ref: string };
  try {
    task = await openAgentTask(who, `Traction · Publish to ${post.platform}: ${text.slice(0, 60)}`, publisherTask(post.id, post.platform));
  } catch (e) {
    fs.rmSync(releaseFile(post.id), { force: true }); // nobody was told, so nothing may be posted from it
    return { ok: false, error: (e as Error).message, ref: "", who };
  }
  setSetting(`publish_error_${post.id}`, "");
  save([...pending(), { post: post.id, issue: task.id, ref: task.ref, at: now(), photo: picture?.photo || "" }]);
  return { ok: true, error: "", ref: task.ref, who };
}

/* The worker's part: see what came of each post that was handed over. */
export async function collectPublished(): Promise<{ posted: number; failed: string[] }> {
  const list = pending();
  if (!list.length) return { posted: 0, failed: [] };
  const settled: Pending[] = [];
  const failed: string[] = [];
  let posted = 0;
  const fail = (p: Pending, why: string) => {
    setSetting(`publish_error_${p.post}`, why);
    fs.rmSync(releaseFile(p.post), { force: true });
    failed.push(p.ref ? `${p.ref}: ${why}` : why);
    settled.push(p);
  };
  for (const p of list) {
    if (p.issue === OWN) {
      // still being posted, or Traction was restarted halfway and nobody can say how it ended
      if (!posting().has(p.post)) fail(p, UNSURE);
      continue;
    }
    type Res = { ok?: boolean; url?: string; error?: string };
    const res: Res | null = (() => {
      try { return fs.existsSync(resultFile(p.post)) ? (JSON.parse(fs.readFileSync(resultFile(p.post), "utf8")) as Res) : null; } catch { return null; }
    })();
    if (res?.ok) {
      const url = /^https?:\/\//i.test(res.url || "") ? (res.url as string) : "";
      getDb().prepare("UPDATE posts SET status = 'posted', posted_url = ?, updated_at = ? WHERE id = ? AND status != 'posted'").run(url, now(), p.post);
      posted += 1;
      settled.push(p);
      continue;
    }
    if (res && res.ok === false) { fail(p, res.error || "The publish failed"); continue; }
    const status = await agentTaskStatus(p.issue);
    if (status === "blocked" || status === "cancelled" || status === "done") { fail(p, `The task was closed as ${status} without a post going out`); continue; }
    if (Date.now() - Date.parse(p.at) > 24 * 3600 * 1000) { fail(p, "Nothing happened within a day, so the release was withdrawn"); continue; }
  }
  // read again: a person may have pressed Publish on another post while this was asking
  if (settled.length) save(pending().filter((x) => !settled.some((p) => p.post === x.post)));
  for (const p of settled) {
    if (!p.photo) continue;
    const { dropPlaced } = await import("@/lib/publish");
    await dropPlaced(p.photo).catch(() => {}); // hidden and temporary: Facebook clears it by itself if this fails
  }
  return { posted, failed };
}
