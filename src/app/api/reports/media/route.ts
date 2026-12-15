import { handleUser, ok } from "@/lib/http";
import { getDb } from "@/lib/db";
import type { MediaPost } from "@/lib/mediamath";
import { allPosts } from "@/lib/social";

export const runtime = "nodejs";

const FORMAT: Record<string, string> = { IMAGE: "Still", CAROUSEL_ALBUM: "Carousel", REEL: "Reel", VIDEO: "Video" };

/* Every post the account has published, with the numbers Instagram gave for it and the picture
   Traction kept — the rows behind Reports → Media ↔ Metrics.

   Read from own_posts, the account's own history, which is the whole pool: a post planned and
   published from Traction is in there too once Instagram has been read. Nothing is added up
   here; the page ranks and averages, so what it shows can always be traced to one row.

   A number that was never collected goes out as null, never as zero. The picture is offered
   only when its file is still in the library, so the page never draws a broken image.

   No money in this — reach and likes are for everyone who can open Reports. */
export const GET = handleUser(async () => {
  const rows = getDb().prepare(`
    SELECT o.id, o.permalink, o.type, o.caption, o.posted_at, o.reach, o.likes, o.comments, o.saved, o.shares,
           f.id AS file_id, COALESCE(o.verdict, '') AS verdict
    FROM own_posts o LEFT JOIN files f ON f.id = o.file_id
    WHERE o.posted_at <> ''
    ORDER BY o.posted_at DESC`).all() as {
      id: string; permalink: string; type: string; caption: string | null; posted_at: string;
      reach: number | null; likes: number | null; comments: number | null; saved: number | null; shares: number | null;
      file_id: string | null; verdict: string;
    }[];

  const posts: MediaPost[] = rows.map((r) => ({
    id: r.id,
    platform: "Instagram",
    permalink: r.permalink || "",
    type: r.type,
    format: FORMAT[r.type] || r.type || "Post",
    caption: (r.caption || "").trim().slice(0, 1200),
    posted_at: r.posted_at,
    reach: r.reach, likes: r.likes, comments: r.comments, saved: r.saved, shares: r.shares,
    file_id: r.file_id,
    aside: r.verdict === "aside",
  }));

  /* The other channels, in the same shape. Instagram keeps its own rows above because of "set aside". */
  for (const p of allPosts()) {
    if (p.platform === "Instagram") continue;
    posts.push({ id: p.id, platform: p.platform, permalink: p.permalink, type: p.type, format: p.format, caption: p.caption, posted_at: p.posted_at,
      reach: p.reach ?? p.impressions, likes: p.likes, comments: p.comments, saved: p.saved, shares: p.shares, file_id: p.file_id, aside: false });
  }
  posts.sort((a, b) => new Date(b.posted_at).getTime() - new Date(a.posted_at).getTime());

  return ok({
    posts,
    from: posts.length ? posts[posts.length - 1].posted_at : "",
    to: posts.length ? posts[0].posted_at : "",
  });
});
