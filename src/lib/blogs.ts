import { getDb, getSetting, setSetting, newId, now } from "@/lib/db";
import { getBrand } from "@/lib/brand";
import { getBrandProfile, type SiteCrawl } from "@/lib/brandsite";
import { knowledgeBrief } from "@/lib/knowledge";
import { runChatGptJson } from "@/lib/chatgpt";
import { playbook } from "@/lib/skills";
import { userError } from "@/lib/http";
import { fetchUrl } from "@/lib/sources";
import { blogPrompt, ideasPrompt, tidyArticle, tidyIdeas, tidyRequest, tidyExample, articleFromHtml, slugOf, EXAMPLES_MAX, type Blog, type BlogExample, type BlogIdeas, type BlogLength, type BlogSource } from "@/lib/blogmath";

/* Blog articles, written here from a topic.

   They live in the drafts table beside the other written pieces, so the Drafts page still
   lists them. What is particular to a blog (its description, its search phrase, its sources,
   why a run failed) sits in the row's meta.

   Writing takes minutes, so it runs behind the request and the page asks again. Which runs are
   alive is remembered in this process only: an article still marked as being written after a
   restart has nobody writing it, and is shown as stopped rather than left spinning for ever. */
type Row = { id: string; title: string; body: string; meta: string; status: string; created_at: string; updated_at: string };
type Meta = { description?: string; meta?: string; slug?: string; keywords?: string; topic?: string; keyword?: string; length?: BlogLength; notes?: string; sources?: BlogSource[]; error?: string; by?: string };

declare global {
  // eslint-disable-next-line no-var
  var __tractionBlogs: { writing: Set<string>; ideas: boolean } | undefined;
}
const live = () => (global.__tractionBlogs ??= { writing: new Set(), ideas: false });
const MAX_AT_ONCE = 2;

function toBlog(r: Row): Blog {
  let m: Meta = {};
  try { m = JSON.parse(r.meta || "{}") as Meta; } catch { /* an old row with no details */ }
  const stopped = r.status === "writing" && !live().writing.has(r.id);
  const status = stopped ? "failed" : (["writing", "approved", "failed"].includes(r.status) ? r.status : "draft") as Blog["status"];
  return {
    id: r.id, status, title: r.title, body: r.body,
    description: m.description ?? m.meta ?? "", slug: m.slug || slugOf(r.title), keywords: m.keywords || "",
    topic: m.topic || r.title, keyword: m.keyword || "", length: m.length || "standard", notes: m.notes || "",
    sources: Array.isArray(m.sources) ? m.sources : [],
    error: stopped ? "Traction was restarted while this was being written. Press Try again." : m.error || "",
    by: m.by || "", created_at: r.created_at, updated_at: r.updated_at,
  };
}
const row = (id: string) => getDb().prepare("SELECT * FROM drafts WHERE id = ? AND type = 'blog'").get(id) as Row | undefined;
const metaOf = (r: Row): Meta => { try { return JSON.parse(r.meta || "{}") as Meta; } catch { return {}; } };
const write = (id: string, set: { title?: string; body?: string; status?: string }, meta: Meta) =>
  getDb().prepare("UPDATE drafts SET title = COALESCE(?, title), body = COALESCE(?, body), status = COALESCE(?, status), meta = ?, updated_at = ? WHERE id = ?")
    .run(set.title ?? null, set.body ?? null, set.status ?? null, JSON.stringify(meta), now(), id);

export function listBlogs(): Blog[] {
  return (getDb().prepare("SELECT * FROM drafts WHERE type = 'blog' ORDER BY updated_at DESC LIMIT 200").all() as Row[]).map(toBlog);
}
export function getBlog(id: string): Blog | null {
  const r = row(id);
  return r ? toBlog(r) : null;
}

/* What every article is written from: the brand, what is known, the site's own pages to link
   to, and what has been written already so nothing is written twice. */
function background(skip = "") {
  const profile = getBrandProfile();
  let pages: { title: string; url: string }[] = [];
  try {
    const crawl = JSON.parse(getSetting("brand_site") || "null") as SiteCrawl | null;
    pages = (crawl?.pages || []).slice(0, 12).map((p) => ({ title: String((p as { title?: string }).title || "").slice(0, 120), url: String((p as { url?: string }).url || "") })).filter((p) => p.url);
  } catch { /* no site read yet */ }
  return {
    brand: { ...getBrand(), sells: profile?.sells || "", buyers: profile?.buyers || "", problem: profile?.problem || "", cares: profile?.cares || [] },
    learned: knowledgeBrief(18),
    pages,
    written: listBlogs().filter((b) => b.id !== skip && b.title && b.status !== "failed").map((b) => b.title).slice(0, 40),
    /* Three at most, cut to size: enough to show the level without crowding out the task. */
    examples: examples().slice(0, 3).map((e) => ({ title: e.title, words: e.words, headings: e.headings, text: e.text.slice(0, 6000) })),
  };
}

function run(id: string, change = "") {
  const r = row(id);
  if (!r) return;
  const m = metaOf(r);
  const previous = change && r.body ? { title: r.title, body: r.body.slice(0, 20000) } : undefined;
  const prompt = playbook("blog") + blogPrompt({ topic: m.topic || r.title, keyword: m.keyword || "", length: m.length || "standard", notes: m.notes || "", ...background(id), previous, change });
  live().writing.add(id);
  runChatGptJson(prompt, { search: true, timeoutMs: 20 * 60 * 1000 }).then((answer) => {
    const a = tidyArticle(answer);
    if (a.error) throw new Error(a.error);
    write(id, { title: a.title, body: a.body, status: "draft" }, { ...m, description: a.description, slug: a.slug, keywords: a.keywords, sources: a.sources, error: "" });
  }).catch((e: Error) => {
    /* A rewrite that failed leaves the article that was there; only its status says so. */
    try { write(id, { status: previous ? "draft" : "failed" }, { ...m, error: e.message.slice(0, 400) }); } catch { /* the row was deleted meanwhile */ }
  }).finally(() => { live().writing.delete(id); });
}

function roomToWrite() {
  if (live().writing.size >= MAX_AT_ONCE) throw userError("Two blogs are being written already. Start this one when one of them is done.");
}

export function startBlog(raw: { topic?: unknown; keyword?: unknown; length?: unknown; notes?: unknown }, by: string): Blog {
  const q = tidyRequest(raw);
  if (q.error) throw userError(q.error);
  roomToWrite();
  const id = newId();
  const t = now();
  getDb().prepare("INSERT INTO drafts (id, type, title, body, meta, status, created_at, updated_at) VALUES (?, 'blog', ?, '', ?, 'writing', ?, ?)")
    .run(id, q.topic.slice(0, 200), JSON.stringify({ topic: q.topic, keyword: q.keyword, length: q.length, notes: q.notes, by } satisfies Meta), t, t);
  run(id);
  return getBlog(id) as Blog;
}

/* Again from the start (a failed run), or again with what to change (an article sent back). */
export function redoBlog(id: string, change: unknown): Blog {
  const r = row(id);
  if (!r) throw userError("That blog is no longer here.", 404);
  if (live().writing.has(id)) throw userError("This one is still being written.");
  const note = typeof change === "string" ? change.trim().slice(0, 1500) : "";
  if (r.body && !note) throw userError("Say what to change.");
  roomToWrite();
  write(id, { status: "writing" }, { ...metaOf(r), error: "" });
  run(id, r.body ? note : "");
  return getBlog(id) as Blog;
}

export function saveBlog(id: string, b: { title?: unknown; description?: unknown; slug?: unknown; keywords?: unknown; body?: unknown }): Blog {
  const r = row(id);
  if (!r) throw userError("That blog is no longer here.", 404);
  if (live().writing.has(id)) throw userError("This one is still being written.");
  const s = (v: unknown, max: number, was: string) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : was);
  const m = metaOf(r);
  const title = s(b.title, 200, r.title);
  if (!title) throw userError("A blog needs a title.");
  const slug = slugOf(s(b.slug, 120, m.slug || "")) || slugOf(title);
  write(id, { title, body: s(b.body, 60000, r.body) }, { ...m, description: s(b.description, 400, m.description ?? m.meta ?? ""), slug, keywords: s(b.keywords, 400, m.keywords || "") });
  return getBlog(id) as Blog;
}

export function setBlogApproved(id: string, approved: boolean): Blog {
  const r = row(id);
  if (!r) throw userError("That blog is no longer here.", 404);
  if (!r.body || r.status === "writing" || r.status === "failed") throw userError("There is no article to approve yet.");
  write(id, { status: approved ? "approved" : "draft" }, metaOf(r));
  return getBlog(id) as Blog;
}

export function deleteBlog(id: string) {
  if (live().writing.has(id)) throw userError("This one is still being written. Delete it when it is done.");
  getDb().prepare("DELETE FROM drafts WHERE id = ? AND type = 'blog'").run(id);
}

/* ---- published articles to match ---- */
function examples(): BlogExample[] {
  try { const l = JSON.parse(getSetting("blog_examples") || "[]") as BlogExample[]; return Array.isArray(l) ? l : []; } catch { return []; }
}
/* The list as the page shows it: what each one is, not its whole text. */
export const blogExamples = () => examples().map((e) => ({ id: e.id, title: e.title, url: e.url, words: e.words, added_at: e.added_at }));

/* From a link, or from text pasted in when the page cannot be read from here. */
export async function addBlogExample(raw: { url?: unknown; title?: unknown; text?: unknown }) {
  const list = examples();
  if (list.length >= EXAMPLES_MAX) throw userError(`${EXAMPLES_MAX} is the most. Remove one first.`);
  const pasted = typeof raw.text === "string" && raw.text.trim().length > 0;
  let found: { title?: unknown; url?: unknown; text?: unknown; headings?: unknown };
  if (pasted) found = { title: raw.title, url: raw.url, text: raw.text };
  else {
    const link = typeof raw.url === "string" ? raw.url.trim() : "";
    if (!/^https?:\/\/\S+\.\S+/i.test(link)) throw userError("Paste the full link to the blog, starting with https://");
    if (list.some((e) => e.url === link)) throw userError("That one is already in the list.");
    let html = "";
    try {
      const r = await fetchUrl(link, { maxBytes: 4_000_000, timeoutMs: 20000 });
      if (!r.ok) throw new Error(`the site answered ${r.status}`);
      html = r.buffer.toString("utf8");
    } catch (e) { throw userError(`That page could not be read (${(e as Error).message.slice(0, 120)}). Paste the article's text instead.`); }
    found = { ...articleFromHtml(html), url: link };
  }
  const t = tidyExample(found);
  if (t.error) throw userError(t.error);
  setSetting("blog_examples", JSON.stringify([...list, { id: newId(), title: t.title, url: t.url, words: t.words, headings: t.headings, text: t.text, added_at: now() } satisfies BlogExample]));
}
export function removeBlogExample(id: string) {
  setSetting("blog_examples", JSON.stringify(examples().filter((e) => e.id !== id)));
}

/* ---- what to write next ---- */
export function blogIdeas(): BlogIdeas {
  let saved: BlogIdeas = { status: "none", ideas: [], error: "", at: "" };
  try { saved = { ...saved, ...(JSON.parse(getSetting("blog_ideas") || "{}") as Partial<BlogIdeas>) }; } catch { /* nothing saved */ }
  if (live().ideas) return { ...saved, status: "thinking" };
  return saved.status === "thinking" ? { ...saved, status: saved.ideas.length ? "ready" : "none" } : saved;
}
export function findBlogIdeas(): BlogIdeas {
  if (live().ideas) return blogIdeas();
  const before = blogIdeas();
  const { brand, learned, written } = background();
  live().ideas = true;
  runChatGptJson(playbook("blog") + ideasPrompt({ brand, learned, written }), { search: true, timeoutMs: 12 * 60 * 1000 }).then((answer) => {
    const ideas = tidyIdeas(answer);
    if (!ideas.length) throw new Error("No ideas came back. Try again.");
    setSetting("blog_ideas", JSON.stringify({ status: "ready", ideas, error: "", at: now() } satisfies BlogIdeas));
  }).catch((e: Error) => {
    setSetting("blog_ideas", JSON.stringify({ ...before, status: before.ideas.length ? "ready" : "failed", error: e.message.slice(0, 300) } satisfies BlogIdeas));
  }).finally(() => { live().ideas = false; });
  return blogIdeas();
}
