"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, postJson, downloadText, fmtDay } from "@/lib/api";
import { Empty, Pill, useToast } from "@/components/ui";
import { BLOG_LENGTHS, DESCRIPTION_MAX, EXAMPLES_MAX, TITLE_MAX, blogChecks, blogMarkdown, blogPage, countWords, markdownHtml, type Blog, type BlogIdeas } from "@/lib/blogmath";
import "./blogs.css";

type Example = { id: string; title: string; url: string; words: number; added_at: string };
type Answer = { blogs: Blog[]; ideas: BlogIdeas; examples: Example[]; opened?: string };
type Edit = { title: string; description: string; slug: string; keywords: string; body: string };
const STATUS: Record<Blog["status"], { label: string; tone: string }> = {
  writing: { label: "Being written", tone: "info" }, draft: { label: "To review", tone: "" },
  approved: { label: "Approved", tone: "ok" }, failed: { label: "Did not finish", tone: "bad" },
};
const editOf = (b: Blog): Edit => ({ title: b.title, description: b.description, slug: b.slug, keywords: b.keywords, body: b.body });

/* Blog articles: say what one should be about, Traction writes it, a person reads, changes and
   approves it, then takes it to the website. */
export default function BlogsPage() {
  const [data, setData] = useState<Answer | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState("");
  const [edit, setEdit] = useState<Edit | null>(null);
  const [mode, setMode] = useState<"read" | "edit">("read");
  const [busy, setBusy] = useState(false);
  const [topic, setTopic] = useState("");
  const [keyword, setKeyword] = useState("");
  const [length, setLength] = useState("standard");
  const [notes, setNotes] = useState("");
  const [change, setChange] = useState("");
  const [exUrl, setExUrl] = useState("");
  const [exText, setExText] = useState("");
  const [paste, setPaste] = useState(false);
  const { push, view } = useToast();
  const topicBox = useRef<HTMLInputElement>(null);

  const load = useCallback(() => api<Answer>("/api/blogs").then(setData).catch((e: Error) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const blog = data?.blogs.find((b) => b.id === open) || null;
  const waiting = !!data && (data.blogs.some((b) => b.status === "writing") || data.ideas.status === "thinking");
  /* Writing takes minutes: ask again while anything is under way. */
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(load, 6000);
    return () => clearInterval(t);
  }, [waiting, load]);

  /* The boxes follow the article, except while a person is typing in them. */
  const dirty = !!blog && !!edit && JSON.stringify(edit) !== JSON.stringify(editOf(blog));
  const stamp = blog ? `${blog.id}:${blog.status}:${blog.updated_at}` : "";
  const seen = useRef("");
  useEffect(() => {
    if (!blog) { seen.current = ""; setEdit(null); return; }
    if (seen.current === stamp) return;
    if (seen.current.split(":")[0] === blog.id && dirty && blog.status !== "writing") return;
    seen.current = stamp;
    setEdit(editOf(blog));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp]);

  const send = async (body: Record<string, unknown>, done = "") => {
    setBusy(true);
    try {
      const r = await postJson<Answer>("/api/blogs", body);
      seen.current = "";
      setData(r);
      if (done) push(done, "ok");
      return r;
    } catch (e) { push((e as Error).message, "bad"); return null; } finally { setBusy(false); }
  };
  const leave = (to: string) => {
    if (dirty && !confirm("Leave without saving your changes?")) return;
    seen.current = "";
    setEdit(null); setChange(""); setMode("read"); setOpen(to);
  };
  const write = async () => {
    const r = await send({ action: "write", topic, keyword, length, notes }, "Started. It takes a few minutes");
    if (r) { setTopic(""); setKeyword(""); setNotes(""); }
  };
  const addExample = async () => {
    const r = await send(paste ? { action: "example-add", text: exText, url: exUrl } : { action: "example-add", url: exUrl }, "Added. New blogs are written to match it");
    if (r) { setExUrl(""); setExText(""); setPaste(false); }
  };
  const save = () => (blog && edit ? send({ action: "save", id: blog.id, ...edit }, "Saved") : Promise.resolve(null));
  const approve = async (on: boolean) => {
    if (!blog) return;
    if (dirty && !(await save())) return;
    await send({ action: on ? "approve" : "unapprove", id: blog.id }, on ? "Approved" : "Back to review");
  };
  const copy = async () => {
    if (!edit) return;
    const html = `<h1>${edit.title.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</h1>\n${markdownHtml(edit.body)}`;
    const plain = `${edit.title}\n\n${edit.body}`;
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([plain], { type: "text/plain" }) })]);
      } else await navigator.clipboard.writeText(plain);
      push("Copied. Paste it into the website editor", "ok");
    } catch { push("The browser would not copy it. Use Download instead.", "bad"); }
  };

  const checks = useMemo(() => (blog && edit ? blogChecks({ ...edit, keyword: blog.keyword, length: blog.length, sources: blog.sources }) : []), [blog, edit]);

  if (error) return <Empty title="The blogs could not be opened" hint={error} />;
  if (!data) return <p className="muted">Loading…</p>;

  /* ---------- one article ---------- */
  if (blog && edit) {
    const s = STATUS[blog.status];
    const ready = blog.status === "draft" || blog.status === "approved";
    const name = edit.slug || "blog";
    return (
      <div className="stack bl">
        {view}
        <div className="bl-top">
          <button type="button" className="btn small" onClick={() => leave("")}>← All blogs</button>
          <Pill tone={s.tone}>{s.label}</Pill>
          <span className="small muted">Asked for: {blog.topic}{blog.by ? ` · ${blog.by}` : ""} · {fmtDay(blog.updated_at)}</span>
        </div>

        {blog.status === "writing" ? (
          <p className="note">{blog.body ? "Being rewritten with your changes." : "Being written."} It searches first, then writes, so it takes a few minutes. You can leave this page and come back.</p>
        ) : null}
        {blog.status === "failed" ? (
          <div className="note bad">
            <strong>This one did not finish</strong>
            {blog.error || "No reason was given."}
            <div className="actions" style={{ marginTop: 10 }}>
              <button type="button" className="btn small primary" disabled={busy} onClick={() => send({ action: "redo", id: blog.id }, "Started again")}>Try again</button>
              <button type="button" className="btn small" disabled={busy} onClick={async () => { if (confirm("Delete this blog?") && (await send({ action: "delete", id: blog.id }, "Deleted"))) leave(""); }}>Delete</button>
            </div>
          </div>
        ) : null}
        {ready && blog.error ? <p className="note warn">The rewrite did not finish, so this is still the version from before. {blog.error}</p> : null}

        {ready ? (
          <div className="bl-cols">
            <section className="bl-main">
              <label className="field"><span>Title <em className={edit.title.length > TITLE_MAX ? "bl-over" : ""}>{edit.title.length} / {TITLE_MAX}</em></span>
                <input className="input bl-title" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></label>
              <label className="field"><span>Description shown on Google <em className={edit.description.length > DESCRIPTION_MAX ? "bl-over" : ""}>{edit.description.length} / {DESCRIPTION_MAX}</em></span>
                <textarea className="textarea" rows={2} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></label>
              <div className="form-grid bl-pair">
                <label className="field"><span>Page address</span><input className="input" value={edit.slug} onChange={(e) => setEdit({ ...edit, slug: e.target.value })} /></label>
                <label className="field"><span>Search phrases</span><input className="input" value={edit.keywords} onChange={(e) => setEdit({ ...edit, keywords: e.target.value })} /></label>
              </div>
              <div className="bl-bar">
                <div className="tabs">
                  <button type="button" className={mode === "read" ? "active" : ""} onClick={() => setMode("read")}>Read</button>
                  <button type="button" className={mode === "edit" ? "active" : ""} onClick={() => setMode("edit")}>Edit</button>
                </div>
                <span className="small muted">{countWords(edit.body).toLocaleString("en-IN")} words</span>
              </div>
              {mode === "read"
                ? <div className="bl-article" dangerouslySetInnerHTML={{ __html: markdownHtml(edit.body) }} />
                : <textarea className="textarea bl-edit" aria-label="Article" value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />}
              {mode === "edit" ? <p className="small muted">Start a line with ## for a heading and - for a list. Put two stars around words to make them **bold**.</p> : null}
            </section>

            <aside className="bl-side">
              <div className="bl-card">
                <h3>Before it goes on the website</h3>
                <ul className="bl-checks">
                  {checks.map((c) => (
                    <li key={c.label} className={c.ok ? "ok" : "look"}><span aria-hidden="true">{c.ok ? "✓" : "!"}</span><div>{c.label}{c.hint ? <small>{c.hint}</small> : null}</div></li>
                  ))}
                </ul>
              </div>
              <div className="bl-card">
                <h3>Actions</h3>
                <div className="actions">
                  <button type="button" className="btn primary" disabled={busy || !dirty} onClick={save}>{dirty ? "Save changes" : "Saved"}</button>
                  {blog.status === "approved"
                    ? <button type="button" className="btn" disabled={busy} onClick={() => approve(false)}>Back to review</button>
                    : <button type="button" className="btn" disabled={busy} onClick={() => approve(true)}>Approve</button>}
                </div>
                <div className="actions">
                  <button type="button" className="btn small" onClick={copy}>Copy for the website</button>
                  <button type="button" className="btn small" onClick={() => downloadText(blogPage(edit), `${name}.html`, "text/html")}>Download page</button>
                  <button type="button" className="btn small" onClick={() => downloadText(blogMarkdown({ ...edit, sources: blog.sources }), `${name}.md`, "text/markdown")}>Download text</button>
                </div>
                <p className="small muted">Traction does not put blogs on the website itself. Copy or download it, then paste it into the website.</p>
              </div>
              <div className="bl-card">
                <h3>Ask for changes</h3>
                <textarea className="textarea" rows={3} value={change} placeholder="For example: make it shorter, and add a section on charging at home." onChange={(e) => setChange(e.target.value)} />
                <button type="button" className="btn small" disabled={busy || change.trim().length < 4} onClick={async () => { if (dirty && !confirm("Your unsaved changes will be lost. Rewrite anyway?")) return; if (await send({ action: "redo", id: blog.id, change }, "Rewriting. It takes a few minutes")) setChange(""); }}>Rewrite it</button>
              </div>
              {blog.sources.length ? (
                <div className="bl-card">
                  <h3>Where the facts came from</h3>
                  <ul className="bl-sources">{blog.sources.map((x) => <li key={x.url}><a href={x.url} target="_blank" rel="noreferrer">{x.title || x.url}</a></li>)}</ul>
                </div>
              ) : null}
              <button type="button" className="btn small danger" disabled={busy} onClick={async () => { if (confirm("Delete this blog? It cannot be brought back.") && (await send({ action: "delete", id: blog.id }, "Deleted"))) { seen.current = ""; setEdit(null); setOpen(""); } }}>Delete this blog</button>
            </aside>
          </div>
        ) : null}
      </div>
    );
  }

  /* ---------- the list ---------- */
  const ideas = data.ideas;
  return (
    <div className="stack bl">
      {view}
      <div className="page-head">
        <div>
          <h1>Blogs</h1>
          <p className="lede">Say what a blog should be about. Traction researches it, writes the whole article by your skills, and leaves it here for you to read, change and approve.</p>
        </div>
      </div>

      <section className="bl-card bl-new">
        <h2>Write a blog</h2>
        <label className="field"><span>What should it be about?</span>
          <input ref={topicBox} className="input" value={topic} maxLength={300} placeholder="For example: what it really costs to run an electric bike for deliveries" onChange={(e) => setTopic(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && topic.trim().length >= 4 && !busy) write(); }} /></label>
        <div className="form-grid bl-pair">
          <label className="field"><span>Search phrase <em>optional</em></span>
            <input className="input" value={keyword} maxLength={120} placeholder="Leave empty and Traction picks one" onChange={(e) => setKeyword(e.target.value)} /></label>
          <label className="field"><span>Length</span>
            <select className="select" value={length} onChange={(e) => setLength(e.target.value)}>{BLOG_LENGTHS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</select></label>
        </div>
        <label className="field"><span>Anything it must say or avoid <em>optional</em></span>
          <textarea className="textarea" rows={2} value={notes} maxLength={1500} onChange={(e) => setNotes(e.target.value)} /></label>
        <div className="actions">
          <button type="button" className="btn primary" disabled={busy || topic.trim().length < 4} onClick={write}>Write it</button>
          <button type="button" className="btn" disabled={busy || ideas.status === "thinking"} onClick={() => send({ action: "ideas" })}>{ideas.status === "thinking" ? "Looking for topics…" : ideas.ideas.length ? "Suggest new topics" : "Suggest topics"}</button>
        </div>
        {ideas.status === "thinking" ? <p className="small muted">Looking at what your buyers are searching for. This takes a minute or two.</p> : null}
        {ideas.status === "failed" || (ideas.error && ideas.status !== "thinking") ? <p className="note bad small">The topics could not be found: {ideas.error}</p> : null}
        {ideas.ideas.length ? (
          <div className="bl-ideas">
            <p className="small muted">Topics worth writing{ideas.at ? `, suggested ${fmtDay(ideas.at)}` : ""}</p>
            {ideas.ideas.map((i) => (
              <div key={i.title} className="bl-idea">
                <div><strong>{i.title}</strong><small>{i.why}{i.keyword ? ` Search phrase: ${i.keyword}.` : ""}</small></div>
                <button type="button" className="btn small" onClick={() => { setTopic(i.title); setKeyword(i.keyword); topicBox.current?.focus(); topicBox.current?.scrollIntoView({ block: "center" }); }}>Use this</button>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <section className="bl-card bl-new">
        <h2>Blogs to match</h2>
        <p className="small muted">Add blogs you have already published and are happy with. Every new blog is written to their level: the same depth, structure and voice. Up to {EXAMPLES_MAX}.</p>
        {data.examples.map((x) => (
          <div key={x.id} className="bl-idea">
            <div><strong>{x.title || x.url}</strong><small>{x.words.toLocaleString("en-IN")} words{x.url ? ` · ${x.url}` : ""}</small></div>
            <button type="button" className="btn small" disabled={busy} onClick={() => send({ action: "example-remove", id: x.id }, "Removed")}>Remove</button>
          </div>
        ))}
        {data.examples.length < EXAMPLES_MAX ? (
          <>
            <label className="field"><span>Link to a published blog{paste ? <em>optional</em> : null}</span>
              <input className="input" value={exUrl} maxLength={500} placeholder="https://" onChange={(e) => setExUrl(e.target.value)} /></label>
            {paste ? (
              <label className="field"><span>The blog's text <em>{exText.trim() ? `${exText.trim().split(/\s+/).length.toLocaleString("en-IN")} words` : "paste it here"}</em></span>
                <textarea className="textarea" rows={6} value={exText} onChange={(e) => setExText(e.target.value)} /></label>
            ) : null}
            <div className="actions">
              <button type="button" className="btn" disabled={busy || (paste ? exText.trim().length < 200 : exUrl.trim().length < 10)} onClick={addExample}>{busy ? "Reading…" : "Add"}</button>
              <button type="button" className="btn small ghost" onClick={() => setPaste(!paste)}>{paste ? "Use a link instead" : "Paste the text instead"}</button>
            </div>
          </>
        ) : null}
      </section>

      <section className="bl-list">
        <h2>Your blogs</h2>
        {data.blogs.length ? data.blogs.map((b) => {
          const s = STATUS[b.status];
          return (
            <button key={b.id} type="button" className="bl-row" onClick={() => leave(b.id)}>
              <span><strong>{b.title || b.topic}</strong>
                <small>{b.status === "writing" ? "A few minutes. You can leave this page." : b.status === "failed" ? b.error.slice(0, 140) : `${countWords(b.body).toLocaleString("en-IN")} words · ${fmtDay(b.updated_at)}${b.by ? ` · ${b.by}` : ""}`}</small></span>
              <Pill tone={s.tone}>{s.label}</Pill>
            </button>
          );
        }) : <Empty title="No blogs yet" hint="Type a topic above, or ask for suggestions." />}
      </section>
    </div>
  );
}
