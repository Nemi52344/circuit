/* Everything about a blog article that needs no database: its shape, the instructions it is
   written from, the checks before it goes on the website, and how it is turned into a page.
   Import-free, so the browser and the tests can both use it. */

export type BlogSource = { title: string; url: string };
export type Blog = {
  id: string; status: "writing" | "draft" | "approved" | "failed";
  title: string; description: string; slug: string; keywords: string; body: string;
  topic: string; keyword: string; length: BlogLength; notes: string;
  sources: BlogSource[]; error: string; by: string; created_at: string; updated_at: string;
};
/* An article the company has already published and is happy with: what new ones are measured against. */
export type BlogExample = { id: string; title: string; url: string; words: number; headings: string[]; text: string; added_at: string };
export const EXAMPLES_MAX = 5;
export type BlogIdea = { title: string; keyword: string; why: string };
export type BlogIdeas = { status: "none" | "thinking" | "ready" | "failed"; ideas: BlogIdea[]; error: string; at: string };

export type BlogLength = "short" | "standard" | "long";
export const BLOG_LENGTHS: { key: BlogLength; label: string; words: number }[] = [
  { key: "short", label: "Short, about 600 words", words: 600 },
  { key: "standard", label: "Standard, about 1,000 words", words: 1000 },
  { key: "long", label: "Long, about 1,500 words", words: 1500 },
];
export const wordsFor = (l: string) => (BLOG_LENGTHS.find((x) => x.key === l) || BLOG_LENGTHS[1]).words;
export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 155;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").replace(/\u0000/g, "").trim().slice(0, max) : "");

export function slugOf(title: string): string {
  return title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70).replace(/-+$/, "");
}
export const countWords = (text: string) => (text.replace(/[#*_>`\[\]()]/g, " ").match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;

/* What a person asked for, cleaned. An empty topic is the only thing refused. */
export function tidyRequest(raw: { topic?: unknown; keyword?: unknown; length?: unknown; notes?: unknown }): { topic: string; keyword: string; length: BlogLength; notes: string; error: string } {
  const topic = str(raw.topic, 300);
  const length = (BLOG_LENGTHS.some((l) => l.key === raw.length) ? raw.length : "standard") as BlogLength;
  return { topic, keyword: str(raw.keyword, 120), length, notes: str(raw.notes, 1500), error: topic.length < 4 ? "Say what the blog should be about." : "" };
}

/* The writer's answer, made safe to store. Anything missing is left empty rather than guessed,
   except the slug, which follows from the title. */
export function tidyArticle(raw: unknown): { title: string; description: string; slug: string; keywords: string; body: string; sources: BlogSource[]; error: string } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const title = str(r.title, 200).replace(/^#+\s*/, "");
  let body = str(r.body ?? r.article, 60000);
  /* The title is its own field; an article that repeats it as a first heading shows it twice. */
  const first = body.split("\n")[0] || "";
  if (/^#\s+/.test(first)) body = body.slice(first.length).trim();
  const keywords = Array.isArray(r.keywords) ? r.keywords.map((k) => str(k, 60)).filter(Boolean).slice(0, 8).join(", ") : str(r.keywords, 400);
  const sources = (Array.isArray(r.sources) ? r.sources : []).map((s) => {
    const o = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
    return { title: str(o.title, 160), url: str(o.url, 500) };
  }).filter((s) => /^https?:\/\//i.test(s.url)).slice(0, 12);
  const slug = slugOf(str(r.slug, 120) || title);
  const error = !title ? "The article came back without a title." : countWords(body) < 120 ? "The article came back too short to use." : "";
  return { title, description: str(r.description ?? r.meta, 400), slug, keywords, body, sources, error };
}

export function tidyIdeas(raw: unknown): BlogIdea[] {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return (Array.isArray(r.ideas) ? r.ideas : []).map((i) => {
    const o = (i && typeof i === "object" ? i : {}) as Record<string, unknown>;
    return { title: str(o.title, 160), keyword: str(o.keyword, 100), why: str(o.why, 300) };
  }).filter((i) => i.title).slice(0, 8);
}

/* ---- published articles to match ---- */
const entity = (s: string) => s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;|&rsquo;|&lsquo;|&apos;/g, "'").replace(/&ldquo;|&rdquo;/g, '"').replace(/&mdash;|&ndash;/g, "-").replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d))).replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)));
const bare = (s: string) => entity(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/* The article out of a web page: its headings and paragraphs in the order they are read, and
   nothing of the menu, the footer or the scripts around it. */
export function articleFromHtml(html: string): { title: string; headings: string[]; text: string } {
  let h = html.replace(/<(script|style|noscript|svg|nav|footer|header|form|aside)\b[\s\S]*?<\/\1>/gi, " ");
  const inside = h.match(/<article\b[\s\S]*<\/article>/i) || h.match(/<main\b[\s\S]*<\/main>/i);
  const pageTitle = bare((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "");
  if (inside && bare(inside[0]).length > 600) h = inside[0];
  const lines: string[] = [];
  const headings: string[] = [];
  let title = "";
  for (const m of h.matchAll(/<(h[1-4]|p|li|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const tag = m[1].toLowerCase();
    const t = bare(m[2]);
    if (!t) continue;
    if (tag === "h1") { if (!title) title = t; continue; }
    if (tag[0] === "h") { if (t.length < 160) { headings.push(t); lines.push("", `${tag === "h2" ? "##" : "###"} ${t}`, ""); } continue; }
    if (tag === "li") { if (t.length > 2 && t.length < 600) lines.push(`- ${t}`); continue; }
    if (t.length > 20) lines.push(t, "");
  }
  /* A page title usually ends with the site's own name. */
  return { title: (title || pageTitle.split(/\s+[|\u2013\u2014]\s+/)[0]).slice(0, 200), headings: headings.slice(0, 30), text: lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() };
}

/* What is kept of one: enough to show its depth and shape, not the whole page for ever. */
export function tidyExample(raw: { title?: unknown; url?: unknown; text?: unknown; headings?: unknown }): { title: string; url: string; words: number; headings: string[]; text: string; error: string } {
  const text = str(raw.text, 9000);
  const url = /^https?:\/\//i.test(str(raw.url, 500)) ? str(raw.url, 500) : "";
  const fromText = (text.match(/^#{2,3}\s+(.+)$/gm) || []).map((l) => l.replace(/^#+\s+/, ""));
  const headings = (Array.isArray(raw.headings) && raw.headings.length ? raw.headings.map((x) => str(x, 160)).filter(Boolean) : fromText).slice(0, 30);
  const words = countWords(text);
  const title = str(raw.title, 200) || (text.split("\n")[0] || "").replace(/^#+\s*/, "").slice(0, 120);
  return { title, url, words, headings, text, error: words < 150 ? "There is not enough of an article there to learn from. Paste the article's text instead." : "" };
}

/* The read-through before an article goes on the website. `ok: false` is something to fix or
   look at, never a block: a person decides. */
export type BlogCheck = { ok: boolean; label: string; hint: string };
export function blogChecks(b: { title: string; description: string; keywords: string; body: string; keyword: string; length: string; sources: BlogSource[] }): BlogCheck[] {
  const words = countWords(b.body);
  const want = wordsFor(b.length);
  const marks = (b.body.match(/\[check[^\]]*\]/gi) || []).length;
  const phrase = (b.keyword || b.keywords.split(",")[0] || "").trim().toLowerCase();
  const opening = b.body.split(/\s+/).slice(0, 120).join(" ").toLowerCase();
  const headings = (b.body.match(/^##\s+/gm) || []).length;
  const out: BlogCheck[] = [
    { ok: b.title.length > 0 && b.title.length <= TITLE_MAX, label: `Title is ${b.title.length} characters`, hint: b.title.length > TITLE_MAX ? `Google cuts titles off after about ${TITLE_MAX}.` : "" },
    { ok: b.description.length >= 70 && b.description.length <= DESCRIPTION_MAX, label: `Description is ${b.description.length} characters`, hint: b.description.length > DESCRIPTION_MAX ? `Keep it under ${DESCRIPTION_MAX} so it is not cut off.` : b.description.length < 70 ? "Too short to give a reason to click." : "" },
    { ok: words >= want * 0.75, label: `${words.toLocaleString("en-IN")} words`, hint: words < want * 0.75 ? `Shorter than the ${want.toLocaleString("en-IN")} asked for.` : "" },
    { ok: headings >= 2, label: `${headings} section heading${headings === 1 ? "" : "s"}`, hint: headings < 2 ? "Headings help people and Google find the answer." : "" },
  ];
  if (phrase) {
    const inTitle = b.title.toLowerCase().includes(phrase);
    const inOpening = opening.includes(phrase);
    out.push({ ok: inTitle && inOpening, label: `Search phrase "${phrase}"`, hint: inTitle && inOpening ? "" : `Not in the ${!inTitle && !inOpening ? "title or the opening" : !inTitle ? "title" : "opening"}.` });
  }
  out.push({ ok: marks === 0, label: marks ? `${marks} fact${marks === 1 ? "" : "s"} marked [check]` : "No facts left to check", hint: marks ? "Confirm or remove each one before publishing." : "" });
  out.push({ ok: b.sources.length > 0, label: `${b.sources.length} source${b.sources.length === 1 ? "" : "s"}`, hint: b.sources.length ? "" : "No source was given for the facts in it." });
  return out;
}

/* ---- the instructions ---- */
export type BlogBrief = {
  topic: string; keyword: string; length: string; notes: string;
  brand: Record<string, unknown>; learned: unknown[]; pages: { title: string; url: string }[]; written: string[];
  examples?: { title: string; words: number; headings: string[]; text: string }[];
  previous?: { title: string; body: string }; change?: string;
};
export function blogPrompt(b: BlogBrief): string {
  const words = wordsFor(b.length);
  const redo = b.previous && b.change;
  return `You are the blog writer inside Traction, a marketing app.
Task: ${redo ? "an earlier version of this article was sent back. Rewrite it, following job.change. Keep what was not complained about." : "write one complete blog article for the company's website, ready for a person to read and approve."}
The topic is job.topic. ${b.keyword ? "The search phrase to be found for is job.keyword." : "Choose the one search phrase a customer would type for this topic and write for it."} If job.notes is not empty, follow it.
How to write it:
- Search the web first for what is true and current on this topic, and read job.learned, which is what the company already knows, each item with its source.
- About ${words} words. Answer the reader's question in the first 100 words. Then four to seven sections, each under a "## " heading that says what the section answers. Short paragraphs. A list or a small table only where it is easier to read than a sentence.
- Write in plain English for the buyers described in job.brand, in the tone in job.brand.tone. No hype, no filler opening, no "in today's world".
- Product facts come only from job.brand.claims and the playbooks above. Never invent a specification, price, range, award, customer or statistic. A fact you could not confirm but the article needs is written with [check] straight after it.
- Every number or outside claim comes from a page you actually read, and that page goes in sources.
- Link to two or three of the company's own pages from job.pages where they help the reader, as [words](url). Link to nothing else in the body.
- End with one clear next step for the reader.
- Do not repeat an article in job.written.
${b.examples?.length ? `- job.examples are articles this company has already published and is happy with. Write at their level: the same depth, the same way of opening and closing, the same kind of headings, the same amount of detail, data and explanation, the same voice. Where they are longer or more thorough than the length asked for above, go with them. Never copy a sentence from them, and take no fact from them that you have not confirmed. The playbooks above still decide which words and claims are allowed.\n` : ""}- The body is Markdown. Do not put the title in the body.
Title: under ${TITLE_MAX} characters, the search phrase near the front. Description: under ${DESCRIPTION_MAX} characters, with a reason to click.
Reply with one JSON object and nothing else:
{"title":"","description":"","slug":"lowercase-words-with-hyphens","keywords":["the main phrase","three to five close relatives"],"body":"the article in Markdown","sources":[{"title":"","url":""}]}
Job data:
${JSON.stringify({ topic: b.topic, keyword: b.keyword, notes: b.notes, change: b.change || "", previous: b.previous || null, brand: b.brand, learned: b.learned, pages: b.pages, written: b.written, examples: b.examples || [] })}`;
}

export function ideasPrompt(b: { brand: Record<string, unknown>; learned: unknown[]; written: string[] }): string {
  return `You are the blog planner inside Traction, a marketing app.
Task: suggest SIX blog articles worth writing next for the company in job.brand.
- Start from what its buyers actually type into a search box or ask a dealer. Search the web to see what people are asking now. Use job.learned, which is what the company already knows.
- Mix them: some for people still learning, some for people comparing, at least one for people ready to buy.
- Each must be something this company can write honestly from its own approved facts. Nothing that needs a number nobody has.
- Not anything already in job.written.
- There is no search-volume tool here: never state a volume.
Reply with one JSON object and nothing else:
{"ideas":[{"title":"a working title under 60 characters","keyword":"the search phrase","why":"one plain sentence on who searches this and why it helps the company"}]}
Job data:
${JSON.stringify(b)}`;
}

/* ---- the article as a web page ---- */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function inline(s: string): string {
  let t = esc(s);
  /* Only web links become links; anything else stays as the words it was. */
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, words: string, url: string) => `<a href="${url}">${words}</a>`);
  t = t.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
  return t.replace(/`([^`]+)`/g, "<code>$1</code>");
}
export function markdownHtml(md: string): string {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let para: string[] = [];
  let list: "ul" | "ol" | "" = "";
  let table: string[][] = [];
  const endPara = () => { if (para.length) { out.push(`<p>${inline(para.join(" "))}</p>`); para = []; } };
  const endList = () => { if (list) { out.push(`</${list}>`); list = ""; } };
  const endTable = () => {
    if (!table.length) return;
    const [head, ...rows] = table;
    out.push(`<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
    table = [];
  };
  const endAll = () => { endPara(); endList(); endTable(); };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { endAll(); continue; }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) { endAll(); const n = Math.min(4, Math.max(2, h[1].length)); out.push(`<h${n}>${inline(h[2].replace(/#+$/, "").trim())}</h${n}>`); continue; }
    if (/^\|.*\|$/.test(line)) {
      endPara(); endList();
      if (/^\|[\s:|-]+\|$/.test(line)) continue;
      table.push(line.slice(1, -1).split("|").map((c) => c.trim()));
      continue;
    }
    endTable();
    const li = line.match(/^([-*•]|\d+[.)])\s+(.*)$/);
    if (li) {
      endPara();
      const kind = /^\d/.test(li[1]) ? "ol" : "ul";
      if (list !== kind) { endList(); out.push(`<${kind}>`); list = kind; }
      out.push(`<li>${inline(li[2])}</li>`);
      continue;
    }
    if (line.startsWith(">")) { endAll(); out.push(`<blockquote>${inline(line.replace(/^>\s*/, ""))}</blockquote>`); continue; }
    endList();
    para.push(line);
  }
  endAll();
  return out.join("\n");
}

/* A whole page, for pasting into a website editor or opening in Word. */
export function blogPage(b: { title: string; description: string; keywords: string; body: string }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(b.title)}</title>
<meta name="description" content="${esc(b.description)}">
${b.keywords ? `<meta name="keywords" content="${esc(b.keywords)}">\n` : ""}</head>
<body>
<article>
<h1>${esc(b.title)}</h1>
${markdownHtml(b.body)}
</article>
</body>
</html>
`;
}
export function blogMarkdown(b: { title: string; description: string; slug: string; keywords: string; body: string; sources: BlogSource[] }): string {
  const src = b.sources.length ? `\n\n---\nSources\n${b.sources.map((s) => `- ${s.title || s.url}: ${s.url}`).join("\n")}` : "";
  return `# ${b.title}\n\n> Description: ${b.description}\n> Address: /${b.slug}\n> Keywords: ${b.keywords}\n\n${b.body}${src}\n`;
}
