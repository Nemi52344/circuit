import fs from "fs";
import path from "path";
import { getDb, getSetting, now, getFile, tryFilePath } from "@/lib/db";
import { META_API_VERSION } from "@/lib/meta";
import { uploadPublic, supabaseSettings } from "@/lib/supabase";
import { publishAllowed } from "@/lib/signoff";
import { instagramBox } from "@/lib/readiness";
import { handToPublisher, AGENT_PUBLISH_PLATFORMS } from "@/lib/agentpublish";

/* Putting a post out, properly.

   Not by driving a browser and pretending to be a person. Meta gives an application the right to
   publish on behalf of a page or an Instagram account, through an agreement the company made
   when it created the app — which is why it keeps working when Instagram redesigns its web
   interface, and why it is not against anybody's terms.

   Instagram takes two calls and a wait: a container is made from a picture and a caption, then
   the container is published. The picture has to be somewhere Meta can fetch it: the Supabase
   bucket when there is one, and otherwise the brand's own Facebook page, where it waits as an
   unpublished photo that nobody is shown and is removed once Instagram has taken its copy.

   Nothing here runs on a schedule. Publishing is irreversible and public, so it happens when a
   person presses the button and not before. */

const GRAPH = `https://graph.facebook.com/${META_API_VERSION}`;

export type CanPublish = {
  platform: string; ready: boolean; missing: string[]; note: string;
};

const scopes = () => (getSetting("meta_token_scopes") || "").split(",").map((s) => s.trim()).filter(Boolean);

/* What the token is allowed to do, said plainly rather than discovered by a failure at 09:30. */
export function publishable(): CanPublish[] {
  const have = scopes();
  const token = Boolean(getSetting("meta_token"));
  /* A token whose permissions were never read is a different state from a token known to be
     short of one. Naming a specific missing permission here would be a claim about a credential
     Traction never inspected — and the likeliest way to reach this state is a good token saved
     while Meta was unreachable, which is exactly when a confident wrong answer costs most. */
  const unread = token && !have.length;
  const need = (list: string[]) => (unread ? [] : list.filter((s) => !have.includes(s)));

  const ig = need(["instagram_content_publish"]);
  const fb = need(["pages_manage_posts", "pages_show_list"]);
  const unreadNote = "Meta would not say what this token is allowed to do. Open Settings and press Check connection.";
  return [
    {
      platform: "Instagram", ready: token && !unread && !ig.length, missing: unread ? ["unknown"] : ig,
      note: !token ? "Meta is not connected."
        : unread ? unreadNote
        : ig.length ? `The token was granted without ${ig.join(" and ")}. Reconnect Meta in Settings with that ticked.`
        : "Traction can publish to Instagram itself.",
    },
    {
      platform: "Facebook", ready: token && !unread && !fb.length, missing: unread ? ["unknown"] : fb,
      note: !token ? "Meta is not connected."
        : unread ? unreadNote
        : fb.length ? `The token was granted without ${fb.join(" and ")}. Reconnect Meta in Settings with that ticked.`
        : "Traction can publish to the page itself.",
    },
    { platform: "LinkedIn", ready: true, missing: [], note: canPlace() ? "Traction posts it, with its picture, after you press Publish." : "Traction posts it after you press Publish. Words only until Facebook is connected." },
    { platform: "X", ready: false, missing: ["postiz"], note: "Publishing to X needs a paid API tier, or Postiz." },
  ];
}

async function graph(p: string, body: Record<string, string>) {
  const r = await fetch(`${GRAPH}/${p}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(90000),
  });
  const j = (await r.json()) as { id?: string; error?: { message?: string } };
  if (j.error) throw new Error(j.error.message || "Meta refused that");
  return j;
}

/* The pictures on a post, in order.

   A post used to be one image. A carousel is not a different kind of post, it is the same post
   with more than one picture on it — which is why the slides live in their own table keyed by
   position rather than as five posts pretending to be one, or a JSON blob nobody can join to. */
export function mediaFor(postId: string): string[] {
  const rows = getDb().prepare("SELECT file_id FROM post_media WHERE post_id = ? ORDER BY position").all(postId) as { file_id: string }[];
  return rows.map((r) => r.file_id);
}

export function setMedia(postId: string, fileIds: string[]) {
  const db = getDb();
  const tx = db.transaction((ids: string[]) => {
    db.prepare("DELETE FROM post_media WHERE post_id = ?").run(postId);
    ids.forEach((fid, i) => db.prepare("INSERT INTO post_media (post_id, file_id, position) VALUES (?, ?, ?)").run(postId, fid, i));
    /* The first slide stays on the post itself, so everything that only knows about one
       picture — the calendar card, the queue row, the hand-over to Mark — keeps working. */
    db.prepare("UPDATE posts SET file_id = ?, updated_at = ? WHERE id = ?").run(ids[0] || null, now(), postId);
  });
  tx(fileIds);
}

/* Instagram takes 2 to 10, and it is Meta's limit rather than ours. */
export const CAROUSEL_MAX = 10;

/* A reel is a post with a video on it rather than a separate kind of thing — but Meta does
   treat it separately, so the publishing path has to know which it is holding. */
export function isVideo(fileId: string): boolean {
  const row = getFile(fileId);
  return Boolean(row && row.mime.startsWith("video/"));
}

type Media = { bytes: Buffer; mime: string; name: string };

/* The file itself, as it should be sent. Pictures go as JPEG, the one kind Instagram takes; and
   for Instagram a picture taller than 4:5 or wider than 1.91:1, which it refuses outright, is set
   whole on a soft copy of itself rather than having its headline cut off. */
async function mediaOf(fileId: string, platform: string): Promise<Media> {
  const row = getFile(fileId);
  if (!row) throw new Error("That picture is not in the library any more");
  const full = tryFilePath(row);
  if (!full || !fs.existsSync(full)) throw new Error("That picture is not stored in Traction any more");
  const raw = fs.readFileSync(full);
  if (!row.mime.startsWith("image/")) return { bytes: raw, mime: row.mime, name: row.name };
  const sharp = (await import("sharp")).default;
  const upright = await sharp(raw).rotate().toBuffer();
  const { width = 0, height = 0 } = await sharp(upright).metadata();
  const box = platform === "Instagram" ? instagramBox(width, height) : null;
  let img = sharp(upright);
  if (box) {
    const front = await sharp(upright).resize(box.w, box.h, { fit: "inside" }).toBuffer();
    const back = await sharp(upright).resize(box.w, box.h, { fit: "cover" }).blur(40).toBuffer();
    img = sharp(back).composite([{ input: front, gravity: "centre" }]);
  }
  const bytes = await img.flatten({ background: "#ffffff" }).jpeg({ quality: 92 }).toBuffer();
  return { bytes, mime: "image/jpeg", name: `${path.parse(row.name).name || "picture"}.jpg` };
}

type Page = { id: string; token: string; name: string };

/* Sends the bytes themselves, so nothing has to be reachable from outside this computer. */
async function graphUpload(p: string, fields: Record<string, string>, m: Media, host = GRAPH) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append("source", new Blob([new Uint8Array(m.bytes)], { type: m.mime }), m.name);
  const r = await fetch(`${host}/${p}`, { method: "POST", body: form, signal: AbortSignal.timeout(300000) });
  const j = (await r.json()) as { id?: string; error?: { message?: string } };
  if (j.error) throw new Error(j.error.message || "Meta refused that");
  return j;
}

/* A picture at an address Instagram can read, and how to take it away again afterwards. */
async function placePicture(fileId: string, pageOf: () => Promise<Page>, platform = "Instagram"): Promise<{ url: string; photo: string; drop: () => Promise<void> }> {
  const m = await mediaOf(fileId, platform);
  if (supabaseSettings().ready) {
    const up = await uploadPublic("to-post", `${fileId}${platform === "Instagram" ? "" : "-full"}.jpg`, m.bytes, m.mime);
    if (!up.ok) throw new Error(up.error);
    return { url: up.url, photo: "", drop: async () => {} };
  }
  const pg = await pageOf();
  const made = await graphUpload(`${pg.id}/photos`, { published: "false", temporary: "true", access_token: pg.token }, m);
  if (!made.id) throw new Error("Facebook did not accept the picture");
  const r = await fetch(`${GRAPH}/${made.id}?fields=images&access_token=${pg.token}`, { signal: AbortSignal.timeout(60000) });
  const j = (await r.json()) as { images?: { source: string; width: number }[]; error?: { message: string } };
  const best = (j.images || []).sort((a, b) => b.width - a.width)[0];
  if (!best) throw new Error(j.error?.message || "Facebook did not give the picture an address");
  return {
    url: best.source, photo: made.id,
    drop: async () => { await fetch(`${GRAPH}/${made.id}?access_token=${pg.token}`, { method: "DELETE", signal: AbortSignal.timeout(30000) }).catch(() => null); },
  };
}

/* Somewhere to put a picture for another service to collect. */
const canPlace = () => supabaseSettings().ready || (Boolean(getSetting("meta_token")) && ["pages_manage_posts", "pages_show_list"].every((s) => scopes().includes(s)));

/* Takes away a picture that was set down for the Social Publisher, once LinkedIn has its copy. */
export async function dropPlaced(photo: string): Promise<void> {
  if (!photo) return;
  const pg = await page();
  await fetch(`${GRAPH}/${photo}?access_token=${pg.token}`, { method: "DELETE", signal: AbortSignal.timeout(30000) });
}

/* The page this token can post to, and its own token — a page post is signed by the page, not
   by the person who granted the permission. */
async function page(): Promise<Page> {
  const token = getSetting("meta_token");
  const r = await fetch(`${GRAPH}/me/accounts?fields=id,name,access_token&access_token=${token}`, { signal: AbortSignal.timeout(60000) });
  const j = (await r.json()) as { data?: { id: string; name: string; access_token: string }[]; error?: { message: string } };
  if (j.error) throw new Error(j.error.message);
  const pages = j.data || [];
  if (!pages.length) throw new Error("This token does not reach any Facebook page");
  const names = () => pages.map((p) => `${p.name} (${p.id})`).join(", ");

  /* Never fall back to "the first page". A Meta account commonly administers several pages —
     this one reaches five across three different companies — and the first one the API happens
     to return is not the brand's. Publishing is public and cannot be taken back, so an
     unanswerable question has to stop the post, not pick for itself. */
  const want = getSetting("fb_page_id");
  if (want) {
    const pinned = pages.find((p) => p.id === want);
    if (!pinned) throw new Error(`The Facebook page set in Settings (${want}) is not on this token. It reaches: ${names()}`);
    return { id: pinned.id, token: pinned.access_token, name: pinned.name };
  }

  /* Nothing pinned: the page that owns the Instagram account Traction already posts to is the
     only defensible answer, because it is the same brand by definition. */
  const ig = getSetting("ig_user_id");
  if (ig) {
    const linked = await fetch(`${GRAPH}/me/accounts?fields=id,instagram_business_account{id}&access_token=${token}`, { signal: AbortSignal.timeout(60000) })
      .then((x) => x.json() as Promise<{ data?: { id: string; instagram_business_account?: { id: string } }[] }>)
      .catch(() => ({ data: [] as { id: string; instagram_business_account?: { id: string } }[] }));
    const match = (linked.data || []).find((p) => p.instagram_business_account?.id === ig);
    const owner = match && pages.find((p) => p.id === match.id);
    if (owner) return { id: owner.id, token: owner.access_token, name: owner.name };
  }
  throw new Error(`Set which Facebook page to post to — this token reaches: ${names()}`);
}


/* Waits for Meta to finish with a video container.

   An image container is ready as soon as the call returns. A video is not: Meta fetches it,
   transcodes it and only then marks the container FINISHED, which for a short reel is usually
   seconds but is not promised to be. Publishing before that fails with an unhelpful error, so
   this asks until it is told, and gives up rather than hanging forever. */
async function waitForContainer(id: string, token: string, seconds = 180): Promise<void> {
  const until = Date.now() + seconds * 1000;
  let last = "";
  while (Date.now() < until) {
    const r = await fetch(`${GRAPH}/${id}?fields=status_code,status&access_token=${token}`, { signal: AbortSignal.timeout(30000) });
    const j = (await r.json()) as { status_code?: string; status?: string };
    last = j.status_code || "";
    if (last === "FINISHED") return;
    if (last === "ERROR") throw new Error(`Instagram could not process it: ${j.status || "no reason given"}`);
    await new Promise((f) => setTimeout(f, 3000));
  }
  throw new Error(`Instagram is still processing it after ${seconds}s (last status: ${last || "unknown"})`);
}

export type Published = { ok: boolean; url: string; error: string; platform: string; pending?: boolean; note?: string };

/* One press, one post: a second press while the first is still going out is turned away. */
const going = new Set<string>();
export async function publishPost(postId: string): Promise<Published> {
  if (going.has(postId)) return { ok: false, url: "", error: "That one is going out right now", platform: "" };
  going.add(postId);
  try { return await publishNow(postId); } finally { going.delete(postId); }
}

async function publishNow(postId: string): Promise<Published> {
  const db = getDb();
  const post = db.prepare(`
    SELECT p.*, COALESCE(p.file_id, c.file_id) AS image
    FROM posts p LEFT JOIN creations c ON c.id = p.creation_id WHERE p.id = ?`)
    .get(postId) as { id: string; platform: string; caption: string; status: string; image: string | null } | undefined;
  if (!post) return { ok: false, url: "", error: "That post is not here any more", platform: "" };
  if (post.status === "posted") return { ok: false, url: "", error: "That one has already gone out", platform: post.platform };

  /* Sign-off before anything else. A post that has not been cleared should not even get as far
     as having its picture uploaded. */
  const gate = publishAllowed(postId);
  if (!gate.ok) return { ok: false, url: "", error: gate.reason, platform: post.platform };

  /* LinkedIn goes through Zapier rather than a connection of Traction's own, and takes a minute
     or two. It shows as posted when LinkedIn has confirmed it. */
  if (AGENT_PUBLISH_PLATFORMS.includes(post.platform)) {
    /* With its picture. If the picture cannot be set down the post does not go: a post that was
       approved with a picture must not turn up without one. */
    let picture: { url: string; photo: string } | null = null;
    if (post.image && !isVideo(post.image) && canPlace()) {
      try { picture = await placePicture(post.image, page, post.platform); }
      catch (e) { return { ok: false, url: "", error: `The picture could not be attached, so nothing was posted: ${(e as Error).message}`, platform: post.platform }; }
    }
    const h = await handToPublisher(post, picture);
    if (!h.ok && picture) await dropPlaced(picture.photo).catch(() => {});
    return h.ok
      ? { ok: true, url: "", error: "", platform: post.platform, pending: true, note: h.ref ? `Handed to the ${h.who} (${h.ref}). It will show as posted when it is live.` : "Going to LinkedIn now. It will show as posted when it is live." }
      : { ok: false, url: "", error: h.error, platform: post.platform };
  }

  const can = publishable().find((c) => c.platform === post.platform);
  if (!can?.ready) return { ok: false, url: "", error: can?.note || `Traction cannot publish to ${post.platform}`, platform: post.platform };
  if (!post.image) return { ok: false, url: "", error: "There is no picture on this post", platform: post.platform };

  const token = getSetting("meta_token") as string;
  /* One picture or several: the slides table is the truth, and a post that predates it falls
     back to its single image rather than publishing nothing. */
  const slides = (() => {
    const m = mediaFor(postId);
    return m.length ? m.slice(0, CAROUSEL_MAX) : [post.image as string];
  })();
  /* Pictures set down for Instagram to collect, taken away again whatever happens. */
  const placed: { drop: () => Promise<void> }[] = [];
  let pg: Page | null = null;
  const pageOnce = async () => (pg ??= await page());
  const place = async (fid: string) => { const p = await placePicture(fid, pageOnce); placed.push(p); return p.url; };
  try {
    let link = "";

    if (post.platform === "Instagram") {
      const user = getSetting("ig_user_id");
      let parent: string | undefined;

      if (slides.length > 1) {
        /* A carousel is n+1 containers: one per slide marked as a carousel item, then a parent
           holding their ids. Meta fetches each picture as its container is made, and every
           child carries its own 24-hour expiry — so they are built back to back here rather
           than days apart, which is the documented way to get a parent that refuses to publish. */
        const children: string[] = [];
        for (const fid of slides) {
          const url = await place(fid);
          const kid = await graph(`${user}/media`, { image_url: url, is_carousel_item: "true", access_token: token });
          if (!kid.id) throw new Error("Instagram did not accept one of the slides");
          children.push(kid.id);
        }
        const made = await graph(`${user}/media`, {
          media_type: "CAROUSEL", children: children.join(","), caption: post.caption || "", access_token: token,
        });
        if (!made.id) throw new Error("Instagram did not make the carousel");
        parent = made.id;
      } else if (isVideo(slides[0])) {
        /* Instagram has no "video post" any more — a video is a reel, and it says so with
           media_type. The video is sent straight to it, and the container then has to be waited for. */
        const m = await mediaOf(slides[0], post.platform);
        const made = await graph(`${user}/media`, {
          media_type: "REELS", upload_type: "resumable", caption: post.caption || "", access_token: token,
        });
        if (!made.id) throw new Error("Instagram did not make the reel container");
        const sent = await fetch(`https://rupload.facebook.com/ig-api-upload/${META_API_VERSION}/${made.id}`, {
          method: "POST", body: new Uint8Array(m.bytes), signal: AbortSignal.timeout(300000),
          headers: { Authorization: `OAuth ${token}`, offset: "0", file_size: String(m.bytes.length) },
        });
        if (!sent.ok) throw new Error(`Instagram did not accept the video (HTTP ${sent.status})`);
        await waitForContainer(made.id, token);
        parent = made.id;
      } else {
        /* A container first, then publish it. Meta fetches the picture in between, which is why
           the two calls are separate and why the URL has to stay reachable until it has. */
        const made = await graph(`${user}/media`, { image_url: await place(slides[0]), caption: post.caption || "", access_token: token });
        if (!made.id) throw new Error("Instagram did not make the post container");
        await waitForContainer(made.id, token, 60);
        parent = made.id;
      }

      const out = await graph(`${user}/media_publish`, { creation_id: parent, access_token: token });
      /* It is out by now. A link that cannot be read must not look like a failure, or the next
         press of the button puts the same post up twice. */
      link = await fetch(`${GRAPH}/${out.id}?fields=permalink&access_token=${token}`, { signal: AbortSignal.timeout(60000) })
        .then(async (r) => ((await r.json()) as { permalink?: string }).permalink || "").catch(() => "");
    } else {
      const pg = await pageOnce();

      if (slides.length > 1) {
        /* Facebook does not have Instagram's carousel. Several pictures on one post is a
           different shape entirely: each photo is uploaded unpublished, which gives it an id
           and shows it to nobody, and then one feed post attaches them all.

           Unpublished photos are swept by Facebook after about 24 hours, so they are uploaded
           immediately before the post that claims them rather than prepared in advance. */
        const ids: string[] = [];
        for (const fid of slides) {
          const up = await graphUpload(`${pg.id}/photos`, { published: "false", access_token: pg.token }, await mediaOf(fid, post.platform));
          if (!up.id) throw new Error("Facebook did not accept one of the pictures");
          ids.push(up.id);
        }
        const body: Record<string, string> = { message: post.caption || "", access_token: pg.token };
        ids.forEach((id, i) => { body[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id }); });
        const out = await graph(`${pg.id}/feed`, body);
        link = out.id ? `https://www.facebook.com/${out.id}` : "";
      } else if (isVideo(slides[0])) {
        /* Facebook keeps video on its own edge; /photos would simply refuse it. */
        const out = await graphUpload(`${pg.id}/videos`, { description: post.caption || "", access_token: pg.token }, await mediaOf(slides[0], post.platform), GRAPH.replace("//graph.", "//graph-video."));
        link = out.id ? `https://www.facebook.com/${out.id}` : "";
      } else {
        const out = await graphUpload(`${pg.id}/photos`, { caption: post.caption || "", access_token: pg.token }, await mediaOf(slides[0], post.platform));
        link = out.id ? `https://www.facebook.com/${out.id}` : "";
      }
    }

    /* The live link is the evidence, so it is written down in the same breath as the publish. */
    db.prepare("UPDATE posts SET status = 'posted', posted_url = ?, updated_at = ? WHERE id = ?").run(link, now(), postId);
    return { ok: true, url: link, error: "", platform: post.platform };
  } catch (e) {
    return { ok: false, url: "", error: (e as Error).message, platform: post.platform };
  } finally {
    for (const p of placed) await p.drop();
  }
}
