import { handleUser, handleCan, ok, bad, readJson } from "@/lib/http";
import { can } from "@/lib/auth";
import { profiles } from "@/lib/inbox";
import {
  listReleases, saveRelease, listInvestors, saveInvestor, addTouch, listEvents, saveEvent, removeIr, prIrTasks,
} from "@/lib/ir";

export const runtime = "nodejs";

/* The PR & IR tracker on one read: releases, investors with their touches, the dated filings,
   and the Work board's PR and IR tasks. Anybody signed in can read it. */
export const GET = handleUser(async (_req, user) => {
  let people: string[] = [];
  try { people = profiles().filter((p) => p.takes_work).map((p) => p.name); } catch { /* the page still works without the list */ }
  let tasks: ReturnType<typeof prIrTasks> = [];
  try { tasks = prIrTasks(); } catch { /* the tracker is still useful without the Work board */ }
  return ok({
    releases: listReleases(),
    investors: listInvestors(),
    events: listEvents(),
    tasks,
    people,
    /* Before the first account exists there is nobody to check. */
    can_edit: !user || can(user, "manage"),
    today: new Date().toISOString().slice(0, 10),
  });
});

type Body = { what?: string } & Record<string, unknown>;

/* Add or change one thing. `what` says which; with an id it is an edit of just the fields sent. */
export const POST = handleCan("manage", async (req, user) => {
  const { what, ...b } = await readJson<Body>(req);
  if (what === "release") return ok({ release: saveRelease(b) });
  if (what === "investor") return ok({ investor: saveInvestor(b) });
  if (what === "touch") return ok({ investor: addTouch(b, user?.name || "") });
  if (what === "event") return ok({ event: saveEvent(b) });
  return bad("Nothing to save");
});

export const DELETE = handleCan("manage", async (req) => {
  const q = new URL(req.url).searchParams;
  removeIr(q.get("what") || "", q.get("id") || "");
  return ok({ ok: true });
});
