import { getDb, newId, now } from "@/lib/db";
import { handle, handleCan, ok, bad, readJson } from "@/lib/http";
import { lastYearWindow } from "@/lib/slotui";

export const runtime = "nodejs";

/* What we posted this time last year.

   The best reference for a Children's Day post is usually last year's Children's Day post: it
   is on brand by construction, the engagement is known, and it shows what was said the last
   time this date came round. Traction already keeps our own Instagram posts with their pictures
   and their likes - they were just never offered at the step where references are chosen.

   The window is a fortnight either side of the anniversary rather than the exact day, because
   a fixed date like 14 November lands on a different weekday each year and a festival like
   Diwali moves by weeks. Results are ordered by how close they fall to the anniversary, so the
   day itself comes first and the rest are context.

   Posts are matched to a product by name, so "each bike" means each product whose name appears
   in the caption - a post naming the Challenger is filed under the Challenger. */

type OwnPost = {
  id: string; posted_at: string; caption: string; file_id: string | null;
  likes: number | null; comments: number | null; permalink: string | null; type: string | null;
};

export const GET = handle(async (_req, { params }) => {
  const { id } = await params;
  const db = getDb();
  const slot = db.prepare("SELECT date FROM slots WHERE id = ?").get(id) as { date: string } | undefined;
  if (!slot) return bad("Slot not found", 404);

  const w = lastYearWindow(slot.date);
  if (!w) return bad("That post has no date");

  const posts = db.prepare(
    `SELECT id, posted_at, caption, file_id, likes, comments, permalink, type
     FROM own_posts
     WHERE file_id IS NOT NULL AND substr(posted_at, 1, 10) BETWEEN ? AND ?
     ORDER BY posted_at`,
  ).all(w.from, w.to) as OwnPost[];

  const products = db.prepare("SELECT DISTINCT name FROM products WHERE TRIM(name) != ''").all() as { name: string }[];

  /* already in the library, so the screen can say "added" rather than offering it twice */
  const existing = new Set(
    (db.prepare("SELECT origin FROM inspirations WHERE origin IS NOT NULL").all() as { origin: string }[]).map((r) => r.origin),
  );

  const days = (iso: string) =>
    Math.abs(Math.round((Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) - Date.parse(`${w.anniversary}T00:00:00Z`)) / 86400000));

  const out = posts
    .map((p) => ({
      id: p.id,
      posted_at: p.posted_at,
      caption: p.caption || "",
      file_id: p.file_id,
      likes: p.likes ?? 0,
      comments: p.comments ?? 0,
      permalink: p.permalink || "",
      type: p.type || "",
      days_from_anniversary: days(p.posted_at),
      /* which bike it is about, by name in the caption */
      products: products.map((x) => x.name).filter((n) => (p.caption || "").toLowerCase().includes(n.split(" ")[0].toLowerCase())),
      already_saved: Boolean(p.permalink && existing.has(p.permalink)),
    }))
    .sort((a, b) => a.days_from_anniversary - b.days_from_anniversary || b.likes - a.likes);

  return ok({ anniversary: w.anniversary, from: w.from, to: w.to, posts: out });
});

/* Takes one of those posts into the library and pins it to this post as a reference. The
   picture is not copied: the file is already here, so the new row points at the same one. */
/* handleCan hands the signed-in user second and the route context third. */
export const POST = handleCan("create", async (req, _user, { params }) => {
  const { id } = await params;
  const b = await readJson<{ own_post_ids?: string[] }>(req);
  const ids = (b.own_post_ids || []).filter(Boolean);
  if (!ids.length) return bad("Pick at least one post");

  const db = getDb();
  const added: string[] = [];

  const run = db.transaction(() => {
    for (const ownId of ids) {
      const p = db.prepare("SELECT * FROM own_posts WHERE id = ?").get(ownId) as OwnPost | undefined;
      if (!p || !p.file_id) continue;

      const origin = p.permalink || `own:${p.id}`;
      let insp = db.prepare("SELECT id FROM inspirations WHERE origin = ?").get(origin) as { id: string } | undefined;

      if (!insp) {
        const title = (p.caption || "Our post").replace(/\s+/g, " ").trim().slice(0, 120);
        const when = String(p.posted_at).slice(0, 10);
        const nid = newId();
        db.prepare(
          `INSERT INTO inspirations (id, title, competitor, platform, format, source_url, notes, file_id, video_file_id, rights, origin, created_at)
           VALUES (?, ?, '', 'Instagram', ?, ?, ?, ?, NULL, ?, ?, ?)`,
        ).run(
          nid, title,
          p.type === "CAROUSEL_ALBUM" ? "Carousel" : "Post",
          p.permalink || "",
          `Ours, posted ${when} · ${p.likes ?? 0} likes`,
          p.file_id,
          "Our own post",
          origin, now(),
        );
        insp = { id: nid };
      }

      db.prepare("INSERT OR IGNORE INTO slot_samples (slot_id, inspiration_id, created_at) VALUES (?, ?, ?)").run(id, insp.id, now());
      added.push(insp.id);
    }
  });
  run();

  if (!added.length) return bad("Those posts have no picture to use");
  return ok({ added: added.length, inspiration_ids: added });
});
