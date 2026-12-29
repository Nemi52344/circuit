import type Database from "better-sqlite3";
import { getDb, newId, now } from "@/lib/db";
import { fetchUrl } from "@/lib/sources";
import { getAgent, runAgent, type Agent } from "@/lib/agents";
import { startBlog } from "@/lib/blogs";
import { userError } from "@/lib/http";
import { readSeoPage, auditSite, scores, tidyPlan, siteAddress, type SeoPage, type SiteFiles, type Finding, type SeoPlan } from "@/lib/seomath";

/* The website check. Somebody types an address; Nexus reads the site the way a search engine
   would, lists what to fix, and then its SEO agent adds what the rules cannot see: where to
   start, which questions buyers ask that the site does not answer, and the blog articles that
   would answer them. Those go to Blogs with one press.

   The list of findings is saved as soon as the reading is done, so it is there even if the
   agent's part fails. Nothing here changes the website: it reads, and it says. */

export type Audit = {
  id: string; url: string; status: "reading" | "thinking" | "ready" | "failed"; pages: number;
  findings: Finding[]; scores: { area: string; score: number }[]; plan: SeoPlan | null;
  read: { url: string; title: string; words: number; ms: number }[];
  error: string; plan_error: string; by: string; created_at: string; updated_at: string;
};
type Row = { id: string; url: string; status: string; pages: number; facts: string; findings: string; plan: string; error: string; by_name: string; created_at: string; updated_at: string };

const ready = new WeakSet<Database.Database>();
function table(db: Database.Database = getDb()): Database.Database {
  if (ready.has(db)) return db;
  db.exec(`CREATE TABLE IF NOT EXISTS seo_audits (
    id TEXT PRIMARY KEY, url TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'reading', pages INTEGER NOT NULL DEFAULT 0,
    facts TEXT NOT NULL DEFAULT '{}', findings TEXT NOT NULL DEFAULT '[]', plan TEXT NOT NULL DEFAULT '',
    error TEXT NOT NULL DEFAULT '', by_name TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  )`);
  ready.add(db);
  return db;
}

declare global {
  // eslint-disable-next-line no-var
  var __circuitSeo: Set<string> | undefined;
}
const running = () => (global.__circuitSeo ??= new Set<string>());
const parse = <T,>(raw: string, empty: T): T => { try { return (JSON.parse(raw || "") as T) ?? empty; } catch { return empty; } };

function toAudit(r: Row, full = true): Audit {
  const facts = parse<{ pages?: SeoPage[]; plan_error?: string }>(r.facts, {});
  const findings = parse<Finding[]>(r.findings, []);
  /* Marked as under way by a copy of Nexus that is no longer running. */
  const stranded = (r.status === "reading" || r.status === "thinking") && !running().has(r.id);
  return {
    id: r.id, url: r.url, pages: r.pages,
    status: stranded ? (findings.length ? "ready" : "failed") : (r.status as Audit["status"]),
    findings: full ? findings : [], scores: scores(findings), plan: parse<SeoPlan | null>(r.plan, null),
    read: full ? (facts.pages || []).map((p) => ({ url: p.url, title: p.title, words: p.words, ms: p.ms })) : [],
    error: stranded && !findings.length ? "Nexus was restarted while this site was being read. Check it again." : r.error,
    plan_error: stranded && findings.length ? "Nexus was restarted before the SEO agent finished. Check the site again for its part." : facts.plan_error || "",
    by: r.by_name, created_at: r.created_at, updated_at: r.updated_at,
  };
}

export function listAudits(): Audit[] {
  return (table().prepare("SELECT * FROM seo_audits ORDER BY created_at DESC LIMIT 30").all() as Row[]).map((r) => toAudit(r, false));
}
export function getAudit(id: string): Audit | null {
  const r = table().prepare("SELECT * FROM seo_audits WHERE id = ?").get(id) as Row | undefined;
  return r ? toAudit(r) : null;
}
export function deleteAudit(id: string) {
  table().prepare("DELETE FROM seo_audits WHERE id = ?").run(id);
}

/* ---------------- reading the site ---------------- */
const MAX_PAGES = 20;
const SKIP = /\.(jpg|jpeg|png|gif|webp|svg|pdf|zip|mp4|mov|css|js|ico|xml|json)(\?|$)|\/(cart|checkout|account|login|signin|register|wp-admin|wp-json|feed)(\/|$)/i;
const norm = (u: string) => u.replace(/[#?].*$/, "").replace(/\/$/, "");

async function textOf(url: string): Promise<string | null> {
  try {
    const r = await fetchUrl(url, { accept: "text/plain,application/xml,text/xml,*/*", maxBytes: 2_000_000, timeoutMs: 12000 });
    const body = r.buffer.toString("utf8");
    /* A site that answers every address with its home page has not got the file. */
    return r.ok && !/<html[\s>]/i.test(body.slice(0, 2000)) ? body : null;
  } catch { return null; }
}

export async function readSite(address: string): Promise<{ pages: SeoPage[]; files: SiteFiles }> {
  const start = new URL(address);
  const origin = start.origin;
  const robots = await textOf(`${origin}/robots.txt`);
  const named = (robots || "").match(/^\s*sitemap\s*:\s*(\S+)/im)?.[1];
  const sitemap = await textOf(named || `${origin}/sitemap.xml`);
  const llms = await textOf(`${origin}/llms.txt`);

  const pages: SeoPage[] = [];
  const broken: { url: string; why: string }[] = [];
  const seen = new Set<string>();
  let host = start.hostname.replace(/^www\./, "");
  let https = start.protocol === "https:";
  const queue: string[] = [start.toString()];
  /* The sitemap is the site's own list of what matters, so its pages go to the front. */
  const listed = Array.from((sitemap || "").matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)).map((m) => m[1]).filter((u) => !/\.xml(\?|$)/i.test(u)).slice(0, 40);

  const sameSite = (u: string) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) && x.hostname.replace(/^www\./, "") === host && !SKIP.test(x.pathname); } catch { return false; } };
  let first = true;
  while (queue.length && pages.length < MAX_PAGES && seen.size < MAX_PAGES * 3) {
    const url = queue.shift()!;
    if (seen.has(norm(url))) continue;
    seen.add(norm(url));
    const began = Date.now();
    try {
      const r = await fetchUrl(url, { maxBytes: 4_000_000, timeoutMs: 20000 });
      const ms = Date.now() - began;
      if (first) {
        first = false;
        const landed = new URL(r.finalUrl);
        host = landed.hostname.replace(/^www\./, "");
        https = landed.protocol === "https:";
        queue.push(...listed.filter(sameSite));
      }
      if (!r.ok) { broken.push({ url, why: `HTTP ${r.status}` }); continue; }
      if (!/html/i.test(r.contentType)) continue;
      const html = r.buffer.toString("utf8");
      seen.add(norm(r.finalUrl));
      if (!pages.some((p) => norm(p.url) === norm(r.finalUrl))) pages.push(readSeoPage(r.finalUrl, html, r.status, ms));
      const links = Array.from(html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["']/gi))
        .map((m) => { try { return new URL(m[1].replace(/&amp;/g, "&"), r.finalUrl).toString().replace(/#.*$/, ""); } catch { return ""; } })
        .filter((u) => u && sameSite(u) && !seen.has(norm(u)));
      queue.push(...new Set(links));
    } catch (e) {
      if (first) throw new Error(`The site did not answer: ${(e as Error).message}`);
      broken.push({ url, why: (e as Error).message.slice(0, 80) });
    }
  }
  if (!pages.length) throw new Error(broken[0] ? `The site did not load (${broken[0].why}).` : "No readable page was found at that address.");
  return { pages, files: { https, robots, sitemap: Boolean(sitemap), llms: Boolean(llms), broken } };
}

/* ---------------- the SEO agent ---------------- */
export const SEO_AGENT = {
  name: "SEO and AEO specialist",
  purpose: "Turns a website check into what to do first, and finds the questions and blog topics the site is missing",
  prompt: `You are given a check of one website: its pages (address, title, description, headings, word count) and the list of problems already found by fixed rules. Do NOT repeat those problems back; they are already shown.
Add what the rules cannot see, for both search engines (SEO) and AI assistants such as ChatGPT, Perplexity and Google's AI answers (AEO):
1. summary: in 3 or 4 plain sentences, how findable this site is today and the single biggest thing holding it back.
2. first_steps: the 3 to 5 things to do first, in order, chosen from the problems found and from what you see in the pages. Each with a title and exactly how to do it on this site. Name real pages.
3. ai_questions: 8 to 12 questions real buyers type into ChatGPT or Google about this kind of product, that this site should be the answer to and currently does not answer clearly. Search to find how people actually phrase them.
4. blog_topics: 6 to 10 blog articles that would fill those gaps. Each has the topic as a working title, the main keyword phrase, the question it answers, and one line on why it is worth writing. Do not propose an article the site already has.
5. keywords: up to 15 search phrases this site should be found for, most valuable first.
Never state a ranking, a search volume or a traffic number: you cannot see them. Write for a marketing person, not a developer.`,
  shape: `{"summary":"","first_steps":[{"title":"","how":""}],"ai_questions":[""],"blog_topics":[{"topic":"","keyword":"","answers":"the question it answers","why":""}],"keywords":[""]}`,
  context: ["brand", "knowledge"], search: 1,
};

/* The agent is a row like any other, so it shows under Agents and its instruction can be edited.
   Made the first time it is needed. */
export function seoAgent(): Agent {
  const db = getDb();
  const have = db.prepare("SELECT id FROM agents WHERE name = ?").get(SEO_AGENT.name) as { id: string } | undefined;
  if (have) return getAgent(have.id) as Agent;
  const id = newId();
  db.prepare(`INSERT INTO agents (id, name, purpose, prompt, shape, search, context, builtin, active, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`)
    .run(id, SEO_AGENT.name, SEO_AGENT.purpose, SEO_AGENT.prompt, SEO_AGENT.shape, SEO_AGENT.search, JSON.stringify(SEO_AGENT.context), now(), now());
  return getAgent(id) as Agent;
}

/* ---------------- one check, start to finish ---------------- */
async function run(id: string, address: string) {
  const db = table();
  const set = (sql: string, ...a: unknown[]) => db.prepare(`UPDATE seo_audits SET ${sql}, updated_at = ? WHERE id = ?`).run(...a, now(), id);
  try {
    const { pages, files } = await readSite(address);
    const findings = auditSite(pages, files);
    set("status = 'thinking', pages = ?, facts = ?, findings = ?", pages.length, JSON.stringify({ pages, files: { ...files, robots: files.robots === null ? null : files.robots.slice(0, 4000) } }), JSON.stringify(findings));

    const r = await runAgent(seoAgent(), {
      website: address,
      pages: pages.map((p) => ({ url: p.url, title: p.title, description: p.description.slice(0, 200), h1: p.h1.slice(0, 2), headings: p.h2.slice(0, 8), words: p.words, schema: p.schema })),
      problems_found: findings.map((f) => ({ area: f.area, priority: f.priority, problem: f.title, pages: f.pages.slice(0, 6) })),
    });
    const plan = r.ok ? tidyPlan(r.answer) : null;
    if (plan && (plan.summary || plan.blog_topics.length)) set("status = 'ready', plan = ?", JSON.stringify(plan));
    else set("status = 'ready', facts = json_set(facts, '$.plan_error', ?)", (r.error || "The SEO agent came back with nothing. Check the site again for its part.").slice(0, 300));
  } catch (e) {
    set("status = 'failed', error = ?", (e as Error).message.slice(0, 300));
  } finally {
    running().delete(id);
  }
}

export function startAudit(input: string, by: string): Audit {
  const address = siteAddress(input);
  if (!address) throw userError("That does not look like a website address. Type it like bncmotors.in");
  if (running().size >= 2) throw userError("Two sites are being checked already. Start this one when one of them is done.");
  const id = newId();
  table().prepare("INSERT INTO seo_audits (id, url, status, by_name, created_at, updated_at) VALUES (?, ?, 'reading', ?, ?, ?)").run(id, address, by, now(), now());
  running().add(id);
  void run(id, address);
  return getAudit(id) as Audit;
}

/* One of the agent's topics, handed to Blogs to be written. */
export function topicToBlog(id: string, index: number, by: string): Audit {
  const audit = getAudit(id);
  const topic = audit?.plan?.blog_topics[index];
  if (!audit || !audit.plan || !topic) throw userError("That topic is not here any more");
  if (topic.blog_id) return audit;
  const blog = startBlog({
    topic: topic.topic, keyword: topic.keyword, length: "standard",
    notes: [`From the website check of ${audit.url}.`, topic.answers ? `It should answer: ${topic.answers}` : "", topic.why].filter(Boolean).join(" "),
  }, by);
  const plan: SeoPlan = { ...audit.plan, blog_topics: audit.plan.blog_topics.map((t, i) => (i === index ? { ...t, blog_id: blog.id } : t)) };
  table().prepare("UPDATE seo_audits SET plan = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(plan), now(), id);
  return getAudit(id) as Audit;
}
