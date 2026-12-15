"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, postJson } from "@/lib/api";
import type { AskMatch, AskMessage } from "@/lib/ask";
import { useMe } from "@/components/Gate";

/* Ask Traction anything: the box that leads the front page.

   A question gets two answers, in this order. What Traction itself holds on it — tasks, the
   calendar, posts, what we know, documents, files — comes back at once, each with a link to
   the page it lives on. The written answer follows when the AI has finished, which can take a
   minute or more, so the page shows that it is being written and asks for it every few
   seconds. The conversation stays on screen for as long as the tab is open, and survives a
   reload; "New chat" clears it. */

const THREAD_KEY = "circuit-ask-thread";

const GROUPS: { kind: AskMatch["kind"]; label: string }[] = [
  { kind: "task", label: "Work board" },
  { kind: "slot", label: "Calendar" },
  { kind: "post", label: "Posts" },
  { kind: "knowledge", label: "What we know" },
  { kind: "document", label: "Documents" },
  { kind: "file", label: "Library" },
];

/* The answer is written in Markdown, the way a chat model writes. This shows the parts people
   actually meet: headings, bold, italics, code, links, lists, quotes, tables and rules. */
function inline(s: string, key: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)|\*([^*\s][^*]*)\*/g;
  let last = 0, i = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m.index > last) out.push(s.slice(last, m.index));
    const k = `${key}-${i++}`;
    if (m[1] != null) out.push(<strong key={k}>{m[1]}</strong>);
    else if (m[2] != null) out.push(<code key={k}>{m[2]}</code>);
    else if (m[3] != null) out.push(m[4].startsWith("/") ? <Link key={k} href={m[4]}>{m[3]}</Link> : <a key={k} href={m[4]} target="_blank" rel="noopener noreferrer">{m[3]}</a>);
    else out.push(<em key={k}>{m[5]}</em>);
    last = re.lastIndex;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}
const LIST = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/;
const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
function Md({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: React.ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i], k = `b${i}`;
    if (/^\s*```/.test(line)) {
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++]);
      i += 1;
      out.push(<pre key={k}><code>{body.join("\n")}</code></pre>);
    } else if (/^\s*#{1,6}\s+/.test(line)) {
      const depth = (line.match(/^\s*(#+)/) as RegExpMatchArray)[1].length;
      const body = inline(line.replace(/^\s*#+\s+/, "").replace(/\s+#+\s*$/, ""), k);
      out.push(depth <= 2 ? <h3 key={k}>{body}</h3> : <h4 key={k}>{body}</h4>);
      i += 1;
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push(<hr key={k} />);
      i += 1;
    } else if (/^\s*\|/.test(line) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || "")) {
      const head = cells(line), rows: string[][] = [];
      i += 2;
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(cells(lines[i++]));
      out.push(
        <div key={k} className="ask-table"><table>
          <thead><tr>{head.map((c, n) => <th key={n}>{inline(c, `${k}h${n}`)}</th>)}</tr></thead>
          <tbody>{rows.map((r, a) => <tr key={a}>{r.map((c, n) => <td key={n}>{inline(c, `${k}r${a}c${n}`)}</td>)}</tr>)}</tbody>
        </table></div>,
      );
    } else if (LIST.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items: { depth: number; text: string }[] = [];
      while (i < lines.length && (LIST.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        const m = lines[i].match(LIST);
        if (m) items.push({ depth: Math.min(3, Math.floor(m[1].replace(/\t/g, "  ").length / 2)), text: m[3] });
        else items[items.length - 1].text += ` ${lines[i].trim()}`;
        i += 1;
      }
      const body = items.map((it, n) => <li key={n} style={it.depth ? { marginLeft: it.depth * 18 } : undefined}>{inline(it.text, `${k}l${n}`)}</li>);
      out.push(ordered ? <ol key={k}>{body}</ol> : <ul key={k}>{body}</ul>);
    } else if (/^\s*>\s?/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ""));
      out.push(<blockquote key={k}>{inline(body.join("\n"), k)}</blockquote>);
    } else if (!line.trim()) {
      i += 1;
    } else {
      const body: string[] = [];
      while (i < lines.length && lines[i].trim() && !/^\s*(```|#{1,6}\s|>\s?|\|)/.test(lines[i]) && !LIST.test(lines[i])) body.push(lines[i++]);
      out.push(<p key={k}>{inline(body.join("\n"), k)}</p>);
    }
  }
  return <>{out}</>;
}

/* An answer that arrives while the page is open writes itself out, the way a chat does. One
   that was already there (after a reload) is simply shown. */
function Typed({ text, live, onStep }: { text: string; live: boolean; onStep: () => void }) {
  const [n, setN] = useState(live ? 0 : text.length);
  useEffect(() => {
    if (n >= text.length) return;
    const t = setTimeout(() => { setN((v) => Math.min(text.length, v + Math.max(2, Math.ceil(text.length / 160)))); onStep(); }, 16);
    return () => clearTimeout(t);
  }, [n, text, onStep]);
  return <div className="ask-text ask-md"><Md text={text.slice(0, n)} />{n < text.length ? <span className="ask-caret" /> : null}</div>;
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export default function AskBox() {
  const [messages, setMessages] = useState<AskMessage[]>([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const { me } = useMe();
  /* The one quiet line under the box: today's counts, each a way into its page. */
  const [day, setDay] = useState<{ due: number; signoff: number; week: number } | null>(null);
  useEffect(() => {
    api<{ today?: { due_total: number; signoff_total: number; week: unknown[] } }>("/api/home")
      .then((d) => setDay(d.today ? { due: d.today.due_total, signoff: d.today.signoff_total, week: d.today.week.length } : null))
      .catch(() => setDay(null));
  }, []);
  const hour = new Date().getHours();
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const first = (me?.name || "").trim().split(/\s+/)[0] || "";
  const end = useRef<HTMLDivElement>(null);
  const live = useRef<Set<string>>(new Set());
  const toEnd = useCallback(() => end.current?.scrollIntoView({ block: "end" }), []);
  const month = new Date().toLocaleDateString("en-IN", { month: "long" });

  /* A chip that ends in a space is a start, not a question: it fills the box and waits. */
  const chips = [
    "What is late this week?",
    `What is planned for ${month}?`,
    "What is due today?",
    "What do we know about our competitors?",
    "Draft a LinkedIn post about ",
  ];

  /* Back after a reload: the conversation this tab was having. */
  useEffect(() => {
    let thread = "";
    try { thread = sessionStorage.getItem(THREAD_KEY) || ""; } catch { thread = ""; }
    if (!thread) return;
    api<{ messages: AskMessage[] }>(`/api/home/ask?thread=${encodeURIComponent(thread)}`)
      .then((r) => setMessages((now) => (now.length ? now : r.messages)))
      .catch(() => undefined);
  }, []);

  const waiting = messages.filter((m) => m.status === "thinking").map((m) => m.id).join(",");

  /* While an answer is being written, ask for it every few seconds and keep the clock moving. */
  useEffect(() => {
    if (!waiting) return;
    const ids = waiting.split(",");
    const poll = setInterval(() => {
      for (const id of ids) {
        api<AskMessage>(`/api/home/ask?id=${encodeURIComponent(id)}`)
          .then((fresh) => { if (fresh.status !== "thinking") { live.current.add(id); setMessages((now) => now.map((m) => (m.id === id ? fresh : m))); } })
          .catch(() => undefined);
      }
    }, 3000);
    const second = setInterval(() => setTick((t) => t + 1), 1000);
    return () => { clearInterval(poll); clearInterval(second); };
  }, [waiting]);

  useEffect(() => {
    if (messages.length) end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages.length, waiting]);

  const grow = () => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  };
  useEffect(grow, [text]);

  const send = useCallback(async (question: string) => {
    const q = question.trim();
    if (q.length < 2 || sending || waiting) return;
    setSending(true);
    setError("");
    const thread = messages[messages.length - 1]?.thread_id || "";
    try {
      const m = await postJson<AskMessage>("/api/home/ask", { question: q, thread_id: thread });
      try { sessionStorage.setItem(THREAD_KEY, m.thread_id); } catch { /* a private window; the thread simply does not survive a reload */ }
      setMessages((now) => [...now, m]);
      setText("");
    } catch (e) {
      const msg = (e as Error).message;
      if (/viewer/i.test(msg)) {
        /* A Viewer may read but not ask the AI: the search still works for them. */
        try {
          const r = await api<{ matches: AskMatch[] }>(`/api/home/ask?q=${encodeURIComponent(q)}`);
          setMessages((now) => [...now, {
            id: `local-${Date.now()}`, thread_id: thread, question: q, matches: r.matches, answer: "", status: "none",
            note: "Your account can search Traction but cannot ask the AI. What Traction found is above.", by: "", created_at: new Date().toISOString(),
          }]);
          setText("");
        } catch (e2) { setError((e2 as Error).message); }
      } else setError(msg);
    } finally {
      setSending(false);
      box.current?.focus();
    }
  }, [messages, sending, waiting]);

  const clear = () => {
    try { sessionStorage.removeItem(THREAD_KEY); } catch { /* nothing to clear */ }
    setMessages([]);
    setError("");
    box.current?.focus();
  };

  const pickChip = (c: string) => {
    if (c.endsWith(" ")) { setText(c); box.current?.focus(); } else void send(c);
  };

  const empty = messages.length === 0;
  /* Read so the clock on a waiting answer redraws each second. */
  void tick;

  return (
    <section className={`ask ${empty ? "ask-empty" : "ask-open"}`} aria-label="Ask Traction">
      {empty ? (
        <header className="ask-top">
          <span className="ask-date">{new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</span>
          <h1 className="ask-hello">{hello}{first ? `, ${first}` : ""}</h1>
        </header>
      ) : (
        <div className="ask-thread" aria-live="polite">
          {messages.map((m) => (
            <article key={m.id} className="ask-turn">
              <p className="ask-q">{m.question}</p>

              <div className={`ask-a ask-a-${m.status}`}>
                {m.status === "thinking" ? (
                  <p className="ask-thinking" title={`Thinking… ${clock(Math.max(0, Math.floor((Date.now() - Date.parse(m.created_at)) / 1000)))}`}>
                    <i /><i /><i />
                  </p>
                ) : m.status === "done" ? (
                  <Typed text={m.answer} live={live.current.has(m.id)} onStep={toEnd} />
                ) : (
                  <p className="ask-note">{m.note}</p>
                )}

                {/* Where the answer came from, folded away the way a chat keeps its sources. */}
                {m.status !== "thinking" && m.matches.length ? (
                  <details className="ask-sources">
                    <summary>Sources in Traction · {m.matches.length}</summary>
                    {GROUPS.map((g) => {
                      const rows = m.matches.filter((x) => x.kind === g.kind);
                      if (!rows.length) return null;
                      return (
                        <div key={g.kind} className="ask-group">
                          <span className="ask-group-name">{g.label}</span>
                          <ul>
                            {rows.map((x, i) => (
                              <li key={`${g.kind}-${i}`}>
                                <Link href={x.href}>
                                  <span className="ask-m-title">{x.title}</span>
                                  {x.meta ? <span className="ask-m-meta">{x.meta}</span> : null}
                                </Link>
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })}
                  </details>
                ) : null}
              </div>
            </article>
          ))}
          <div ref={end} className="ask-end" />
        </div>
      )}

      <div className="ask-dock">
      <form className="ask-box" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <textarea
          ref={box}
          rows={1}
          value={text}
          maxLength={4000}
          placeholder="Ask anything"
          aria-label="Ask Traction anything"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text); }
          }}
        />
        <button type="submit" className="ask-send" disabled={sending || !!waiting || text.trim().length < 2} aria-label="Ask">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
        </button>
      </form>
      {error ? <p className="ask-error" role="alert">{error}</p> : null}
      {empty ? null : <button type="button" className="ask-new" onClick={clear}>New chat</button>}
      {empty ? (
        <div className="ask-under">
          <div className="ask-chips">
            {chips.slice(0, 4).map((c) => <button key={c} type="button" className="ask-chip" onClick={() => pickChip(c)}>{c.trim()}</button>)}
          </div>
          {day ? (
            <>
            {day.signoff ? <Link className="btn primary ask-todo" href="/approve">{day.signoff} post{day.signoff === 1 ? "" : "s"} ready to approve</Link> : null}
            <p className="ask-day">
              <Link href="/work">{day.due} due or late</Link>
              <Link href="/">{day.week} planned this week</Link>
            </p>
            </>
          ) : null}
        </div>
      ) : null}
      </div>

    </section>
  );
}
