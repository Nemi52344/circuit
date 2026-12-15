import { handleUser, handleCan, ok, bad, readJson } from "@/lib/http";
import { channels, allPosts, pageDays, readChannel, readingNow, addXPost, removeSocialPost, linkedinPages, chooseLinkedinPage, CHANNELS } from "@/lib/social";

export const runtime = "nodejs";

/* Reports → Channels: every post on Instagram, Facebook, LinkedIn and X with its numbers, how
   each channel is connected, and the follower count noted each day it was read.

   Nothing is added up here. The page does the sums, so every figure on it traces to a row.
   No money in this, so it is the same for everyone who can open Reports. */
export const GET = handleUser(async () => ok({ channels: channels(), posts: allPosts(), pages: pageDays(), reading: readingNow() }));

type Body = {
  action?: string; platform?: string; id?: string; name?: string; url?: string;
  impressions?: number | null; likes?: number | null; replies?: number | null; reposts?: number | null; bookmarks?: number | null; followers?: number | null;
};

export const POST = handleCan("create", async (req) => {
  const b = await readJson<Body>(req);

  /* Reading LinkedIn takes a minute or two, so a read is started and the page asks again
     until it is finished, rather than one request being held open. */
  if (b.action === "read") {
    const platform = CHANNELS.find((c) => c === b.platform);
    if (!platform || platform === "X") return bad("That channel cannot be read by itself.");
    if (readingNow().includes(platform)) return ok({ started: false, reading: readingNow() });
    void readChannel(platform).catch(() => undefined);
    return ok({ started: true, reading: readingNow() });
  }

  if (b.action === "x") {
    try { return ok({ post: await addXPost({ url: b.url || "", impressions: b.impressions, likes: b.likes, replies: b.replies, reposts: b.reposts, bookmarks: b.bookmarks, followers: b.followers }) }); }
    catch (e) { return bad((e as Error).message); }
  }
  if (b.action === "remove") return ok(removeSocialPost(b.id || ""));

  if (b.action === "linkedin_pages") {
    try { return ok({ pages: await linkedinPages() }); } catch (e) { return bad((e as Error).message || "LinkedIn could not be reached."); }
  }
  if (b.action === "linkedin_choose") {
    try { chooseLinkedinPage(b.id || "", b.name || ""); return ok({ channels: channels() }); } catch (e) { return bad((e as Error).message); }
  }
  return bad("Unknown action");
});
