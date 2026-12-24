// Admin client for the Ruflo MCP HTTP service (ruflo mcp start -t http, on loopback, with RUFLO_MCP_HTTP_TOKEN).
// Only tools on the ALLOWLIST below can be called, each with arguments checked here first. There is no "run any tool" or
// "run a command" path: shell, terminal, plugin-install and deployment tools are simply not listed.

import { readFileSync } from "node:fs";

export class RufloDown extends Error {
  constructor(message: string, readonly status = 503) { super(message); this.name = "RufloDown"; }
}

type Args = Record<string, unknown>;
type Check = (a: Args) => Args | string; // returns the cleaned arguments, or a message that says what is wrong

const ID = /^[A-Za-z0-9_.:-]{1,128}$/;
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() && v.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v) ? v.trim() : null);
const id = (a: Args, key: string): string | null => (typeof a[key] === "string" && ID.test(a[key] as string) ? (a[key] as string) : null);
const int = (v: unknown, lo: number, hi: number, fallback: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.floor(v))) : fallback);
const none: Check = () => ({});
const needId = (key: string): Check => (a) => { const v = id(a, key); return v ? { [key]: v } : `${key} is missing or not valid.`; };

/** Models an agent may be given; anything else is refused so a typo cannot reach a paid model. */
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,99}$/;

export const ALLOWED_TOOLS: Record<string, { write: boolean; check: Check }> = {
  system_status: { write: false, check: none },
  system_health: { write: false, check: none },
  mcp_status: { write: false, check: none },
  agent_list: { write: false, check: (a) => ({ includeTerminated: a.includeTerminated === true }) },
  agent_status: { write: false, check: needId("agentId") },
  agent_health: { write: false, check: (a) => (id(a, "agentId") ? { agentId: a.agentId } : {}) },
  agent_logs: { write: false, check: (a) => { const v = id(a, "agentId"); return v ? { agentId: v, tail: int(a.tail, 1, 200, 50) } : "agentId is missing or not valid."; } },
  agent_spawn: {
    write: true,
    check: (a) => {
      const agentType = id(a, "agentType");
      if (!agentType) return "Choose an agent type.";
      const out: Args = { agentType };
      if (a.name !== undefined) { const n = text(a.name, 80); if (!n) return "The name is not valid."; out.name = n; }
      if (a.model !== undefined) { if (typeof a.model !== "string" || !MODEL.test(a.model)) return "The model is not valid."; out.model = a.model; }
      if (a.task !== undefined) { const t = text(a.task, 2000); if (!t) return "The task text is not valid."; out.task = t; }
      return out;
    },
  },
  agent_update: {
    write: true,
    check: (a) => {
      const agentId = id(a, "agentId");
      if (!agentId) return "agentId is missing or not valid.";
      const out: Args = { agentId };
      if (a.status !== undefined) { const s = id(a, "status"); if (!s) return "The status is not valid."; out.status = s; }
      if (a.model !== undefined) { if (typeof a.model !== "string" || !MODEL.test(a.model)) return "The model is not valid."; out.config = { model: a.model }; }
      return out;
    },
  },
  agent_terminate: { write: true, check: (a) => { const v = id(a, "agentId"); return v ? { agentId: v, force: a.force === true } : "agentId is missing or not valid."; } },
  swarm_init: {
    write: true,
    check: (a) => {
      const out: Args = {};
      if (a.topology !== undefined) { const t = id(a, "topology"); if (!t) return "The topology is not valid."; out.topology = t; }
      if (a.strategy !== undefined) { const s = id(a, "strategy"); if (!s) return "The strategy is not valid."; out.strategy = s; }
      out.maxAgents = int(a.maxAgents, 1, 50, 8);
      return out;
    },
  },
  swarm_status: { write: false, check: (a) => (id(a, "swarmId") ? { swarmId: a.swarmId } : {}) },
  swarm_health: { write: false, check: (a) => (id(a, "swarmId") ? { swarmId: a.swarmId } : {}) },
  swarm_shutdown: { write: true, check: (a) => { const v = id(a, "swarmId"); return v ? { swarmId: v, graceful: a.graceful !== false } : "swarmId is missing or not valid."; } },
  task_list: { write: false, check: none },
  task_status: { write: false, check: needId("taskId") },
  task_create: {
    write: true,
    check: (a) => {
      const type = id(a, "type"), description = text(a.description, 4000);
      if (!type) return "Choose a task type.";
      if (!description) return "Describe the task.";
      const priority = typeof a.priority === "string" && ["low", "normal", "high", "critical"].includes(a.priority) ? a.priority : "normal";
      return { type, description, priority };
    },
  },
  task_cancel: { write: true, check: (a) => { const v = id(a, "taskId"); if (!v) return "taskId is missing or not valid."; const reason = a.reason === undefined ? undefined : text(a.reason, 500); return reason === null ? "The reason is not valid." : { taskId: v, ...(reason ? { reason } : {}) }; } },
  workflow_list: { write: false, check: none },
  workflow_status: { write: false, check: needId("workflowId") },
  workflow_cancel: { write: true, check: needId("workflowId") },
  memory_list: { write: false, check: (a) => ({ ...(typeof a.namespace === "string" && ID.test(a.namespace) ? { namespace: a.namespace } : {}), limit: int(a.limit, 1, 200, 50), offset: int(a.offset, 0, 100_000, 0) }) },
  memory_search: { write: false, check: (a) => { const q = text(a.query, 500); return q ? { query: q, limit: int(a.limit, 1, 50, 10), ...(typeof a.namespace === "string" && ID.test(a.namespace) ? { namespace: a.namespace } : {}) } : "Type something to search for."; } },
  memory_stats: { write: false, check: none },
  memory_delete: { write: true, check: (a) => { const key = text(a.key, 256); return key ? { key, namespace: typeof a.namespace === "string" && ID.test(a.namespace) ? a.namespace : "default" } : "key is missing or not valid."; } },
  config_list: { write: false, check: (a) => ({ ...(typeof a.prefix === "string" && a.prefix.length <= 128 ? { prefix: a.prefix } : {}) }) },
  config_get: { write: false, check: (a) => { const key = text(a.key, 256); return key ? { key } : "key is missing or not valid."; } },
  config_set: {
    write: true,
    check: (a) => {
      const key = text(a.key, 256);
      if (!key || /^__|\.__|constructor|prototype/.test(key)) return "key is missing or not valid.";
      const v = a.value;
      if (!(typeof v === "string" ? v.length <= 2000 : typeof v === "number" || typeof v === "boolean")) return "The value must be text, a number or on/off.";
      return { key, value: v };
    },
  },
};

const listed = (name: string): boolean => Object.hasOwn(ALLOWED_TOOLS, name);
export const isWriteTool = (name: string): boolean => listed(name) && ALLOWED_TOOLS[name].write;

interface Conn { url: string; token: string }
export function rufloConfig(): Conn | null {
  const url = process.env.RUFLO_ADMIN_URL?.trim().replace(/\/+$/, "");
  let token = process.env.RUFLO_MCP_HTTP_TOKEN?.trim() ?? "";
  const file = process.env.RUFLO_MCP_HTTP_TOKEN_FILE?.trim();
  if (!token && file) { try { token = readFileSync(file, "utf8").trim(); } catch { /* reported below */ } }
  if (!url || token.length < 16) return null;
  try { const u = new URL(url); if (u.protocol !== "http:" && u.protocol !== "https:") return null; } catch { return null; }
  return { url, token };
}

let seq = 0;
let initialised: string | null = null; // the url the shared MCP session was opened on

async function rpc(conn: Conn, method: string, params: unknown, timeoutMs: number, fetcher: typeof fetch): Promise<unknown> {
  let res: Response;
  try {
    res = await fetcher(`${conn.url}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${conn.token}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++seq, method, params }),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (e) {
    initialised = null;
    throw new RufloDown(e instanceof Error && e.name === "TimeoutError" ? "Ruflo took too long to answer." : "Ruflo is not running or cannot be reached from this server.");
  }
  if (res.status === 401 || res.status === 403) throw new RufloDown("Ruflo refused the token. Check RUFLO_MCP_HTTP_TOKEN.", 502);
  let json: { result?: unknown; error?: { message?: string } };
  try { json = await res.json(); } catch { throw new RufloDown(`Ruflo answered ${res.status} without data.`, 502); }
  if (json.error) throw new RufloDown(json.error.message || "Ruflo reported an error.", 502);
  return json.result;
}

/** Call one allowlisted tool. Returns what the tool returned (parsed from its text content when it is JSON). */
export async function callRuflo(name: string, args: Args = {}, opts: { fetcher?: typeof fetch; timeoutMs?: number } = {}): Promise<{ ok: true; data: unknown } | { ok: false; error: string; status: number }> {
  if (!listed(name)) return { ok: false, error: "That Ruflo action is not allowed.", status: 400 };
  const clean = ALLOWED_TOOLS[name].check(args);
  if (typeof clean === "string") return { ok: false, error: clean, status: 400 };
  const conn = rufloConfig();
  if (!conn) return { ok: false, error: "Ruflo is not set up. Set RUFLO_ADMIN_URL and RUFLO_MCP_HTTP_TOKEN.", status: 503 };
  const fetcher = opts.fetcher ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 20_000;
  try {
    if (initialised !== conn.url) {
      await rpc(conn, "initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "cluvex-admin", version: "1" } }, timeoutMs, fetcher);
      initialised = conn.url;
    }
    const result = (await rpc(conn, "tools/call", { name, arguments: clean }, timeoutMs, fetcher)) as { content?: { type?: string; text?: string }[]; isError?: boolean } | undefined;
    const body = result?.content?.find((c) => c?.type === "text")?.text;
    let data: unknown = result;
    if (typeof body === "string") { try { data = JSON.parse(body); } catch { data = { text: body }; } }
    if (result?.isError) return { ok: false, error: typeof (data as { error?: unknown })?.error === "string" ? String((data as { error: string }).error) : "Ruflo could not do that.", status: 502 };
    const failed = data && typeof data === "object" && (data as { success?: unknown }).success === false;
    if (failed) return { ok: false, error: String((data as { error?: unknown }).error ?? "Ruflo could not do that."), status: 400 };
    return { ok: true, data };
  } catch (e) {
    if (e instanceof RufloDown) return { ok: false, error: e.message, status: e.status };
    throw e;
  }
}

/** Test hook: forget the shared session. */
export const resetRufloSession = (): void => { initialised = null; };
