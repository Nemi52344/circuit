import { can } from "@/lib/roles";
import { handleUser, ok, bad, readJson } from "@/lib/http";
import { ask, getAsk, askThread, searchCircuit } from "@/lib/ask";

export const runtime = "nodejs";

/* The box at the top of Home.

   POST saves a question and answers at once with what Traction itself holds; the written answer
   is started in the background and collected with GET ?id=…, which the page asks every few
   seconds until the status stops being "thinking". GET ?thread=… gives a whole conversation
   back after a reload, and GET ?q=… is the search alone, for an account that may read but
   not ask. */
export const GET = handleUser(async (req, user) => {
  const url = new URL(req.url);
  const me = user?.id || "";
  const id = url.searchParams.get("id");
  if (id) {
    const m = getAsk(id, me);
    return m ? ok(m) : bad("That question is not here any more", 404);
  }
  const thread = url.searchParams.get("thread");
  if (thread) return ok({ messages: askThread(thread, me) });
  const q = (url.searchParams.get("q") || "").trim().slice(0, 1000);
  if (q.length < 2) return bad("Type a question first");
  return ok({ matches: searchCircuit(q).matches });
});

export const POST = handleUser(async (req, user) => {
  const b = await readJson<{ question?: string; thread_id?: string }>(req);
  const question = typeof b.question === "string" ? b.question : "";
  if (question.trim().length < 2) return bad("Type a question first");
  return ok(ask(question, typeof b.thread_id === "string" ? b.thread_id : "", user?.id || "", can(user, "finance")));
});
