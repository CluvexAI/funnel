// Installed plugins: small, built-in capabilities an agent can be given as a tool. Each plugin has a manifest (its functions, with a JSON schema for the
// input, and a schema for its own settings) that the admin screen reads to build the form. Adding a plugin means adding one entry here. Server only.

import { assertPublicUrl, type ToolDeps } from "./net-guard";
import { LC_CATALOG, jsonSchemaOf, runLcTool } from "./langchain-catalog";
import { APP_PLUGINS, PROVIDER_PLUGINS } from "./plugins-extra";

export interface PluginSetting { key: string; label: string; hint?: string; type: "text" | "number" | "boolean" | "select"; options?: string[]; default?: string }
export interface PluginFn {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  readOnly: boolean;
  /** A change that is NOT made when the agent asks: it waits for a person to approve it, and is made (by this same function, with the same arguments) when they do. */
  applyOnApproval?: boolean;
  run: (args: Record<string, unknown>, config: Record<string, string>, deps: ToolDeps) => Promise<string>;
}
export interface PluginManifest {
  id: string;
  /** "langchain" for tools imported from the LangChain catalog. */
  source?: "langchain";
  name: string;
  description: string;
  functions: PluginFn[];
  settings: PluginSetting[];
  /** True when the plugin signs in to another service: the admin picks a connected account (a connector). None of the built-in plugins need one. */
  needsConnection?: boolean;
}

// ─── calculator ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** + - * / % ^ and brackets on plain numbers. Not eval: a small parser, so nothing but arithmetic can run. */
export function calculate(expr: string): number {
  const s = expr.replace(/\s+/g, "");
  if (!s || s.length > 200 || !/^[0-9+\-*/%^().,]+$/.test(s)) throw new Error("Use numbers and + - * / % ^ ( ) only.");
  let i = 0;
  const num = (): number => {
    if (s[i] === "(") { i++; const v = add(); if (s[i] !== ")") throw new Error("A bracket is not closed."); i++; return v; }
    const m = /^\d+(\.\d+)?|^\.\d+/.exec(s.slice(i).replace(/,/g, ""));
    if (!m) throw new Error("Expected a number.");
    i += m[0].length;
    return Number(m[0]);
  };
  const unary = (): number => { if (s[i] === "-") { i++; return -unary(); } if (s[i] === "+") { i++; return unary(); } return pow(); };
  const pow = (): number => { const b = num(); if (s[i] === "^") { i++; return Math.pow(b, unary()); } return b; };
  const mul = (): number => { let v = unary(); while (s[i] === "*" || s[i] === "/" || s[i] === "%") { const op = s[i++]; const r = unary(); v = op === "*" ? v * r : op === "/" ? v / r : v % r; } return v; };
  const add = (): number => { let v = mul(); while (s[i] === "+" || s[i] === "-") { const op = s[i++]; const r = mul(); v = op === "+" ? v + r : v - r; } return v; };
  const out = add();
  if (i !== s.length) throw new Error("Could not read the whole expression.");
  if (!Number.isFinite(out)) throw new Error("The result is not a number (division by zero?).");
  return out;
}

// ─── web reader ──────────────────────────────────────────────────────────────────────────────────────────────────────

export function pageText(html: string): string {
  return html.replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
}

function zoned(tz: string, at = new Date()): string {
  try { return new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeStyle: "long", timeZone: tz }).format(at); } catch { throw new Error(`"${tz}" is not a time zone name (for example Asia/Kolkata).`); }
}

const BUILT_IN: PluginManifest[] = [
  {
    id: "datetime", name: "Date and time", description: "Tells the agent today's date and time in any time zone, and the days between two dates.",
    settings: [{ key: "defaultTimezone", label: "Default time zone", hint: "A name like Asia/Kolkata or UTC.", type: "text", default: "UTC" }],
    functions: [
      { name: "now", description: "The current date and time.", readOnly: true, inputSchema: { type: "object", properties: { timezone: { type: "string", description: "Time zone name, for example Asia/Kolkata. Optional." } } },
        run: async (a, cfg, deps) => zoned(String(a.timezone || cfg.defaultTimezone || "UTC"), new Date(deps.now?.() ?? Date.now())) },
      { name: "days_between", description: "How many days from one date to another (YYYY-MM-DD).", readOnly: true, inputSchema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } }, required: ["from", "to"] },
        run: async (a) => {
          const f = Date.parse(String(a.from)), t = Date.parse(String(a.to));
          if (Number.isNaN(f) || Number.isNaN(t)) throw new Error("Give both dates as YYYY-MM-DD.");
          return String(Math.round((t - f) / 86_400_000));
        } },
    ],
  },
  {
    id: "calculator", name: "Calculator", description: "Exact arithmetic, so the agent does not work sums out in its head.",
    settings: [{ key: "decimals", label: "Decimal places", hint: "0 to 10.", type: "number", default: "2" }],
    functions: [{ name: "calculate", description: "Evaluates an arithmetic expression such as (1200 * 0.18) + 50.", readOnly: true, inputSchema: { type: "object", properties: { expression: { type: "string" } }, required: ["expression"] },
      run: async (a, cfg) => { const d = Math.min(10, Math.max(0, Math.round(Number(cfg.decimals ?? 2)) || 0)); return String(Number(calculate(String(a.expression ?? "")).toFixed(d))); } }],
  },
  {
    id: "web-reader", name: "Web page reader", description: "Reads the text of a public web page, so the agent can quote it.",
    settings: [
      { key: "allowedHosts", label: "Allowed sites", hint: "Comma-separated, for example example.com, *.shop.example. Empty = any public site.", type: "text" },
      { key: "maxChars", label: "Most characters returned", type: "number", default: "4000" },
    ],
    functions: [{ name: "read_page", description: "Fetches a public web page and returns its text.", readOnly: true, inputSchema: { type: "object", properties: { url: { type: "string", description: "A full https address." } }, required: ["url"] },
      run: async (a, cfg, deps) => {
        const u = await assertPublicUrl(String(a.url ?? ""), deps);
        const hosts = (cfg.allowedHosts ?? "").split(/[\s,]+/).map((h) => h.trim().toLowerCase()).filter(Boolean);
        if (hosts.length && !hosts.some((h) => (h.startsWith("*.") ? u.hostname.endsWith(h.slice(1)) : u.hostname === h))) throw new Error("That site is not on the allowed list.");
        const res = await (deps.fetchImpl ?? fetch)(u, { redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { accept: "text/html,text/plain;q=0.9" } });
        if (res.status >= 300 && res.status < 400) throw new Error("The page redirected, which is not followed.");
        if (!res.ok) throw new Error(`The page answered HTTP ${res.status}.`);
        const max = Math.min(20_000, Math.max(200, Math.round(Number(cfg.maxChars)) || 4000));
        return pageText((await res.text()).slice(0, 400_000)).slice(0, max);
      } }],
  },
];

/** LangChain tools (Zod schemas) offered as importable plugins. */
const LANGCHAIN: PluginManifest[] = LC_CATALOG.map((e) => ({
  id: e.id, name: e.name, description: e.description, source: "langchain" as const, settings: e.settings,
  functions: [{ name: e.fn, description: e.fnDescription, readOnly: true, inputSchema: jsonSchemaOf(e.schema), run: (a, cfg, deps) => runLcTool(e, a, cfg, deps) }],
}));

export const PLUGINS: PluginManifest[] = [...BUILT_IN, ...PROVIDER_PLUGINS, ...APP_PLUGINS, ...LANGCHAIN];

export const findPlugin = (id: string): PluginManifest | undefined => PLUGINS.find((p) => p.id === id);

/** The manifests as the admin screen needs them (no code). */
export const pluginManifests = () => PLUGINS.map((p) => ({ id: p.id, source: p.source ?? null, name: p.name, description: p.description, needsConnection: !!p.needsConnection, settings: p.settings, functions: p.functions.map((f) => ({ name: f.name, description: f.description, readOnly: f.readOnly, inputSchema: f.inputSchema })) }));
