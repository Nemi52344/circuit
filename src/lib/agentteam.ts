/* The agent team is a second app on this computer (the Paper control plane, skinned as Traction,
   normally at http://127.0.0.1:3100). Traction does not own it and does not write to it: this
   reads who is on the team, what they are working on and what is waiting for a person, so the
   two can be seen from one place. Every decision still happens in the team's own app, which
   is why each row carries a link there.

   AGENT_TEAM_URL moves it when the team runs somewhere else. */

const BASE = (process.env.AGENT_TEAM_URL || "http://127.0.0.1:3100").replace(/\/+$/, "");

export type TeamAgent = { id: string; name: string; title: string; runs_on: string; status: string; last_active: string; link: string };
export type TeamTask = { id: string; ref: string; title: string; status: string; owner: string; updated: string; link: string };
export type TeamApproval = { id: string; title: string; summary: string; asked: string; link: string };
export type TeamPicture = {
  online: boolean; url: string; company: string; reason?: string;
  agents: TeamAgent[]; waiting: TeamTask[]; working: TeamTask[]; done: TeamTask[]; approvals: TeamApproval[];
  summary: { agents: number; waiting: number; working: number; approvals: number; done: number };
};

type RawCompany = { id: string; name: string; issuePrefix?: string; status?: string };
type RawAgent = { id: string; name: string; title?: string | null; adapterType?: string; adapterConfig?: { model?: string } | null; status?: string; lastHeartbeatAt?: string | null };
type RawIssue = { id: string; identifier?: string; title: string; status: string; assigneeAgentId?: string | null; updatedAt?: string };
type RawApproval = { id: string; status: string; createdAt?: string; payload?: { title?: string; summary?: string } | null };

/* Which sign-in an agent thinks with. The Image Generator is a Claude agent that draws through
   ChatGPT, and saying only "Claude" there would be the kind of true-but-misleading label that
   sends somebody looking in the wrong place when pictures stop. */
function runsOn(a: RawAgent): string {
  if (a.adapterType === "grok_local") return "Grok";
  if (a.adapterType === "codex_local") return "ChatGPT";
  if (a.adapterType === "claude_local") return /image generator/i.test(a.name) ? "Claude, pictures by ChatGPT" : "Claude";
  return a.adapterType || "—";
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}/api${path}`, { cache: "no-store", signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`The agent team answered ${res.status} for ${path}`);
  return (await res.json()) as T;
}
const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : ((v as { items?: T[] } | null)?.items ?? []));

const empty = (reason: string): TeamPicture => ({
  online: false, url: BASE, company: "", reason,
  agents: [], waiting: [], working: [], done: [], approvals: [],
  summary: { agents: 0, waiting: 0, working: 0, approvals: 0, done: 0 },
});

export async function teamPicture(): Promise<TeamPicture> {
  let company: RawCompany | undefined;
  try {
    const companies = list<RawCompany>(await get<unknown>("/companies"));
    company = companies.find((c) => c.status !== "archived") ?? companies[0];
  } catch {
    return empty("The agent team's app is not running on this computer. Start it, then open this page again.");
  }
  if (!company) return empty("The agent team's app is running but no company has been set up in it yet.");

  const prefix = company.issuePrefix || "";
  const at = (path: string) => `${BASE}/${prefix}${path}`;
  try {
    const [rawAgents, rawIssues, rawApprovals] = await Promise.all([
      get<unknown>(`/companies/${company.id}/agents`),
      get<unknown>(`/companies/${company.id}/issues?limit=100`),
      get<unknown>(`/companies/${company.id}/approvals`),
    ]);
    const agents = list<RawAgent>(rawAgents)
      .filter((a) => a.status !== "terminated")
      .map((a) => ({
        id: a.id, name: a.name, title: a.title || "", runs_on: runsOn(a),
        status: a.status || "", last_active: a.lastHeartbeatAt || "", link: at(`/agents/${a.id}`),
      }))
      .sort((x, y) => x.name.localeCompare(y.name));
    const nameOf = new Map(agents.map((a) => [a.id, a.name]));
    const tasks = list<RawIssue>(rawIssues).map((i) => ({
      id: i.id, ref: i.identifier || "", title: i.title, status: i.status,
      owner: (i.assigneeAgentId && nameOf.get(i.assigneeAgentId)) || "", updated: i.updatedAt || "",
      link: at(`/issues/${i.identifier || i.id}`),
    }));
    const byNewest = (x: TeamTask, y: TeamTask) => y.updated.localeCompare(x.updated);
    const waiting = tasks.filter((t) => t.status === "in_review" || t.status === "blocked").sort(byNewest);
    const working = tasks.filter((t) => t.status === "todo" || t.status === "in_progress").sort(byNewest);
    const done = tasks.filter((t) => t.status === "done").sort(byNewest).slice(0, 8);
    const approvals = list<RawApproval>(rawApprovals)
      .filter((a) => a.status === "pending")
      .map((a) => ({
        id: a.id, title: a.payload?.title || "Approval", summary: a.payload?.summary || "",
        asked: a.createdAt || "", link: at(`/approvals/${a.id}`),
      }));
    return {
      online: true, url: at("/dashboard"), company: company.name,
      agents, waiting, working, done, approvals,
      summary: { agents: agents.length, waiting: waiting.length, working: working.length, approvals: approvals.length, done: done.length },
    };
  } catch (e) {
    return empty(e instanceof Error ? e.message : "The agent team's app did not answer.");
  }
}

/* ---------------------------------------------------------------------------------------------
   Bringing an agent's finished work into Traction.

   The team's app keeps a task's result in three places: a written document on the task, the
   comments under it, and files attached to it. A picture the Image Generator made is also on
   this computer's disk under the task's number. Traction reads all of it and nothing more — the
   task itself is not changed, so bringing it in twice is safe and bringing it in is never a
   decision about the work. Approving stays where it was. */

export type DraftType = "blog" | "email" | "whatsapp" | "ad" | "caption";
export type WorkText = { title: string; body: string; from: "document" | "comment" | "nothing" };
export type WorkImage = { name: string; mime: string; url?: string; path?: string };
export type TaskWork = {
  id: string; ref: string; title: string; status: string; owner: string; link: string;
  text: WorkText; images: WorkImage[];
};

/* Which of Traction's draft shelves a task belongs on, from its title. A guess, and an easy one
   to correct afterwards; "caption" is the default because most of what the team writes is
   social copy. */
export function draftType(title: string): DraftType {
  const t = title.toLowerCase();
  if (/\b(email|newsletter|subject line|welcome sequence|nurture)\b/.test(t)) return "email";
  if (/\bwhatsapp\b/.test(t)) return "whatsapp";
  if (/\b(blog|article|seo|title tag|meta description|keyword)\b/.test(t)) return "blog";
  if (/\b(ad|ads|advert|campaign|meta ads|google ads|paid)\b/.test(t)) return "ad";
  return "caption";
}

type RawDoc = { title?: string | null; key?: string; body?: string | null };
type RawComment = { body?: string | null; authorAgentId?: string | null; deletedAt?: string | null };

/* The written result of a task. A document is the deliverable when there is one — agents put
   the finished piece there and only talk about it in the comments. Without one, the longest
   thing an agent said is the nearest to a deliverable; status notes are short. */
export function pickDeliverable(docs: RawDoc[], comments: RawComment[]): WorkText {
  const written = docs.filter((d) => (d.body || "").trim());
  if (written.length === 1) return { title: written[0].title || written[0].key || "", body: (written[0].body || "").trim(), from: "document" };
  if (written.length > 1) {
    return {
      title: written.map((d) => d.title || d.key || "").filter(Boolean).join(" · "),
      body: written.map((d) => `# ${d.title || d.key || "Document"}\n\n${(d.body || "").trim()}`).join("\n\n---\n\n"),
      from: "document",
    };
  }
  const said = comments.filter((c) => c.authorAgentId && !c.deletedAt && (c.body || "").trim());
  if (!said.length) return { title: "", body: "", from: "nothing" };
  const longest = said.reduce((a, b) => ((b.body || "").length > (a.body || "").length ? b : a));
  return { title: "", body: (longest.body || "").trim(), from: "comment" };
}

const IMAGE_MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

/* Pictures saved on this computer for a task (the Image Generator writes them to
   <images folder>/<task number>/). AGENT_TEAM_IMAGES moves the folder. */
async function localImages(ref: string): Promise<WorkImage[]> {
  if (!/^[A-Za-z0-9_-]+$/.test(ref)) return [];
  const fs = await import("node:fs");
  const path = await import("node:path");
  const os = await import("node:os");
  const dir = path.join(process.env.AGENT_TEAM_IMAGES || path.join(os.homedir(), "paper-images"), ref);
  try {
    return fs.readdirSync(dir)
      .map((name) => ({ name, mime: IMAGE_MIME[name.split(".").pop()!.toLowerCase()] || "", path: path.join(dir, name) }))
      .filter((f) => f.mime);
  } catch {
    return [];
  }
}

export async function taskWork(taskId: string): Promise<TaskWork> {
  if (!/^[A-Za-z0-9-]+$/.test(taskId)) throw new Error("That is not a task of the agent team.");
  type Issue = RawIssue & { companyId?: string };
  const issue = await get<Issue>(`/issues/${taskId}`);
  const [docs, comments, attachments, agents, companies] = await Promise.all([
    get<unknown>(`/issues/${issue.id}/documents`).catch(() => []),
    get<unknown>(`/issues/${issue.id}/comments`).catch(() => []),
    get<unknown>(`/issues/${issue.id}/attachments`).catch(() => []),
    issue.companyId ? get<unknown>(`/companies/${issue.companyId}/agents`).catch(() => []) : Promise.resolve([]),
    get<unknown>("/companies").catch(() => []),
  ]);
  const ref = issue.identifier || "";
  const prefix = list<RawCompany>(companies).find((c) => c.id === issue.companyId)?.issuePrefix || ref.split("-")[0] || "";
  const owner = list<RawAgent>(agents).find((a) => a.id === issue.assigneeAgentId)?.name || "";
  type Att = { id: string; contentType?: string; originalFilename?: string; contentPath?: string };
  const attached: WorkImage[] = list<Att>(attachments)
    .filter((a) => (a.contentType || "").startsWith("image/"))
    .map((a) => ({ name: a.originalFilename || `${a.id}.png`, mime: a.contentType || "image/png", url: `${BASE}${a.contentPath || `/api/attachments/${a.id}/content`}` }));
  /* The same picture is usually both attached and on disk; by name, the attached copy wins and
     Traction's own check on the bytes catches the rest. */
  const names = new Set(attached.map((a) => a.name));
  const onDisk = (await localImages(ref)).filter((f) => !names.has(f.name));
  return {
    id: issue.id, ref, title: issue.title, status: issue.status, owner,
    link: `${BASE}/${prefix}/issues/${ref || issue.id}`,
    text: pickDeliverable(list<RawDoc>(docs), list<RawComment>(comments)),
    images: [...attached, ...onDisk],
  };
}

export async function imageBytes(img: WorkImage): Promise<Buffer> {
  if (img.path) {
    const fs = await import("node:fs");
    return fs.readFileSync(img.path);
  }
  const res = await fetch(img.url!, { cache: "no-store", signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`Could not fetch ${img.name} from the agent team (${res.status}).`);
  return Buffer.from(await res.arrayBuffer());
}
