// A small MCP client (streamable HTTP) for GMB Everywhere. One short session per use: initialize, then the calls. The address is fixed, never taken from input.

import { GMBE_MCP_URL } from "./oauth";

export class GmbeAuthError extends Error {}
type F = typeof fetch;
type Rpc = { result?: Record<string, unknown>; error?: { message?: string }; id?: number };
export type Call = (method: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>>;
export interface ToolInfo { name: string; description: string; readOnly: boolean; required: string[]; schema: Record<string, unknown> }

async function readRpc(res: Response, id: number): Promise<Rpc> {
  const text = await res.text();
  if ((res.headers.get("content-type") ?? "").includes("text/event-stream")) {
    for (const line of text.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      try { const j = JSON.parse(line.slice(5)) as Rpc; if (j.id === id || j.id === undefined) return j; } catch { /* next line */ }
    }
    throw new Error("GMB Everywhere sent no answer.");
  }
  try { return JSON.parse(text) as Rpc; } catch { throw new Error("GMB Everywhere did not answer with JSON."); }
}

export async function withGmbe<T>(accessToken: string, fn: (call: Call) => Promise<T>, f: F = fetch): Promise<T> {
  const post = async (body: Record<string, unknown>, session: string | null) => {
    const res = await f(GMBE_MCP_URL, {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(40_000),
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${accessToken}`, ...(session ? { "mcp-session-id": session } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", ...body }),
    });
    if (res.status === 401 || res.status === 403) throw new GmbeAuthError("GMB Everywhere asked to sign in again.");
    if (!res.ok) throw new Error(`GMB Everywhere answered ${res.status}.`);
    return { res, json: typeof body.id === "number" ? await readRpc(res, body.id) : null };
  };
  const init = await post({ id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "cluvex-ai-audit", version: "1" } } }, null);
  if (init.json?.error) throw new Error(init.json.error.message ?? "GMB Everywhere refused to start.");
  const session = init.res.headers.get("mcp-session-id");
  await post({ method: "notifications/initialized" }, session).catch(() => undefined);
  let n = 1;
  return fn(async (method, params = {}) => {
    const r = await post({ id: ++n, method, params }, session);
    if (r.json?.error) throw new Error(r.json.error.message ?? `${method} failed.`);
    return r.json?.result ?? {};
  });
}

export async function listTools(accessToken: string, f: F = fetch): Promise<ToolInfo[]> {
  return withGmbe(accessToken, async (call) => {
    const out: ToolInfo[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 5; page++) {
      const r = (await call("tools/list", cursor ? { cursor } : {})) as { tools?: { name?: string; description?: string; inputSchema?: Record<string, unknown>; annotations?: { readOnlyHint?: boolean } }[]; nextCursor?: string };
      for (const t of r.tools ?? []) {
        if (!t.name) continue;
        const schema = t.inputSchema && typeof t.inputSchema === "object" ? t.inputSchema : { type: "object", properties: {} };
        out.push({ name: t.name, description: String(t.description ?? "").slice(0, 600), readOnly: t.annotations?.readOnlyHint === true, required: Array.isArray((schema as { required?: unknown }).required) ? ((schema as { required: unknown[] }).required.filter((x) => typeof x === "string") as string[]) : [], schema });
      }
      cursor = r.nextCursor;
      if (!cursor) break;
    }
    return out;
  }, f);
}

export async function callTool(accessToken: string, name: string, args: Record<string, unknown>, f: F = fetch): Promise<{ ok: boolean; text: string }> {
  return withGmbe(accessToken, async (call) => {
    const r = (await call("tools/call", { name, arguments: args })) as { content?: { type?: string; text?: string }[]; isError?: boolean };
    const text = (r.content ?? []).map((b) => (b.type === "text" ? b.text ?? "" : "")).join("\n").trim();
    return { ok: !r.isError, text };
  }, f);
}
