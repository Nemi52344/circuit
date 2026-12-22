import { getDb } from "@/lib/db";
import { listUsers } from "@/lib/auth";
import { ROLES } from "@/lib/roles";
import { agentFor, defaultAgentFor, textEngine, WORK_KINDS } from "@/lib/agentteamengine";

/* The company on one page: who is in it, who answers to whom, and which of them does each
   piece of the work.

   The work is listed in the order a post travels - planned, researched, written, drawn, signed
   off, published. Each step says honestly how it gets done today, because "an agent does it"
   means three different things here:
     agent   - it happens by itself, done by that role.
     circuit - Traction does it with its own tools; no AI is involved.
     people  - a person does it in Traction.
     ask     - done when somebody asks for it, in the box on Home.
   The roles are Traction's own, each working by its skills. When the agent team in the separate
   app is the chosen engine they are that team's agents instead, and the first kind can then be
   re-pointed from this page. */

const BASE = (process.env.AGENT_TEAM_URL || "http://127.0.0.1:3100").replace(/\/+$/, "");

export type Stage = "Plan" | "Research" | "Write" | "Design" | "Approve" | "Publish" | "Grow";
export type Mode = "agent" | "circuit" | "people" | "ask";
export type WorkStep = { key: string; stage: Stage; label: string; what: string; mode: Mode; who: string; default_who: string; done_30d: number };
export const STAGES: Stage[] = ["Plan", "Research", "Write", "Design", "Approve", "Publish", "Grow"];

const STEPS: Omit<WorkStep, "who" | "default_who" | "done_30d">[] = [
  { key: "onboard", stage: "Plan", label: "Study a new brand", what: "Reads the brand's site and samples, suggests competitors and themes", mode: "agent" },
  { key: "brand", stage: "Plan", label: "Brand profile", what: "Who buys, what they care about, the words they search", mode: "agent" },
  { key: "ideas", stage: "Plan", label: "Post ideas for the month", what: "Fills the calendar's empty days with ideas", mode: "agent" },
  { key: "topics", stage: "Plan", label: "Topic choices", what: "Three or four angles for one post to pick from", mode: "agent" },
  { key: "research", stage: "Research", label: "Research for a post", what: "Facts, sources and what competitors did on the same subject", mode: "agent" },
  { key: "slides", stage: "Write", label: "Carousel slides", what: "The words on each slide", mode: "agent" },
  { key: "postercopy", stage: "Write", label: "Poster wording", what: "Headline and lines that go on the picture", mode: "agent" },
  { key: "copy", stage: "Write", label: "Captions", what: "One caption per platform, in that platform's style", mode: "agent" },
  { key: "image", stage: "Design", label: "Posters and pictures", what: "Draws each draft you ask for in Studio, from the reference and the product photo", mode: "agent" },
  { key: "signoff", stage: "Approve", label: "Sign-off", what: "A person reads the post and approves it", mode: "people" },
  { key: "publish-meta", stage: "Publish", label: "Instagram and Facebook", what: "Traction posts through its own Meta connection, after approval", mode: "circuit" },
  { key: "publish", stage: "Publish", label: "LinkedIn", what: "Posts it after sign-off, when you press Publish", mode: "agent" },
  { key: "seo", stage: "Grow", label: "Blogs and search", what: "Keyword work and blog articles", mode: "ask" },
  { key: "email", stage: "Grow", label: "Emails", what: "Newsletters and follow-up sequences", mode: "ask" },
  { key: "ads", stage: "Grow", label: "Paid ads", what: "Ad copy and campaign plans", mode: "ask" },
];
const FIXED: Record<string, string> = {
  signoff: "Your team", "publish-meta": "Traction",
  seo: "SEO Specialist", email: "Email Marketing Specialist", ads: "Paid Ads Specialist",
};

/* Which branch of the chart an agent sits in. Reporting lines come from the team's app; these
   groups are only how the chart is drawn, by what the job title says. */
export type Branch = "Strategy and research" | "Writing and design" | "Getting it out";
export const BRANCHES: Branch[] = ["Strategy and research", "Writing and design", "Getting it out"];
export function branchOf(name: string): Branch {
  const n = name.toLowerCase();
  if (/strateg|research|seo|analyst/.test(n)) return "Strategy and research";
  if (/copy|writer|image|design|media manager|video/.test(n)) return "Writing and design";
  return "Getting it out";
}

export type OrgAgent = {
  id: string; name: string; title: string; runs_on: string; status: string; last_active: string;
  reports_to: string; branch: Branch; does: string[]; open: number; waiting: number; done: number; link: string;
};
export type OrgPerson = { id: string; name: string; role: string; what: string };
export type CompanyPicture = {
  online: boolean; reason: string; company: string; url: string; engine: string;
  people: OrgPerson[]; head: OrgAgent | null; agents: OrgAgent[]; steps: WorkStep[]; names: string[];
};

type RawAgent = { id: string; name: string; title?: string | null; role?: string; adapterType?: string; status?: string; lastHeartbeatAt?: string | null; reportsTo?: string | null };
type RawIssue = { status: string; assigneeAgentId?: string | null };
const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : ((v as { items?: T[] } | null)?.items ?? []));
async function get<T>(p: string): Promise<T> {
  const res = await fetch(`${BASE}/api${p}`, { cache: "no-store", signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`The agent team answered ${res.status}`);
  return (await res.json()) as T;
}
const runsOn = (a: RawAgent) => (a.adapterType === "grok_local" ? "Grok" : a.adapterType === "codex_local" ? "ChatGPT" : a.adapterType === "claude_local" ? "Claude" : a.adapterType || "");

function doneByKind(): Record<string, number> {
  const out: Record<string, number> = {};
  try {
    const rows = getDb().prepare("SELECT kind, COUNT(*) AS n FROM research_jobs WHERE status = 'done' AND updated_at > datetime('now', '-30 days') GROUP BY kind").all() as { kind: string; n: number }[];
    for (const r of rows) out[r.kind] = r.n;
  } catch { /* a brand whose queue table is not there yet simply has no history */ }
  try {
    out.image = (getDb().prepare("SELECT COUNT(*) AS n FROM render_jobs WHERE provider = 'chatgpt' AND status = 'done' AND updated_at > datetime('now', '-30 days')").get() as { n: number }).n;
    out.publish = (getDb().prepare("SELECT COUNT(*) AS n FROM posts WHERE platform = 'LinkedIn' AND status = 'posted' AND updated_at > datetime('now', '-30 days')").get() as { n: number }).n;
  } catch { /* same */ }
  return out;
}

export function workSteps(): WorkStep[] {
  const done = doneByKind();
  const who = textEngine() === "agentteam" ? agentFor : defaultAgentFor;
  return STEPS.map((s) => ({
    ...s,
    who: s.mode === "agent" ? who(s.key) : FIXED[s.key] || "",
    default_who: s.mode === "agent" ? defaultAgentFor(s.key) : FIXED[s.key] || "",
    done_30d: done[s.key] || 0,
  }));
}
export const isRoutable = (kind: string) => WORK_KINDS.includes(kind);

/* Traction's own roles, drawn from the work itself: whoever a step names is on the chart. */
function ownRoles(steps: WorkStep[]): OrgAgent[] {
  const by = new Map<string, WorkStep[]>();
  for (const s of steps) if (s.mode === "agent" || s.mode === "ask") by.set(s.who, [...(by.get(s.who) || []), s]);
  return [...by].map(([name, mine]) => ({
    id: name, name, title: name, runs_on: mine.some((s) => s.key === "publish" || s.mode === "ask") ? "Claude" : "ChatGPT",
    status: "", last_active: "", reports_to: "", branch: branchOf(name), does: mine.map((s) => s.label),
    open: 0, waiting: 0, done: mine.reduce((n, s) => n + s.done_30d, 0), link: "/skills",
  })).sort((x, y) => x.name.localeCompare(y.name));
}

export async function companyPicture(): Promise<CompanyPicture> {
  const steps = workSteps();
  const roleWord = new Map(ROLES.map((r) => [r.role as string, r]));
  const people: OrgPerson[] = listUsers().filter((u) => u.active).map((u) => ({
    id: u.id, name: u.name, role: roleWord.get(u.role)?.label || u.role, what: roleWord.get(u.role)?.what || "",
  }));
  const base = { engine: textEngine(), people, steps };
  if (base.engine !== "agentteam") return { ...base, online: true, reason: "", company: "", url: "", head: null, agents: ownRoles(steps), names: [] };
  try {
    const companies = list<{ id: string; name: string; issuePrefix?: string; status?: string }>(await get<unknown>("/companies"));
    const company = companies.find((c) => c.status !== "archived") ?? companies[0];
    if (!company) return { ...base, online: false, reason: "The agent team's app has no company set up.", company: "", url: BASE, head: null, agents: [], names: [] };
    const [rawAgents, rawIssues] = await Promise.all([
      get<unknown>(`/companies/${company.id}/agents`),
      get<unknown>(`/companies/${company.id}/issues?limit=200`).catch(() => []),
    ]);
    const raws = list<RawAgent>(rawAgents).filter((a) => a.status !== "terminated");
    const issues = list<RawIssue>(rawIssues);
    const nameOf = new Map(raws.map((a) => [a.id, a.name]));
    const count = (id: string, st: string[]) => issues.filter((i) => i.assigneeAgentId === id && st.includes(i.status)).length;
    const all: OrgAgent[] = raws.map((a) => ({
      id: a.id, name: a.name, title: a.title || a.name, runs_on: runsOn(a), status: a.status || "", last_active: a.lastHeartbeatAt || "",
      reports_to: (a.reportsTo && nameOf.get(a.reportsTo)) || "", branch: branchOf(a.name),
      does: steps.filter((s) => s.who === a.name).map((s) => s.label),
      open: count(a.id, ["todo", "in_progress"]), waiting: count(a.id, ["in_review", "blocked"]), done: count(a.id, ["done"]),
      link: `${BASE}/${company.issuePrefix || ""}/agents/${a.id}`,
    }));
    const head = all.find((a) => !a.reports_to) ?? null;
    return {
      ...base, online: true, reason: "", company: company.name, url: `${BASE}/${company.issuePrefix || ""}/dashboard`,
      head, agents: all.filter((a) => a !== head).sort((x, y) => x.name.localeCompare(y.name)), names: all.map((a) => a.name).sort(),
    };
  } catch {
    return { ...base, online: false, reason: "The agent team's app is not running on this computer. Start it, then open this page again.", company: "", url: BASE, head: null, agents: [], names: [] };
  }
}
