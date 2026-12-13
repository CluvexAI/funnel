"use client";

import { useState, type ReactNode } from "react";
import { DataTable, td, tdStrong } from "@/components/control/ui";
import { toast } from "@/components/pipeline/ui";
import { confirmDialog } from "@/components/ui/dialogs";
import { DEFAULT_MAX_DEPTH, DEFAULT_RESPONSE_CHARS, MAX_DEPTH_LIMIT, MAX_RESPONSE_CHARS, type KeyValue, type ToolConfig } from "@/lib/agents/tool-config";
import { TOOL_TYPES, TOOL_TYPE_LABEL, isToolType, type AgentConnector, type ToolType } from "@/lib/agents/types";
import { Field, Panel, type ProfileApi } from "./shared";

type P = { p: NonNullable<ProfileApi["profile"]>; a: ProfileApi };

const HELP: Record<ToolType, string> = {
  agent: "Another AI agent this one can ask. It answers in text (or JSON), and you decide how much of the conversation it sees.",
  mcp: "A Model Context Protocol (MCP) server. After saving, press Discover tools, then tick the functions this agent may call.",
  app: "One endpoint of an external app's API. The agent only fills in the {{placeholders}} you write into the path, query, headers or body.",
  plugin: "A plugin installed on this server. Pick the plugin and the function, then fill in its settings.",
};

interface Form {
  id?: string;
  kind: ToolType;
  name: string;
  description: string;
  target: string;
  baseUrl: string;
  secretRef: string;
  apiKey: string;
  clearKey: boolean;
  access: "read" | "write";
  scope: string;
  cfg: ToolConfig;
}

const blank = (kind: ToolType): Form => ({
  kind, name: "", description: "", target: "", baseUrl: "", secretRef: "", apiKey: "", clearKey: false, access: "read", scope: "",
  cfg: kind === "agent" ? { inputMapping: "{{task}}", passContext: "none", maxDepth: DEFAULT_MAX_DEPTH, returnMode: "text" }
    : kind === "mcp" ? { transport: "streamable_http", authType: "none", headers: [] }
    : kind === "app" ? { method: "GET", path: "", authType: "none", authIn: "header", headers: [], queryParams: [], bodyTemplate: "", responseMaxChars: DEFAULT_RESPONSE_CHARS, allowedHosts: [] }
    : { pluginId: "", pluginFunction: "", config: {} },
});

const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "0 1rem" } as const;
const section = (title: string) => <h3 style={{ fontSize: "0.8rem", fontWeight: 700, margin: "0.4rem 0 0.6rem", color: "var(--text-secondary)" }}>{title}</h3>;

function Pairs({ label, hint, value, onChange, namePlaceholder }: { label: string; hint?: string; value: KeyValue[]; onChange: (v: KeyValue[]) => void; namePlaceholder?: string }) {
  return (
    <Field label={label} hint={hint}>
      <div style={{ display: "grid", gap: "0.35rem" }}>
        {value.map((kv, i) => (
          <div key={i} style={{ display: "flex", gap: "0.4rem" }}>
            <input className="input" aria-label={`${label} name ${i + 1}`} value={kv.name} placeholder={namePlaceholder ?? "Name"} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} style={{ flex: "1 1 40%" }} />
            <input className="input" aria-label={`${label} value ${i + 1}`} value={kv.value} placeholder="Value (may use {{arg}})" onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} style={{ flex: "1 1 60%" }} />
            <button type="button" className="btn-secondary" aria-label={`Remove ${label} ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        <div><button type="button" className="btn-secondary" style={{ fontSize: "0.72rem" }} disabled={value.length >= 20} onClick={() => onChange([...value, { name: "", value: "" }])}>+ Add</button></div>
      </div>
    </Field>
  );
}

/** Tools this agent can call while it works (function calling): internal AI agents, MCP servers, external apps and plugins. */
export function ToolsPanel({ p, a }: P) {
  const library = p.connectorLibrary;
  const isTool = (id: string) => isToolType(library.find((c) => c.id === id)?.type ?? "");
  const [grants, setGrants] = useState<AgentConnector[]>(p.agentConnectors.filter((g) => isTool(g.connectorId)));
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState("");

  const patch = (i: number, v: Partial<AgentConnector>) => setGrants(grants.map((g, j) => (j === i ? { ...g, ...v } : g)));
  const run = async (key: string, body: object, okText?: string) => {
    setBusy(key);
    const r = await a.act(body, okText);
    setBusy("");
    if (r.ok && r.message) toast(String(r.message), "success");
    return r;
  };
  const edit = (id: string) => {
    const c = library.find((x) => x.id === id);
    if (!c) return;
    const g = grants.find((x) => x.connectorId === id);
    setForm({ id, kind: c.type as ToolType, name: c.name, description: c.notes, target: c.target, baseUrl: c.baseUrl, secretRef: c.secretRef, apiKey: "", clearKey: false, access: g?.access ?? "read", scope: g?.scope ?? "", cfg: { ...blank(c.type as ToolType).cfg, ...(c.config as ToolConfig) } });
  };

  const f = form;
  const cfg: ToolConfig = f?.cfg ?? {};
  const setCfg = (v: Partial<ToolConfig>) => f && setForm({ ...f, cfg: { ...f.cfg, ...v } });
  const set = (v: Partial<Form>) => f && setForm({ ...f, ...v });
  const plugin = f?.kind === "plugin" ? p.plugins.find((x) => x.id === cfg.pluginId) : undefined;
  const authType = cfg.authType ?? "none";
  const secretLabel = authType === "basic" ? "Password" : authType === "oauth2" ? "Client secret" : authType === "bearer" ? "Bearer token" : "API key";
  const needsSecret = f?.kind === "mcp" || f?.kind === "app" ? authType !== "none" : false;

  const save = async () => {
    if (!f) return;
    const r = await run("save", { action: "save-tool", connectorId: f.id, kind: f.kind, name: f.name, description: f.description, target: f.target, baseUrl: f.baseUrl, secretRef: f.secretRef, apiKey: f.apiKey, clearKey: f.clearKey, access: f.access, scope: f.scope, config: f.cfg }, f.id ? "Tool saved." : "Tool added. Press Test, then Save tools.");
    if (r.ok) {
      // The new tool was given to this agent on the server; show it here too (this table keeps its own copy until you press Save tools).
      const id = String(r.connectorId ?? "");
      if (!f.id && id && !grants.some((g) => g.connectorId === id)) setGrants([...grants, { connectorId: id, access: f.access, scope: f.scope, approval: f.access === "write" ? "human" : "auto" }]);
      setForm(null);
    }
  };
  const ready = !!f && !!f.name.trim() && (f.kind === "agent" ? !!f.target && !!cfg.inputMapping?.trim() : f.kind === "plugin" ? !!cfg.pluginId : !!f.baseUrl.trim()) && !(f.kind === "mcp" && cfg.transport === "stdio");

  return (
    <Panel
      title="Tools for function calling"
      subtitle="Function calling runs on LangChain: each tool below is offered to the model as a LangChain tool, and its arguments are checked against the tool's schema before it runs. What this agent may call while it works: other AI agents, MCP servers, external apps and plugins. Calls run on the server with the secret you saved (encrypted, never shown again), are limited by the access, scope and allowed hosts you set, and are written to the run log. Anything that changes something can wait for a person's approval."
      action={f ? <button className="btn-secondary" onClick={() => setForm(null)}>Close</button> : <button className="btn-primary" style={{ whiteSpace: "nowrap", flexShrink: 0 }} onClick={() => setForm(blank("mcp"))}>Add tool</button>}
    >
      {f ? (
        <div style={{ border: "1px solid var(--border)", borderRadius: 8, background: "var(--bg-panel)", padding: "0.9rem", marginBottom: "1rem" }}>
          <div style={grid}>
            <Field label="Kind of tool" hint={HELP[f.kind]}>
              <select className="input" value={f.kind} disabled={!!f.id} onChange={(e) => setForm({ ...blank(e.target.value as ToolType), access: f.access, scope: f.scope })}>
                {TOOL_TYPES.map((t) => <option key={t} value={t}>{TOOL_TYPE_LABEL[t]}</option>)}
              </select>
            </Field>
            <Field label="Name"><input className="input" value={f.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} placeholder={f.kind === "agent" ? "Ad copy expert" : f.kind === "plugin" ? "Calculator" : "Bookings"} /></Field>
            {f.kind !== "agent" ? <Field label="Tool name prefix" hint="Put in front of the function names the model sees, so two tools never clash. Default: from the name."><input className="input" value={cfg.prefix ?? ""} maxLength={24} onChange={(e) => setCfg({ prefix: e.target.value })} placeholder="bookings" /></Field> : null}
          </div>
          <Field label="What it is for" hint="The agent reads this to decide when to use the tool. Be specific."><textarea className="input" rows={2} maxLength={300} value={f.description} onChange={(e) => set({ description: e.target.value })} style={{ width: "100%" }} /></Field>

          {f.kind === "agent" ? (
            <>
              {section("Internal AI agent")}
              <div style={grid}>
                <Field label="Agent (agent_id)" hint="Every agent except this one, so it cannot call itself.">
                  <select className="input" value={f.target} onChange={(e) => set({ target: e.target.value })}>
                    <option value="">Choose an agent…</option>
                    {p.otherAgents.filter((x) => x.cls !== "C").map((x) => <option key={x.slug} value={x.slug}>{x.name}</option>)}
                  </select>
                </Field>
                <Field label="Pass context (pass_context)" hint="How much of the conversation so far the other agent sees.">
                  <select className="input" value={cfg.passContext ?? "none"} onChange={(e) => setCfg({ passContext: e.target.value as ToolConfig["passContext"] })}>
                    <option value="none">None</option>
                    <option value="summary">Summary (the original request)</option>
                    <option value="full">Full conversation</option>
                  </select>
                </Field>
                <Field label="Max depth (max_depth)" hint={`How many agents deep a chain may go, 1 to ${MAX_DEPTH_LIMIT}. 1 = the other agent never uses tools of its own.`}>
                  <input className="input" type="number" min={1} max={MAX_DEPTH_LIMIT} value={cfg.maxDepth ?? DEFAULT_MAX_DEPTH} onChange={(e) => setCfg({ maxDepth: Number(e.target.value) })} />
                </Field>
                <Field label="Return mode (return_mode)">
                  <select className="input" value={cfg.returnMode ?? "text"} onChange={(e) => setCfg({ returnMode: e.target.value as ToolConfig["returnMode"] })}>
                    <option value="text">Final text</option>
                    <option value="json">Structured JSON</option>
                  </select>
                </Field>
              </div>
              <Field label="Input mapping (input_mapping)" hint="How the model's arguments become the other agent's input. Each {{name}} becomes an argument the model must fill in, for example: Write an offer for {{business}} in {{city}}.">
                <textarea className="input" rows={2} maxLength={600} value={cfg.inputMapping ?? ""} onChange={(e) => setCfg({ inputMapping: e.target.value })} style={{ width: "100%" }} />
              </Field>
            </>
          ) : null}

          {f.kind === "mcp" ? (
            <>
              {section("MCP server")}
              <div style={grid}>
                <Field label="Transport" hint={cfg.transport === "stdio" ? "stdio runs a program on a computer. This hosted server cannot start programs." : "Streamable HTTP is current; SSE is the older style."}>
                  <select className="input" value={cfg.transport ?? "streamable_http"} onChange={(e) => setCfg({ transport: e.target.value as ToolConfig["transport"] })}>
                    <option value="streamable_http">Streamable HTTP</option>
                    <option value="sse">SSE</option>
                    <option value="stdio" disabled>stdio (not available on this server)</option>
                  </select>
                </Field>
                <Field label="Server URL" hint="https only; private-network addresses are refused."><input className="input" value={f.baseUrl} onChange={(e) => set({ baseUrl: e.target.value })} placeholder="https://mcp.example.com/" /></Field>
                <Field label="Auth type" hint="Header: the secret goes in the header named below.">
                  <select className="input" value={authType} onChange={(e) => setCfg({ authType: e.target.value as ToolConfig["authType"] })}>
                    <option value="none">None</option>
                    <option value="bearer">Bearer token</option>
                    <option value="header">Header</option>
                  </select>
                </Field>
                {authType === "header" ? <Field label="Header name"><input className="input" value={cfg.authName ?? ""} onChange={(e) => setCfg({ authName: e.target.value })} placeholder="X-Api-Key" /></Field> : null}
              </div>
              <Pairs label="Headers" hint="Sent with every request. Never put a secret here; use the secret box." value={cfg.headers ?? []} onChange={(headers) => setCfg({ headers })} namePlaceholder="X-Region" />
              <p style={{ fontSize: "0.74rem", color: "var(--text-muted)", margin: 0 }}>The tool allowlist (which functions this agent may call) appears in the table after you save and press <b>Discover tools</b>.</p>
            </>
          ) : null}

          {f.kind === "app" ? (
            <>
              {section("External app (API)")}
              <div style={grid}>
                <Field label="Base URL" hint="https only."><input className="input" value={f.baseUrl} onChange={(e) => set({ baseUrl: e.target.value })} placeholder="https://api.shop.example/v1" /></Field>
                <Field label="Path" hint="May use {{arg}}, for example /orders/{{id}}. Leave empty to let the agent choose the path (limited by Allowed paths below)."><input className="input" value={cfg.path ?? ""} onChange={(e) => setCfg({ path: e.target.value })} placeholder="/orders/{{id}}" /></Field>
                <Field label="Method">
                  <select className="input" value={cfg.method ?? "GET"} onChange={(e) => setCfg({ method: e.target.value })}>{["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => <option key={m}>{m}</option>)}</select>
                </Field>
                <Field label="Auth type">
                  <select className="input" value={authType} onChange={(e) => setCfg({ authType: e.target.value as ToolConfig["authType"] })}>
                    <option value="none">None</option>
                    <option value="api_key">API key</option>
                    <option value="bearer">Bearer token</option>
                    <option value="basic">Basic (user and password)</option>
                    <option value="oauth2">OAuth2 (client credentials)</option>
                  </select>
                </Field>
                {authType === "api_key" ? (
                  <>
                    <Field label="Key name" hint="The header or query parameter that carries the key."><input className="input" value={cfg.authName ?? ""} onChange={(e) => setCfg({ authName: e.target.value })} placeholder="X-Api-Key" /></Field>
                    <Field label="Send the key in">
                      <select className="input" value={cfg.authIn ?? "header"} onChange={(e) => setCfg({ authIn: e.target.value as "header" | "query" })}><option value="header">Header</option><option value="query">Query string</option></select>
                    </Field>
                  </>
                ) : null}
                {authType === "basic" ? <Field label="User name"><input className="input" value={cfg.authUser ?? ""} onChange={(e) => setCfg({ authUser: e.target.value })} /></Field> : null}
                {authType === "oauth2" ? (
                  <>
                    <Field label="Token URL" hint="Its host must also be in Allowed hosts, if you set any."><input className="input" value={cfg.oauthTokenUrl ?? ""} onChange={(e) => setCfg({ oauthTokenUrl: e.target.value })} placeholder="https://auth.example.com/oauth/token" /></Field>
                    <Field label="Client id"><input className="input" value={cfg.oauthClientId ?? ""} onChange={(e) => setCfg({ oauthClientId: e.target.value })} /></Field>
                    <Field label="Scope (optional)"><input className="input" value={cfg.oauthScope ?? ""} onChange={(e) => setCfg({ oauthScope: e.target.value })} /></Field>
                  </>
                ) : null}
              </div>
              <div style={grid}>
                <Pairs label="Headers" hint="Values may use {{arg}}." value={cfg.headers ?? []} onChange={(headers) => setCfg({ headers })} namePlaceholder="Accept-Language" />
                <Pairs label="Query parameters" hint="Values may use {{arg}}." value={cfg.queryParams ?? []} onChange={(queryParams) => setCfg({ queryParams })} namePlaceholder="status" />
              </div>
              {(cfg.method ?? "GET") !== "GET" ? (
                <Field label="Body template" hint='JSON with {{arg}} placeholders, for example {"name": "{{name}}", "qty": "{{qty}}"}. A value that is only a placeholder keeps the argument’s own type.'>
                  <textarea className="input" rows={4} value={cfg.bodyTemplate ?? ""} onChange={(e) => setCfg({ bodyTemplate: e.target.value })} style={{ width: "100%", fontFamily: "monospace", fontSize: "0.78rem" }} />
                </Field>
              ) : null}
              <div style={grid}>
                <Field label="Response path" hint="JSONPath to the useful part of the answer, for example $.data.items[*].name. Empty = the whole answer."><input className="input" value={cfg.responsePath ?? ""} onChange={(e) => setCfg({ responsePath: e.target.value })} placeholder="$.data" /></Field>
                <Field label="Response max characters" hint={`Longer answers are cut, so they do not flood the agent. Up to ${MAX_RESPONSE_CHARS}.`}><input className="input" type="number" min={200} max={MAX_RESPONSE_CHARS} value={cfg.responseMaxChars ?? DEFAULT_RESPONSE_CHARS} onChange={(e) => setCfg({ responseMaxChars: Number(e.target.value) })} /></Field>
                <Field label="Allowed hosts" hint="Comma-separated, for example api.shop.example, *.shop.example. Only these hosts may be called. Empty = the base URL's host only."><input className="input" value={(cfg.allowedHosts ?? []).join(", ")} onChange={(e) => setCfg({ allowedHosts: e.target.value.split(/[\s,]+/).filter(Boolean) })} /></Field>
              </div>
            </>
          ) : null}

          {f.kind === "plugin" ? (
            <>
              {section("Plugin")}
              <div style={grid}>
                <Field label="Plugin (plugin_id)" hint={plugin?.description ?? "Plugins installed on this server."}>
                  <select className="input" value={cfg.pluginId ?? ""} onChange={(e) => setCfg({ pluginId: e.target.value, pluginFunction: "", config: Object.fromEntries((p.plugins.find((x) => x.id === e.target.value)?.settings ?? []).filter((s) => s.default !== undefined).map((s) => [s.key, s.default as string])) })}>
                    <option value="">Choose a plugin…</option>
                    {p.plugins.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                </Field>
                <Field label="Function (plugin_function)" hint="From the plugin's own manifest.">
                  <select className="input" value={cfg.pluginFunction ?? ""} disabled={!plugin} onChange={(e) => setCfg({ pluginFunction: e.target.value })}>
                    <option value="">All functions</option>
                    {plugin?.functions.map((x) => <option key={x.name} value={x.name}>{x.name}: {x.description}</option>)}
                  </select>
                </Field>
                {plugin?.needsConnection ? (
                  <Field label="Connected account (connection_ref)" hint="The account this plugin signs in with.">
                    <select className="input" value={cfg.connectionRef ?? ""} onChange={(e) => setCfg({ connectionRef: e.target.value })}>
                      <option value="">Choose…</option>
                      {library.filter((c) => !isToolType(c.type)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </Field>
                ) : null}
              </div>
              {plugin?.settings.length ? (
                <>
                  <h4 style={{ fontSize: "0.76rem", margin: "0.2rem 0 0.5rem" }}>Settings for {plugin.name}</h4>
                  <div style={grid}>
                    {plugin.settings.map((s) => {
                      const value = cfg.config?.[s.key] ?? s.default ?? "";
                      const put = (v: string) => setCfg({ config: { ...(cfg.config ?? {}), [s.key]: v } });
                      return (
                        <Field key={s.key} label={s.label} hint={s.hint}>
                          {s.type === "boolean" ? <input type="checkbox" checked={value === "true"} onChange={(e) => put(String(e.target.checked))} />
                            : s.type === "select" ? <select className="input" value={value} onChange={(e) => put(e.target.value)}>{(s.options ?? []).map((o) => <option key={o}>{o}</option>)}</select>
                            : <input className="input" type={s.type === "number" ? "number" : "text"} value={value} onChange={(e) => put(e.target.value)} />}
                        </Field>
                      );
                    })}
                  </div>
                </>
              ) : null}
            </>
          ) : null}

          {needsSecret ? (
            <>
              {section("Secret")}
              <div style={grid}>
                <Field label={secretLabel} hint={f.id ? "Leave empty to keep the saved one. Encrypted when saved; never shown again." : "Encrypted when saved; never shown again."}>
                  <input className="input" type="password" autoComplete="off" spellCheck={false} value={f.apiKey} onChange={(e) => set({ apiKey: e.target.value })} placeholder={f.id ? "•••• saved" : "Paste once"} />
                </Field>
                <Field label="or environment variable name" hint="The NAME of a variable on the server that holds the secret (for example SHOP_API_KEY). Never the secret itself."><input className="input" value={f.secretRef} onChange={(e) => set({ secretRef: e.target.value.toUpperCase() })} placeholder="SHOP_API_KEY" /></Field>
              </div>
              {f.id ? <label style={{ display: "flex", gap: "0.4rem", alignItems: "center", fontSize: "0.78rem", marginBottom: "0.8rem" }}><input type="checkbox" checked={f.clearKey} onChange={(e) => set({ clearKey: e.target.checked })} /> Remove the saved secret</label> : null}
            </>
          ) : null}

          {!f.id ? (
            <div style={grid}>
              <Field label="Access for this agent">
                <select className="input" value={f.access} onChange={(e) => set({ access: e.target.value as "read" | "write" })}>
                  <option value="read">Read only</option>
                  <option value="write">Read and write (changes wait for approval)</option>
                </select>
              </Field>
              {f.kind === "app" && !cfg.path ? <Field label="Allowed paths" hint="Comma-separated, for example /v1/orders, /v1/customers. Empty = any path."><input className="input" value={f.scope} onChange={(e) => set({ scope: e.target.value })} /></Field> : null}
            </div>
          ) : null}
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button className="btn-primary" disabled={busy === "save" || !ready} onClick={() => void save()}>{busy === "save" ? "Saving…" : f.id ? "Save tool" : "Add tool"}</button>
            <button className="btn-secondary" onClick={() => setForm(null)}>Cancel</button>
          </div>
        </div>
      ) : null}

      <DataTable head={["Tool", "Access", "Changes", "Scope", ""]} empty={grants.length ? undefined : "No tools connected. This agent works with its prompt and files only."}>
        {grants.map((g, i): ReactNode => {
          const c = library.find((x) => x.id === g.connectorId);
          if (!c) return null;
          const known = c.tools.map((t) => t.name);
          const chosen = g.functions?.length ? g.functions : known;
          const cc = c.config as ToolConfig;
          const detail = c.type === "agent" ? `asks ${p.otherAgents.find((x) => x.slug === c.target)?.name ?? c.target}` : c.type === "plugin" ? `plugin: ${p.plugins.find((x) => x.id === cc.pluginId)?.name ?? cc.pluginId}${cc.pluginFunction ? ` · ${cc.pluginFunction}` : ""}` : c.type === "app" && cc.path ? `${cc.method ?? "GET"} ${c.baseUrl}${cc.path}` : `${c.baseUrl}${c.type === "mcp" ? ` · ${cc.transport ?? "streamable_http"}` : ""}`;
          return (
            <tr key={g.connectorId}>
              <td style={tdStrong}>
                {c.name} <span className="badge badge-neutral" style={{ marginLeft: 4 }}>{TOOL_TYPE_LABEL[c.type as ToolType]}</span>
                <div style={{ fontSize: "0.68rem", fontWeight: 400, color: "var(--text-muted)" }}>{detail}{c.hasKey ? " · secret saved" : ""}</div>
                {c.notes ? <div style={{ fontSize: "0.7rem", fontWeight: 400, color: "var(--text-muted)" }}>{c.notes}</div> : null}
                {c.type === "mcp" ? (
                  <div style={{ fontSize: "0.72rem", fontWeight: 400, marginTop: 4 }}>
                    <span style={{ color: "var(--text-muted)", marginRight: 8 }}>Tool allowlist:</span>
                    {known.length ? known.map((n) => (
                      <label key={n} style={{ display: "inline-flex", gap: 4, alignItems: "center", marginRight: 10 }}>
                        <input type="checkbox" checked={chosen.includes(n)} onChange={(e) => { const next = e.target.checked ? [...chosen, n] : chosen.filter((x) => x !== n); patch(i, { functions: next.length === known.length ? [] : next }); }} />{n}
                      </label>
                    )) : <span style={{ color: "var(--text-muted)" }}>none yet: press Discover tools.</span>}
                  </div>
                ) : null}
              </td>
              <td style={td}>
                <select className="input" value={g.access} onChange={(e) => patch(i, { access: e.target.value as AgentConnector["access"], approval: e.target.value === "write" ? "human" : "auto" })}>
                  <option value="read">Read only</option>
                  <option value="write">Read and write</option>
                </select>
              </td>
              <td style={td}>
                <select className="input" value={g.approval ?? (g.access === "write" ? "human" : "auto")} onChange={(e) => patch(i, { approval: e.target.value as "auto" | "human" })} disabled={c.type === "agent"} aria-label="Calls that change something">
                  <option value="human">Need approval</option>
                  <option value="auto">Run automatically</option>
                </select>
              </td>
              <td style={td}><input className="input" value={g.scope} placeholder={c.type === "app" && !cc.path ? "/v1/orders, /v1/customers" : "Optional note"} onChange={(e) => patch(i, { scope: e.target.value })} /></td>
              <td style={{ ...td, whiteSpace: "nowrap" }}>
                <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.55rem", marginRight: 6 }} onClick={() => edit(c.id)}>Edit</button>
                <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.55rem", marginRight: 6 }} disabled={!!busy} onClick={() => void run("t" + c.id, { action: "test-tool", connectorId: c.id })}>{busy === "t" + c.id ? "Testing…" : "Test connection"}</button>
                {c.type === "mcp" ? <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.55rem", marginRight: 6 }} disabled={!!busy} onClick={() => void run("d" + c.id, { action: "discover-tool", connectorId: c.id })}>{busy === "d" + c.id ? "Looking…" : "Discover tools"}</button> : null}
                <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.55rem" }} onClick={async () => { if (await confirmDialog(`Remove the tool "${c.name}" from this agent?`)) setGrants(grants.filter((_, j) => j !== i)); }}>Remove</button>
              </td>
            </tr>
          );
        })}
      </DataTable>
      <div style={{ marginTop: "1rem" }}>
        <button className="btn-primary" disabled={!!busy} onClick={() => void run("save-tools", { action: "save-tools", tools: grants }, "Tools saved. This agent can use them from its next run.")}>Save tools</button>
      </div>
    </Panel>
  );
}
