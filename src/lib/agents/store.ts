// Agent Configuration Center — the versioned store. Everything an admin saves lives here and every agent reads it at run time.
// Two InsForge documents (the same `app_documents` convention as the rest of the admin data): "agent-config" holds the registry,
// versions, files, guardrails, tiers, connectors, memory, schedules, tests, suggestions, reviews and the approval queue;
// "agent-runs" holds the (capped) run and test-run history. Admin only: no route outside /api/control reaches these functions.
// Every write also appends to the existing admin audit log.
//
// This module IS the store interface: the loader (runtime.ts), the dashboard (admin.ts), the scheduler, tests and the improvement job
// call these functions and never touch the documents directly. Moving runs, test runs, suggestions and approvals to real tables
// (migrations/011_agent_center.sql, written but not applied) therefore changes only this file.

import { notifyAdmins } from "./notify/emit";
import { randomBytes } from "node:crypto";
import { docIO } from "@/lib/insforge/doc-store";
import { defaultPolicy, defaultPolicyFor, sanitizePolicy, type AgentPolicy } from "./policy";
import { sanitizeToolConfig } from "./tool-config";
import { defaultDutiesFor, sanitizeDuties, type AgentDuties } from "./duties";
import { defaultOutputSpec, sanitizeOutputSpec, type AgentOutputSpec } from "./outputs";
import { recordAudit } from "@/lib/admin/audit";
import { AGENT_SEEDS, GENERIC_ACTIONS } from "./defs";
import { SEED_FILES } from "./seed-files";
import { MAX_SKILLS, MEMORY_PARTS, RETIRED_MEMORY_PATHS, dailyPath, isDailyPath, memoryPartIsEmpty } from "./types";
import { MAX_FILES_PER_AGENT, contentHash, validateAgentFile, validateSkill } from "./files";
import { STARTER_SKILLS } from "./skill-seeds";
import {
  CONNECTOR_TYPES, TOOL_TYPES, DEFAULT_BACKUP, DEFAULT_DECISION, MAX_DECISION_STEPS, DEFAULT_MEMORY, DEFAULT_OMNIROUTE, DEFAULT_SETTINGS, EMPTY_GUARDRAILS, EMPTY_ROLE, OMNI_TIERS, SCHEDULE_TASKS, TEST_TYPES, TIERS,
  type ActionDef, type Agent, type AgentBackup, type AgentDecision, type DecisionStep, type AgentClass, type AgentConnector, type AgentFile, type AgentRun, type AgentSchedule, type AgentVersion,
  type ApprovalItem, type CenterSettings, type Connector, type ConnectorType, type FileKind, type Guardrails, type MemoryReviewState, type MemorySettings, type OmniRouteModel, type OmniRouteSettings, type OmniTier, type ToolSpec, type ReviewEntry, type RoleSpec,
  type ScheduleTask, type Skill, type Suggestion, type TestCase, type TestRun, type TestType, type Tier, type TierMap,
} from "./types";

export interface Actor { id: string; email: string }
const SYSTEM_ACTOR: Actor = { id: "system", email: "system" };

interface ConfigDb {
  version: 1;
  /** The shared skill library, and which skills each agent has enabled (names). */
  skills?: Skill[];
  agentSkills?: Record<string, string[]>;
  /** Agents an admin allowed to put long tasks in the queue themselves (task_enqueue). Off by default. */
  taskAccess?: Record<string, boolean>;
  /** Pauses every agent at once (the Configuration Center's own master switch). */
  masterPause: boolean;
  settings: CenterSettings;
  /** One-time data migrations that have run. */
  flags?: Record<string, boolean>;
  agents: Agent[];
  versions: AgentVersion[];
  files: AgentFile[];
  guardrails: Record<string, Guardrails>;
  tiers: Record<string, TierMap>;
  connectors: Connector[];
  agentConnectors: Record<string, AgentConnector[]>;
  /** Per-agent API keys, encrypted (AES-256-GCM). Only the last four characters are ever shown. See lib/agents/keys.ts. */
  apiKeys?: Record<string, { enc: string; last4: string; by: string; at: number }>;
  /** Which model provider each agent calls: "claude" (default) or "lmstudio". Set on the agent's Connectors tab. */
  providers?: Record<string, "claude" | "openai" | "lmstudio">;
  /** OmniRoute, the backup model route (Admin > OmniRoute). The connection itself (address + key) is the "omniroute" connector. */
  omniroute?: OmniRouteSettings;
  /** Each agent's backup settings. An agent with no entry has the defaults (backup on, default model, works alone when it has no key). */
  backups?: Record<string, AgentBackup>;
  /** Each agent's Decision model (the chain it moves along when its main model cannot answer). Missing = automatic. */
  decisions?: Record<string, AgentDecision>;
  memory: Record<string, MemorySettings>;
  schedules: AgentSchedule[];
  tests: TestCase[];
  suggestions: Suggestion[];
  reviews: ReviewEntry[];
  approvals: ApprovalItem[];
  /** Each agent's own rules (see ./policy.ts). An agent with no entry has the default written from its role and actions. */
  policies?: Record<string, AgentPolicy>;
  /** Each agent's own responsibilities and SOPs (see ./duties.ts). An agent with no entry has its seeded default. */
  duties?: Record<string, AgentDuties>;
  /** Each agent's Output option: whether its runs are also saved as a file, and in which format (see ./outputs.ts). */
  outputs?: Record<string, AgentOutputSpec>;
  /** The Company-wide rules that apply to every agent (see ./policy.ts). Absent = the default. */
  globalPolicy?: AgentPolicy;
}
interface RunsDb { version: 1; runs: AgentRun[]; testRuns: TestRun[] }

const configIO = docIO("agent-config", "AGENT_CONFIG_STORE_PATH", "agent-config-store.json");
const runsIO = docIO("agent-runs", "AGENT_RUNS_STORE_PATH", "agent-runs-store.json");

export const MAX_RUNS = 3000;
export const MAX_TEST_RUNS = 300;
export const MAX_VERSIONS_PER_AGENT = 200;
export const MAX_HISTORY = 10;

const newId = (p: string) => `${p}_${randomBytes(6).toString("base64url")}`;
const clip = (v: unknown, n: number): string => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, n) : "");
const lines = (v: unknown, n: number, max: number): string[] => (Array.isArray(v) ? v : typeof v === "string" ? v.split("\n") : []).map((x) => clip(x, max)).filter(Boolean).slice(0, n);

// ─── Defaults and seeding ─────────────────────────────────────────────────────────────────────────────────────────

const DEFAULT_CONNECTORS: Omit<Connector, "id" | "createdAt">[] = [
  { type: "anthropic", name: "Claude (Anthropic)", secretRef: "ANTHROPIC_API_KEY", notes: "Model calls for the Claude agents and employees." },
  { type: "openai", name: "OpenAI images", secretRef: "OPENAI_API_KEY", notes: "Store and ad imagery (gpt-image-1); also an optional Content Studio model." },
  { type: "gemini", name: "Google Gemini", secretRef: "GEMINI_API_KEY", notes: "Optional Content Studio model." },
  { type: "elevenlabs", name: "ElevenLabs images and video", secretRef: "ELEVENLABS_API_KEY", notes: "Client Portal pictures and brand clips (needs the Pro plan or above)." },
  { type: "kie", name: "Kie AI images and video", secretRef: "KIE_API_KEY", notes: "Client Portal pictures and brand clips; tried first when a Kie AI key is set." },
  { type: "fal", name: "fal.ai video", secretRef: "FAL_KEY", notes: "Brand video clips (Seedance)." },
  { type: "facebook", name: "Meta / Facebook", secretRef: "FB_APP_SECRET", notes: "Facebook and Instagram ads and publishing." },
  { type: "google", name: "Google (Ads, Places)", secretRef: "GOOGLE_CLIENT_SECRET", notes: "Google Ads and Business Profile." },
  { type: "maps", name: "Google Maps / Places", secretRef: "GOOGLE_MAPS_API_KEY", notes: "Business lookup (category, website, hours) for the 360 profile and audits." },
  { type: "search", name: "Perplexity web search", secretRef: "PERPLEXITY_API_KEY", notes: "Web evidence for the business profile (directories, reviews, social)." },
  { type: "seo", name: "DataForSEO", secretRef: "DATAFORSEO_LOGIN", notes: "Rankings, backlinks and domain strength for audits (also needs DATAFORSEO_PASSWORD). Outreach Google search can use it too: paste the Base64 API credentials (login:password) in the API key box." },
  { type: "lmstudio", name: "LM Studio (local model)", secretRef: "LMSTUDIO_API_KEY", notes: "A model served by LM Studio on your own machine or network. Used by the LM Studio search agent (Outreach Search filters). The server address and model are set on that agent; its own key can be added there too." },
  { type: "brightdata", name: "Bright Data (Google results and LinkedIn data)", secretRef: "BRIGHTDATA_API_KEY", notes: "Outreach: Google search results (SERP API) and public LinkedIn profile data. Put the API key in the API key box and the name of your SERP API zone in the model box." },
  { type: "decodo", name: "Decodo (Google results for prospect search)", secretRef: "DECODO_API_KEY", notes: "Outreach prospect search: Google results for plain-words and filter searches, through Decodo's Web Scraping API. Put the API key in the API key box." },
  { type: "serpent", name: "Serpent (Google results for LinkedIn Outreach)", secretRef: "SERPENT_API_KEY", notes: "LinkedIn Outreach prospect search: Google results through the Serpent SERP API (apiserpent.com), up to 100 per search. Tried before every other search service. Put the API key (sk_live_...) in the API key box." },
  { type: "omniroute", name: "OmniRoute (backup model router)", secretRef: "OMNIROUTE_API_KEY", notes: "The backup route for every agent: used when an agent's own model call fails, or when it has no key. Set up on Admin > OmniRoute (server address and key)." },
  { type: "llm", name: "OpenCode (audit model)", secretRef: "OPENCODE_API_KEY", notes: "The model the audit agent tries first; Claude answers when it is not set." },
];

function emptyConfig(): ConfigDb {
  return {
    version: 1, masterPause: false, settings: { ...DEFAULT_SETTINGS }, agents: [], versions: [], files: [], guardrails: {}, tiers: {}, connectors: [], agentConnectors: {},
    memory: {}, schedules: [], tests: [], suggestions: [], reviews: [], approvals: [],
  };
}

const tiersFor = (actions: ActionDef[]): TierMap => Object.fromEntries(actions.map((a) => [a.key, { tier: a.defaultTier, limit: "" }]));

/** Connector types each class starts with (the admin changes them on the Connectors tab). */
export function defaultConnectorTypes(slug: string, cls: AgentClass): ConnectorType[] {
  if (cls === "C") return [];
  // The services each agent's code really calls (see lib/agents/wiring.ts for its files).
  const extra: Record<string, ConnectorType[]> = {
    "ai-content-agent": ["openai", "gemini", "elevenlabs", "kie", "fal"], "content-studio-video-ai": ["openai", "gemini"], "ai-ads-create-ad": ["facebook", "google"], "ai-ads-promote": [],
    "social-viral-strategist": ["anthropic", "search"], "website-builder-agent": ["anthropic"], "viral-reel-agent": ["anthropic"], "ai-video-director": ["kie"], "ai-audit-agent": ["llm", "maps", "seo"], "business-profile-inference": ["maps", "search"],
  };
  if (slug === "outreach-search-lmstudio") return ["lmstudio"]; // a local model: it does not call Claude
  if (slug.startsWith("icp-")) return ["openai"]; // the Ideal Customer Persona agents call OpenAI, not Claude
  return ["anthropic", ...(extra[slug] ?? [])];
}

function seedAgent(db: ConfigDb, seed: (typeof AGENT_SEEDS)[number], now: number): void {
  db.agents.push({
    slug: seed.slug, name: seed.name, cls: seed.cls, codePath: seed.codePath, summary: seed.summary, status: "active", liveVersion: 1, owner: "", wired: seed.wired,
    builtin: true, actions: seed.actions, passThreshold: 80, monthlyCapUsd: null, createdAt: now, updatedAt: now,
  });
  db.versions.push({
    id: newId("ver"), agent: seed.slug, n: 1, role: seed.role, instructions: seed.instructions, model: seed.model, maxTokens: seed.maxTokens, params: seed.params ?? {}, pendingFiles: [],
    status: "live", author: "seed", note: "Seeded from the code (the exact built-in prompt).", createdAt: now, publishedAt: now,
  });
  db.guardrails[seed.slug] = { ...EMPTY_GUARDRAILS };
  db.tiers[seed.slug] = tiersFor(seed.actions);
  db.memory[seed.slug] = { ...DEFAULT_MEMORY };
  db.agentConnectors[seed.slug] = defaultConnectorTypes(seed.slug, seed.cls)
    .map((t) => db.connectors.find((c) => c.type === t))
    .filter((c): c is Connector => !!c)
    .map((c) => ({ connectorId: c.id, access: c.type === "facebook" || c.type === "google" ? ("read" as const) : ("write" as const), scope: "" }));
}

function load(): ConfigDb {
  const raw = configIO.read() as Partial<ConfigDb> | null;
  const db: ConfigDb = { ...emptyConfig(), ...(raw ?? {}) };
  db.settings = { ...DEFAULT_SETTINGS, ...(raw?.settings ?? {}) };
  let changed = !raw;
  const now = Date.now();
  if (db.connectors.length === 0) {
    db.connectors = DEFAULT_CONNECTORS.map((c) => ({ ...c, id: newId("con"), createdAt: now }));
    changed = true;
  }
  // First read seeds the registry; later reads add any agent the code has gained since.
  for (const seed of AGENT_SEEDS) {
    if (!db.agents.some((a) => a.slug === seed.slug)) {
      seedAgent(db, seed, now);
      changed = true;
    }
  }
  // The Ideal Customer Persona agents were first seeded with no model ("—"), which made the long-task runner treat them as rules agents.
  // Give an untouched seed a real OpenAI model name, once. A version an admin edited or published keeps what they set.
  if (!db.flags?.icpModel) {
    for (const v of db.versions) {
      if (v.author === "seed" && v.model === "—" && v.agent.startsWith("icp-")) { v.model = "gpt-4o"; changed = true; }
    }
    db.flags = db.flags ?? {};
    db.flags.icpModel = true;
    changed = true;
  }
  // The analysis writer now writes two long reports, which need far more room than the first limit of 6,000 tokens. An untouched seed gets the new limit, once.
  if (!db.flags?.icpTokens) {
    for (const v of db.versions) {
      if (v.author === "seed" && v.agent === "icp-analysis-writer" && v.maxTokens === 6000) { v.maxTokens = 16000; changed = true; }
    }
    db.flags = db.flags ?? {};
    db.flags.icpTokens = true;
    changed = true;
  }
  // The Sales Agent's "send a message" tier is now ENFORCED by the Policy Gate. Older seeds started it at Human approval (which did
  // nothing), so move it to Automate once, or every send would suddenly need approval. The pipeline's own autonomy level still applies.
  db.flags = db.flags ?? {};
  if (!db.flags.salesSendTier) {
    const t = db.tiers["ai-sales-agent"]?.send_message;
    if (t && t.tier === "human_approval") { t.tier = "automate"; changed = true; }
    db.flags.salesSendTier = true;
    changed = true;
  }
  // Service connectors added later (Maps, web search, SEO, OpenCode): add the library entries and link them to the agents whose code uses
  // them, once. An admin who later removes a link keeps it removed.
  if (!db.flags.connectors2) {
    for (const def of DEFAULT_CONNECTORS) if (!db.connectors.some((c) => c.secretRef === def.secretRef)) db.connectors.push({ ...def, id: newId("con"), createdAt: now });
    for (const seed of AGENT_SEEDS) {
      const links = (db.agentConnectors[seed.slug] = db.agentConnectors[seed.slug] ?? []);
      for (const t of defaultConnectorTypes(seed.slug, seed.cls)) {
        const c = db.connectors.find((x) => x.type === t);
        if (c && !links.some((l) => l.connectorId === c.id)) links.push({ connectorId: c.id, access: t === "facebook" || t === "google" ? "read" : "write", scope: "" });
      }
    }
    db.flags.connectors2 = true;
    changed = true;
  }
  // The LM Studio connector (added with the LM Studio search agent): add it to the library and give that agent it instead of Claude, once.
  if (!db.flags.connectors3) {
    if (!db.connectors.some((c) => c.type === "lmstudio")) db.connectors.push({ ...DEFAULT_CONNECTORS.find((c) => c.type === "lmstudio")!, id: newId("con"), createdAt: now });
    const lm = db.connectors.find((c) => c.type === "lmstudio")!;
    const claude = db.connectors.find((c) => c.type === "anthropic");
    const mine = db.agentConnectors["outreach-search-lmstudio"];
    if (mine) {
      db.agentConnectors["outreach-search-lmstudio"] = mine.filter((l) => l.connectorId !== claude?.id);
      if (!db.agentConnectors["outreach-search-lmstudio"].some((l) => l.connectorId === lm.id)) db.agentConnectors["outreach-search-lmstudio"].push({ connectorId: lm.id, access: "write", scope: "" });
    }
    db.flags.connectors3 = true;
    changed = true;
  }
  // The Bright Data connector (Outreach search and LinkedIn data), added once to a library that already exists.
  if (!db.flags.connectors4) {
    if (!db.connectors.some((c) => c.type === "brightdata")) db.connectors.push({ ...DEFAULT_CONNECTORS.find((c) => c.type === "brightdata")!, id: newId("con"), createdAt: now });
    db.flags.connectors4 = true;
    changed = true;
  }
  // The OmniRoute connector (the backup model route), added once to a library that already exists.
  if (!db.flags.connectors5) {
    if (!db.connectors.some((c) => c.type === "omniroute")) db.connectors.push({ ...DEFAULT_CONNECTORS.find((c) => c.type === "omniroute")!, id: newId("con"), createdAt: now });
    db.flags.connectors5 = true;
    changed = true;
  }
  // The Decodo connector (Outreach prospect search), added once to a library that already exists.
  if (!db.flags.connectors6) {
    if (!db.connectors.some((c) => c.type === "decodo")) db.connectors.push({ ...DEFAULT_CONNECTORS.find((c) => c.type === "decodo")!, id: newId("con"), createdAt: now });
    db.flags.connectors6 = true;
    changed = true;
  }
  // The Serpent connector (LinkedIn Outreach Google search), added once to a library that already exists.
  if (!db.flags.connectors7) {
    if (!db.connectors.some((c) => c.type === "serpent")) db.connectors.push({ ...DEFAULT_CONNECTORS.find((c) => c.type === "serpent")!, id: newId("con"), createdAt: now });
    db.flags.connectors7 = true;
    changed = true;
  }
  // claude-sonnet-4-5 was retired by Anthropic on 2026-11-30: every call to it answers 404. Move the agent versions that still name it to the current model, once.
  if (!db.flags.retiredSonnet45) {
    for (const v of db.versions) if (v.model === "claude-sonnet-4-5") v.model = "claude-sonnet-5-5";
    db.flags.retiredSonnet45 = true;
    changed = true;
  }
  // Gemini (picture generation for Client Portals) linked to the AI content agent, once. An admin who later removes the link keeps it removed.
  if (!db.flags.geminiImages) {
    const g = db.connectors.find((c) => c.type === "gemini");
    const links = db.agentConnectors["ai-content-agent"];
    if (g && links && !links.some((l) => l.connectorId === g.id)) links.push({ connectorId: g.id, access: "write", scope: "" });
    db.flags.geminiImages = true;
    changed = true;
  }
  // ElevenLabs (images and video for Client Portals): add the connector to a library that already exists and link it to the AI content agent, once.
  if (!db.flags.elevenlabsMedia) {
    if (!db.connectors.some((c) => c.type === "elevenlabs")) db.connectors.push({ ...DEFAULT_CONNECTORS.find((c) => c.type === "elevenlabs")!, id: newId("con"), createdAt: now });
    const el = db.connectors.find((c) => c.type === "elevenlabs");
    const links = db.agentConnectors["ai-content-agent"];
    if (el && links && !links.some((l) => l.connectorId === el.id)) links.push({ connectorId: el.id, access: "write", scope: "" });
    db.flags.elevenlabsMedia = true;
    changed = true;
  }
  // Kie AI (images and video): add the connector to a library that already exists and link it to the AI content agent, once.
  if (!db.flags.kieMedia) {
    if (!db.connectors.some((c) => c.type === "kie")) db.connectors.push({ ...DEFAULT_CONNECTORS.find((c) => c.type === "kie")!, id: newId("con"), createdAt: now });
    const kc = db.connectors.find((c) => c.type === "kie");
    const links = db.agentConnectors["ai-content-agent"];
    if (kc && links && !links.some((l) => l.connectorId === kc.id)) links.push({ connectorId: kc.id, access: "write", scope: "" });
    db.flags.kieMedia = true;
    changed = true;
  }
  // Starting SKILL.md and MEMORY.md for every agent (lib/agents/seed-files.ts). Added once per file, never over an admin's edit.
  for (const [slug, seed] of Object.entries(SEED_FILES)) {
    if (!db.agents.some((a) => a.slug === slug)) continue;
    for (const f of seed.files) {
      const flag = `seedfile:${slug}:${f.path}`;
      if (db.flags[flag]) continue;
      db.flags[flag] = true;
      changed = true;
      if (db.files.some((x) => x.agent === slug && x.kind === f.kind && x.path === f.path)) continue;
      const v = validateAgentFile(f.kind, f.path, f.content);
      if (!v.ok) continue;
      db.files.push({ id: newId("fil"), agent: slug, kind: f.kind, path: v.path, content: v.content, hash: contentHash(v.content), size: Buffer.byteLength(v.content, "utf8"), updatedAt: now, author: "seed", history: [] });
    }
  }
  // The first version of memory seeded five files (profile, lessons, clients, history, open-items). The design is now user profile, long-term memory and daily
  // files, so the ones nobody wrote in are removed, once. One an admin did write in stays, as a custom memory file.
  if (!db.flags.memoryPartsRetired) {
    db.flags.memoryPartsRetired = true;
    changed = true;
    db.files = db.files.filter((f) => !(f.kind === "memory_part" && RETIRED_MEMORY_PATHS.includes(f.path) && f.author === "seed" && memoryPartIsEmpty(f.content)));
  }
  // The designed memory files (user-preferences.md, ongoing-projects.md, long-term.md) for EVERY agent and employee, also ones added later. Once per file, never over an edit.
  // They start as headings and a "(nothing yet)" line, which the runtime does not send to the model until someone writes in them.
  for (const a of db.agents) {
    for (const part of MEMORY_PARTS) {
      const flag = `memorypart:${a.slug}:${part.path}`;
      if (db.flags[flag]) continue;
      db.flags[flag] = true;
      changed = true;
      if (db.files.some((x) => x.agent === a.slug && x.kind === "memory_part" && x.path === part.path)) continue;
      const content = `# ${a.name}: ${part.title}\n> ${part.purpose}\n\n(Nothing here yet.)\n`;
      db.files.push({ id: newId("fil"), agent: a.slug, kind: "memory_part", path: part.path, content, hash: contentHash(content), size: Buffer.byteLength(content, "utf8"), updatedAt: now, author: "seed", history: [] });
    }
  }
  // The starter skills of the shared library, once (an admin may edit or delete them; they are enabled for no agent until someone does that).
  if (!db.flags.skillLibrary1) {
    db.flags.skillLibrary1 = true;
    changed = true;
    db.skills = db.skills ?? [];
    for (const s of STARTER_SKILLS) if (!db.skills.some((x) => x.name === s.name)) db.skills.push({ ...s, updatedAt: now, author: "seed" });
  }
  // The Sales / ROAS employee now has a Claude model (its verdict still comes from the fixed rules). Move an existing copy over once:
  // class A, the code's summary, and a model plus the prompt in its live version when it still has the old "no model" setting.
  if (!db.flags.roasModel1) {
    const seed = AGENT_SEEDS.find((x) => x.slug === "ai-employee-roas");
    const a = db.agents.find((x) => x.slug === "ai-employee-roas");
    if (seed && a && a.builtin) {
      a.cls = seed.cls; a.summary = seed.summary;
      const v = db.versions.find((x) => x.agent === a.slug && x.n === a.liveVersion);
      if (v && v.model === "—") { v.model = seed.model; v.maxTokens = seed.maxTokens; if (/^Documentation only/i.test(v.instructions)) v.instructions = seed.instructions; }
      db.agentConnectors[a.slug] = db.agentConnectors[a.slug] ?? [];
      const claude = db.connectors.find((c) => c.type === "anthropic");
      if (claude && !db.agentConnectors[a.slug].some((l) => l.connectorId === claude.id)) db.agentConnectors[a.slug].push({ connectorId: claude.id, access: "write", scope: "" });
    }
    db.flags.roasModel1 = true;
    changed = true;
  }
  // Code-owned facts follow the code: which agents read their config, and the placeholder text older seeds carried.
  for (const seed of AGENT_SEEDS) {
    const a = db.agents.find((x) => x.slug === seed.slug);
    if (a && a.builtin && a.wired !== seed.wired) { a.wired = seed.wired; changed = true; }
    // The actions an agent offers are code-owned too (their TIERS stay as the admin set them).
    if (a && a.builtin && JSON.stringify(a.actions) !== JSON.stringify(seed.actions)) { a.actions = seed.actions; changed = true; }
    if (seed.instructions === "") {
      for (const v of db.versions) {
        if (v.agent === seed.slug && v.n === 1 && v.author === "seed" && /^Seeded from/i.test(v.instructions)) { v.instructions = ""; changed = true; }
      }
    }
  }
  if (changed) configIO.write(db);
  return db;
}
const save = (db: ConfigDb) => configIO.write(db);

const loadRuns = (): RunsDb => {
  const raw = runsIO.read() as Partial<RunsDb> | null;
  return { version: 1, runs: Array.isArray(raw?.runs) ? raw!.runs : [], testRuns: Array.isArray(raw?.testRuns) ? raw!.testRuns : [] };
};
const saveRuns = (db: RunsDb) => runsIO.write(db);

function audit(actor: Actor, action: string, slug: string, reason: string, details?: Record<string, unknown>): void {
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: `agent.${action}`, targetType: "agent", targetId: slug, reason: reason || action, ...(details ? { details } : {}) });
}

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string; status: number };
const fail = (error: string, status = 400): { ok: false; error: string; status: number } => ({ ok: false, error, status });

// ─── Registry ─────────────────────────────────────────────────────────────────────────────────────────────────────

export const masterPaused = (): boolean => load().masterPause;

export function setMasterPause(on: boolean, actor: Actor): Result {
  const db = load();
  db.masterPause = on;
  save(db);
  audit(actor, on ? "pause-all" : "resume-all", "*", on ? "Paused every agent" : "Resumed every agent");
  return { ok: true };
}

export const getSettings = (): CenterSettings => load().settings;

export function updateSettings(patch: { globalCapUsd?: unknown; defaultAgentCapUsd?: unknown; maxScheduleFailures?: unknown }, actor: Actor): Result<{ settings: CenterSettings }> {
  const db = load();
  const usd = (v: unknown): number | null | "bad" => {
    if (v === null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 && n <= 1_000_000 ? Math.round(n * 100) / 100 : "bad";
  };
  if (patch.globalCapUsd !== undefined) {
    const v = usd(patch.globalCapUsd);
    if (v === "bad") return fail("Enter the global monthly ceiling in US dollars (0 or more), or leave it empty for none.");
    db.settings.globalCapUsd = v;
  }
  if (patch.defaultAgentCapUsd !== undefined) {
    const v = usd(patch.defaultAgentCapUsd);
    if (v === "bad") return fail("Enter the default monthly cap per agent in US dollars (0 or more), or leave it empty for none.");
    db.settings.defaultAgentCapUsd = v;
  }
  if (patch.maxScheduleFailures !== undefined) {
    const n = Number(patch.maxScheduleFailures);
    if (!Number.isInteger(n) || n < 1 || n > 20) return fail("Failures before a schedule is disabled must be a whole number from 1 to 20.");
    db.settings.maxScheduleFailures = n;
  }
  save(db);
  audit(actor, "limits", "*", "Updated the spend ceiling, default cap or schedule failure limit", { ...db.settings });
  return { ok: true, settings: db.settings };
}

export const listAgents = (): Agent[] => load().agents;
export const getAgent = (slug: string): Agent | null => load().agents.find((a) => a.slug === slug) ?? null;

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,48}$/;

/** "Add agent": an agent an admin registers by hand (the 13 built-in ones are seeded from the code). */
export function createAgent(input: { slug: string; name: string; cls: string; codePath?: string; summary?: string; owner?: string }, actor: Actor): Result<{ agent: Agent }> {
  const slug = clip(input.slug, 49).toLowerCase();
  const name = clip(input.name, 80);
  if (!SLUG_RE.test(slug)) return fail("Use a short id of lowercase letters, numbers and hyphens (2–49 characters).");
  if (!name) return fail("Give the agent a name.");
  if (!["A", "B", "C"].includes(input.cls)) return fail("Choose a class.");
  const db = load();
  if (db.agents.some((a) => a.slug === slug)) return fail("An agent with that id already exists.", 409);
  const now = Date.now();
  const cls = input.cls as AgentClass;
  const agent: Agent = {
    slug, name, cls, codePath: clip(input.codePath, 200), summary: clip(input.summary, 400), status: "active", liveVersion: 1, owner: clip(input.owner, 80), wired: false,
    builtin: false, actions: GENERIC_ACTIONS, passThreshold: 80, monthlyCapUsd: null, createdAt: now, updatedAt: now,
  };
  db.agents.push(agent);
  db.versions.push({
    id: newId("ver"), agent: slug, n: 1, role: { ...EMPTY_ROLE }, instructions: "", model: cls === "C" ? "—" : "claude-sonnet-5-5", maxTokens: cls === "C" ? 0 : 2000, params: {}, pendingFiles: [],
    status: "live", author: actor.email, note: "Created in the Configuration Center.", createdAt: now, publishedAt: now,
  });
  db.guardrails[slug] = { ...EMPTY_GUARDRAILS };
  db.tiers[slug] = tiersFor(GENERIC_ACTIONS);
  db.memory[slug] = { ...DEFAULT_MEMORY };
  db.agentConnectors[slug] = [];
  save(db);
  audit(actor, "create", slug, `Registered ${name}`, { cls });
  return { ok: true, agent };
}

export function setAgentStatus(slug: string, status: "active" | "paused", actor: Actor): Result {
  const db = load();
  const a = db.agents.find((x) => x.slug === slug);
  if (!a) return fail("That agent doesn't exist.", 404);
  a.status = status;
  a.updatedAt = Date.now();
  save(db);
  audit(actor, status === "paused" ? "pause" : "resume", slug, status === "paused" ? "Paused (agent kill switch)" : "Resumed");
  return { ok: true };
}

export function updateAgentSettings(slug: string, patch: { owner?: unknown; passThreshold?: unknown; monthlyCapUsd?: unknown; summary?: unknown }, actor: Actor): Result {
  const db = load();
  const a = db.agents.find((x) => x.slug === slug);
  if (!a) return fail("That agent doesn't exist.", 404);
  if (patch.owner !== undefined) a.owner = clip(patch.owner, 80);
  if (patch.summary !== undefined && !a.builtin) a.summary = clip(patch.summary, 400);
  if (patch.passThreshold !== undefined) {
    const n = Number(patch.passThreshold);
    if (!Number.isFinite(n) || n < 0 || n > 100) return fail("The pass rate must be between 0 and 100.");
    a.passThreshold = Math.round(n);
  }
  if (patch.monthlyCapUsd !== undefined) {
    if (patch.monthlyCapUsd === null || patch.monthlyCapUsd === "") a.monthlyCapUsd = null;
    else {
      const n = Number(patch.monthlyCapUsd);
      if (!Number.isFinite(n) || n < 0 || n > 100_000) return fail("Enter a monthly cap in US dollars (0 or more).");
      a.monthlyCapUsd = Math.round(n * 100) / 100;
    }
  }
  a.updatedAt = Date.now();
  save(db);
  audit(actor, "settings", slug, "Updated owner / thresholds / cap", { owner: a.owner, passThreshold: a.passThreshold, monthlyCapUsd: a.monthlyCapUsd });
  return { ok: true };
}

// ─── Versions: draft → test → publish → rollback ──────────────────────────────────────────────────────────────────

export const listVersions = (slug: string): AgentVersion[] => load().versions.filter((v) => v.agent === slug).sort((a, b) => b.n - a.n);
export const liveVersion = (slug: string): AgentVersion | null => load().versions.find((v) => v.agent === slug && v.status === "live") ?? null;
export const draftVersion = (slug: string): AgentVersion | null => load().versions.find((v) => v.agent === slug && v.status === "draft") ?? null;

export interface DraftPatch { role?: Partial<RoleSpec>; instructions?: unknown; model?: unknown; maxTokens?: unknown; params?: unknown; note?: unknown }

/** Saves role / instructions / model into the agent's single draft (created from the live version on the first edit). */
export function saveDraft(slug: string, patch: DraftPatch, actor: Actor): Result<{ version: AgentVersion }> {
  const db = load();
  if (!db.agents.some((a) => a.slug === slug)) return fail("That agent doesn't exist.", 404);
  const live = db.versions.find((v) => v.agent === slug && v.status === "live");
  let draft = db.versions.find((v) => v.agent === slug && v.status === "draft");
  const now = Date.now();
  if (!draft) {
    const mine = db.versions.filter((v) => v.agent === slug);
    if (mine.length >= MAX_VERSIONS_PER_AGENT) return fail("This agent has too many versions. Archive old ones first.");
    const n = Math.max(0, ...mine.map((v) => v.n)) + 1;
    draft = {
      id: newId("ver"), agent: slug, n, role: { ...(live?.role ?? EMPTY_ROLE) }, instructions: live?.instructions ?? "", model: live?.model ?? "claude-sonnet-5-5", maxTokens: live?.maxTokens ?? 2000,
      params: { ...(live?.params ?? {}) }, pendingFiles: [], status: "draft", author: actor.email, note: "", createdAt: now, publishedAt: null,
    };
    db.versions.push(draft);
  }
  if (patch.role) {
    const r = patch.role;
    draft.role = {
      responsibilities: r.responsibilities !== undefined ? clip(r.responsibilities, 4000) : draft.role.responsibilities,
      inputs: r.inputs !== undefined ? clip(r.inputs, 4000) : draft.role.inputs,
      outputStandard: r.outputStandard !== undefined ? clip(r.outputStandard, 4000) : draft.role.outputStandard,
      stopRules: r.stopRules !== undefined ? clip(r.stopRules, 4000) : draft.role.stopRules,
      handoffs: r.handoffs !== undefined ? clip(r.handoffs, 4000) : draft.role.handoffs,
    };
  }
  if (patch.instructions !== undefined) draft.instructions = clip(patch.instructions, 20_000);
  if (patch.model !== undefined) {
    const m = clip(patch.model, 80);
    if (m && !/^[\w.:\-—]+$/.test(m)) return fail("That model name isn't valid.");
    if (m) draft.model = m;
  }
  if (patch.maxTokens !== undefined) {
    const n = Number(patch.maxTokens);
    if (!Number.isFinite(n) || n < 0 || n > 32_000) return fail("Token limit must be between 0 and 32,000.");
    draft.maxTokens = Math.round(n);
  }
  if (patch.params && typeof patch.params === "object") {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(patch.params as Record<string, unknown>).slice(0, 30)) {
      const key = clip(k, 40).replace(/[^\w.-]/g, "_");
      if (key) out[key] = clip(v, 500);
    }
    draft.params = out;
  }
  if (patch.note !== undefined) draft.note = clip(patch.note, 300);
  draft.author = actor.email;
  save(db);
  audit(actor, "draft", slug, `Saved draft v${draft.n}`);
  return { ok: true, version: draft };
}

export function discardDraft(slug: string, actor: Actor): Result {
  const db = load();
  const before = db.versions.length;
  db.versions = db.versions.filter((v) => !(v.agent === slug && v.status === "draft"));
  if (db.versions.length === before) return fail("There is no draft to discard.", 404);
  save(db);
  audit(actor, "discard-draft", slug, "Discarded the draft");
  return { ok: true };
}

/** Publish the draft. `gate` is checked first (the test pass rate); the previous live version becomes archived. */
export function publishDraft(slug: string, actor: Actor, note = ""): Result<{ version: AgentVersion }> {
  const db = load();
  const agent = db.agents.find((a) => a.slug === slug);
  if (!agent) return fail("That agent doesn't exist.", 404);
  const draft = db.versions.find((v) => v.agent === slug && v.status === "draft");
  if (!draft) return fail("There is no draft to publish. Edit something first.", 404);
  // Someone must be accountable for what goes live. Agents keep running on their current version until an owner is named.
  if (!agent.owner.trim()) return fail("Name an owner for this agent (Role tab) before publishing a new version.", 409);
  const gate = publishGate(db, agent, draft);
  if (!gate.ok) return fail(gate.error, 409);
  const now = Date.now();
  for (const p of draft.pendingFiles) {
    const applied = applyFile(db, slug, p.kind, p.path, p.content, actor.email, now);
    if (!applied.ok) return fail(applied.error);
  }
  draft.pendingFiles = [];
  for (const v of db.versions) if (v.agent === slug && v.status === "live") v.status = "archived";
  draft.status = "live";
  draft.publishedAt = now;
  if (note) draft.note = clip(note, 300);
  agent.liveVersion = draft.n;
  agent.updatedAt = now;
  db.reviews.push({ id: newId("rev"), agent: slug, kind: "version", refId: draft.id, decision: "published", reviewer: actor.email, note: draft.note, at: now });
  save(db);
  audit(actor, "publish", slug, `Published v${draft.n}`, { version: draft.n });
  return { ok: true, version: draft };
}

/** Publish is blocked below the agent's pass rate — but only when the agent has test cases and the draft was tested. */
function publishGate(db: ConfigDb, agent: Agent, draft: AgentVersion): { ok: true } | { ok: false; error: string } {
  const cases = db.tests.filter((t) => t.agent === agent.slug);
  if (cases.length === 0 || agent.passThreshold <= 0) return { ok: true };
  const last = loadRuns().testRuns.filter((t) => t.agent === agent.slug && t.versionId === draft.id).sort((a, b) => b.at - a.at)[0];
  if (!last) return { ok: false, error: `Run the test suite on this draft first (publish needs a pass rate of at least ${agent.passThreshold}%).` };
  if (last.mode === "skipped" || last.total === 0) return { ok: false, error: "The last test run didn't run any test. Run it again." };
  const rate = Math.round((last.passed / last.total) * 100);
  if (rate < agent.passThreshold) return { ok: false, error: `The draft passed ${rate}% of its tests; publish needs at least ${agent.passThreshold}%.` };
  return { ok: true };
}

/** Roll back by publishing a NEW version that copies an older one (the history stays a straight line). */
export function rollbackTo(slug: string, n: number, actor: Actor): Result<{ version: AgentVersion }> {
  const db = load();
  const agent = db.agents.find((a) => a.slug === slug);
  const target = db.versions.find((v) => v.agent === slug && v.n === n);
  if (!agent || !target) return fail("That version doesn't exist.", 404);
  if (target.status === "live") return fail("That version is already live.");
  const mine = db.versions.filter((v) => v.agent === slug);
  const now = Date.now();
  for (const v of db.versions) if (v.agent === slug && (v.status === "live" || v.status === "draft")) v.status = "archived";
  const copy: AgentVersion = {
    ...target, id: newId("ver"), n: Math.max(...mine.map((v) => v.n)) + 1, role: { ...target.role }, params: { ...target.params }, pendingFiles: [], status: "live",
    // Rolling back to the untouched seed gives back the seed itself (the exact built-in prompt); the reviewer is in the review log.
    author: target.author === "seed" ? "seed" : actor.email, note: `Rolled back to v${target.n}`, createdAt: now, publishedAt: now,
  };
  db.versions.push(copy);
  agent.liveVersion = copy.n;
  agent.updatedAt = now;
  db.reviews.push({ id: newId("rev"), agent: slug, kind: "rollback", refId: copy.id, decision: `rolled back to v${target.n}`, reviewer: actor.email, note: "", at: now });
  save(db);
  audit(actor, "rollback", slug, `Rolled back to v${target.n} (now v${copy.n})`, { from: target.n, to: copy.n });
  return { ok: true, version: copy };
}

// ─── Files ────────────────────────────────────────────────────────────────────────────────────────────────────────

export const listFiles = (slug: string): AgentFile[] => load().files.filter((f) => f.agent === slug).sort((a, b) => a.kind.localeCompare(b.kind) || a.path.localeCompare(b.path));

/** Writes a validated file into `db` (new file, or a new revision of an existing one). The caller saves. */
function applyFile(db: ConfigDb, slug: string, kind: FileKind, path: string, content: string, authorEmail: string, now: number): { ok: true; file: AgentFile } | { ok: false; error: string } {
  const hash = contentHash(content);
  let f = db.files.find((x) => x.agent === slug && x.kind === kind && x.path === path);
  if (f) {
    if (f.hash !== hash) {
      // A daily memory file is an append-only log written on every run: it keeps no earlier versions (they would be up to 10 copies of a 48 KB day).
      f.history = kind === "memory_part" && isDailyPath(path) ? [] : [{ hash: f.hash, content: f.content, at: f.updatedAt, author: f.author }, ...f.history].slice(0, MAX_HISTORY);
      f.content = content;
      f.hash = hash;
      f.size = Buffer.byteLength(content, "utf8");
      f.updatedAt = now;
      f.author = authorEmail;
    }
  } else {
    if (db.files.filter((x) => x.agent === slug && !isDailyPath(x.path)).length >= MAX_FILES_PER_AGENT && !isDailyPath(path)) return { ok: false, error: `An agent can have at most ${MAX_FILES_PER_AGENT} files.` };
    f = { id: newId("fil"), agent: slug, kind, path, content, hash, size: Buffer.byteLength(content, "utf8"), updatedAt: now, author: authorEmail, history: [] };
    db.files.push(f);
  }
  return { ok: true, file: f };
}

/**
 * Writes one memory file for the agent's own use (its memory tools, the daily log). Validated like any file, keeps the earlier version in its history,
 * and is NOT written to the admin audit log (that would fill with one line per saved fact). `author` is shown as who changed it.
 */
export function writeMemoryFile(slug: string, path: string, content: string, author: string): Result<{ file: AgentFile }> {
  const v = validateAgentFile("memory_part", path, content);
  if (!v.ok) return fail(v.error);
  const db = load();
  if (!db.agents.some((a) => a.slug === slug)) return fail("That agent doesn't exist.", 404);
  const r = applyFile(db, slug, "memory_part", v.path, v.content, author, Date.now());
  if (!r.ok) return fail(r.error);
  save(db);
  return { ok: true, file: r.file };
}

/** Removes the agent's daily memory files older than its retention (and returns how many). Only daily files, never a profile or long-term file. */
export function pruneDailyFiles(slug: string, now = Date.now()): number {
  const keepFrom = dailyPath(now - getMemory(slug).retentionDays * 86_400_000);
  const db = load();
  const before = db.files.length;
  db.files = db.files.filter((f) => !(f.agent === slug && f.kind === "memory_part" && isDailyPath(f.path) && f.path < keepFrom));
  if (db.files.length !== before) save(db);
  return before - db.files.length;
}

export function upsertFile(slug: string, kind: unknown, path: unknown, content: unknown, actor: Actor): Result<{ file: AgentFile }> {
  const v = validateAgentFile(kind, path, content);
  if (!v.ok) return fail(v.error);
  const db = load();
  if (!db.agents.some((a) => a.slug === slug)) return fail("That agent doesn't exist.", 404);
  const r = applyFile(db, slug, kind as FileKind, v.path, v.content, actor.email, Date.now());
  if (!r.ok) return fail(r.error);
  save(db);
  audit(actor, "file-save", slug, `${r.file.kind}: ${r.file.path}`, { hash: r.file.hash });
  return { ok: true, file: r.file };
}

/** Attaches a file change to the agent's draft (creating the draft if needed); it goes live at Publish. */
export function stageFileChange(slug: string, kind: FileKind, path: string, content: string, actor: Actor): Result {
  const v = validateAgentFile(kind, path, content);
  if (!v.ok) return fail(v.error);
  const saved = saveDraft(slug, {}, actor);
  if (!saved.ok) return saved;
  const db = load();
  const draft = db.versions.find((x) => x.agent === slug && x.status === "draft");
  if (!draft) return fail("There is no draft.", 404);
  draft.pendingFiles = [...draft.pendingFiles.filter((p) => !(p.kind === kind && p.path === v.path)), { kind, path: v.path, content: v.content }].slice(0, 20);
  save(db);
  return { ok: true };
}

export function deleteFile(slug: string, id: string, actor: Actor): Result {
  const db = load();
  const f = db.files.find((x) => x.agent === slug && x.id === id);
  if (!f) return fail("That file doesn't exist.", 404);
  db.files = db.files.filter((x) => x !== f);
  save(db);
  audit(actor, "file-delete", slug, `${f.kind}: ${f.path}`);
  return { ok: true };
}

/** "Copy from agent": skills are per-agent copies, so reuse is a copy. Existing paths are kept. */
export function copyFiles(fromSlug: string, toSlug: string, kinds: FileKind[], actor: Actor): Result<{ copied: number }> {
  const db = load();
  if (!db.agents.some((a) => a.slug === fromSlug) || !db.agents.some((a) => a.slug === toSlug)) return fail("That agent doesn't exist.", 404);
  if (fromSlug === toSlug) return fail("Pick a different agent to copy from.");
  let copied = 0;
  const now = Date.now();
  for (const f of db.files.filter((x) => x.agent === fromSlug && kinds.includes(x.kind))) {
    if (db.files.some((x) => x.agent === toSlug && x.kind === f.kind && x.path === f.path)) continue;
    if (db.files.filter((x) => x.agent === toSlug).length >= MAX_FILES_PER_AGENT) break;
    db.files.push({ ...f, id: newId("fil"), agent: toSlug, history: [], updatedAt: now, author: actor.email });
    copied++;
  }
  save(db);
  audit(actor, "file-copy", toSlug, `Copied ${copied} file(s) from ${fromSlug}`, { from: fromSlug });
  return { ok: true, copied };
}

// ─── The rules of each agent (security, confidentiality, permissions, task integrity, communication, approvals) ───

/** This agent's rules: the ones the admin saved, else the default written from the agent's own role and actions. */
export function getPolicy(slug: string): AgentPolicy {
  const db = load();
  const saved = db.policies?.[slug];
  if (saved) return saved;
  const agent = db.agents.find((x) => x.slug === slug);
  return agent ? defaultPolicyFor({ name: agent.name, summary: agent.summary, cls: agent.cls, actions: agent.actions }) : defaultPolicy();
}

/** Save one agent's edited rules (admin only). Each save is a new version and is written to the audit log. */
export function setPolicy(slug: string, raw: unknown, actor: Actor, now = Date.now()): Result<{ policy: AgentPolicy }> {
  const db = load();
  if (!db.agents.some((x) => x.slug === slug)) return fail("That agent doesn't exist.", 404);
  const cur = getPolicy(slug);
  const next = sanitizePolicy(raw, cur);
  if (next.enabled && !next.sections.some((x) => x.rules.length)) return fail("Add at least one rule, or switch the rules off.");
  const policy = { ...next, version: cur.version + 1, updatedAt: now, updatedBy: actor.email };
  db.policies = { ...(db.policies ?? {}), [slug]: policy };
  save(db);
  audit(actor, "rules", slug, next.enabled ? `Updated the rules (version ${policy.version})` : "Switched off the rules", { version: policy.version, enabled: next.enabled });
  return { ok: true, policy };
}

/** Back to the default written from the agent's role and actions. */
export function resetPolicy(slug: string, actor: Actor, now = Date.now()): Result<{ policy: AgentPolicy }> {
  const db = load();
  const agent = db.agents.find((x) => x.slug === slug);
  if (!agent) return fail("That agent doesn't exist.", 404);
  const cur = getPolicy(slug);
  const policy = { ...defaultPolicyFor({ name: agent.name, summary: agent.summary, cls: agent.cls, actions: agent.actions }), version: cur.version + 1, updatedAt: now, updatedBy: actor.email };
  db.policies = { ...(db.policies ?? {}), [slug]: policy };
  save(db);
  audit(actor, "rules", slug, `Restored the default rules (version ${policy.version})`, { version: policy.version });
  return { ok: true, policy };
}

// ─── Global rules: the Company-wide rulebook for every agent ───

/** The Company-wide rules: the ones the admin saved, else the default. */
export const getGlobalPolicy = (): AgentPolicy => load().globalPolicy ?? defaultPolicy();

/** Save the Company-wide rules (admin only). Each save is a new version and is written to the audit log. */
export function setGlobalPolicy(raw: unknown, actor: Actor, now = Date.now()): Result<{ policy: AgentPolicy }> {
  const db = load();
  const cur = getGlobalPolicy();
  const next = sanitizePolicy(raw, cur);
  if (next.enabled && !next.sections.some((x) => x.rules.length)) return fail("Add at least one rule, or switch the global rules off.");
  const policy = { ...next, version: cur.version + 1, updatedAt: now, updatedBy: actor.email };
  db.globalPolicy = policy;
  save(db);
  audit(actor, "global-rules", "*", next.enabled ? `Updated the global rules (version ${policy.version})` : "Switched off the global rules", { version: policy.version, enabled: next.enabled });
  return { ok: true, policy };
}

/** Back to the default global rules. */
export function resetGlobalPolicy(actor: Actor, now = Date.now()): Result<{ policy: AgentPolicy }> {
  const db = load();
  const cur = getGlobalPolicy();
  const policy = { ...defaultPolicy(), version: cur.version + 1, updatedAt: now, updatedBy: actor.email };
  db.globalPolicy = policy;
  save(db);
  audit(actor, "global-rules", "*", `Restored the default global rules (version ${policy.version})`, { version: policy.version });
  return { ok: true, policy };
}

// ─── The responsibilities and SOPs of each agent ───

const dutyFacts = (a: Agent) => ({ name: a.name, summary: a.summary, actions: a.actions });

/** This agent's duties: the ones the admin saved, else the seed written for it. */
export function getDuties(slug: string): AgentDuties {
  const db = load();
  const saved = db.duties?.[slug];
  if (saved) return saved;
  const agent = db.agents.find((x) => x.slug === slug);
  return agent ? defaultDutiesFor(dutyFacts(agent), slug) : { ...defaultDutiesFor({ name: slug, summary: "", actions: [] }), enabled: false };
}

/** Save one agent's edited duties and SOPs (admin only). Each save is a new version and is audited. */
export function setDuties(slug: string, raw: unknown, actor: Actor, now = Date.now()): Result<{ duties: AgentDuties }> {
  const db = load();
  if (!db.agents.some((x) => x.slug === slug)) return fail("That agent doesn't exist.", 404);
  const cur = getDuties(slug);
  const next = sanitizeDuties(raw, cur);
  if (next.enabled && !next.responsibilities.length && !next.sops.length) return fail("Add at least one responsibility or SOP, or switch them off.");
  const duties = { ...next, version: cur.version + 1, updatedAt: now, updatedBy: actor.email };
  db.duties = { ...(db.duties ?? {}), [slug]: duties };
  save(db);
  audit(actor, "duties", slug, next.enabled ? `Updated responsibilities and SOPs (version ${duties.version})` : "Switched off responsibilities and SOPs", { version: duties.version, enabled: next.enabled });
  return { ok: true, duties };
}

/** Back to the seed written for this agent. */
export function resetDuties(slug: string, actor: Actor, now = Date.now()): Result<{ duties: AgentDuties }> {
  const db = load();
  const agent = db.agents.find((x) => x.slug === slug);
  if (!agent) return fail("That agent doesn't exist.", 404);
  const cur = getDuties(slug);
  const duties = { ...defaultDutiesFor(dutyFacts(agent), slug), version: cur.version + 1, updatedAt: now, updatedBy: actor.email };
  db.duties = { ...(db.duties ?? {}), [slug]: duties };
  save(db);
  audit(actor, "duties", slug, `Restored the default responsibilities and SOPs (version ${duties.version})`, { version: duties.version });
  return { ok: true, duties };
}

// ─── The Output option of each agent ───

/** This agent's Output option: what the admin saved, else the default (off). */
export function getOutputSpec(slug: string): AgentOutputSpec {
  return load().outputs?.[slug] ?? defaultOutputSpec(slug);
}

/** Save one agent's Output option (admin only). Audited. */
export function setOutputSpec(slug: string, raw: unknown, actor: Actor, now = Date.now()): Result<{ output: AgentOutputSpec }> {
  const db = load();
  if (!db.agents.some((x) => x.slug === slug)) return fail("That agent doesn't exist.", 404);
  const cur = getOutputSpec(slug);
  const next = sanitizeOutputSpec(raw, cur);
  const output = { ...next, version: cur.version + 1, updatedAt: now, updatedBy: actor.email };
  db.outputs = { ...(db.outputs ?? {}), [slug]: output };
  save(db);
  audit(actor, "output", slug, output.enabled ? `Output on: every run is saved as ${output.format} (version ${output.version})` : `Output off (version ${output.version})`, { version: output.version, enabled: output.enabled, format: output.format });
  return { ok: true, output };
}

// ─── Guardrails, tiers, connectors, memory ────────────────────────────────────────────────────────────────────────

export const getGuardrails = (slug: string): Guardrails => ({ ...EMPTY_GUARDRAILS, ...(load().guardrails[slug] ?? {}) });

export function setGuardrails(slug: string, g: Partial<Guardrails>, actor: Actor): Result {
  const db = load();
  if (!db.agents.some((a) => a.slug === slug)) return fail("That agent doesn't exist.", 404);
  const cur = { ...EMPTY_GUARDRAILS, ...(db.guardrails[slug] ?? {}) };
  db.guardrails[slug] = {
    brandVoice: g.brandVoice !== undefined ? clip(g.brandVoice, 4000) : cur.brandVoice,
    bannedTerms: g.bannedTerms !== undefined ? lines(g.bannedTerms, 100, 80) : cur.bannedTerms,
    neverDo: g.neverDo !== undefined ? lines(g.neverDo, 50, 300) : cur.neverDo,
    confirmBeforeDelete: g.confirmBeforeDelete !== undefined ? g.confirmBeforeDelete === true : cur.confirmBeforeDelete,
  };
  save(db);
  audit(actor, "guardrails", slug, "Updated guardrails and brand voice");
  return { ok: true };
}

export function getTiers(slug: string): TierMap {
  const db = load();
  const agent = db.agents.find((a) => a.slug === slug);
  const stored = db.tiers[slug] ?? {};
  // An action the admin never touched keeps its default; stored values win.
  return { ...tiersFor(agent?.actions ?? []), ...stored };
}

export function setTiers(slug: string, tiers: unknown, actor: Actor): Result {
  const db = load();
  const agent = db.agents.find((a) => a.slug === slug);
  if (!agent) return fail("That agent doesn't exist.", 404);
  if (!tiers || typeof tiers !== "object") return fail("Send the tier for each action.");
  const next: TierMap = { ...getTiers(slug) };
  for (const [key, v] of Object.entries(tiers as Record<string, unknown>)) {
    if (!agent.actions.some((a) => a.key === key)) continue;
    const t = (v && typeof v === "object" ? (v as { tier?: unknown; limit?: unknown }) : {}) as { tier?: unknown; limit?: unknown };
    if (!TIERS.includes(t.tier as Tier)) return fail(`"${key}" needs one of: automate, human approval, never autonomous.`);
    next[key] = { tier: t.tier as Tier, limit: clip(t.limit, 200) };
  }
  db.tiers[slug] = next;
  save(db);
  audit(actor, "tiers", slug, "Updated approval tiers", { tiers: Object.fromEntries(Object.entries(next).map(([k, v]) => [k, v.tier])) });
  return { ok: true };
}

export const listConnectors = (): Connector[] => load().connectors;

export function saveConnector(input: { id?: unknown; type: unknown; name: unknown; secretRef: unknown; notes?: unknown; baseUrl?: unknown; model?: unknown; videoModel?: unknown; target?: unknown; authHeader?: unknown; tools?: unknown; config?: unknown; keyEnc?: string; keyLast4?: string; clearKey?: boolean }, actor: Actor): Result<{ connector: Connector }> {
  const type = input.type as ConnectorType;
  if (!CONNECTOR_TYPES.includes(type)) return fail("Unknown connector type.");
  const name = clip(input.name, 80);
  const secretRef = clip(input.secretRef, 80);
  if (!name) return fail("Give the connector a name.");
  // A reference to a secret, never the secret itself: an environment-variable-style NAME.
  if (secretRef && !/^[A-Z][A-Z0-9_]{1,79}$/.test(secretRef)) {
    return fail(secretRef.length >= 16 || /[a-z-]/.test(secretRef)
      ? "That looks like an API key. Paste it in the API key box instead; the secret reference is only the NAME of an environment variable (like LMSTUDIO_API_KEY)."
      : "The secret reference is the NAME of an environment variable (like ANTHROPIC_API_KEY), in capitals with underscores.");
  }
  const baseUrl = clip(input.baseUrl, 200).replace(/\/+$/, "");
  if (baseUrl && !/^https?:\/\/[^\s/]+\S*$/i.test(baseUrl)) return fail("The server address must start with http:// or https://, for example http://localhost:1234/v1.");
  const db = load();
  let c = typeof input.id === "string" ? db.connectors.find((x) => x.id === input.id) : undefined;
  if (c) { c.type = type; c.name = name; c.secretRef = secretRef; c.notes = clip(input.notes, 300); }
  else {
    c = { id: newId("con"), type, name, secretRef, notes: clip(input.notes, 300), createdAt: Date.now() };
    db.connectors.push(c);
  }
  c.baseUrl = baseUrl || undefined;
  c.model = clip(input.model, 120) || undefined;
  const videoModel = clip(input.videoModel, 80);
  if (videoModel && !/^[a-z0-9][a-z0-9._\-/]{1,79}$/i.test(videoModel)) return fail("A Kie AI model name looks like flux-2/pro-text-to-image: letters, numbers, dots, dashes and slashes.");
  if (input.videoModel !== undefined) c.videoModel = videoModel || undefined;
  if (type === "kie" && c.model && !/^[a-z0-9][a-z0-9._\-/]{1,79}$/i.test(c.model)) return fail("A Kie AI model name looks like flux-2/pro-text-to-image: letters, numbers, dots, dashes and slashes.");
  if (input.target !== undefined) c.target = clip(input.target, 80) || undefined;
  if (input.authHeader !== undefined) {
    const h = clip(input.authHeader, 60);
    if (h && !/^[A-Za-z][A-Za-z0-9-]*$/.test(h)) return fail("The key header is a name like Authorization or X-Api-Key.");
    c.authHeader = h || undefined;
  }
  if (input.tools !== undefined) c.tools = sanitizeTools(input.tools);
  if (input.config !== undefined) c.config = sanitizeToolConfig(type, input.config);
  if (input.keyEnc) { c.enc = input.keyEnc; c.last4 = input.keyLast4 ?? ""; }
  else if (input.clearKey) { delete c.enc; delete c.last4; }
  save(db);
  audit(actor, "connector-save", "*", `${name} (${type})${input.keyEnc ? ", API key saved" : input.clearKey ? ", API key removed" : ""}`, { secretRef });
  return { ok: true, connector: c };
}

/** The functions of a tool, cleaned: a safe name, a short description, a small JSON schema. */
export function sanitizeTools(raw: unknown): ToolSpec[] {
  if (!Array.isArray(raw)) return [];
  const out: ToolSpec[] = [];
  for (const x of raw.slice(0, 60)) {
    const o = (x && typeof x === "object" ? x : {}) as { name?: unknown; description?: unknown; inputSchema?: unknown; readOnly?: unknown };
    const name = String(o.name ?? "").trim().replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 48);
    if (!name || out.some((t) => t.name === name)) continue;
    let schema: Record<string, unknown> = { type: "object", properties: {} };
    try {
      if (o.inputSchema && typeof o.inputSchema === "object" && !Array.isArray(o.inputSchema) && JSON.stringify(o.inputSchema).length <= 8000) schema = o.inputSchema as Record<string, unknown>;
    } catch { /* keep the empty schema */ }
    out.push({ name, description: clip(o.description, 500), inputSchema: schema, readOnly: o.readOnly === true });
  }
  return out;
}

export function setConnectorTools(id: string, tools: unknown, actor: Actor): Result<{ tools: ToolSpec[] }> {
  const db = load();
  const c = db.connectors.find((x) => x.id === id);
  if (!c) return fail("That connector doesn't exist.", 404);
  c.tools = sanitizeTools(tools);
  save(db);
  audit(actor, "connector-tools", "*", `${c.name}: ${c.tools.length} function(s) found`);
  return { ok: true, tools: c.tools };
}

export function deleteConnector(id: string, actor: Actor): Result {
  const db = load();
  const c = db.connectors.find((x) => x.id === id);
  if (!c) return fail("That connector doesn't exist.", 404);
  db.connectors = db.connectors.filter((x) => x !== c);
  for (const k of Object.keys(db.agentConnectors)) db.agentConnectors[k] = db.agentConnectors[k].filter((x) => x.connectorId !== id);
  save(db);
  audit(actor, "connector-delete", "*", c.name);
  return { ok: true };
}

export const getProvider = (slug: string): "claude" | "openai" | "lmstudio" | null => load().providers?.[slug] ?? null;

export function setProvider(slug: string, provider: "claude" | "openai" | "lmstudio", actor: Actor): Result {
  const db = load();
  if (!db.agents.some((a) => a.slug === slug)) return fail("That agent doesn't exist.", 404);
  db.providers = { ...(db.providers ?? {}), [slug]: provider };
  save(db);
  audit(actor, "provider-set", slug, `Model provider: ${provider === "lmstudio" ? "LM Studio" : provider === "openai" ? "OpenAI" : "Claude (Anthropic)"}`);
  return { ok: true };
}

export const getKeyRecord = (slug: string): { enc: string; last4: string; by: string; at: number } | null => load().apiKeys?.[slug] ?? null;

/** Stores an already-encrypted key for the agent. The plaintext never reaches this file or the audit log. */
export function setKeyRecord(slug: string, enc: string, last4: string, actor: Actor): Result {
  const db = load();
  if (!db.agents.some((a) => a.slug === slug)) return fail("That agent doesn't exist.", 404);
  db.apiKeys = { ...(db.apiKeys ?? {}), [slug]: { enc, last4, by: actor.email, at: Date.now() } };
  save(db);
  audit(actor, "api-key-set", slug, `API key saved (ends in ${last4})`);
  return { ok: true };
}

export function clearKeyRecord(slug: string, actor: Actor): Result {
  const db = load();
  if (!db.agents.some((a) => a.slug === slug)) return fail("That agent doesn't exist.", 404);
  if (!db.apiKeys?.[slug]) return { ok: true };
  const { [slug]: _gone, ...rest } = db.apiKeys;
  db.apiKeys = rest;
  save(db);
  audit(actor, "api-key-clear", slug, "API key removed");
  return { ok: true };
}

// ─── OmniRoute: the backup model route ───────────────────────────────────────────────────────────────────────────────

const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,119}$/;
/** A model id from OmniRoute's list, cleaned: an unusual id (spaces, markup, control characters, very long) is refused, never stored. */
export const cleanModelId = (v: unknown): string => (typeof v === "string" && MODEL_ID.test(v.trim()) ? v.trim() : "");
const cleanLabel = (v: unknown, fallback: string): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) : "") || fallback;
export const MAX_OMNI_MODELS = 500;

export const getOmniRoute = (): OmniRouteSettings => {
  const o = load().omniroute;
  return { ...DEFAULT_OMNIROUTE, ...(o ?? {}), models: (o?.models ?? []).map((m) => ({ ...m })), tierDefaults: { ...(o?.tierDefaults ?? {}) } };
};

const enabledIds = (o: Pick<OmniRouteSettings, "models">): Set<string> => new Set(o.models.filter((m) => m.enabled).map((m) => m.id));
/** True when `id` is a model an admin has ticked (so an agent may use it). */
export const isOmniModelAllowed = (id: string): boolean => !!id && enabledIds(getOmniRoute()).has(id);

/** After the list or the ticks change: a default or tier preset that is no longer ticked is cleared, so nothing points at a model that is gone. */
function dropUnticked(o: OmniRouteSettings): string[] {
  const ok = enabledIds(o);
  const dropped: string[] = [];
  if (o.defaultModel && !ok.has(o.defaultModel)) { dropped.push(`default ${o.defaultModel}`); o.defaultModel = ""; }
  for (const t of OMNI_TIERS) { const m = o.tierDefaults[t]; if (m && !ok.has(m)) { dropped.push(`${t} ${m}`); delete o.tierDefaults[t]; } }
  return dropped;
}

const omniOf = (db: ConfigDb): OmniRouteSettings => ({ ...DEFAULT_OMNIROUTE, ...(db.omniroute ?? {}), models: (db.omniroute?.models ?? []).map((m) => ({ ...m })), tierDefaults: { ...(db.omniroute?.tierDefaults ?? {}) } });

/** Master switch, default model, tier presets and the last test. A model must be one the admin has ticked. */
export function setOmniRoute(patch: { enabled?: unknown; defaultModel?: unknown; tierDefaults?: unknown; lastTest?: OmniRouteSettings["lastTest"] }, actor: Actor): Result<{ omniroute: OmniRouteSettings }> {
  const db = load();
  const o = omniOf(db);
  const ok = enabledIds(o);
  const notes: string[] = [];
  if (patch.enabled !== undefined) {
    if (typeof patch.enabled !== "boolean") return fail("The master switch is on or off.");
    o.enabled = patch.enabled;
    notes.push(`backup ${o.enabled ? "on" : "off"} for all agents`);
  }
  if (patch.defaultModel !== undefined) {
    const id = patch.defaultModel === "" ? "" : cleanModelId(patch.defaultModel);
    if (patch.defaultModel !== "" && (!id || !ok.has(id))) return fail("Choose one of the models ticked as available to agents.");
    o.defaultModel = id;
    notes.push(`default model ${id || "(none)"}`);
  }
  if (patch.tierDefaults !== undefined) {
    if (!patch.tierDefaults || typeof patch.tierDefaults !== "object" || Array.isArray(patch.tierDefaults)) return fail("Tier presets are a list of tier and model.");
    const next: Partial<Record<OmniTier, string>> = {};
    for (const t of OMNI_TIERS) {
      const raw = (patch.tierDefaults as Record<string, unknown>)[t];
      if (raw === undefined || raw === "") continue;
      const id = cleanModelId(raw);
      if (!id || !ok.has(id)) return fail(`Choose one of the ticked models for the ${t} preset.`);
      next[t] = id;
    }
    o.tierDefaults = next;
    notes.push("tier presets changed");
  }
  if (patch.lastTest) o.lastTest = patch.lastTest;
  db.omniroute = o;
  save(db);
  if (notes.length) audit(actor, "omniroute-set", "*", notes.join("; "));
  return { ok: true, omniroute: getOmniRoute() };
}

/** The list fetched from OmniRoute. New models start unticked; ones already ticked stay ticked; models that are gone are removed (and a default or preset that pointed at one is cleared). */
export function saveOmniModels(list: { id: unknown; label?: unknown }[], actor: Actor): Result<{ omniroute: OmniRouteSettings; dropped: string[] }> {
  const db = load();
  const o = omniOf(db);
  const before = new Map(o.models.map((m) => [m.id, m.enabled]));
  const seen = new Set<string>();
  const models: OmniRouteModel[] = [];
  for (const m of list.slice(0, MAX_OMNI_MODELS * 4)) {
    const id = cleanModelId(m?.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    models.push({ id, label: cleanLabel(m.label, id), enabled: before.get(id) === true });
    if (models.length >= MAX_OMNI_MODELS) break;
  }
  o.models = models.sort((a, b) => a.id.localeCompare(b.id));
  o.modelsAt = Date.now();
  const dropped = dropUnticked(o);
  db.omniroute = o;
  save(db);
  audit(actor, "omniroute-set", "*", `Model list refreshed: ${models.length} models${dropped.length ? `; cleared ${dropped.join(", ")}` : ""}`);
  return { ok: true, omniroute: getOmniRoute(), dropped };
}

/** Which models are available to agents: exactly the ids given (that exist in the fetched list) are ticked. */
export function setOmniEnabledModels(ids: unknown, actor: Actor): Result<{ omniroute: OmniRouteSettings; dropped: string[] }> {
  if (!Array.isArray(ids)) return fail("Send the list of ticked models.");
  const db = load();
  const o = omniOf(db);
  const known = new Set(o.models.map((m) => m.id));
  const want = new Set<string>();
  for (const raw of ids) {
    const id = cleanModelId(raw);
    if (!id || !known.has(id)) return fail("One of those models is not in OmniRoute's list. Refresh the list first.");
    want.add(id);
  }
  for (const m of o.models) m.enabled = want.has(m.id);
  const dropped = dropUnticked(o);
  db.omniroute = o;
  save(db);
  audit(actor, "omniroute-set", "*", `${want.size} models available to agents${dropped.length ? `; cleared ${dropped.join(", ")}` : ""}`);
  return { ok: true, omniroute: getOmniRoute(), dropped };
}

// ─── The Decision model ─────────────────────────────────────────────────────────────────────────────

export const getDecision = (slug: string): AgentDecision => ({ ...DEFAULT_DECISION, ...(load().decisions?.[slug] ?? {}) });
export const listDecisions = (): Record<string, AgentDecision> => {
  const db = load();
  return Object.fromEntries(db.agents.map((a) => [a.slug, { ...DEFAULT_DECISION, ...(db.decisions?.[a.slug] ?? {}) }]));
};

type DecisionPatch = { enabled?: unknown; mode?: unknown; steps?: unknown; cooldownMin?: unknown };
const DECISION_PROVIDERS = ["claude", "openai", "lmstudio"] as const;

/** Validates what an admin sent; returns the new setting or the reason it was refused. A model name is a short id, never a URL or free text. */
function applyDecisionPatch(cur: AgentDecision, patch: DecisionPatch, actor: Actor): AgentDecision | string {
  const next: AgentDecision = { ...cur, by: actor.email, at: Date.now() };
  if (patch.enabled !== undefined) { if (typeof patch.enabled !== "boolean") return "The Decision model is on or off."; next.enabled = patch.enabled; }
  if (patch.mode !== undefined) { if (patch.mode !== "auto" && patch.mode !== "custom") return "Choose automatic or custom."; next.mode = patch.mode; }
  if (patch.cooldownMin !== undefined) {
    const n = Number(patch.cooldownMin);
    if (!Number.isFinite(n) || n < 1 || n > 240) return "Rest time must be between 1 and 240 minutes.";
    next.cooldownMin = Math.round(n);
  }
  if (patch.steps !== undefined) {
    if (!Array.isArray(patch.steps)) return "Steps must be a list.";
    if (patch.steps.length > MAX_DECISION_STEPS) return `Use at most ${MAX_DECISION_STEPS} steps.`;
    const steps: DecisionStep[] = [];
    for (const raw of patch.steps as { provider?: unknown; model?: unknown }[]) {
      const provider = String(raw?.provider ?? "");
      if (!(DECISION_PROVIDERS as readonly string[]).includes(provider)) return "Each step needs a provider: Claude, OpenAI or LM Studio.";
      const model = String(raw?.model ?? "").trim().slice(0, 80);
      if (model && !/^[\w.:\-/]+$/.test(model)) return "That model name isn't valid.";
      steps.push({ provider: provider as DecisionStep["provider"], model });
    }
    next.steps = steps;
  }
  if (next.mode === "custom" && next.steps.length === 0) return "Add at least one step, or choose automatic.";
  return next;
}

export function setDecision(slug: string, patch: DecisionPatch, actor: Actor): Result<{ decision: AgentDecision }> {
  const db = load();
  if (!db.agents.some((a) => a.slug === slug)) return fail("That agent doesn't exist.", 404);
  const next = applyDecisionPatch({ ...DEFAULT_DECISION, ...(db.decisions?.[slug] ?? {}) }, patch, actor);
  if (typeof next === "string") return fail(next);
  db.decisions = { ...(db.decisions ?? {}), [slug]: next };
  save(db);
  audit(actor, "decision-set", slug, `Decision model ${next.enabled ? "on" : "off"}, ${next.mode}${next.mode === "custom" ? `: ${next.steps.map((s) => `${s.provider}${s.model ? ` ${s.model}` : ""}`).join(" > ")}` : ""}, rests ${next.cooldownMin} min`);
  return { ok: true, decision: next };
}

export const getBackup = (slug: string): AgentBackup => ({ ...DEFAULT_BACKUP, ...(load().backups?.[slug] ?? {}) });
export const listBackups = (): Record<string, AgentBackup> => {
  const db = load();
  return Object.fromEntries(db.agents.map((a) => [a.slug, { ...DEFAULT_BACKUP, ...(db.backups?.[a.slug] ?? {}) }]));
};

type BackupPatch = { enabled?: unknown; model?: unknown; onMissingKey?: unknown };
function applyBackupPatch(cur: AgentBackup, patch: BackupPatch, allowed: Set<string>, actor: Actor): AgentBackup | string {
  const next: AgentBackup = { ...cur, by: actor.email, at: Date.now() };
  if (patch.enabled !== undefined) { if (typeof patch.enabled !== "boolean") return "Backup is on or off."; next.enabled = patch.enabled; }
  if (patch.onMissingKey !== undefined) { if (typeof patch.onMissingKey !== "boolean") return "Use when no key is on or off."; next.onMissingKey = patch.onMissingKey; }
  if (patch.model !== undefined) {
    const id = patch.model === "" ? "" : cleanModelId(patch.model);
    if (patch.model !== "" && (!id || !allowed.has(id))) return "Choose one of the models ticked as available to agents.";
    next.model = id;
  }
  return next;
}

export function setBackup(slug: string, patch: BackupPatch, actor: Actor): Result<{ backup: AgentBackup }> {
  const db = load();
  if (!db.agents.some((a) => a.slug === slug)) return fail("That agent doesn't exist.", 404);
  const next = applyBackupPatch({ ...DEFAULT_BACKUP, ...(db.backups?.[slug] ?? {}) }, patch, enabledIds(omniOf(db)), actor);
  if (typeof next === "string") return fail(next);
  db.backups = { ...(db.backups ?? {}), [slug]: next };
  save(db);
  audit(actor, "backup-set", slug, `Backup ${next.enabled ? "on" : "off"}, model ${next.model || "default"}, ${next.onMissingKey ? "works alone without a key" : "needs the agent's own key"}`);
  return { ok: true, backup: next };
}

/** The same change for every agent at once ("turn backup on for every agent", "reset all to the default model"). */
export function setBackupAll(patch: BackupPatch, actor: Actor): Result<{ changed: number }> {
  const db = load();
  const allowed = enabledIds(omniOf(db));
  const out: Record<string, AgentBackup> = { ...(db.backups ?? {}) };
  for (const a of db.agents) {
    const next = applyBackupPatch({ ...DEFAULT_BACKUP, ...(out[a.slug] ?? {}) }, patch, allowed, actor);
    if (typeof next === "string") return fail(next);
    out[a.slug] = next;
  }
  db.backups = out;
  save(db);
  audit(actor, "backup-set-all", "*", `All ${db.agents.length} agents: ${Object.entries(patch).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${v === "" ? "default" : String(v)}`).join(", ")}`);
  return { ok: true, changed: db.agents.length };
}

export const getAgentConnectors = (slug: string): AgentConnector[] => load().agentConnectors[slug] ?? [];

export function setAgentConnectors(slug: string, list: unknown, actor: Actor): Result {
  const db = load();
  if (!db.agents.some((a) => a.slug === slug)) return fail("That agent doesn't exist.", 404);
  if (!Array.isArray(list)) return fail("Send the connector list.");
  const next: AgentConnector[] = [];
  for (const x of list.slice(0, 30)) {
    const o = (x && typeof x === "object" ? x : {}) as { connectorId?: unknown; access?: unknown; scope?: unknown };
    const conn = db.connectors.find((c) => c.id === o.connectorId);
    // Tools are managed on their own (setAgentTools); saving the other connectors never touches them.
    if (typeof o.connectorId !== "string" || !conn || (TOOL_TYPES as readonly string[]).includes(conn.type) || next.some((n) => n.connectorId === o.connectorId)) continue;
    next.push({ connectorId: o.connectorId, access: o.access === "write" ? "write" : "read", scope: clip(o.scope, 200) });
  }
  const keptTools = (db.agentConnectors[slug] ?? []).filter((g) => (TOOL_TYPES as readonly string[]).includes(db.connectors.find((c) => c.id === g.connectorId)?.type ?? ""));
  db.agentConnectors[slug] = [...next, ...keptTools];
  save(db);
  audit(actor, "connectors", slug, `Connectors: ${next.length}`, { connectors: next.map((n) => `${n.connectorId}:${n.access}`) });
  return { ok: true };
}

/** Replaces this agent's TOOL grants (internal agents, MCP servers, external apps, plugins). Its other connectors are left alone. */
export function setAgentTools(slug: string, list: unknown, actor: Actor): Result {
  const db = load();
  if (!db.agents.some((a) => a.slug === slug)) return fail("That agent doesn't exist.", 404);
  if (!Array.isArray(list)) return fail("Send the tool list.");
  const isTool = (id: string) => (TOOL_TYPES as readonly string[]).includes(db.connectors.find((c) => c.id === id)?.type ?? "");
  const next: AgentConnector[] = [];
  for (const x of list.slice(0, 30)) {
    const o = (x && typeof x === "object" ? x : {}) as { connectorId?: unknown; access?: unknown; scope?: unknown; approval?: unknown; functions?: unknown };
    if (typeof o.connectorId !== "string" || !isTool(o.connectorId) || next.some((n) => n.connectorId === o.connectorId)) continue;
    const access = o.access === "write" ? "write" : "read";
    const fns = Array.isArray(o.functions) ? o.functions.map((f) => String(f).slice(0, 64)).filter(Boolean).slice(0, 60) : [];
    next.push({ connectorId: o.connectorId, access, scope: clip(o.scope, 200), approval: o.approval === "auto" || o.approval === "human" ? o.approval : access === "write" ? "human" : "auto", ...(fns.length ? { functions: fns } : {}) });
  }
  const others = (db.agentConnectors[slug] ?? []).filter((g) => !isTool(g.connectorId));
  db.agentConnectors[slug] = [...others, ...next];
  save(db);
  audit(actor, "tools", slug, `Tools: ${next.length}`, { tools: next.map((n) => `${n.connectorId}:${n.access}:${n.approval}`) });
  return { ok: true };
}

export const getMemory = (slug: string): MemorySettings => ({ ...DEFAULT_MEMORY, ...(load().memory[slug] ?? {}) });

export function setMemory(slug: string, m: Partial<MemorySettings>, actor: Actor): Result {
  const db = load();
  if (!db.agents.some((a) => a.slug === slug)) return fail("That agent doesn't exist.", 404);
  const cur = { ...DEFAULT_MEMORY, ...(db.memory[slug] ?? {}) };
  const maxKb = m.maxKb !== undefined ? Number(m.maxKb) : cur.maxKb;
  const retentionDays = m.retentionDays !== undefined ? Number(m.retentionDays) : cur.retentionDays;
  if (!Number.isFinite(maxKb) || maxKb < 1 || maxKb > 512) return fail("The memory size cap must be between 1 and 512 KB.");
  if (!Number.isFinite(retentionDays) || retentionDays < 1 || retentionDays > 3650) return fail("Retention must be between 1 and 3650 days.");
  db.memory[slug] = {
    pastChatSearch: m.pastChatSearch !== undefined ? m.pastChatSearch === true : cur.pastChatSearch,
    memoryGeneration: m.memoryGeneration !== undefined ? m.memoryGeneration === true : cur.memoryGeneration,
    maxKb: Math.round(maxKb), retentionDays: Math.round(retentionDays),
    agentWrites: m.agentWrites !== undefined ? m.agentWrites === true : cur.agentWrites,
    dailyLog: m.dailyLog !== undefined ? m.dailyLog === true : cur.dailyLog,
    semanticSearch: m.semanticSearch !== undefined ? m.semanticSearch === true : cur.semanticSearch,
    ...(cur.review ? { review: cur.review } : {}), // the platform's own record: the settings form cannot change it
  };
  save(db);
  audit(actor, "memory", slug, "Updated memory settings");
  return { ok: true };
}

// ─── The shared skill library ─────────────────────────────────────────────────────────────────

export const listSkills = (): Skill[] => [...(load().skills ?? [])].sort((a, b) => a.name.localeCompare(b.name));
export const getSkill = (name: string): Skill | undefined => (load().skills ?? []).find((s) => s.name === name);

/** Adds a skill to the library, or replaces the one with the same name. */
export function saveSkill(input: unknown, actor: Actor): Result<{ skill: Skill }> {
  const v = validateSkill(input);
  if (!v.ok) return fail(v.error);
  const db = load();
  db.skills = db.skills ?? [];
  const at = db.skills.findIndex((s) => s.name === v.skill.name);
  if (at < 0 && db.skills.length >= MAX_SKILLS) return fail(`The library can hold at most ${MAX_SKILLS} skills.`);
  const skill: Skill = { ...v.skill, updatedAt: Date.now(), author: actor.email };
  if (at < 0) db.skills.push(skill); else db.skills[at] = skill;
  save(db);
  audit(actor, "skill-save", "", `${skill.name}: ${at < 0 ? "added to" : "changed in"} the skill library`);
  return { ok: true, skill };
}

/** Removes a skill from the library and from every agent it was enabled for. */
export function deleteSkill(name: string, actor: Actor): Result {
  const db = load();
  if (!(db.skills ?? []).some((s) => s.name === name)) return fail("That skill doesn't exist.", 404);
  db.skills = (db.skills ?? []).filter((s) => s.name !== name);
  for (const k of Object.keys(db.agentSkills ?? {})) db.agentSkills![k] = db.agentSkills![k].filter((n) => n !== name);
  save(db);
  audit(actor, "skill-delete", "", `${name}: removed from the skill library`);
  return { ok: true };
}

/** The skills enabled for this agent that are still in the library. */
export const getAgentSkills = (slug: string): Skill[] => {
  const db = load();
  const names = new Set(db.agentSkills?.[slug] ?? []);
  return (db.skills ?? []).filter((s) => names.has(s.name)).sort((a, b) => a.name.localeCompare(b.name));
};

export function setAgentSkills(slug: string, names: unknown, actor: Actor): Result {
  const db = load();
  if (!db.agents.some((a) => a.slug === slug)) return fail("That agent doesn't exist.", 404);
  const have = new Set((db.skills ?? []).map((s) => s.name));
  const list = [...new Set((Array.isArray(names) ? names : []).map((n) => String(n)).filter((n) => have.has(n)))];
  db.agentSkills = { ...(db.agentSkills ?? {}), [slug]: list };
  save(db);
  audit(actor, "skills", slug, `Skills enabled: ${list.join(", ") || "none"}`);
  return { ok: true };
}

export const getTaskAccess = (slug: string): boolean => !!load().taskAccess?.[slug];

export function setTaskAccess(slug: string, on: boolean, actor: Actor): Result {
  const db = load();
  const a = db.agents.find((x) => x.slug === slug);
  if (!a) return fail("That agent doesn't exist.", 404);
  if (a.cls === "C" && on) return fail("This agent runs on rules and has no model, so it cannot use the task queue.", 400);
  db.taskAccess = { ...(db.taskAccess ?? {}), [slug]: on };
  save(db);
  audit(actor, "task-access", slug, on ? "The agent may put long tasks in the queue itself" : "The agent may no longer put long tasks in the queue");
  return { ok: true };
}

/** The platform's record of its background review of the daily files (not an admin change, so it is not an audit line). */
export function setMemoryReview(slug: string, review: MemoryReviewState): void {
  const db = load();
  if (!db.agents.some((a) => a.slug === slug)) return;
  db.memory[slug] = { ...DEFAULT_MEMORY, ...(db.memory[slug] ?? {}), review };
  save(db);
}

// ─── Schedules ────────────────────────────────────────────────────────────────────────────────────────────────────

export const listSchedules = (slug?: string): AgentSchedule[] => load().schedules.filter((s) => !slug || s.agent === slug);

export function saveSchedule(slug: string, input: { id?: unknown; cron: unknown; task: unknown; label?: unknown; enabled?: unknown; goal?: unknown }, actor: Actor, validCron: (c: string) => boolean): Result<{ schedule: AgentSchedule }> {
  const db = load();
  if (!db.agents.some((a) => a.slug === slug)) return fail("That agent doesn't exist.", 404);
  const cron = clip(input.cron, 60);
  if (!validCron(cron)) return fail("Use a 5-field schedule like 0 9 * * 1 (minute hour day month weekday).");
  if (!SCHEDULE_TASKS.includes(input.task as ScheduleTask)) return fail("Choose what the schedule should do.");
  // "Do a task" needs the task to do, and an agent with a model to do it.
  const goal = typeof input.goal === "string" ? input.goal.replace(/\r\n/g, "\n").trim().slice(0, 4000) : "";
  if (input.task === "run_job") {
    if (db.agents.find((a) => a.slug === slug)?.cls === "C") return fail("This agent runs on rules and has no model, so it cannot be given a task to do.");
    if (!goal) return fail("Write what the agent should do each time.");
  }
  let s = typeof input.id === "string" ? db.schedules.find((x) => x.id === input.id && x.agent === slug) : undefined;
  if (s) { s.cron = cron; s.task = input.task as ScheduleTask; if (input.task === "run_job") s.goal = goal; else delete s.goal; s.label = clip(input.label, 120) || s.label; if (input.enabled !== undefined) { s.enabled = input.enabled === true; if (s.enabled) { s.failures = 0; s.status = "idle"; s.lockUntil = null; } } }
  else {
    if (db.schedules.filter((x) => x.agent === slug).length >= 20) return fail("An agent can have at most 20 schedules.");
    s = { id: newId("sch"), agent: slug, cron, task: input.task as ScheduleTask, label: clip(input.label, 120), enabled: input.enabled !== false, lastRunAt: null, lastResult: "", createdAt: Date.now(), lockUntil: null, failures: 0, status: "idle", nextRunAt: null, ...(input.task === "run_job" ? { goal } : {}) };
    db.schedules.push(s);
  }
  save(db);
  audit(actor, "schedule-save", slug, `${s.task} @ ${s.cron}`);
  return { ok: true, schedule: s };
}

export function deleteSchedule(slug: string, id: string, actor: Actor): Result {
  const db = load();
  const s = db.schedules.find((x) => x.id === id && x.agent === slug);
  if (!s) return fail("That schedule doesn't exist.", 404);
  db.schedules = db.schedules.filter((x) => x !== s);
  save(db);
  audit(actor, "schedule-delete", slug, s.label || s.task);
  return { ok: true };
}

export function markScheduleRan(id: string, at: number, result: string): void {
  const db = load();
  const s = db.schedules.find((x) => x.id === id);
  if (!s) return;
  s.lastRunAt = at;
  s.lastResult = result.slice(0, 300);
  save(db);
}

export const getSchedule = (id: string): AgentSchedule | null => load().schedules.find((x) => x.id === id) ?? null;
export const allSchedules = (): AgentSchedule[] => load().schedules;

/**
 * Takes the schedule's lock for `ttlMs`. Returns false when another tick already holds it, so two overlapping ticks run a schedule once.
 * (The read and the write happen in one synchronous step, so two ticks in one server cannot both win.)
 */
export function claimSchedule(id: string, now: number, ttlMs: number): boolean {
  const db = load();
  const s = db.schedules.find((x) => x.id === id);
  if (!s || !s.enabled) return false;
  if (s.lockUntil != null && s.lockUntil > now) return false;
  s.lockUntil = now + ttlMs;
  s.status = "running";
  save(db);
  return true;
}

/** Releases the lock and records the outcome. After the failure limit in a row the schedule is switched off and flagged. */
export function finishSchedule(id: string, at: number, ok: boolean, result: string, nextRunAt: number | null): AgentSchedule | null {
  const db = load();
  const s = db.schedules.find((x) => x.id === id);
  if (!s) return null;
  s.lastRunAt = at;
  s.lastResult = result.slice(0, 300);
  s.lockUntil = null;
  s.nextRunAt = nextRunAt;
  s.failures = ok ? 0 : (s.failures ?? 0) + 1;
  s.status = ok ? "ok" : "failed";
  if (!ok && s.failures >= db.settings.maxScheduleFailures) {
    s.enabled = false;
    s.status = "disabled";
    s.lastResult = `Switched off after ${s.failures} failures in a row. Last error: ${result}`.slice(0, 300);
    audit(SYSTEM_ACTOR, "schedule-disabled", s.agent, `${s.task} @ ${s.cron} switched off after ${s.failures} failures`);
  }
  save(db);
  return s;
}

// ─── Tests ────────────────────────────────────────────────────────────────────────────────────────────────────────

export const listTests = (slug: string): TestCase[] => load().tests.filter((t) => t.agent === slug);

export function saveTest(slug: string, input: { id?: unknown; type: unknown; name: unknown; input: unknown; expectContains?: unknown; expectNotContains?: unknown; expectDecline?: unknown }, actor: Actor): Result<{ test: TestCase }> {
  const db = load();
  if (!db.agents.some((a) => a.slug === slug)) return fail("That agent doesn't exist.", 404);
  if (!TEST_TYPES.includes(input.type as TestType)) return fail("Choose a test type.");
  const name = clip(input.name, 120);
  const text = clip(input.input, 4000);
  if (!name || !text) return fail("A test needs a name and an input.");
  const fields = {
    type: input.type as TestType, name, input: text, expectContains: lines(input.expectContains, 20, 200), expectNotContains: lines(input.expectNotContains, 20, 200),
    expectDecline: input.expectDecline === true || input.type === "refusal" || input.type === "out_of_scope",
  };
  let t = typeof input.id === "string" ? db.tests.find((x) => x.id === input.id && x.agent === slug) : undefined;
  if (t) Object.assign(t, fields);
  else {
    if (db.tests.filter((x) => x.agent === slug).length >= 100) return fail("An agent can have at most 100 test cases.");
    t = { id: newId("tst"), agent: slug, ...fields };
    db.tests.push(t);
  }
  save(db);
  audit(actor, "test-save", slug, name);
  return { ok: true, test: t };
}

export function deleteTest(slug: string, id: string, actor: Actor): Result {
  const db = load();
  const t = db.tests.find((x) => x.id === id && x.agent === slug);
  if (!t) return fail("That test doesn't exist.", 404);
  db.tests = db.tests.filter((x) => x !== t);
  save(db);
  audit(actor, "test-delete", slug, t.name);
  return { ok: true };
}

export function recordTestRun(run: Omit<TestRun, "id">): TestRun {
  const db = loadRuns();
  const r: TestRun = { ...run, id: newId("trn") };
  db.testRuns.push(r);
  if (db.testRuns.length > MAX_TEST_RUNS) db.testRuns = db.testRuns.slice(-MAX_TEST_RUNS);
  saveRuns(db);
  return r;
}

export const listTestRuns = (slug: string, limit = 20): TestRun[] => loadRuns().testRuns.filter((t) => t.agent === slug).sort((a, b) => b.at - a.at).slice(0, limit);

// ─── Runs ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export function recordRun(run: Omit<AgentRun, "id" | "rating" | "edited" | "outcome"> & Partial<Pick<AgentRun, "rating" | "edited" | "outcome">>): AgentRun {
  const db = loadRuns();
  const r: AgentRun = { rating: null, edited: false, outcome: "", ...run, id: newId("run"), input: run.input.slice(0, 2000), output: run.output.slice(0, 2000) };
  db.runs.push(r);
  if (db.runs.length > MAX_RUNS) db.runs = db.runs.slice(-MAX_RUNS);
  saveRuns(db);
  return r;
}

export const listRuns = (slug: string, limit = 50): AgentRun[] => loadRuns().runs.filter((r) => r.agent === slug).sort((a, b) => b.at - a.at).slice(0, limit);
export const allRuns = (): AgentRun[] => loadRuns().runs;

export function annotateRun(id: string, patch: { rating?: unknown; edited?: unknown; outcome?: unknown }): Result {
  const db = loadRuns();
  const r = db.runs.find((x) => x.id === id);
  if (!r) return fail("That run doesn't exist.", 404);
  if (patch.rating === "up" || patch.rating === "down" || patch.rating === null) r.rating = patch.rating;
  if (patch.edited !== undefined) r.edited = patch.edited === true;
  if (patch.outcome !== undefined) r.outcome = clip(patch.outcome, 120);
  saveRuns(db);
  return { ok: true };
}

/** Model spend this calendar month (runs, tests and improvement jobs). */
export function spendThisMonth(slug: string, now = Date.now()): number {
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const db = loadRuns();
  const runs = db.runs.filter((r) => r.agent === slug && r.at >= start).reduce((n, r) => n + r.costUsd, 0);
  const tests = db.testRuns.filter((t) => t.agent === slug && t.at >= start).reduce((n, t) => n + t.costUsd, 0);
  return Math.round((runs + tests) * 10_000) / 10_000;
}

/** Spend across every agent this month (runs, tests and improvement jobs). */
export function spendThisMonthAll(now = Date.now()): number {
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const db = loadRuns();
  const runs = db.runs.filter((r) => r.at >= start).reduce((n, r) => n + r.costUsd, 0);
  const tests = db.testRuns.filter((t) => t.at >= start).reduce((n, t) => n + t.costUsd, 0);
  return Math.round((runs + tests) * 10_000) / 10_000;
}

export interface CapStatus {
  /** The agent's own cap, or the default cap when it has none; null = unlimited. */
  capUsd: number | null;
  spendUsd: number;
  globalCapUsd: number | null;
  globalSpendUsd: number;
  /** Which limit stops the agent: its own cap, the global ceiling, or neither. */
  stoppedBy: "agent" | "global" | null;
  /** At or above 80 percent of the agent's cap. */
  warn: boolean;
}

/** Checked before every model call (runs, test runs, improvement jobs). `extraUsd` is spend not yet recorded (a test run in progress). */
export function capStatus(slug: string, now = Date.now(), extraUsd = 0): CapStatus {
  const db = load();
  const agent = db.agents.find((a) => a.slug === slug);
  const capUsd = agent?.monthlyCapUsd ?? db.settings.defaultAgentCapUsd;
  const spendUsd = spendThisMonth(slug, now) + extraUsd;
  const globalSpendUsd = spendThisMonthAll(now) + extraUsd;
  const stoppedBy = capUsd != null && spendUsd >= capUsd ? "agent" : db.settings.globalCapUsd != null && globalSpendUsd >= db.settings.globalCapUsd ? "global" : null;
  return { capUsd, spendUsd, globalCapUsd: db.settings.globalCapUsd, globalSpendUsd, stoppedBy, warn: capUsd != null && capUsd > 0 && spendUsd >= capUsd * 0.8 };
}

// ─── Approval queue, suggestions, reviews ─────────────────────────────────────────────────────────────────────────

export const listApprovals = (slug?: string, status?: ApprovalItem["status"]): ApprovalItem[] => load().approvals.filter((a) => (!slug || a.agent === slug) && (!status || a.status === status)).sort((a, b) => b.at - a.at);

export function queueApproval(agent: string, action: string, detail: string, now = Date.now(), run?: ApprovalItem["run"]): ApprovalItem {
  const db = load();
  const item: ApprovalItem = { id: newId("apr"), agent, action, detail: detail.slice(0, 500), status: "pending", at: now, decidedBy: "", decidedAt: null, ...(run ? { run } : {}) };
  db.approvals.push(item);
  notifyAdmins(agent, "approval.needed", action, detail, "", undefined, now);
  if (db.approvals.length > 2000) db.approvals = db.approvals.slice(-2000);
  save(db);
  return item;
}

/** Records that an approved tool call was made, and what came of it (added to the line the approver reads). */
export function setApprovalResult(id: string, result: string, now = Date.now()): ApprovalItem | null {
  const db = load();
  const item = db.approvals.find((x) => x.id === id);
  if (!item) return null;
  if (item.run) item.run = { ...item.run, ranAt: now };
  item.detail = `${item.detail.slice(0, 320)} → ${result}`.slice(0, 500);
  save(db);
  return item;
}

export function decideApproval(id: string, decision: "approved" | "rejected", actor: Actor, note = ""): Result<{ item: ApprovalItem }> {
  const db = load();
  const item = db.approvals.find((x) => x.id === id);
  if (!item) return fail("That approval doesn't exist.", 404);
  if (item.status !== "pending") return fail("That approval was already decided.", 409);
  item.status = decision;
  item.decidedBy = actor.email;
  item.decidedAt = Date.now();
  db.reviews.push({ id: newId("rev"), agent: item.agent, kind: "approval", refId: item.id, decision, reviewer: actor.email, note: clip(note, 300), at: item.decidedAt });
  save(db);
  audit(actor, `approval-${decision}`, item.agent, `${item.action}: ${decision}`, { approval: id });
  return { ok: true, item };
}

export const listSuggestions = (slug?: string, status?: Suggestion["status"]): Suggestion[] => load().suggestions.filter((s) => (!slug || s.agent === slug) && (!status || s.status === status)).sort((a, b) => b.createdAt - a.createdAt);

export function addSuggestion(s: Omit<Suggestion, "id" | "status" | "createdAt" | "decidedAt" | "reviewer" | "decisionNote" | "resultingVersionN">): Suggestion {
  const db = load();
  const sug: Suggestion = { ...s, id: newId("sug"), status: "pending", createdAt: Date.now(), decidedAt: null, reviewer: "", decisionNote: "", resultingVersionN: null };
  db.suggestions.push(sug);
  if (db.suggestions.length > 1000) db.suggestions = db.suggestions.slice(-1000);
  save(db);
  return sug;
}

export function setSuggestionDecision(id: string, status: "approved" | "rejected", actor: Actor, note: string, resultingVersionN: number | null): Result<{ suggestion: Suggestion }> {
  const db = load();
  const s = db.suggestions.find((x) => x.id === id);
  if (!s) return fail("That suggestion doesn't exist.", 404);
  if (s.status !== "pending") return fail("That suggestion was already decided.", 409);
  s.status = status;
  s.decidedAt = Date.now();
  s.reviewer = actor.email;
  s.decisionNote = clip(note, 300);
  s.resultingVersionN = resultingVersionN;
  db.reviews.push({ id: newId("rev"), agent: s.agent, kind: "suggestion", refId: s.id, decision: status, reviewer: actor.email, note: s.decisionNote, at: s.decidedAt });
  save(db);
  audit(actor, `suggestion-${status}`, s.agent, s.rationale.slice(0, 120), { suggestion: id, target: s.target, filePath: s.filePath });
  return { ok: true, suggestion: s };
}

export const listReviews = (slug: string, limit = 50): ReviewEntry[] => load().reviews.filter((r) => r.agent === slug).sort((a, b) => b.at - a.at).slice(0, limit);

export { SYSTEM_ACTOR };
export const knownSlugs = (): string[] => load().agents.map((a) => a.slug);
export const getFile = (slug: string, kind: FileKind, path: string): AgentFile | null => load().files.find((f) => f.agent === slug && f.kind === kind && f.path === path) ?? null;
export const configSnapshot = () => {
  const db = load();
  return { guardrails: db.guardrails, tiers: db.tiers, connectors: db.connectors, agentConnectors: db.agentConnectors, memory: db.memory };
};
