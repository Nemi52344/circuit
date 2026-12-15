import { handle, handleCan, ok, bad, readJson } from "@/lib/http";
import { pullLinkedIn, replyLinkedIn, addXReply } from "@/lib/linkedin";
import {
  listComments, addComment, saveComment, removeComment, draftReplies, pullInstagram,
  reach, listenSummary, KINDS, STATUSES, type Comment,
} from "@/lib/listen";

export const runtime = "nodejs";
export const maxDuration = 800;

export const GET = handle(async () => ok({
  comments: listComments(), summary: listenSummary(), reach: reach(), kinds: KINDS, statuses: STATUSES,
}));

/* Reading, drafting and sending are for people who make the content, not for a Viewer. */
export const POST = handleCan("create", async (req) => {
  const b = await readJson<{ action?: string; platform?: string; paste?: string; limit?: number; url?: string } & Partial<Comment>>(req);

  if (b.action === "draft") return ok(await draftReplies(Math.min(b.limit || 10, 25)));
  if (b.action === "pull") return ok(await pullInstagram(Math.min(b.limit || 8, 25)));
  if (b.action === "pull_linkedin") return ok(await pullLinkedIn());
  /* A reply on X, by its link. */
  if (b.action === "link") {
    try { return ok({ comment: await addXReply(b.url || "") }); } catch (e) { return bad((e as Error).message); }
  }
  /* The one thing on this page that speaks in public: a person pressed Send on this reply. */
  if (b.action === "send") {
    if (!b.id) return bad("id required");
    try { return ok({ comment: await replyLinkedIn(b.id) }); } catch (e) { return bad((e as Error).message); }
  }

  /* Comments pasted in from LinkedIn or X, one per line as "name: what they said" — the shape
     they come out of a browser in, so nobody has to tidy them first. */
  if (b.action === "paste") {
    const platform = b.platform || "LinkedIn";
    const lines = (b.paste || "").split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return bad("Nothing pasted");
    const made = lines.map((line) => {
      const at = line.indexOf(":");
      const author = at > 0 && at < 40 ? line.slice(0, at).trim() : "";
      const text = at > 0 && at < 40 ? line.slice(at + 1).trim() : line;
      return addComment({ platform, author, text, post_title: b.post_title || "", post_ref: b.post_ref || "", source: "pasted" });
    });
    return ok({ added: made.length });
  }

  if (!b.id) return bad("id required");
  return ok(saveComment({ ...b, id: b.id }));
});

export const DELETE = handle(async (req) => {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return bad("id required");
  return ok(removeComment(id));
});
