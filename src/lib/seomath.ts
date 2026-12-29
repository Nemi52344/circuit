/* What a website check looks at, kept apart from the network and the database so every rule can
   be tested.

   Two readers in mind. Search engines (SEO): can the page be found, read and ranked. And the AI
   assistants people now ask instead of searching (AEO, answer engine optimisation): can the page
   be quoted as the answer. Each finding says what is wrong, why it matters and what to do, in
   words for the person who has to do it, and names the pages it is about.

   Only things that can be seen from outside are checked. Rankings, traffic and backlinks need
   paid tools or the site's own Search Console, and nothing here pretends to know them. */

export type SeoPage = {
  url: string; status: number; ms: number;
  title: string; description: string; h1: string[]; h2: string[];
  canonical: string; noindex: boolean; lang: string; viewport: boolean;
  og_title: boolean; og_image: boolean;
  images: number; images_no_alt: number; words: number; links_out: number;
  schema: string[]; question_headings: number; dated: boolean; author: boolean;
};
export type SiteFiles = { https: boolean; robots: string | null; sitemap: boolean; llms: boolean; broken: { url: string; why: string }[] };
export type Area = "Technical" | "On-page" | "Content" | "AI answers";
export const AREAS: Area[] = ["Technical", "On-page", "Content", "AI answers"];
export type Finding = { key: string; area: Area; priority: 1 | 2 | 3; title: string; why: string; how: string; pages: string[] };

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, " ");
const strip = (s: string) => decode(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const tags = (html: string, tag: string) => Array.from(html.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "gi"))).map((m) => strip(m[1])).filter(Boolean);
const attr = (tag: string, name: string) => decode((tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i")) || []).slice(1).find((x) => x !== undefined) || "");
function meta(html: string, name: string): string {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (attr(m[0], "name").toLowerCase() === name || attr(m[0], "property").toLowerCase() === name) return attr(m[0], "content").trim();
  }
  return "";
}

/* Every "@type" a page declares in its JSON-LD, however deeply it is nested. */
export function schemaTypes(html: string): string[] {
  const out = new Set<string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!v || typeof v !== "object") return;
    const t = (v as Record<string, unknown>)["@type"];
    for (const x of Array.isArray(t) ? t : [t]) if (typeof x === "string") out.add(x);
    Object.values(v as Record<string, unknown>).forEach(walk);
  };
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(m[1].trim())); } catch { /* broken markup declares nothing */ }
  }
  return [...out].sort();
}

const QUESTION = /\?\s*$|^(what|why|how|when|where|which|who|can|does|do|is|are|should|will)\b/i;

export function readSeoPage(url: string, html: string, status = 200, ms = 0): SeoPage {
  const schema = schemaTypes(html);
  const clean = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>|<svg[\s\S]*?<\/svg>|<!--[\s\S]*?-->/gi, " ");
  const head = (clean.match(/<head[\s\S]*?<\/head>/i) || [clean])[0];
  const body = (clean.match(/<body[\s\S]*<\/body>/i) || [clean])[0];
  const imgs = Array.from(clean.matchAll(/<img\b[^>]*>/gi)).map((m) => m[0]);
  const h1 = tags(clean, "h1"), h2 = tags(clean, "h2"), h3 = tags(clean, "h3");
  let host = "";
  try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { /* a bad address has no host */ }
  const links = new Set<string>();
  for (const m of clean.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["']/gi)) {
    try { const u = new URL(decode(m[1]), url); if (u.hostname.replace(/^www\./, "") === host) links.add(u.pathname.replace(/\/$/, "")); } catch { /* not a link */ }
  }
  const canonical = (Array.from(head.matchAll(/<link\b[^>]*>/gi)).map((m) => m[0]).find((l) => /\bcanonical\b/i.test(attr(l, "rel"))) || "");
  return {
    url, status, ms,
    title: tags(head, "title")[0] || "", description: meta(html, "description"),
    h1, h2: h2.slice(0, 20),
    canonical: canonical ? attr(canonical, "href") : "",
    noindex: /noindex/i.test(meta(html, "robots")),
    lang: attr((clean.match(/<html\b[^>]*>/i) || [""])[0], "lang"),
    viewport: Boolean(meta(html, "viewport")),
    og_title: Boolean(meta(html, "og:title")), og_image: Boolean(meta(html, "og:image")),
    images: imgs.length, images_no_alt: imgs.filter((i) => !attr(i, "alt").trim()).length,
    words: strip(body).split(/\s+/).filter(Boolean).length,
    links_out: links.size,
    schema,
    question_headings: [...h1, ...h2, ...h3].filter((h) => QUESTION.test(h)).length,
    dated: Boolean(meta(html, "article:published_time") || /<time\b[^>]*datetime=/i.test(clean) || /"datePublished"/.test(html)),
    author: Boolean(meta(html, "author") || /"author"\s*:/.test(html) || /rel=["']author["']/i.test(clean)),
  };
}

/* The assistants people ask instead of searching. A site that shuts them out cannot be the answer. */
export const AI_BOTS = ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "PerplexityBot", "Google-Extended"];

/* Which of them robots.txt turns away from the whole site. Its own rule wins over the rule for everyone. */
export function blockedBots(robots: string | null): string[] {
  if (!robots) return [];
  const groups: { agents: string[]; rules: string[] }[] = [];
  let cur: { agents: string[]; rules: string[] } | null = null, inRules = false;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === "user-agent") {
      if (!cur || inRules) { cur = { agents: [], rules: [] }; groups.push(cur); inRules = false; }
      cur.agents.push(val.toLowerCase());
    } else if (cur && (key === "disallow" || key === "allow")) { inRules = true; cur.rules.push(`${key}:${val}`); }
  }
  const shut = (g?: { rules: string[] }) => Boolean(g && g.rules.includes("disallow:/") && !g.rules.includes("allow:/"));
  const all = groups.find((g) => g.agents.includes("*"));
  return AI_BOTS.filter((bot) => {
    const own = groups.find((g) => g.agents.includes(bot.toLowerCase()));
    return own ? shut(own) : shut(all);
  });
}

const ARTICLE = /\/(blog|blogs|news|article|articles|stories|insights|resources|guides?)(\/|$)/i;
const short = (u: string) => { try { const x = new URL(u); return (x.pathname + x.search) || "/"; } catch { return u; } };
const dupes = (pages: SeoPage[], pick: (p: SeoPage) => string): string[] => {
  const by = new Map<string, string[]>();
  for (const p of pages) { const v = pick(p).trim().toLowerCase(); if (v) by.set(v, [...(by.get(v) || []), p.url]); }
  return [...by.values()].filter((l) => l.length > 1).flat();
};

/* Everything worth fixing, most important first. A rule that finds nothing says nothing. */
export function auditSite(pages: SeoPage[], files: SiteFiles): Finding[] {
  const out: Finding[] = [];
  const add = (key: string, area: Area, priority: 1 | 2 | 3, title: string, why: string, how: string, list: string[] = []) => {
    out.push({ key, area, priority, title, why, how, pages: [...new Set(list.map(short))].slice(0, 25) });
  };
  const where = (test: (p: SeoPage) => boolean) => pages.filter(test).map((p) => p.url);
  const some = (key: string, area: Area, priority: 1 | 2 | 3, list: string[], title: (n: number) => string, why: string, how: string) => { if (list.length) add(key, area, priority, title(list.length), why, how, list); };
  const n = (count: number, one: string, many: string) => (count === 1 ? `1 ${one}` : `${count} ${many}`);

  /* ---- technical ---- */
  if (!files.https) add("https", "Technical", 1, "The site does not open on a secure (https) address", "Browsers warn visitors away from it and search engines rank it lower.", "Ask whoever hosts the site to switch on an SSL certificate and send every http address to its https one.");
  if (files.broken.length) add("broken", "Technical", 1, `${n(files.broken.length, "page does", "pages do")} not load`, "A visitor or a search engine that follows a link there hits a dead end.", "Fix each page, or send its address to the page that replaced it.", files.broken.map((b) => b.url));
  some("noindex", "Technical", 1, where((p) => p.noindex), (c) => `${n(c, "page is", "pages are")} marked to stay out of search`, "A page marked noindex never appears in search results, whatever else is done to it.", "Take the noindex tag off every page that should be found. Leave it only on pages meant to stay private.");
  some("viewport", "Technical", 1, where((p) => !p.viewport), (c) => `${n(c, "page is", "pages are")} not set up for phones`, "Most people arrive on a phone, and search engines judge the phone version first.", "Add the viewport tag to the page template: <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">.");
  some("slow", "Technical", 2, where((p) => p.ms > 3000), (c) => `${n(c, "page takes", "pages take")} more than 3 seconds to answer`, "People leave a slow page, and speed is part of how pages are ranked. This was timed from this computer, so check it again with Google PageSpeed.", "Compress large pictures, switch on caching, and ask the host why the server is slow to answer.");
  if (!files.sitemap) add("sitemap", "Technical", 2, "There is no sitemap", "A sitemap is the list of pages a search engine reads first. Without one, new pages take longer to be found.", "Publish a sitemap.xml that lists every page, and name it in robots.txt.");
  if (files.robots === null) add("robots", "Technical", 3, "There is no robots.txt", "It is where search engines and AI assistants look for the rules of the site and for the sitemap.", "Add a robots.txt that allows the whole site and names the sitemap.");
  some("canonical", "Technical", 3, where((p) => !p.canonical), (c) => `${n(c, "page has", "pages have")} no canonical address`, "When one page answers at two addresses, search engines split its ranking between them.", "Add a canonical link to each page's head that names its one true address.");
  some("lang", "Technical", 3, where((p) => !p.lang), (c) => `${n(c, "page does", "pages do")} not say what language it is in`, "Search engines and screen readers use it to serve the page to the right people.", "Set the language on the page's html tag, for example lang=\"en-IN\".");

  /* ---- on-page ---- */
  some("title-missing", "On-page", 1, where((p) => !p.title.trim()), (c) => `${n(c, "page has", "pages have")} no title`, "The title is the blue link in search results and the strongest signal of what a page is about.", "Give each page its own title: what the page offers first, then the brand name.");
  some("title-dupe", "On-page", 2, dupes(pages, (p) => p.title), (c) => `${c} pages share a title with another page`, "Pages with the same title compete with each other, and a searcher cannot tell them apart.", "Rewrite each so it names what is different about that page.");
  some("title-long", "On-page", 3, where((p) => p.title.length > 60), (c) => `${n(c, "title is", "titles are")} longer than 60 characters`, "Search results cut a long title off, usually losing the brand name or the point.", "Shorten each to 60 characters or fewer, with the important words first.");
  some("title-short", "On-page", 3, where((p) => p.title.trim().length > 0 && p.title.trim().length < 25), (c) => `${n(c, "title is", "titles are")} very short`, "A two-word title wastes the one line that tells a searcher why to click.", "Say what the page offers and for whom, in 40 to 60 characters.");
  some("desc-missing", "On-page", 2, where((p) => !p.description.trim()), (c) => `${n(c, "page has", "pages have")} no description`, "The description is the two lines under the link in search results. Without one, the search engine picks whatever text it finds.", "Write 120 to 155 characters for each page: what it offers and why to click.");
  some("desc-dupe", "On-page", 2, dupes(pages, (p) => p.description), (c) => `${c} pages share a description with another page`, "A copied description tells a searcher nothing about this page.", "Write one for each page.");
  some("desc-long", "On-page", 3, where((p) => p.description.length > 160), (c) => `${n(c, "description is", "descriptions are")} longer than 160 characters`, "The end is cut off in search results.", "Trim each to 155 characters, with the point in the first sentence.");
  some("h1-missing", "On-page", 2, where((p) => !p.h1.length), (c) => `${n(c, "page has", "pages have")} no main heading`, "The main heading (H1) tells readers and search engines what the page is about. A picture of words does not count.", "Give each page one H1 that says in plain words what it covers.");
  some("h1-many", "On-page", 3, where((p) => p.h1.length > 1), (c) => `${n(c, "page has", "pages have")} more than one main heading`, "Several H1s blur what the page is mainly about.", "Keep one H1 and turn the others into H2s.");
  some("alt", "On-page", 2, where((p) => p.images >= 3 && p.images_no_alt / p.images > 0.2), (c) => `Pictures on ${n(c, "page have", "pages have")} no description`, "Alt text is how search engines, AI assistants and blind visitors know what a picture shows. Product photos without it cannot appear in image search.", "Add a short alt text to each picture that says what it shows, for example the model and colour.");
  some("og", "On-page", 3, where((p) => !p.og_title || !p.og_image), (c) => `${n(c, "page has", "pages have")} no sharing preview`, "A link shared on WhatsApp, LinkedIn or Facebook shows up bare, with no picture or headline.", "Add og:title, og:description and og:image tags to the page template.");

  /* ---- content ---- */
  const articles = pages.filter((p) => ARTICLE.test(p.url));
  some("thin", "Content", 2, where((p) => p.words < 250 && !p.noindex), (c) => `${n(c, "page has", "pages have")} very little to read`, "A page with under 250 words gives a search engine almost nothing to rank and an AI assistant nothing to quote.", "Add what a buyer would ask on that page: what it is, who it is for, the details, and the next step.");
  if (!articles.length) add("no-blog", "Content", 2, "No blog or articles were found on the site", "Product pages answer only people who already know the product. Articles are what bring in people who are still asking questions.", "Start a blog section and publish regularly. The topics below are written from what this site is missing.");
  some("links", "Content", 3, where((p) => p.links_out < 3), (c) => `${n(c, "page links", "pages link")} to almost nothing else on the site`, "Links between pages are how visitors and search engines find the rest of the site.", "From each page, link to the two or three pages a reader would want next.");

  /* ---- AI answers ---- */
  const blocked = blockedBots(files.robots);
  if (blocked.length) add("ai-blocked", "AI answers", 1, `robots.txt shuts out ${blocked.join(", ")}`, "These are the readers behind ChatGPT, Claude, Perplexity and Google's AI answers. A site they may not read cannot be named in an answer.", "Remove the Disallow rule for these names in robots.txt, unless shutting them out was a deliberate choice.");
  const types = new Set(pages.flatMap((p) => p.schema));
  if (!["Organization", "LocalBusiness", "Corporation", "AutomotiveBusiness", "Store"].some((t) => types.has(t))) add("schema-org", "AI answers", 2, "The site does not say who the company is in a form machines read", "Organization markup is where search engines and AI assistants take the company's name, logo, contacts and social profiles from.", "Add Organization structured data (JSON-LD) to the home page: name, logo, address, phone, and links to the social profiles.");
  if (!types.has("FAQPage")) add("schema-faq", "AI answers", 2, "There are no questions and answers marked up", "AI assistants and Google lift answers straight from question-and-answer blocks. Without them the answer comes from somebody else's site.", "Add a short FAQ to the main product and service pages, written as real buyer questions, and mark it up as FAQPage.");
  if (!pages.some((p) => p.question_headings > 0)) add("questions", "AI answers", 2, "No heading on the site is written as a question", "People ask AI assistants full questions. Pages whose headings are those questions, answered in the next two sentences, are the ones quoted.", "Rewrite some headings as the question a buyer would ask, and answer it directly underneath before going into detail.");
  if (!types.has("Product") && !types.has("Vehicle") && !types.has("Service")) add("schema-product", "AI answers", 3, "Products are not marked up", "Product markup is how price, model and availability reach search results and AI answers without being guessed.", "Add Product structured data to each product page: name, picture, description, brand and offer.");
  if (articles.length) {
    some("article-schema", "AI answers", 3, articles.filter((p) => !p.schema.some((t) => /Article|BlogPosting/.test(t))).map((p) => p.url), (c) => `${n(c, "article has", "articles have")} no article markup`, "Article markup carries the headline, date and author, which is what makes an article look trustworthy enough to quote.", "Add Article structured data to the blog template.");
    some("article-author", "AI answers", 3, articles.filter((p) => !p.dated || !p.author).map((p) => p.url), (c) => `${n(c, "article does", "articles do")} not show a date or an author`, "Undated, unsigned writing is treated as less reliable by search engines and by AI assistants choosing a source.", "Show who wrote each article and when it was published or last updated.");
  }
  if (!files.llms) add("llms", "AI answers", 3, "There is no llms.txt", "It is a new, optional file that gives AI assistants a short guide to the site's most important pages. Few sites have it yet, so it is cheap to be early.", "Publish an llms.txt at the top of the site listing the main pages with one line on each.");

  return out.sort((a, b) => a.priority - b.priority || AREAS.indexOf(a.area) - AREAS.indexOf(b.area));
}

/* A mark out of 100 for each area, so progress shows when the same site is checked again. */
const COST = { 1: 25, 2: 12, 3: 5 } as const;
export function scores(findings: Finding[]): { area: Area | "Overall"; score: number }[] {
  const each = AREAS.map((area) => ({ area: area as Area | "Overall", score: Math.max(0, 100 - findings.filter((f) => f.area === area).reduce((s, f) => s + COST[f.priority], 0)) }));
  return [{ area: "Overall", score: Math.round(each.reduce((s, a) => s + a.score, 0) / each.length) }, ...each];
}

/* ---- what the SEO agent adds ---- */
export type BlogTopic = { topic: string; keyword: string; answers: string; why: string; blog_id?: string };
export type SeoPlan = { summary: string; first_steps: { title: string; how: string }[]; blog_topics: BlogTopic[]; ai_questions: string[]; keywords: string[] };

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function tidyPlan(answer: unknown): SeoPlan {
  const a = (answer && typeof answer === "object" ? answer : {}) as Record<string, unknown>;
  return {
    summary: text(a.summary, 900),
    first_steps: list(a.first_steps).map((s) => ({ title: text((s as Record<string, unknown>)?.title, 160), how: text((s as Record<string, unknown>)?.how, 500) })).filter((s) => s.title).slice(0, 6),
    blog_topics: list(a.blog_topics).map((t) => {
      const r = (t || {}) as Record<string, unknown>;
      return { topic: text(r.topic, 160), keyword: text(r.keyword, 80), answers: text(r.answers, 200), why: text(r.why, 300) };
    }).filter((t) => t.topic).slice(0, 10),
    ai_questions: list(a.ai_questions).map((q) => text(q, 200)).filter(Boolean).slice(0, 12),
    keywords: list(a.keywords).map((k) => text(k, 60)).filter(Boolean).slice(0, 20),
  };
}

/* The address a person typed, made whole. Empty when it is not a website address. */
export function siteAddress(input: string): string {
  const raw = (input || "").trim();
  if (!raw || /\s/.test(raw)) return "";
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) return "";
    u.hash = "";
    return u.toString();
  } catch { return ""; }
}
