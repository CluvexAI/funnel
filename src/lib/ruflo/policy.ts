// Coding Agent policy, set by the admin and applied to every run: a kill switch, the models and limits resellers get.
// One document for the whole platform. The price of a run stays in Control → Credits.

import { docIO } from "@/lib/insforge/doc-store";

export const ALL_MODELS = ["claude-sonnet-5-6", "claude-haiku-5-5", "claude-opus-5-6"] as const;

export interface CodingPolicy {
  /** Off = no reseller (and no admin) can start a run. Reading projects still works. */
  enabled: boolean;
  /** Models a run may use; the first is the default. */
  models: string[];
  maxTurns: number;
  runSeconds: number;
  web: boolean;
  /** Phase 5 features, each off until the admin switches it on (and the server is configured for it). */
  livePreview: boolean;
  github: boolean;
  /** Resellers may add their own remote MCP servers for their runs (lib/ai-coding/mcp.ts). */
  userMcp: boolean;
  /** The agent may run commands (installs, builds, tests) in the runner's locked-down containers. Needs the sandbox set up on the runner. */
  commands: boolean;
  updatedAt: number;
  updatedBy: string;
}

export const POLICY_LIMITS = { maxTurns: [1, 40], runSeconds: [30, 900] } as const;
export const DEFAULT_POLICY: CodingPolicy = { enabled: true, models: [...ALL_MODELS], maxTurns: 25, runSeconds: 600, web: false, livePreview: false, github: false, userMcp: false, commands: false, updatedAt: 0, updatedBy: "" };

const io = docIO("ruflo-policy", "RUFLO_POLICY_PATH", "ruflo-policy.json");
const clampInt = (v: unknown, [lo, hi]: readonly [number, number], fallback: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.floor(v))) : fallback);

export function getPolicy(): CodingPolicy {
  const raw = (io.read() ?? {}) as Partial<CodingPolicy>;
  const models = Array.isArray(raw.models) ? raw.models.filter((m): m is string => (ALL_MODELS as readonly string[]).includes(m as string)) : [];
  return {
    enabled: raw.enabled !== false,
    models: models.length ? models : [...ALL_MODELS],
    maxTurns: clampInt(raw.maxTurns, POLICY_LIMITS.maxTurns, DEFAULT_POLICY.maxTurns),
    runSeconds: clampInt(raw.runSeconds, POLICY_LIMITS.runSeconds, DEFAULT_POLICY.runSeconds),
    web: raw.web === true,
    livePreview: raw.livePreview === true,
    github: raw.github === true,
    userMcp: raw.userMcp === true,
    commands: raw.commands === true,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : 0,
    updatedBy: typeof raw.updatedBy === "string" ? raw.updatedBy.slice(0, 120) : "",
  };
}

export type PolicyResult = { ok: true; policy: CodingPolicy } | { ok: false; error: string };

export function setPolicy(input: Record<string, unknown>, by: string, now = Date.now()): PolicyResult {
  const cur = getPolicy();
  const next: CodingPolicy = { ...cur };
  if (input.enabled !== undefined) { if (typeof input.enabled !== "boolean") return { ok: false, error: "enabled must be on or off." }; next.enabled = input.enabled; }
  if (input.web !== undefined) { if (typeof input.web !== "boolean") return { ok: false, error: "web must be on or off." }; next.web = input.web; }
  for (const key of ["livePreview", "github", "userMcp", "commands"] as const) {
    if (input[key] === undefined) continue;
    if (typeof input[key] !== "boolean") return { ok: false, error: `${key} must be on or off.` };
    next[key] = input[key] as boolean;
  }
  if (input.models !== undefined) {
    if (!Array.isArray(input.models)) return { ok: false, error: "Choose at least one model." };
    const m = [...new Set(input.models.filter((x): x is string => typeof x === "string"))];
    if (!m.length || m.some((x) => !(ALL_MODELS as readonly string[]).includes(x))) return { ok: false, error: "Choose at least one of the listed models." };
    next.models = m;
  }
  for (const key of ["maxTurns", "runSeconds"] as const) {
    if (input[key] === undefined) continue;
    const [lo, hi] = POLICY_LIMITS[key];
    const v = input[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) return { ok: false, error: `${key === "maxTurns" ? "Turns" : "Seconds"} must be between ${lo} and ${hi}.` };
    next[key] = Math.floor(v);
  }
  next.updatedAt = now;
  next.updatedBy = by.slice(0, 120);
  io.write(next);
  return { ok: true, policy: next };
}
