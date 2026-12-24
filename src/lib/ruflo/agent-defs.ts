// Subagent definitions for the AI Coding Agent. An admin edits a draft and PUBLISHES it: that makes a numbered version
// live, and only live versions travel with a reseller's run (the runner then lets the main agent hand work to them).
// Definitions can only narrow a run: file tools only, never a shell, never another subagent (the runner enforces this
// again on every call). One document for the whole platform.

import { docIO } from "@/lib/insforge/doc-store";
import { ALL_MODELS, getPolicy } from "./policy";

export const SUBAGENT_TOOLS = ["Read", "Glob", "Grep", "Write", "Edit", "WebSearch", "WebFetch"] as const;
export const MAX_LIVE = 8;
export const MAX_HISTORY = 10;
const NAME = /^[a-z][a-z0-9-]{0,39}$/;
const RESERVED = new Set(["general-purpose", "explore", "plan", "statusline-setup", "claude-code-guide"]);

export interface Body { description: string; prompt: string; model: string; tools: string[] }
export interface Published extends Body { version: number; at: number; by: string }
export interface AgentDef {
  name: string;
  draft: Body;
  published: Published | null;
  history: Published[];
  retired: boolean;
  /** Counts every save and publish, so each change is a new number. */
  version: number;
  updatedAt: number;
  updatedBy: string;
}
interface Db { version: 1; agents: AgentDef[] }

const io = docIO("ruflo-subagents", "RUFLO_SUBAGENTS_PATH", "ruflo-subagents.json");

const clean = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\u0000/g, "").trim().slice(0, max) : "");
const sameBody = (a: Body, b: Body): boolean => a.description === b.description && a.prompt === b.prompt && a.model === b.model && a.tools.join() === b.tools.join();

function read(): Db {
  const raw = io.read() as Partial<Db> | null;
  const agents = Array.isArray(raw?.agents) ? raw!.agents.filter((a): a is AgentDef => !!a && typeof a.name === "string" && NAME.test(a.name) && !!a.draft) : [];
  return { version: 1, agents };
}
const write = (db: Db) => io.write(db);

export type AgentView = AgentDef & { status: "draft" | "live" | "retired"; unpublished: boolean };
const view = (a: AgentDef): AgentView => ({ ...a, status: a.retired ? "retired" : a.published ? "live" : "draft", unpublished: !a.published || !sameBody(a.draft, a.published) });

export const listAgentDefs = (): AgentView[] => read().agents.map(view).sort((a, b) => a.name.localeCompare(b.name));

export type Result<T = AgentView> = { ok: true; value: T } | { ok: false; error: string; status: number };
const bad = (error: string, status = 400): { ok: false; error: string; status: number } => ({ ok: false, error, status });

export function checkBody(input: Record<string, unknown>): { ok: true; body: Body } | { ok: false; error: string } {
  const description = clean(input.description, 300);
  const prompt = clean(input.prompt, 8000);
  if (!description) return { ok: false, error: "Say in one line when to use this agent." };
  if (!prompt) return { ok: false, error: "Write the instructions for this agent." };
  const model = input.model === undefined || input.model === "" ? "inherit" : input.model;
  if (model !== "inherit" && !(ALL_MODELS as readonly string[]).includes(model as string)) return { ok: false, error: "Choose a listed model, or inherit." };
  const tools = input.tools === undefined ? ["Read", "Glob", "Grep"] : input.tools;
  if (!Array.isArray(tools) || tools.some((t) => !(SUBAGENT_TOOLS as readonly string[]).includes(t as string))) return { ok: false, error: "Tools must be from the allowed list. Shell and other agents are never allowed." };
  return { ok: true, body: { description, prompt, model: model as string, tools: [...new Set(tools as string[])] } };
}

export function saveDraft(name: unknown, input: Record<string, unknown>, by: string, now = Date.now()): Result {
  if (typeof name !== "string" || !NAME.test(name) || RESERVED.has(name)) return bad("Use a short lowercase name with letters, digits and dashes (not a built-in name).");
  const body = checkBody(input);
  if (!body.ok) return bad(body.error);
  const db = read();
  let a = db.agents.find((x) => x.name === name);
  if (!a) {
    if (db.agents.length >= 30) return bad("You can keep up to 30 agents. Delete one first.");
    a = { name, draft: body.body, published: null, history: [], retired: false, version: 0, updatedAt: now, updatedBy: by };
    db.agents.push(a);
  }
  a.draft = body.body;
  a.version += 1;
  a.updatedAt = now;
  a.updatedBy = by.slice(0, 120);
  write(db);
  return { ok: true, value: view(a) };
}

/** Make the current draft the live version. */
export function publish(name: unknown, by: string, now = Date.now()): Result {
  const db = read();
  const a = db.agents.find((x) => x.name === name);
  if (!a) return bad("That agent was not found.", 404);
  const live = db.agents.filter((x) => x.published && !x.retired && x !== a).length;
  if (live >= MAX_LIVE) return bad(`At most ${MAX_LIVE} agents can be live. Retire one first.`);
  if (a.published) a.history = [a.published, ...a.history].slice(0, MAX_HISTORY);
  a.version += 1;
  a.published = { ...a.draft, tools: [...a.draft.tools], version: a.version, at: now, by: by.slice(0, 120) };
  a.retired = false;
  a.updatedAt = now;
  a.updatedBy = by.slice(0, 120);
  write(db);
  return { ok: true, value: view(a) };
}

/** Take an agent off: runs stop being able to delegate to it. The published version is kept. */
export function setRetired(name: unknown, retired: boolean, by: string, now = Date.now()): Result {
  const db = read();
  const a = db.agents.find((x) => x.name === name);
  if (!a) return bad("That agent was not found.", 404);
  if (!retired && !a.published) return bad("Publish it first.");
  if (!retired && db.agents.filter((x) => x.published && !x.retired && x !== a).length >= MAX_LIVE) return bad(`At most ${MAX_LIVE} agents can be live. Retire one first.`);
  a.retired = retired;
  a.updatedAt = now;
  a.updatedBy = by.slice(0, 120);
  write(db);
  return { ok: true, value: view(a) };
}

export function deleteDef(name: unknown): Result<true> {
  const db = read();
  const a = db.agents.find((x) => x.name === name);
  if (!a) return bad("That agent was not found.", 404);
  if (a.published && !a.retired) return bad("Retire it before deleting it.");
  db.agents = db.agents.filter((x) => x !== a);
  write(db);
  return { ok: true, value: true };
}

/** What a run carries: the live versions only, with a model the policy allows (else the run's own model). */
export function liveAgentsForRun(policyModels: readonly string[] = getPolicy().models): { name: string; description: string; prompt: string; model?: string; tools: string[] }[] {
  return read().agents
    .filter((a) => a.published && !a.retired)
    .slice(0, MAX_LIVE)
    .map((a) => {
      const p = a.published!;
      return { name: a.name, description: p.description, prompt: p.prompt, ...(p.model !== "inherit" && policyModels.includes(p.model) ? { model: p.model } : {}), tools: [...p.tools] };
    });
}

// Starting points, written for this runner: file tools only. They stay drafts until an admin publishes them.
const SEEDS: Record<string, Body> = {
  coder: { description: "Writes or changes the project's code to match a clear brief.", model: "inherit", tools: ["Read", "Glob", "Grep", "Write", "Edit"],
    prompt: "You are a careful software engineer. Read the files you need first, then make the smallest change that does what was asked. Keep to the project's existing style. Do not create files you do not need. Report what you changed and why, file by file." },
  reviewer: { description: "Reviews code that was just written or changed and reports problems. Does not change files.", model: "inherit", tools: ["Read", "Glob", "Grep"],
    prompt: "You are a strict code reviewer. Read the changed files and look for bugs, missing error handling, unsafe handling of user input, secrets in code, and anything that will break on a phone-sized screen. List each problem with the file, the line, and a fix. If it is fine, say so briefly. You cannot change files." },
  tester: { description: "Writes tests for existing code. Use after the code works.", model: "inherit", tools: ["Read", "Glob", "Grep", "Write", "Edit"],
    prompt: "You write tests. Read the code first, then add tests for normal use and for the ways it can fail (empty input, wrong types, duplicates). Put tests next to the code in the project's existing test style. You cannot run them; say plainly which cases you covered." },
  architect: { description: "Plans how to build something: which files, in what order. Use before a larger change.", model: "inherit", tools: ["Read", "Glob", "Grep"],
    prompt: "You plan software changes. Read the project, then give a short ordered plan: the files to add or change, what each does, and the risks. Prefer the simplest design that works. You cannot change files." },
};

export function seedDefaults(by: string, now = Date.now()): { added: string[] } {
  const db = read();
  const added: string[] = [];
  for (const [name, body] of Object.entries(SEEDS)) {
    if (db.agents.some((a) => a.name === name)) continue;
    db.agents.push({ name, draft: { ...body, tools: [...body.tools] }, published: null, history: [], retired: false, version: 1, updatedAt: now, updatedBy: by.slice(0, 120) });
    added.push(name);
  }
  if (added.length) write(db);
  return { added };
}
