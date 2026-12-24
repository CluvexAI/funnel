import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALLOWED_TOOLS, callRuflo, isWriteTool, resetRufloSession } from "../admin-client";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const ok = (text: unknown) => json({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: JSON.stringify(text) }] } });

beforeEach(() => { resetRufloSession(); vi.stubEnv("RUFLO_ADMIN_URL", "http://127.0.0.1:3100/"); vi.stubEnv("RUFLO_MCP_HTTP_TOKEN", "x".repeat(24)); });
afterEach(() => vi.unstubAllEnvs());

describe("allowlist", () => {
  it("has no shell, terminal, install or deploy tools", () => {
    for (const name of Object.keys(ALLOWED_TOOLS)) expect(name).not.toMatch(/terminal|shell|exec|bash|install|deploy|command|plugin/i);
  });
  it("refuses a tool that is not listed, without calling Ruflo", async () => {
    const f = vi.fn();
    const r = await callRuflo("terminal_execute", { command: "dir" }, { fetcher: f as unknown as typeof fetch });
    expect(r).toMatchObject({ ok: false, status: 400 });
    expect(f).not.toHaveBeenCalled();
  });
  it("refuses a prototype name", async () => {
    expect((await callRuflo("constructor")).ok).toBe(false);
    expect((await callRuflo("__proto__")).ok).toBe(false);
  });
  it("marks changes as writes", () => {
    expect(isWriteTool("agent_terminate")).toBe(true);
    expect(isWriteTool("memory_delete")).toBe(true);
    expect(isWriteTool("agent_list")).toBe(false);
  });
});

describe("argument checks", () => {
  const bad = async (tool: string, args: Record<string, unknown>) => { const f = vi.fn(); const r = await callRuflo(tool, args, { fetcher: f as unknown as typeof fetch }); expect(f).not.toHaveBeenCalled(); return r; };
  it("rejects missing or odd ids", async () => {
    expect(await bad("agent_terminate", {})).toMatchObject({ ok: false, status: 400 });
    expect(await bad("agent_terminate", { agentId: "a b; rm" })).toMatchObject({ ok: false, status: 400 });
  });
  it("rejects a model name with odd characters, and odd config keys", async () => {
    expect((await bad("agent_spawn", { agentType: "coder", model: "x; y" })).ok).toBe(false);
    expect((await bad("config_set", { key: "__proto__.x", value: 1 })).ok).toBe(false);
    expect((await bad("config_set", { key: "a", value: { nested: true } })).ok).toBe(false);
  });
  it("drops arguments that are not part of the tool", async () => {
    const calls: unknown[] = [];
    const f = vi.fn(async (_u: unknown, init?: RequestInit) => { calls.push(JSON.parse(String(init?.body))); return ok({ agents: [] }); });
    await callRuflo("agent_list", { includeTerminated: true, dbPath: "C:/secret.db", force: true }, { fetcher: f as unknown as typeof fetch });
    const call = calls.find((c) => (c as { method: string }).method === "tools/call") as { params: { arguments: Record<string, unknown> } };
    expect(call.params.arguments).toEqual({ includeTerminated: true });
  });
});

describe("transport", () => {
  it("says so when Ruflo is not set up", async () => {
    vi.stubEnv("RUFLO_ADMIN_URL", ""); 
    expect(await callRuflo("system_status")).toMatchObject({ ok: false, status: 503 });
  });
  it("opens the session once, sends the bearer token, and parses the text result", async () => {
    const seen: { method: string; auth: string | null; url: string }[] = [];
    const f = vi.fn(async (url: unknown, init?: RequestInit) => { seen.push({ method: JSON.parse(String(init?.body)).method, auth: new Headers(init?.headers).get("authorization"), url: String(url) }); return ok({ agents: [{ agentId: "a1" }] }); });
    const a = await callRuflo("agent_list", {}, { fetcher: f as unknown as typeof fetch });
    await callRuflo("agent_list", {}, { fetcher: f as unknown as typeof fetch });
    expect(a).toEqual({ ok: true, data: { agents: [{ agentId: "a1" }] } });
    expect(seen.map((s) => s.method)).toEqual(["initialize", "tools/call", "tools/call"]);
    expect(seen.every((s) => s.auth === `Bearer ${"x".repeat(24)}` && s.url === "http://127.0.0.1:3100/mcp")).toBe(true);
  });
  it("reports a tool that says success:false", async () => {
    const f = vi.fn(async () => ok({ success: false, error: "Agent not found" }));
    expect(await callRuflo("agent_terminate", { agentId: "zz" }, { fetcher: f as unknown as typeof fetch })).toEqual({ ok: false, error: "Agent not found", status: 400 });
  });
  it("explains an unreachable service and a refused token", async () => {
    const down = vi.fn(async () => { throw new TypeError("fetch failed"); });
    expect(await callRuflo("system_status", {}, { fetcher: down as unknown as typeof fetch })).toMatchObject({ ok: false, status: 503, error: expect.stringContaining("not running") });
    resetRufloSession();
    const denied = vi.fn(async () => json({}, 401));
    expect(await callRuflo("system_status", {}, { fetcher: denied as unknown as typeof fetch })).toMatchObject({ ok: false, status: 502, error: expect.stringContaining("token") });
  });
});
