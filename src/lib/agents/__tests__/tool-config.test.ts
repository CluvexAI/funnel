// The configuration of each kind of tool: validation, {{arg}} templates, JSONPath, auth types, endpoint tools, plugins, SSE, and agent-to-agent delegation.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "agent-tool-config-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");
process.env.TEST_BEARER = "bearer-secret";

const cfgLib = await import("../tool-config");
const store = await import("../store");
const defs = await import("../tool-defs");
const tools = await import("../tools");
const plugins = await import("../plugins");

const admin = { id: "a1", email: "admin@example.com" };
const A = "ai-ads-create-ad";
const B = "ai-ads-promote";
const lookup = async () => ["93.184.216.34"];
const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init });
const connector = (input: Record<string, unknown>) => { const r = store.saveConnector({ secretRef: "", ...input } as never, admin); if (!r.ok) throw new Error(r.error); return r.connector; };
const grant = (slug: string, list: unknown[]) => { const r = store.setAgentTools(slug, list, admin); if (!r.ok) throw new Error(r.error); };

describe("cleaning a tool's configuration", () => {
  it("keeps only valid fields for each kind", () => {
    expect(cfgLib.sanitizeToolConfig("agent", { passContext: "everything", maxDepth: 9, returnMode: "xml", inputMapping: "" })).toEqual({ inputMapping: "{{task}}", passContext: "none", maxDepth: 3, returnMode: "text" });
    expect(cfgLib.sanitizeToolConfig("agent", { passContext: "full", maxDepth: 0, returnMode: "json" })).toMatchObject({ passContext: "full", maxDepth: 1, returnMode: "json" });
    const mcp = cfgLib.sanitizeToolConfig("mcp", { transport: "carrier-pigeon", authType: "oauth9", headers: [{ name: "X-Region", value: "eu" }, { name: "Host", value: "evil" }, { name: "Cookie", value: "x" }, { name: "bad name", value: "x" }], prefix: "My Docs!" });
    expect(mcp).toMatchObject({ transport: "streamable_http", authType: "none", prefix: "my_docs" });
    expect(mcp.headers).toEqual([{ name: "X-Region", value: "eu" }]);
    const app = cfgLib.sanitizeToolConfig("app", { method: "trace", path: "//evil/x", responseMaxChars: 999999, allowedHosts: "https://API.Shop.example/x, *.Shop.example, bad_host!" });
    expect(app).toMatchObject({ method: "GET", path: "", responseMaxChars: cfgLib.MAX_RESPONSE_CHARS, allowedHosts: ["api.shop.example", "*.shop.example"] });
    expect(cfgLib.sanitizeToolConfig("app", { path: "/orders/{{id}}", method: "post" })).toMatchObject({ path: "/orders/{{id}}", method: "POST", responseMaxChars: cfgLib.DEFAULT_RESPONSE_CHARS });
    expect(cfgLib.sanitizeToolConfig("plugin", { pluginId: "calculator", config: { decimals: 3, "bad key": "x" } }).config).toEqual({ decimals: "3" });
  });

  it("is stored on the connector and never holds a secret field", () => {
    const c = connector({ type: "app", name: "Orders", baseUrl: "https://api.shop.example/v1", config: { authType: "api_key", authName: "X-Key", apiKey: "leak-me", path: "/orders" } });
    expect(c.config).toMatchObject({ authType: "api_key", authName: "X-Key", path: "/orders" });
    expect(JSON.stringify(c.config)).not.toContain("leak-me");
  });
});

describe("{{arg}} templates", () => {
  it("finds the arguments, encodes the path, and keeps types in a JSON body", () => {
    expect(cfgLib.templateArgs("/o/{{id}}", '{"a":"{{name}}","b":"{{id}}"}')).toEqual(["id", "name"]);
    expect(cfgLib.fillPath("/o/{{id}}/x", { id: "a/b?c" })).toBe("/o/a%2Fb%3Fc/x");
    expect(cfgLib.fillBody('{"qty":"{{qty}}","note":"for {{who}}","tags":"{{tags}}"}', { qty: 3, who: "Rosa", tags: ["a", "b"] })).toEqual({ json: { qty: 3, note: "for Rosa", tags: ["a", "b"] } });
    expect(cfgLib.fillBody("Hello {{who}}", { who: "Rosa" })).toEqual({ text: "Hello Rosa" });
  });
});

describe("JSONPath", () => {
  const data = { data: { items: [{ name: "a", tags: ["x", "y"] }, { name: "b", tags: [] }], total: 2 }, "odd-key": 1 };
  it("reads dots, indexes, brackets and wildcards", () => {
    expect(cfgLib.jsonPath(data, "$.data.total")).toBe(2);
    expect(cfgLib.jsonPath(data, "$.data.items[0].name")).toBe("a");
    expect(cfgLib.jsonPath(data, "$.data.items[*].name")).toEqual(["a", "b"]);
    expect(cfgLib.jsonPath(data, "$['odd-key']")).toBe(1);
    expect(cfgLib.jsonPath(data, "$.data.items[0].tags[1]")).toBe("y");
    expect(cfgLib.jsonPath(data, "$.nothing.here")).toBeUndefined();
    expect(cfgLib.jsonPath(data, "$.data.items[5]")).toBeUndefined();
    expect(cfgLib.jsonPath(data, "$")).toBe(data);
    expect(tools.shapeResponse(JSON.stringify(data), "$.data.items[*].name", 100)).toBe('["a","b"]');
    expect(tools.shapeResponse("x".repeat(50), undefined, 10)).toContain("[cut at 10 characters]");
  });
  it("matches hosts exactly or by wildcard", () => {
    expect(cfgLib.hostAllowed("api.shop.example", ["api.shop.example"])).toBe(true);
    expect(cfgLib.hostAllowed("a.shop.example", ["*.shop.example"])).toBe(true);
    expect(cfgLib.hostAllowed("shop.example", ["*.shop.example"])).toBe(false);
    expect(cfgLib.hostAllowed("evil.example", ["api.shop.example"])).toBe(false);
    expect(cfgLib.hostAllowed("anything.example", [])).toBe(true);
  });
});

describe("an external app endpoint", () => {
  it("fills the template, signs in by each auth type, shapes the answer, and keeps to its allowed hosts", async () => {
    const c = connector({ type: "app", name: "Order lookup", baseUrl: "https://api.shop.example/v1", notes: "Finds an order", secretRef: "TEST_BEARER", config: { authType: "bearer", path: "/orders/{{id}}", method: "GET", queryParams: [{ name: "expand", value: "{{what}}" }], headers: [{ name: "X-Tenant", value: "t-{{id}}" }], responsePath: "$.order.status", responseMaxChars: 50 } });
    grant(A, [{ connectorId: c.id, access: "read", scope: "" }]);
    const d = defs.connectorToolDefsFor(A)[0];
    expect(d.name).toBe("order_lookup");
    expect(d.inputSchema).toMatchObject({ required: ["id", "what"] });
    expect(d.readOnly).toBe(true);
    const seen: { url: string; headers: Headers }[] = [];
    const fetchImpl = (async (url: URL, init?: RequestInit) => { seen.push({ url: String(url), headers: new Headers(init?.headers) }); return json({ order: { status: "shipped" } }); }) as unknown as typeof fetch;
    const out = await tools.executeTool(A, "order_lookup", { id: "A/1", what: "items" }, { fetchImpl, lookup });
    expect(out).toMatchObject({ ok: true, text: "shipped" });
    expect(seen[0].url).toBe("https://api.shop.example/v1/orders/A%2F1?expand=items");
    expect(seen[0].headers.get("authorization")).toBe("Bearer bearer-secret");
    expect(seen[0].headers.get("x-tenant")).toBe("t-A/1");

    const variants: [Record<string, unknown>, (s: { url: string; headers: Headers }) => unknown, unknown][] = [
      [{ authType: "api_key", authName: "X-Key", authIn: "header" }, (s) => s.headers.get("x-key"), "bearer-secret"],
      [{ authType: "api_key", authName: "key", authIn: "query" }, (s) => new URL(s.url).searchParams.get("key"), "bearer-secret"],
      [{ authType: "basic", authUser: "rosa" }, (s) => s.headers.get("authorization"), "Basic " + Buffer.from("rosa:bearer-secret").toString("base64")],
      [{ authType: "header", authName: "X-Token" }, (s) => s.headers.get("x-token"), "bearer-secret"],
    ];
    for (const [auth, pick, want] of variants) {
      const c2 = connector({ type: "app", name: `V ${JSON.stringify(auth)}`.slice(0, 40), baseUrl: "https://api.shop.example/v1", secretRef: "TEST_BEARER", config: { path: "/ping", ...auth } });
      grant(A, [{ connectorId: c2.id, access: "read", scope: "" }]);
      seen.length = 0;
      await tools.executeTool(A, defs.connectorToolDefsFor(A)[0].name, {}, { fetchImpl, lookup });
      expect(pick(seen[0]), JSON.stringify(auth)).toBe(want);
    }

    // a host off the allow-list is refused before anything is sent
    const c3 = connector({ type: "app", name: "Offlist", baseUrl: "https://api.shop.example/v1", config: { path: "/x", allowedHosts: ["other.example"] } });
    grant(A, [{ connectorId: c3.id, access: "read", scope: "" }]);
    seen.length = 0;
    expect((await tools.executeTool(A, "offlist", {}, { fetchImpl, lookup })).text).toMatch(/not on this tool's allowed hosts/);
    expect(seen).toHaveLength(0);
    store.setAgentTools(A, [], admin);
  });

  it("sends a POST body from the template, and queues it for approval unless set to automatic", async () => {
    const c = connector({ type: "app", name: "Create order", baseUrl: "https://api.shop.example/v1", config: { path: "/orders", method: "POST", bodyTemplate: '{"item":"{{item}}","qty":"{{qty}}"}' } });
    const bodies: string[] = [];
    const fetchImpl = (async (_u: URL, init?: RequestInit) => { bodies.push(String(init?.body)); return json({ id: 9 }); }) as unknown as typeof fetch;
    grant(A, [{ connectorId: c.id, access: "write", scope: "" }]);
    expect((await tools.executeTool(A, "create_order", { item: "cake", qty: 2 }, { fetchImpl, lookup })).queued).toBe(true);
    expect(bodies).toHaveLength(0);
    grant(A, [{ connectorId: c.id, access: "write", scope: "", approval: "auto" }]);
    expect((await tools.executeTool(A, "create_order", { item: "cake", qty: 2 }, { fetchImpl, lookup })).ok).toBe(true);
    expect(JSON.parse(bodies[0])).toEqual({ item: "cake", qty: 2 });
    store.setAgentTools(A, [], admin);
  });

  it("gets an OAuth2 client-credentials token once and reuses it", async () => {
    const c = connector({ type: "app", name: "Oauth app", baseUrl: "https://api.shop.example/v1", secretRef: "TEST_BEARER", config: { authType: "oauth2", oauthTokenUrl: "https://auth.shop.example/token", oauthClientId: "cid", oauthScope: "read", allowedHosts: ["api.shop.example", "auth.shop.example"], path: "/me" } });
    grant(A, [{ connectorId: c.id, access: "read", scope: "" }]);
    let tokenCalls = 0;
    const auths: (string | null)[] = [];
    const fetchImpl = (async (url: URL, init?: RequestInit) => {
      if (String(url).includes("/token")) { tokenCalls++; expect(String(init?.body)).toContain("grant_type=client_credentials"); expect(String(init?.body)).toContain("client_secret=bearer-secret"); return json({ access_token: "tok-1", expires_in: 3600 }); }
      auths.push(new Headers(init?.headers).get("authorization"));
      return json({ ok: 1 });
    }) as unknown as typeof fetch;
    await tools.executeTool(A, "oauth_app", {}, { fetchImpl, lookup });
    await tools.executeTool(A, "oauth_app", {}, { fetchImpl, lookup });
    expect(tokenCalls).toBe(1);
    expect(auths).toEqual(["Bearer tok-1", "Bearer tok-1"]);
    store.setAgentTools(A, [], admin);
  });
});

describe("plugins", () => {
  it("lists manifests, and runs the calculator, date and web reader", async () => {
    expect(plugins.pluginManifests().map((p) => p.id)).toEqual(["datetime", "calculator", "web-reader", "web-search", "places-lookup", "seo-metrics", "cluvex-crm", "seo-data", "lc-wikipedia", "lc-weather", "lc-unit-converter", "lc-text-stats"]);
    expect(plugins.calculate("(1200 * 0.18) + 50")).toBe(266);
    expect(plugins.calculate("2^3^2")).toBe(512);
    expect(() => plugins.calculate("process.exit()")).toThrow();
    expect(() => plugins.calculate("1/0")).toThrow();

    const calc = connector({ type: "plugin", name: "Calc", config: { pluginId: "calculator", config: { decimals: "1" } } });
    const clock = connector({ type: "plugin", name: "Clock", config: { pluginId: "datetime", pluginFunction: "days_between" } });
    const reader = connector({ type: "plugin", name: "Reader", config: { pluginId: "web-reader", config: { allowedHosts: "example.com", maxChars: "200" } } });
    grant(A, [calc, clock, reader].map((c) => ({ connectorId: c.id, access: "read", scope: "" })));
    expect(defs.connectorToolDefsFor(A).map((d) => d.name)).toEqual(["calc__calculate", "clock__days_between", "reader__read_page"]);
    expect(await tools.executeTool(A, "calc__calculate", { expression: "10/3" })).toMatchObject({ ok: true, text: "3.3" });
    expect(await tools.executeTool(A, "clock__days_between", { from: "2026-01-01", to: "2026-01-31" })).toMatchObject({ ok: true, text: "30" });
    expect((await tools.executeTool(A, "calc__calculate", { expression: "abc" })).ok).toBe(false);
    const fetchImpl = (async () => new Response("<html><head><title>x</title></head><body><script>bad()</script><h1>Hello</h1> <p>World &amp; more text. " + "long ".repeat(100) + "</p></body></html>")) as unknown as typeof fetch;
    const page = await tools.executeTool(A, "reader__read_page", { url: "https://example.com/a" }, { fetchImpl, lookup });
    expect(page.ok).toBe(true);
    expect(page.text.startsWith("Hello World & more")).toBe(true);
    expect(page.text.length).toBe(200); // cut at the configured limit, so a long page cannot flood the agent
    expect((await tools.executeTool(A, "reader__read_page", { url: "https://other.example/a" }, { fetchImpl, lookup })).text).toMatch(/not on the allowed list/);
    expect((await tools.testToolConnector(calc)).ok).toBe(true);
    store.setAgentTools(A, [], admin);
  });
});

describe("MCP over SSE, and stdio", () => {
  it("negotiates the endpoint on the stream, posts messages and reads the answers from the stream", async () => {
    const c = connector({ type: "mcp", name: "Old style", baseUrl: "https://mcp.example.com/sse", config: { transport: "sse", authType: "bearer" }, secretRef: "TEST_BEARER" });
    const enc = new TextEncoder();
    let write!: (s: string) => void;
    const posts: { url: string; auth: string | null; method: string }[] = [];
    const fetchImpl = (async (url: URL, init?: RequestInit) => {
      if (init?.method === "GET") {
        const stream = new ReadableStream<Uint8Array>({ start(ctrl) { write = (s) => ctrl.enqueue(enc.encode(s)); write("event: endpoint\ndata: /messages?session=s1\n\n"); } });
        return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
      }
      const body = JSON.parse(String(init?.body)) as { id?: number; method: string };
      posts.push({ url: String(url), auth: new Headers(init?.headers).get("authorization"), method: body.method });
      if (typeof body.id === "number") {
        const result = body.method === "tools/list" ? { tools: [{ name: "ping", description: "Pings", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } }] } : {};
        queueMicrotask(() => write(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: body.id, result })}\n\n`));
      }
      return new Response(null, { status: 202 });
    }) as unknown as typeof fetch;
    const found = await tools.discoverMcpTools(c, { fetchImpl, lookup });
    expect(found.map((t) => t.name)).toEqual(["ping"]);
    expect(posts.map((x) => x.method)).toEqual(["initialize", "notifications/initialized", "tools/list"]);
    expect(posts[0].url).toBe("https://mcp.example.com/messages?session=s1");
    expect(posts[0].auth).toBe("Bearer bearer-secret");
  });

  it("refuses stdio everywhere, because the hosted server cannot start programs", async () => {
    const c = connector({ type: "mcp", name: "Local", baseUrl: "https://mcp.example.com/", config: { transport: "stdio" } });
    expect(c.config?.transport).toBe("stdio");
    expect((await tools.testToolConnector(c, { lookup })).message).toMatch(/cannot start programs/);
    grant(A, [{ connectorId: c.id, access: "read", scope: "" }]);
    expect(defs.connectorToolDefsFor(A)).toEqual([]);
    store.setAgentTools(A, [], admin);
  });
});

describe("an internal AI agent as a tool", () => {
  const reply = (text: string) => (async () => json({ content: [{ type: "text", text }], usage: { input_tokens: 1, output_tokens: 1 } })) as unknown as typeof fetch;

  it("maps arguments into the other agent's input, passes the chosen context, and can return JSON", async () => {
    const c = connector({ type: "agent", name: "Offer writer", target: B, notes: "Writes offers", config: { inputMapping: "Write an offer for {{business}} in {{city}}.", passContext: "summary", returnMode: "json" } });
    grant(A, [{ connectorId: c.id, access: "read", scope: "" }]);
    const d = defs.connectorToolDefsFor(A)[0];
    expect(d.inputSchema).toMatchObject({ required: ["business", "city"] });
    let seen = "";
    const fetchImpl = (async (_u: unknown, init?: RequestInit) => { seen = String(init?.body); return json({ content: [{ type: "text", text: '```json\n{"offer":"10% off"}\n```' }], usage: { input_tokens: 1, output_tokens: 1 } }); }) as unknown as typeof fetch;
    const out = await tools.executeTool(A, d.name, { business: "Rosa's Bakery", city: "Pune" }, { fetchImpl, conversation: [{ role: "user", content: "Make me an ad for my bakery" }] });
    expect(out).toMatchObject({ ok: true, text: '{"offer":"10% off"}' });
    const user = (JSON.parse(seen) as { messages: { content: string }[] }).messages[0].content;
    expect(user).toContain("Context: the original request was: Make me an ad for my bakery");
    expect(user).toContain("Write an offer for Rosa's Bakery in Pune.");
    expect(user).toContain("valid JSON");
    expect((await tools.executeTool(A, d.name, { business: "x", city: "y" }, { fetchImpl: reply("not json") })).text).toMatch(/valid JSON/);
    store.setAgentTools(A, [], admin);
  });

  it("builds the context text: none, summary or the full conversation", () => {
    const convo = [{ role: "user", content: "First ask" }, { role: "assistant", content: [{ type: "text", text: "Working on it" }] }, { role: "user", content: [{ type: "tool_result", content: "tool said hi" }] }];
    expect(tools.contextFor("none", convo)).toBe("");
    expect(tools.contextFor("summary", convo)).toContain("First ask");
    expect(tools.contextFor("summary", convo)).not.toContain("Working on it");
    const full = tools.contextFor("full", convo);
    expect(full).toContain("Assistant: Working on it");
    expect(full).toContain("tool said hi");
  });

  it("stops at the depth limit and refuses an agent that is already in the chain", async () => {
    const c = connector({ type: "agent", name: "Promoter", target: B, config: { maxDepth: 1 } });
    grant(A, [{ connectorId: c.id, access: "read", scope: "" }]);
    const name = defs.connectorToolDefsFor(A)[0].name;
    expect((await tools.executeTool(A, name, { task: "x" }, { fetchImpl: reply("ok") })).ok).toBe(true);
    expect((await tools.executeTool(A, name, { task: "x" }, { fetchImpl: reply("ok"), depth: 1 })).text).toMatch(/depth limit/);
    const c2 = connector({ type: "agent", name: "Promoter 2", target: B, config: { maxDepth: 3 } });
    grant(A, [{ connectorId: c2.id, access: "read", scope: "" }]);
    expect((await tools.executeTool(A, defs.connectorToolDefsFor(A)[0].name, { task: "x" }, { fetchImpl: reply("ok"), trail: [A, B] })).text).toMatch(/would loop/);
    store.setAgentTools(A, [], admin);
  });
});
