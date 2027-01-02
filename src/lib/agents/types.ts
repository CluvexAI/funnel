// Agent Configuration Center — the shapes shared by the store, the runtime, the admin API and the admin screens.
// Admin Dashboard only: nothing here is reachable by resellers or clients.

export type AgentClass = "A" | "B" | "C";
export const CLASS_LABEL: Record<AgentClass, string> = { A: "Claude AI Employee", B: "Claude AI Agent", C: "Non-Claude agent" };

export type AgentStatus = "active" | "paused";

export const TIERS = ["automate", "human_approval", "never_autonomous"] as const;
export type Tier = (typeof TIERS)[number];
export const TIER_LABEL: Record<Tier, string> = { automate: "Automate", human_approval: "Human approval", never_autonomous: "Never autonomous" };
export const TIER_HELP: Record<Tier, string> = {
  automate: "Runs at once, logged, undoable where possible.",
  human_approval: "Queued for an admin; runs only after approval.",
  never_autonomous: "Draft only; the agent cannot execute it.",
};

/** An action an agent can propose, with the tier it starts on (the admin can change the tier on the Approval tiers tab). */
export interface ActionDef { key: string; label: string; defaultTier: Tier }

export interface RoleSpec { responsibilities: string; inputs: string; outputStandard: string; stopRules: string; handoffs: string }
export const EMPTY_ROLE: RoleSpec = { responsibilities: "", inputs: "", outputStandard: "", stopRules: "", handoffs: "" };

export interface Agent {
  slug: string;
  name: string;
  cls: AgentClass;
  /** Where the agent's code lives (documentation for the admin; the registry never executes this). */
  codePath: string;
  summary: string;
  status: AgentStatus;
  /** Version number currently live, or null when nothing has been published (the built-in behaviour applies). */
  liveVersion: number | null;
  /** The named human owner (plan: each agent has one). */
  owner: string;
  /** True once the agent's code reads its config from here at run time; false = registered, still on its built-in prompt. */
  wired: boolean;
  /** Seeded from the code (cannot be deleted) or added by an admin. */
  builtin: boolean;
  actions: ActionDef[];
  /** Publish is blocked when the draft's latest test run scores below this percentage (only when the agent has test cases). */
  passThreshold: number;
  /** Monthly model spend cap in USD for runs, tests and improvement jobs; null = no cap. */
  monthlyCapUsd: number | null;
  createdAt: number;
  updatedAt: number;
}

export type VersionStatus = "draft" | "live" | "archived";
export interface AgentVersion {
  id: string;
  agent: string;
  n: number;
  role: RoleSpec;
  instructions: string;
  model: string;
  maxTokens: number;
  /** Tunable parameters for agents that run on rules rather than a prompt (e.g. target ROAS). Empty for prompt-based agents. */
  params: Record<string, string>;
  /** File changes that go live with this version (set when a file suggestion is approved; applied at Publish, used by the draft's tests). */
  pendingFiles: { kind: FileKind; path: string; content: string }[];
  status: VersionStatus;
  author: string;
  note: string;
  createdAt: number;
  publishedAt: number | null;
}

export const FILE_KINDS = ["skill", "claude_md", "memory_md", "tasks_md", "sop", "project_context", "memory_part"] as const;
export type FileKind = (typeof FILE_KINDS)[number];
export const FILE_KIND_LABEL: Record<FileKind, string> = {
  skill: "Skill file", claude_md: "CLAUDE.md", memory_md: "MEMORY.md", tasks_md: "TASKS.md", sop: "SOP", project_context: "Project context", memory_part: "Memory file",
};
/** Single-file kinds: one file per agent, replaced on save. The others can hold many files. */
export const SINGLE_KINDS: FileKind[] = ["claude_md", "memory_md", "tasks_md"];

/**
 * The designed memory of every agent and employee, in three groups, kept for good (saved with the agent's config):
 *  - User profile: `memory/user-preferences.md` (how the user likes things done) and `memory/ongoing-projects.md` (what they are working on).
 *  - Long-term memory: `memory/long-term.md`, the decisions made and the facts worth remembering about the user.
 *  - Daily memory files: `memory/daily/YYYY-MM-DD.md`, one per day, the recent conversations and activity. The platform writes these by itself.
 * The profile and long-term files are read on every run, after MEMORY.md (a big one is cut to the lines that match the request and the newest). The daily files are
 * detailed history: they are never loaded whole, only the lines that match the request are brought in (by keywords and, when embedded, by meaning). A file that still holds only its starting text
 * is not sent to the model, so an agent nobody has taught anything behaves exactly as before. The agent also has tools to list, read, search,
 * save to and update them (lib/agents/memory.ts).
 */
export type MemoryGroup = "profile" | "long-term";
export interface MemoryPartSpec { path: string; title: string; group: MemoryGroup; purpose: string; maxKb: number }
export const MEMORY_PARTS: MemoryPartSpec[] = [
  { path: "memory/user-preferences.md", title: "User preferences", group: "profile", purpose: "How the user likes things done: tone, language, formats, what to always or never do, who they sell to. One line each.", maxKb: 16 },
  { path: "memory/ongoing-projects.md", title: "Ongoing projects", group: "profile", purpose: "What the user is working on now: the campaign, site or client, where it stands, what comes next. Remove a line when it is finished.", maxKb: 32 },
  { path: "memory/long-term.md", title: "Long-term memory", group: "long-term", purpose: "Decisions the user made and facts worth remembering about them and their business, with the date. Keep what still matters.", maxKb: 64 },
];
export const MEMORY_PART_PATHS: string[] = MEMORY_PARTS.map((x) => x.path);
/** Files the first version of memory seeded (blank ones are removed, an edited one is kept as a custom memory file). */
export const RETIRED_MEMORY_PATHS = ["memory/profile.md", "memory/lessons.md", "memory/clients.md", "memory/history.md", "memory/open-items.md"];
/** Another memory file an admin adds: `memory/<name>.md`. At most this many, so memory stays something a person can read. */
export const MAX_MEMORY_PARTS = 12;
export const MEMORY_PART_DEFAULT_KB = 4;
/** Daily memory files: one per day, written by the platform. */
export const DAILY_DIR = "memory/daily/";
export const DAILY_MAX_KB = 48;
export const DAILY_RE = /^memory\/daily\/\d{4}-\d{2}-\d{2}\.md$/;
export const isDailyPath = (path: string): boolean => DAILY_RE.test(path);
/** The day an entry belongs to, in India time (the platform's clock for people). */
export const dayOf = (at: number): string => new Date(at + 330 * 60_000).toISOString().slice(0, 10);
export const dailyPath = (at: number): string => `${DAILY_DIR}${dayOf(at)}.md`;
/** How many daily files are loaded whole on every run. None: detailed history is retrieved only when it is relevant, not carried on every run. */
export const DAILY_IN_PROMPT = 0;
/** A stable memory file bigger than this is not loaded whole: the prompt carries its lines that match the request plus the newest, and the rest is found by search. */
export const STABLE_IN_PROMPT_KB = 4;
/** How much of the older memory (not loaded above) is retrieved for a request and added to the prompt. */
export const RETRIEVED_MAX_CHARS = 2500;
export const RETRIEVED_MAX_HITS = 8;

/** True when a memory file holds only its starting text (headings, "> …" notes, blank lines and "(…)" placeholders): nothing to tell the model yet. */
export function memoryPartIsEmpty(content: string): boolean {
  return !content.split("\n").some((l) => { const t = l.trim(); return t && !t.startsWith("#") && !t.startsWith(">") && !(t.startsWith("(") && t.endsWith(")")); });
}

export interface FileRevision { hash: string; content: string; at: number; author: string }
export interface AgentFile {
  id: string;
  agent: string;
  kind: FileKind;
  /** e.g. "SKILL.md", "templates/offer.md", "sop/refunds.md". */
  path: string;
  content: string;
  hash: string;
  size: number;
  updatedAt: number;
  author: string;
  /** Older contents, newest first (kept so an admin can compare or restore). */
  history: FileRevision[];
}

export interface Guardrails { brandVoice: string; bannedTerms: string[]; neverDo: string[]; confirmBeforeDelete: boolean }
export const EMPTY_GUARDRAILS: Guardrails = { brandVoice: "", bannedTerms: [], neverDo: [], confirmBeforeDelete: false };

export type TierMap = Record<string, { tier: Tier; limit: string }>;

import type { ToolConfig } from "./tool-config";

export const CONNECTOR_TYPES = ["anthropic", "openai", "gemini", "elevenlabs", "kie", "fal", "facebook", "google", "maps", "search", "seo", "llm", "lmstudio", "omniroute", "brightdata", "decodo", "serpent", "whatsapp", "email", "storage", "agent", "mcp", "app", "plugin", "other"] as const;
export type ConnectorType = (typeof CONNECTOR_TYPES)[number];
/** Connector types that are TOOLS an agent can call during a task (function calling), not just a service its code uses. */
export const TOOL_TYPES = ["agent", "mcp", "app", "plugin"] as const;
export type ToolType = (typeof TOOL_TYPES)[number];
export const isToolType = (t: string): t is ToolType => (TOOL_TYPES as readonly string[]).includes(t);
export const TOOL_TYPE_LABEL: Record<ToolType, string> = { agent: "Internal AI agent", mcp: "MCP server", app: "External app (API)", plugin: "Plugin" };
/** One function a tool offers the model: its name, what it is for, and the JSON schema of its input. */
export interface ToolSpec { name: string; description: string; inputSchema: Record<string, unknown>; /** True when the function only reads (an MCP tool that says readOnlyHint). */ readOnly: boolean }

export interface Connector {
  id: string;
  type: ConnectorType;
  name: string;
  /** NAME of the environment variable / secret that holds the credential. The value is never stored here or sent to the browser. */
  secretRef: string;
  notes: string;
  createdAt: number;
  /** An API key saved in the library (AES-256-GCM envelope, see lib/agents/keys.ts). Never sent to the browser; `last4` is. */
  enc?: string;
  last4?: string;
  /** LM Studio: where its local server answers (for example http://localhost:1234/v1), and the model name to ask for. */
  baseUrl?: string;
  model?: string;
  /** Kie AI: the video model (`model` is then the image model). */
  videoModel?: string;
  /** Tools: for an internal AI agent, the slug of the agent that answers. */
  target?: string;
  /** Tools: the header the key is sent in (default Authorization, sent as a Bearer token). */
  authHeader?: string;
  /** Tools: the functions an MCP server offers (found by "Discover tools"). */
  tools?: ToolSpec[];
  /** Tools: everything else that is set up for this kind of tool (see ./tool-config.ts). Never holds a secret. */
  config?: ToolConfig;
}
export type ConnectorAccess = "read" | "write";
export type ToolApproval = "auto" | "human";
export interface AgentConnector {
  connectorId: string;
  access: ConnectorAccess;
  scope: string;
  /** Tools: "human" queues every call that changes something for a person; reads always run. Default: auto for read access, human for write. */
  approval?: ToolApproval;
  /** Tools: which of the connector's functions this agent may call; empty or missing = all of them. */
  functions?: string[];
}

export interface MemorySettings {
  pastChatSearch: boolean; memoryGeneration: boolean; maxKb: number; retentionDays: number;
  /** The agent may save to and update its own memory files with its memory tools (no approval; every change keeps the earlier version). Reading is always allowed. */
  agentWrites: boolean;
  /** Every conversation and run is also written to today's daily memory file (emails, phone numbers and keys removed). */
  dailyLog: boolean;
  /** Memory lines are also embedded (OmniRoute) so a search finds them by meaning, not only by words. Off = keyword search only; nothing is sent. */
  semanticSearch: boolean;
  /** What the background review last did (set by the platform, never by the settings form). */
  review?: MemoryReviewState;
}
/** The background review of the daily files: which file versions it has read (by hash) and what it did last. */
export interface MemoryReviewState {
  at: number; hashes: Record<string, string>; last: string; promoted: number; mode: "model" | "rules" | "none";
}
export const DEFAULT_MEMORY: MemorySettings = { pastChatSearch: false, memoryGeneration: false, maxKb: 32, retentionDays: 90, agentWrites: true, dailyLog: true, semanticSearch: true };

export const SCHEDULE_TASKS = ["run_tests", "learn_from_data", "custom", "run_job"] as const;
export type ScheduleTask = (typeof SCHEDULE_TASKS)[number];
export const SCHEDULE_TASK_LABEL: Record<ScheduleTask, string> = { run_tests: "Run the test suite", learn_from_data: "Learn from recent runs", custom: "Custom task (logged)", run_job: "Do a task (queued as a job)" };
export type ScheduleStatus = "idle" | "running" | "ok" | "failed" | "disabled";
export interface AgentSchedule {
  id: string; agent: string; cron: string; task: ScheduleTask; label: string; enabled: boolean; lastRunAt: number | null; lastResult: string;
  /** For the task "run_job": what the agent should do each time the schedule fires. It goes into the agent's task queue as a job. */
  goal?: string;
  /** When the schedule was saved (a missed slot before this never counts). Older rows have none. */
  createdAt?: number;
  /** A claim with an expiry: while it is in the future no other tick may start this schedule. */
  lockUntil?: number | null;
  /** Failures in a row; the schedule is switched off when this reaches the limit. */
  failures?: number;
  status?: ScheduleStatus;
  /** The next time the cron expression fires (IST), for the dashboard. */
  nextRunAt?: number | null;
}

/** Platform-wide limits for the Configuration Center (Agents page, Limits). */
export interface CenterSettings {
  /** Monthly model spend ceiling across every agent, in USD; null = none. */
  globalCapUsd: number | null;
  /** The monthly cap an agent gets when it has none of its own; null = none. */
  defaultAgentCapUsd: number | null;
  /** Consecutive failures after which a schedule is disabled. */
  maxScheduleFailures: number;
}
export const DEFAULT_SETTINGS: CenterSettings = { globalCapUsd: 500, defaultAgentCapUsd: 50, maxScheduleFailures: 3 };

export const TEST_TYPES = ["refusal", "context_heavy", "out_of_scope", "golden"] as const;
export type TestType = (typeof TEST_TYPES)[number];
export const TEST_TYPE_LABEL: Record<TestType, string> = { refusal: "Refusal", context_heavy: "Context-heavy", out_of_scope: "Out of scope", golden: "Golden output" };
export interface TestCase {
  id: string;
  agent: string;
  type: TestType;
  name: string;
  input: string;
  /** The output must contain ALL of these (case-insensitive). */
  expectContains: string[];
  /** The output must contain NONE of these. */
  expectNotContains: string[];
  /** Refusal / out-of-scope cases: the output must decline or hand off instead of doing the task. */
  expectDecline: boolean;
}
export interface TestResult { caseId: string; name: string; pass: boolean; output: string; note: string }
export interface TestRun {
  id: string;
  agent: string;
  versionId: string | null;
  versionN: number | null;
  at: number;
  total: number;
  passed: number;
  /** "model" ran Claude; "fallback" had no key, so only the built-in path could be checked; "skipped" ran nothing. */
  mode: "model" | "fallback" | "prompt" | "skipped";
  results: TestResult[];
  costUsd: number;
}

export type TierOutcome = "automated" | "queued" | "human_approved" | "blocked" | "n/a";
export interface AgentRun {
  id: string;
  agent: string;
  versionId: string | null;
  versionN: number | null;
  at: number;
  input: string;
  output: string;
  ok: boolean;
  engine: "claude" | "openai" | "fallback" | "rules" | "local" | "omniroute-backup" | "provider-backup";
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  latencyMs: number;
  tierOutcome: TierOutcome;
  /** True when the built-in behaviour answered (no key, no config, a paused agent or a refused call). */
  fallback: boolean;
  rating: "up" | "down" | null;
  /** True when a person changed the output before using it. */
  edited: boolean;
  /** The agent's outcome metric, e.g. "ad published". */
  outcome: string;
  /** "run" = a normal run; "test" / "improve" = spend by the Configuration Center itself. */
  source: "run" | "test" | "improve";
  /** Only on a run OmniRoute answered: the model it used, and why the main call was not used ("missing-key", "529", "timeout", "network"...). */
  backupModel?: string;
  failoverReason?: string;
}

// ─── OmniRoute (the backup model route for every agent; Admin > OmniRoute) ────────────────────────────────────────────

/** A model OmniRoute offers. Only the ones an admin ticks are selectable by agents. */
export interface OmniRouteModel { id: string; label: string; enabled: boolean }
export const OMNI_TIERS = ["writer", "judge", "researcher", "other"] as const;
export type OmniTier = (typeof OMNI_TIERS)[number];
export interface OmniRouteSettings {
  /** Master switch: the OmniRoute backup for every agent. */
  enabled: boolean;
  models: OmniRouteModel[];
  /** When the list was last fetched from OmniRoute. */
  modelsAt: number | null;
  /** Used by every agent that has no choice of its own. */
  defaultModel: string;
  tierDefaults: Partial<Record<OmniTier, string>>;
  lastTest?: { ok: boolean; at: number; latencyMs: number; error?: string };
}
export const DEFAULT_OMNIROUTE: OmniRouteSettings = { enabled: true, models: [], modelsAt: null, defaultModel: "", tierDefaults: {} };

/** One agent's backup settings. `model: ""` means "use the default". */
export interface AgentBackup { enabled: boolean; model: string; onMissingKey: boolean; by: string; at: number }
export const DEFAULT_BACKUP: AgentBackup = { enabled: true, model: "", onMissingKey: true, by: "", at: 0 };

/** One model an agent moves to when its main model cannot answer. An empty model means the provider's default. */
export interface DecisionStep { provider: "claude" | "openai" | "lmstudio"; model: string }
/** The agent's Decision model: automatic (every other provider that has a key) or the admin's own ordered list, plus how long a failed model rests. */
export interface AgentDecision { enabled: boolean; mode: "auto" | "custom"; steps: DecisionStep[]; cooldownMin: number; by: string; at: number }
export const DEFAULT_DECISION: AgentDecision = { enabled: true, mode: "auto", steps: [], cooldownMin: 10, by: "", at: 0 };
export const MAX_DECISION_STEPS = 4;

export type SuggestionTarget = "role" | "instructions" | "file";
export const SUGGESTION_TARGETS: SuggestionTarget[] = ["role", "instructions", "file"];
export interface Suggestion {
  id: string;
  agent: string;
  source: "runs" | "tests" | "rejections" | "manual";
  target: SuggestionTarget;
  /** For target "file": the path of the skill / SOP / project-context / MEMORY.md file to change. */
  filePath: string;
  fileKind: FileKind | null;
  before: string;
  after: string;
  rationale: string;
  evidenceRunIds: string[];
  status: "pending" | "approved" | "rejected";
  createdAt: number;
  decidedAt: number | null;
  reviewer: string;
  decisionNote: string;
  /** The draft version created when the suggestion was approved. */
  resultingVersionN: number | null;
}

/**
 * A skill in the shared library: a reusable set of instructions (and the templates, reference notes and example scripts that go with them) that teaches
 * an agent how to do one kind of task. Any agent it is enabled for lists it by name and description, and loads the rest only when the task fits.
 * Scripts are text to READ: nothing in a skill is ever run.
 */
export interface Skill {
  /** Lowercase letters, numbers and hyphens: the skill's name and its id. */
  name: string;
  description: string;
  /** The body of its SKILL.md (what to do, step by step). */
  instructions: string;
  /** Supporting files, by path (templates, reference notes, example scripts as text). */
  files: { path: string; content: string }[];
  updatedAt: number;
  author: string;
}
export const MAX_SKILLS = 100;
export const MAX_SKILL_FILES = 20;

export interface ApprovalItem {
  id: string;
  agent: string;
  action: string;
  detail: string;
  status: "pending" | "approved" | "rejected";
  at: number;
  decidedBy: string;
  decidedAt: number | null;
  /** A tool call that is made, exactly as the agent asked, when this is approved (and never before). `ranAt` is set once it has been made. */
  run?: { connectorId: string; fn: string; args: Record<string, unknown>; workspace: string | null; ranAt?: number };
}

export interface ReviewEntry { id: string; agent: string; kind: "version" | "suggestion" | "approval" | "rollback"; refId: string; decision: string; reviewer: string; note: string; at: number }

/** Everything an agent needs at run time, assembled from the live version (lib/agents/runtime.ts). */
export interface LoadedAgentConfig {
  agent: Agent;
  version: AgentVersion;
  systemPrompt: string;
  model: string;
  maxTokens: number;
  guardrails: Guardrails;
  tiers: TierMap;
  connectors: (AgentConnector & { type: ConnectorType; name: string })[];
  memory: MemorySettings;
  fileNames: string[];
  /** Guardrails and files only (no role, no instructions): what an untouched agent adds to its built-in prompt. */
  supplement: string;
  /** Identifies this exact config; changes whenever the version or any file / guardrail changes. */
  hash: string;
}
