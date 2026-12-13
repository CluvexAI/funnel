// The configuration of one tool (an internal AI agent, an MCP server, an external app's API or a plugin): its types, a cleaner that keeps only
// what is valid, and the small pure helpers the tool runner uses ({{arg}} templates, a JSONPath subset, host allow-lists). No network, no secrets.
// The secret itself (API key, bearer token, password, OAuth client secret) is never in here: it is encrypted on the connector.

export const TRANSPORTS = ["streamable_http", "sse", "stdio"] as const;
export type Transport = (typeof TRANSPORTS)[number];
export const AUTH_TYPES = ["none", "bearer", "header", "api_key", "basic", "oauth2"] as const;
export type AuthType = (typeof AUTH_TYPES)[number];
export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export const PASS_CONTEXT = ["none", "summary", "full"] as const;
export type PassContext = (typeof PASS_CONTEXT)[number];
export const RETURN_MODES = ["text", "json"] as const;
export type ReturnMode = (typeof RETURN_MODES)[number];

export interface KeyValue { name: string; value: string }

export interface ToolConfig {
  // Internal AI agent (the agent itself is the connector's `target`)
  /** How the model's arguments become the other agent's input, with {{arg}} placeholders. Default: {{task}}. */
  inputMapping?: string;
  passContext?: PassContext;
  /** How many agents deep a chain of delegation may go (1 to 3). Default 2. */
  maxDepth?: number;
  returnMode?: ReturnMode;
  // MCP server
  transport?: Transport;
  /** Put in front of every function name, so two servers never clash. */
  prefix?: string;
  // Authentication (MCP server and external app)
  authType?: AuthType;
  /** The header (or query) name for "header" and "api_key" auth. */
  authName?: string;
  authIn?: "header" | "query";
  /** Basic auth: the user name (the password is the stored secret). */
  authUser?: string;
  /** OAuth2 client credentials. The client secret is the stored secret. */
  oauthTokenUrl?: string;
  oauthClientId?: string;
  oauthScope?: string;
  headers?: KeyValue[];
  // External app (API): one fixed endpoint
  method?: string;
  path?: string;
  queryParams?: KeyValue[];
  bodyTemplate?: string;
  /** JSONPath into the JSON answer, so only the useful part comes back. */
  responsePath?: string;
  responseMaxChars?: number;
  /** Only these hosts may be called (exact, or *.example.com). Default: the base address's own host. */
  allowedHosts?: string[];
  // Plugin
  pluginId?: string;
  pluginFunction?: string;
  config?: Record<string, string>;
  /** The connected account (a connector in the library) a plugin signs in with, when it needs one. */
  connectionRef?: string;
}

export const DEFAULT_MAX_DEPTH = 2;
export const MAX_DEPTH_LIMIT = 3;
export const DEFAULT_RESPONSE_CHARS = 4000;
export const MAX_RESPONSE_CHARS = 20_000;

const clip = (v: unknown, n: number): string => (typeof v === "string" ? v.trim().slice(0, n) : "");
const oneOf = <T extends string>(list: readonly T[], v: unknown, fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);
const FORBIDDEN_HEADER = /^(host|content-length|connection|transfer-encoding|upgrade|te|trailer|cookie|set-cookie|proxy-.*|x-forwarded-.*)$/i;

export function cleanPairs(raw: unknown, max = 20, forbid = false): KeyValue[] {
  if (!Array.isArray(raw)) return [];
  const out: KeyValue[] = [];
  for (const x of raw.slice(0, max)) {
    const o = (x && typeof x === "object" ? x : {}) as { name?: unknown; value?: unknown };
    const name = clip(o.name, 80);
    if (!name || !/^[A-Za-z0-9._~-]+$/.test(name) || (forbid && FORBIDDEN_HEADER.test(name)) || out.some((p) => p.name.toLowerCase() === name.toLowerCase())) continue;
    out.push({ name, value: clip(o.value, 500) });
  }
  return out;
}

/** `https://API.Example.com/x`, `api.example.com` and `*.Example.com` become `api.example.com` / `*.example.com`. */
export function cleanHosts(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[\s,]+/) : [];
  const out: string[] = [];
  for (const x of list.slice(0, 20)) {
    const h = String(x ?? "").trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/:?#].*$/, "");
    if (/^(\*\.)?[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(h) && !out.includes(h)) out.push(h);
  }
  return out;
}

export function hostAllowed(host: string, allowed: string[]): boolean {
  if (!allowed.length) return true;
  const h = host.toLowerCase();
  return allowed.some((a) => (a.startsWith("*.") ? h.endsWith(a.slice(1)) && h.length > a.length - 1 : h === a));
}

/** Keeps only the fields that belong to this kind of tool, each checked. */
export function sanitizeToolConfig(kind: string, raw: unknown): ToolConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: ToolConfig = {};
  if (kind === "agent") {
    out.inputMapping = clip(r.inputMapping, 600) || "{{task}}";
    out.passContext = oneOf(PASS_CONTEXT, r.passContext, "none");
    const d = Math.round(Number(r.maxDepth));
    out.maxDepth = Number.isFinite(d) ? Math.min(MAX_DEPTH_LIMIT, Math.max(1, d)) : DEFAULT_MAX_DEPTH;
    out.returnMode = oneOf(RETURN_MODES, r.returnMode, "text");
    return out;
  }
  if (kind === "plugin") {
    out.pluginId = clip(r.pluginId, 60);
    out.pluginFunction = clip(r.pluginFunction, 60);
    const cfg: Record<string, string> = {};
    if (r.config && typeof r.config === "object") for (const [k, v] of Object.entries(r.config as Record<string, unknown>).slice(0, 30)) if (/^[A-Za-z0-9_]{1,40}$/.test(k)) cfg[k] = clip(typeof v === "boolean" || typeof v === "number" ? String(v) : v, 500);
    out.config = cfg;
    out.connectionRef = clip(r.connectionRef, 60) || undefined;
    out.prefix = clip(r.prefix, 24).toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "") || undefined;
    return out;
  }
  // mcp and app
  out.prefix = clip(r.prefix, 24).toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "") || undefined;
  out.authType = oneOf(AUTH_TYPES, r.authType, "none");
  out.authName = /^[A-Za-z0-9._~-]{1,60}$/.test(clip(r.authName, 60)) ? clip(r.authName, 60) : undefined;
  out.authIn = r.authIn === "query" ? "query" : "header";
  out.authUser = clip(r.authUser, 120) || undefined;
  out.oauthTokenUrl = clip(r.oauthTokenUrl, 300) || undefined;
  out.oauthClientId = clip(r.oauthClientId, 200) || undefined;
  out.oauthScope = clip(r.oauthScope, 200) || undefined;
  out.headers = cleanPairs(r.headers, 20, true);
  out.allowedHosts = cleanHosts(r.allowedHosts);
  if (kind === "mcp") {
    out.transport = oneOf(TRANSPORTS, r.transport, "streamable_http");
    return out;
  }
  const method = clip(r.method, 8).toUpperCase();
  out.method = (METHODS as readonly string[]).includes(method) ? method : "GET";
  const path = clip(r.path, 300);
  out.path = path && path.startsWith("/") && !path.startsWith("//") && !path.includes("..") && !/[\s\\]/.test(path.replace(/\{\{[^}]*\}\}/g, "")) ? path : "";
  out.queryParams = cleanPairs(r.queryParams, 20);
  out.bodyTemplate = typeof r.bodyTemplate === "string" ? r.bodyTemplate.slice(0, 4000) : "";
  out.responsePath = clip(r.responsePath, 200) || undefined;
  const n = Math.round(Number(r.responseMaxChars));
  out.responseMaxChars = Number.isFinite(n) && n > 0 ? Math.min(MAX_RESPONSE_CHARS, Math.max(200, n)) : DEFAULT_RESPONSE_CHARS;
  return out;
}

// ─── {{arg}} templates ───────────────────────────────────────────────────────────────────────────────────────────────

const PLACEHOLDER = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

/** The argument names used by these templates, in order, once each. */
export function templateArgs(...parts: (string | undefined)[]): string[] {
  const names: string[] = [];
  for (const p of parts) for (const m of (p ?? "").matchAll(PLACEHOLDER)) if (!names.includes(m[1])) names.push(m[1]);
  return names;
}

const asText = (v: unknown): string => (v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

export const fillText = (tpl: string, args: Record<string, unknown>): string => tpl.replace(PLACEHOLDER, (_m, k: string) => asText(args[k]));
/** For the path: each value is URL-encoded, so an argument can never add a slash or a query. */
export const fillPath = (tpl: string, args: Record<string, unknown>): string => tpl.replace(PLACEHOLDER, (_m, k: string) => encodeURIComponent(asText(args[k])));

/** A JSON template: a string that is exactly {{arg}} takes the argument's own type; a placeholder inside a longer string is inserted as text. Not JSON: filled as plain text. */
export function fillBody(tpl: string, args: Record<string, unknown>): { json?: unknown; text?: string } {
  let parsed: unknown;
  try { parsed = JSON.parse(tpl); } catch { return { text: fillText(tpl, args) }; }
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") {
      const whole = /^\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}$/.exec(v);
      return whole ? args[whole[1]] ?? null : fillText(v, args);
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return { json: walk(parsed) };
}

// ─── JSONPath (the subset an API answer needs) ───────────────────────────────────────────────────────────────────────

/** $.a.b[0].c, $['a-b'], $.items[*].name and $.items.*. Returns undefined when nothing is there. */
export function jsonPath(data: unknown, path: string): unknown {
  const p = path.trim();
  if (!p || p === "$") return data;
  const tokens: (string | number | "*")[] = [];
  const re = /\.(\*|[A-Za-z_$][\w$-]*)|\[(\*|\d+|'[^']*'|"[^"]*")\]/g;
  let at = p.startsWith("$") ? 1 : 0;
  if (at === 0 && !p.startsWith(".") && !p.startsWith("[")) { tokens.push(/^[A-Za-z_$][\w$-]*/.exec(p)?.[0] ?? ""); at = tokens[0] ? String(tokens[0]).length : 0; }
  re.lastIndex = at;
  let m: RegExpExecArray | null;
  let consumed = at;
  while ((m = re.exec(p))) {
    if (m.index !== consumed) return undefined;
    consumed = re.lastIndex;
    const t = m[1] ?? m[2];
    tokens.push(t === "*" ? "*" : /^\d+$/.test(t) ? Number(t) : t.replace(/^['"]|['"]$/g, ""));
  }
  if (consumed !== p.length) return undefined;
  let cur: unknown[] = [data];
  let wild = false;
  for (const t of tokens) {
    const next: unknown[] = [];
    for (const c of cur) {
      if (t === "*") { wild = true; if (Array.isArray(c)) next.push(...c); else if (c && typeof c === "object") next.push(...Object.values(c)); }
      else if (typeof t === "number") { if (Array.isArray(c) && t < c.length) next.push(c[t]); }
      else if (c && typeof c === "object" && !Array.isArray(c) && t in (c as object)) next.push((c as Record<string, unknown>)[t]);
    }
    cur = next;
    if (!cur.length) return wild ? [] : undefined;
  }
  return wild ? cur : cur[0];
}
