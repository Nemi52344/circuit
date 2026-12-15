import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getSetting, setSetting } from "@/lib/db";

/* The agent team as a second engine for Traction's writing and research.

   Traction's queue has always had one engine: ChatGPT, asked through Codex. This is the other
   one. The job is the same job, with the same prompt and the same answer shape, and it is
   delivered through the same endpoint — the only thing that changes is who thinks about it.
   Each kind of job goes to the agent whose work it is (research to the Market Researcher,
   captions to the Social Media Manager), so the answer comes from the same team, playbooks and
   "What we know" file that the rest of the agents' work does.

   How a job travels: the prompt is far too long for a task description, so it is written to a
   file, a task is opened for the agent pointing at that file, and the agent writes its answer
   to a second file. Traction waits for that file. A file, rather than reading the answer out of
   a comment, because an agent's comment is prose for people and a JSON object dug out of prose
   is a guess.

   Every choice stays in Traction. The task says so in as many words, because these agents are
   otherwise taught to stop and ask a person at each gate — right when they run a post
   themselves, wrong here, where Traction's own post page is the place a person picks. */

const BASE = (process.env.AGENT_TEAM_URL || "http://127.0.0.1:3100").replace(/\/+$/, "");
export const JOBS_DIR = process.env.AGENT_TEAM_JOBS || path.join(os.homedir(), "paper-content", "jobs");
const PROJECT = process.env.AGENT_TEAM_PROJECT || "BNC Motors content";

export type TextEngine = "chatgpt" | "agentteam";

export function textEngine(): TextEngine {
  return getSetting("ai_text_engine") === "agentteam" ? "agentteam" : "chatgpt";
}
export function setTextEngine(engine: TextEngine) {
  setSetting("ai_text_engine", engine === "agentteam" ? "agentteam" : "chatgpt");
}

/* Whose work each kind of job is. */
const WHO: Record<string, string> = {
  /* The prompt box on Home: answered by its own agent, hired for that and nothing else. */
  ask: "Traction Assistant",
  onboard: "Content Strategist",
  brand: "Content Strategist",
  ideas: "Content Strategist",
  topics: "Content Strategist",
  research: "Market Researcher",
  slides: "Copywriter",
  postercopy: "Copywriter",
  copy: "Social Media Manager",
  image: "Image Generator",
  publish: "Social Publisher",
};
export const WORK_KINDS = Object.keys(WHO);
export const defaultAgentFor = (kind: string): string => WHO[kind] || "Agency Director";

/* The Company page can point a kind of work at a different agent. Kept per brand, as one small
   JSON object of only the kinds that were moved; anything unreadable counts as nothing moved. */
function routes(): Record<string, string> {
  try {
    const v = JSON.parse(getSetting("agent_routes") || "{}") as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, string>) : {};
  } catch { return {}; }
}
export function setAgentRoute(kind: string, agent: string) {
  const r = routes();
  if (agent === defaultAgentFor(kind)) delete r[kind]; else r[kind] = agent;
  setSetting("agent_routes", JSON.stringify(r));
}
export const agentFor = (kind: string): string => {
  const moved = routes()[kind];
  return typeof moved === "string" && moved ? moved : defaultAgentFor(kind);
};

/* Thrown when the team's app cannot be reached at all, as opposed to an agent failing the job.
   The worker treats the two differently: an unreachable team falls back to ChatGPT so the
   queue keeps moving; a job an agent took and failed is reported as failed. */
export class TeamUnreachable extends Error {}

async function call<T>(method: string, p: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/api${p}`, {
      method, cache: "no-store", signal: AbortSignal.timeout(20000),
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new TeamUnreachable("The agent team's app is not running on this computer.");
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`The agent team answered ${res.status}: ${text.slice(0, 200)}`);
  try { return JSON.parse(text) as T; } catch { return text as unknown as T; }
}
const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : ((v as { items?: T[] } | null)?.items ?? []));

/* An answer file as an agent might really leave it: usually the bare object, sometimes inside
   a code fence, occasionally with a byte-order mark from a Windows editor. Anything that is
   not one JSON object after that is refused rather than repaired. */
export function parseAnswer(raw: string): Record<string, unknown> | null {
  let t = raw.replace(/^﻿/, "").trim();
  const fence = t.match(/^```[a-zA-Z]*\s*\n([\s\S]*?)\n```\s*$/);
  if (fence) t = fence[1].trim();
  if (!t.startsWith("{")) return null;
  try {
    const v = JSON.parse(t) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch { return null; }
}

const slash = (p: string) => p.replace(/\\/g, "/");

export function taskText(label: string, jobFile: string, resultFile: string): string {
  return [
    `This is a job from **Traction**, BNC Motors' marketing platform: ${label}. Traction is waiting for the answer and will show it to a person on the post's own page.`,
    "",
    "Every choice is made in Traction, not here. So for this task only: do not ask questions, do not open a question card, do not create sub-tasks, and do not stop at a gate. Give your best complete answer in one go.",
    "",
    `1. Read the full brief in \`${slash(jobFile)}\`. It contains the instructions, the rules, the job data and the exact JSON shape wanted.`,
    "2. Do what it says. Search the web wherever it asks for real, current sources. Your house rules on facts still apply.",
    `3. Write the answer to \`${slash(resultFile)}\` (UTF-8): exactly one JSON object in the shape the brief gives. No commentary, no markdown, no code fence in that file.`,
    "4. Read the file back and make sure it parses as JSON. Then mark this task done with a one-line comment saying what you delivered.",
    "",
    "If you truly cannot do it, write nothing to the result file, say why in a comment, and mark the task blocked.",
  ].join("\n");
}

type Issue = { id: string; identifier?: string; status: string };

/* Hand one job to the team and wait for its answer. */
export async function runAgentTeamJson(job: { id: string; kind: string }, prompt: string, label: string, opts: { timeoutMs?: number; pollMs?: number } = {}): Promise<{ answer: Record<string, unknown>; ref: string; agent: string }> {
  const timeoutMs = opts.timeoutMs ?? 20 * 60 * 1000;
  const companies = list<{ id: string; status?: string }>(await call<unknown>("GET", "/companies"));
  const company = companies.find((c) => c.status !== "archived") ?? companies[0];
  if (!company) throw new TeamUnreachable("The agent team's app has no company set up.");

  const who = agentFor(job.kind);
  const agents = list<{ id: string; name: string }>(await call<unknown>("GET", `/companies/${company.id}/agents`));
  const agent = agents.find((a) => a.name === who);
  if (!agent) throw new Error(`The agent team has no "${who}" to take this job.`);
  const projects = list<{ id: string; name: string }>(await call<unknown>("GET", `/companies/${company.id}/projects`).catch(() => []));
  const project = projects.find((p) => p.name === PROJECT);

  fs.mkdirSync(JOBS_DIR, { recursive: true });
  const stem = `${job.kind}-${job.id}`.replace(/[^a-zA-Z0-9_-]/g, "");
  const jobFile = path.join(JOBS_DIR, `${stem}.brief.md`);
  const resultFile = path.join(JOBS_DIR, `${stem}.result.json`);
  fs.writeFileSync(jobFile, prompt, "utf8");
  fs.rmSync(resultFile, { force: true }); // a retry must not be answered by the last attempt's file

  const issue = await call<Issue>("POST", `/companies/${company.id}/issues`, {
    title: `Traction · ${label}`.slice(0, 190),
    description: taskText(label, jobFile, resultFile),
    assigneeAgentId: agent.id, status: "todo", priority: "high",
    ...(project ? { projectId: project.id } : {}),
  });
  const ref = issue.identifier || issue.id;

  const deadline = Date.now() + timeoutMs;
  let closedAt = 0;
  for (;;) {
    await new Promise((r) => setTimeout(r, opts.pollMs ?? 8000));
    if (fs.existsSync(resultFile)) {
      const answer = parseAnswer(fs.readFileSync(resultFile, "utf8"));
      if (answer) {
        // the agent sometimes writes the file and is still tidying up; closing the task is its job, not ours
        return { answer, ref, agent: who };
      }
    }
    const cur = await call<Issue>("GET", `/issues/${issue.id}`).catch(() => null);
    if (cur && ["done", "blocked", "cancelled"].includes(cur.status)) {
      /* Closed with no readable answer. Give the file a moment — "done" can land a beat before
         the write is flushed — then call it what it is. */
      closedAt ||= Date.now();
      if (Date.now() - closedAt > 20000) {
        throw new Error(cur.status === "done"
          ? `${who} closed ${ref} without leaving a readable answer.`
          : `${who} could not do it (${ref} is ${cur.status}). The reason is on that task.`);
      }
    }
    if (Date.now() > deadline) {
      await call("PATCH", `/issues/${issue.id}`, { status: "cancelled" }).catch(() => null);
      throw new Error(`${who} did not answer within ${Math.round(timeoutMs / 60000)} minutes (${ref}).`);
    }
  }
}

/* ---- work that is not a JSON answer: a picture, a published post ---- */

async function teamFor(who: string): Promise<{ companyId: string; agentId: string; projectId?: string }> {
  const companies = list<{ id: string; status?: string }>(await call<unknown>("GET", "/companies"));
  const company = companies.find((c) => c.status !== "archived") ?? companies[0];
  if (!company) throw new TeamUnreachable("The agent team's app has no company set up.");
  const agents = list<{ id: string; name: string }>(await call<unknown>("GET", `/companies/${company.id}/agents`));
  const agent = agents.find((a) => a.name === who);
  if (!agent) throw new Error(`The agent team has no "${who}" to take this job.`);
  const projects = list<{ id: string; name: string }>(await call<unknown>("GET", `/companies/${company.id}/projects`).catch(() => []));
  return { companyId: company.id, agentId: agent.id, projectId: projects.find((p) => p.name === PROJECT)?.id };
}

/* Open one task for one agent and come straight back. */
export async function openAgentTask(who: string, title: string, description: string): Promise<{ id: string; ref: string }> {
  const t = await teamFor(who);
  const issue = await call<Issue>("POST", `/companies/${t.companyId}/issues`, {
    title: title.slice(0, 190), description, assigneeAgentId: t.agentId, status: "todo", priority: "high",
    ...(t.projectId ? { projectId: t.projectId } : {}),
  });
  return { id: issue.id, ref: issue.identifier || issue.id };
}
export async function agentTaskStatus(issueId: string): Promise<string> {
  return (await call<Issue>("GET", `/issues/${issueId}`).catch(() => null))?.status || "";
}

export function imageTaskText(briefFile: string, outFile: string, refs: string[]): string {
  const refArgs = refs.map((r) => ` --ref "${slash(r)}"`).join("");
  return [
    "This is a job from **Traction**: one picture for a post. Traction is waiting for the file and will show it to a person in Studio, where they choose and refine.",
    "",
    "Every choice is made in Traction, not here. So for this task only: do not ask questions, do not open an approval, do not create sub-tasks, and make exactly one picture.",
    "",
    `1. Read the picture description in \`${slash(briefFile)}\`. Traction wrote it for this post. Keep its meaning and every instruction in it; only swap any double quotes for single quotes so it can go on the command line.`,
    "2. Run this once in the shell, with that description as the last argument:",
    "",
    `       node "C:/Users/Marketing/paper-images/make-image.mjs" "${slash(outFile)}"${refArgs} "<the description>"`,
    "",
    refs.length ? `   The --ref pictures are already in the command: ${refs.length > 1 ? "the first is the layout and style to follow, the second is the real product, which must stay accurate" : "it is the picture to follow"}.` : "   There are no reference pictures for this one.",
    "3. Open the PNG and look at it. If it clearly misses the description or has broken text, run the same command once more to the same path. No more than that.",
    "4. Mark this task done with a one-line comment. If it could not be made, leave no file there, say why, and mark the task blocked.",
  ].join("\n");
}

/* Hand one picture to the Image Generator and wait for the file. */
export async function runAgentTeamImage(job: { id: string }, prompt: string, refs: string[], opts: { timeoutMs?: number; pollMs?: number } = {}): Promise<{ file: string; ref: string; agent: string }> {
  const who = agentFor("image");
  const timeoutMs = opts.timeoutMs ?? 25 * 60 * 1000;
  fs.mkdirSync(JOBS_DIR, { recursive: true });
  const stem = `image-${job.id}`.replace(/[^a-zA-Z0-9_-]/g, "");
  const briefFile = path.join(JOBS_DIR, `${stem}.brief.md`);
  const outFile = path.join(JOBS_DIR, `${stem}.png`);
  fs.writeFileSync(briefFile, prompt, "utf8");
  fs.rmSync(outFile, { force: true });
  const task = await openAgentTask(who, "Traction · A picture for a post", imageTaskText(briefFile, outFile, refs));

  const deadline = Date.now() + timeoutMs;
  const made = () => fs.existsSync(outFile) && fs.statSync(outFile).size > 1000;
  for (;;) {
    await new Promise((r) => setTimeout(r, opts.pollMs ?? 8000));
    const status = await agentTaskStatus(task.id);
    /* The agent may redraw once, so a file on disk is only final when the task is closed, or
       when it has sat untouched for two minutes. */
    if (made() && (status === "done" || Date.now() - fs.statSync(outFile).mtimeMs > 120000)) return { file: outFile, ref: task.ref, agent: who };
    if (["done", "blocked", "cancelled"].includes(status) && !made()) {
      throw new Error(status === "done" ? `${who} closed ${task.ref} without leaving a picture.` : `${who} could not make it (${task.ref} is ${status}). The reason is on that task.`);
    }
    if (Date.now() > deadline) {
      await call("PATCH", `/issues/${task.id}`, { status: "cancelled" }).catch(() => null);
      throw new Error(`${who} did not deliver a picture within ${Math.round(timeoutMs / 60000)} minutes (${task.ref}).`);
    }
  }
}
