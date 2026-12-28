// @vitest-environment jsdom
// "My MCP servers" in the AI Coding Agent: add, switch off and remove, and that a key is sent once and never shown again.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { McpServers } from "../mcp-servers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Root[] = [];
const calls: { method: string; url: string; body?: Record<string, unknown> }[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
let servers: { id: string; name: string; url: string; hasKey: boolean; enabled: boolean }[];
let refuse = "";

beforeEach(() => {
  calls.length = 0;
  refuse = "";
  servers = [{ id: "m_0123456789", name: "docs", url: "https://mcp.example.com/mcp", hasKey: true, enabled: true }];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.endsWith("/api/ai-coding/mcp") && method === "GET") return json({ ok: true, servers });
    if (url.endsWith("/api/ai-coding/mcp") && method === "POST") {
      if (refuse) return json({ ok: false, error: refuse }, 400);
      servers = [...servers, { id: "m_aaaaaaaaaa", name: "crm", url: "https://crm.example.com/", hasKey: true, enabled: true }];
      return json({ ok: true, server: servers[1] }, 201);
    }
    if (method === "PATCH") { servers = servers.map((s) => ({ ...s, enabled: JSON.parse(String(init?.body)).enabled })); return json({ ok: true }); }
    if (method === "DELETE") { servers = []; return json({ ok: true }); }
    return json({ ok: false }, 404);
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  while (mounted.length) act(() => mounted.pop()?.unmount());
  document.body.innerHTML = "";
});

const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function show() {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push(root);
  act(() => root.render(<McpServers />));
  await tick();
  return host;
}
const button = (host: HTMLElement, label: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(label)) as HTMLButtonElement;
const input = (host: HTMLElement, label: string) => host.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
function type(el: HTMLInputElement, value: string) {
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
}

describe("My MCP servers", () => {
  it("starts closed and lists a server without its key when opened", async () => {
    const host = await show();
    expect(host.textContent).toContain("My MCP servers (1)");
    expect(host.textContent).not.toContain("mcp.example.com");
    act(() => button(host, "My MCP servers").click());
    expect(host.textContent).toContain("docs");
    expect(host.textContent).toContain("mcp.example.com · key saved");
    expect(host.textContent).not.toContain("https://");
  });

  it("adds a server with a key, sends the key once and clears the form", async () => {
    const host = await show();
    act(() => button(host, "My MCP servers").click());
    act(() => button(host, "Add a server").click());
    type(input(host, "Server name"), "crm");
    type(input(host, "Server address"), "https://crm.example.com/");
    type(input(host, "Key (optional)"), "tok-123");
    expect(input(host, "Key (optional)").type).toBe("password");
    await act(async () => { button(host, "Add").click(); });
    await tick();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ name: "crm", url: "https://crm.example.com/", secret: "tok-123" });
    expect(host.textContent).toContain("Added.");
    expect(host.textContent).not.toContain("tok-123");
    expect(host.querySelector("input[aria-label='Server name']")).toBeNull();
  });

  it("shows the server's refusal and keeps the form", async () => {
    refuse = "That address is inside a network";
    const host = await show();
    act(() => button(host, "My MCP servers").click());
    act(() => button(host, "Add a server").click());
    type(input(host, "Server name"), "mac");
    type(input(host, "Server address"), "https://my-mac.tailnet/mcp");
    await act(async () => { button(host, "Add").click(); });
    await tick();
    expect(host.textContent).toContain("That address is inside a network");
    expect(input(host, "Server name").value).toBe("mac");
  });

  it("switches a server off and removes it", async () => {
    const host = await show();
    act(() => button(host, "My MCP servers").click());
    await act(async () => { button(host, "Switch off").click(); });
    await tick();
    expect(calls.find((c) => c.method === "PATCH")).toMatchObject({ url: "/api/ai-coding/mcp/m_0123456789", body: { enabled: false } });
    expect(host.textContent).toContain("Switch on");
    await act(async () => { button(host, "Remove").click(); });
    await tick();
    expect(host.textContent).toContain("Removed docs and its key.");
    expect(host.textContent).toContain("None yet.");
  });
});
