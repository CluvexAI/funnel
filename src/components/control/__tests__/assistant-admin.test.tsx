// @vitest-environment jsdom
// The admin screen: numbers from the server, and a switch sends the right change.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AssistantAdmin } from "../assistant-admin";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const counts = { chat: 0, tool: 0, refused: 0, errors: 0, tokensIn: 0, tokensOut: 0, costUsd: 0 };
const data = {
  ok: true, enabled: true,
  plans: { trial: { daily: 10, monthly: 0, enabled: true, custom: false }, active: { daily: 50, monthly: 1000, enabled: true, custom: true } },
  overrides: [{ ws: "rs_1", name: "Asha", daily: 40, expiresAt: null, reason: "launch", setBy: "admin@x", setAt: 1 }],
  usage: { today: { ...counts, chat: 12 }, month: { ...counts, chat: 90, refused: 4, errors: 2, costUsd: 1.234 }, activeToday: 3 },
  resellers: [{ ws: "rs_1", name: "Asha", email: "asha@x.in", plan: "active", chat: 40, today: 7, tool: 5, refused: 1, errors: 0, costUsd: 0.5, lastDay: "2026-12-28", override: true }],
  company: null,
  access: {
    apps: [{ key: "lead-finder", name: "Lead Finder", on: true, openable: true }],
    library: [{ key: "ugc", name: "UGC Ads", on: false, openable: true }, { key: "soon", name: "Later tool", on: false, openable: false }],
    tools: [{ name: "find_leads", label: "Find leads", note: "Searches", on: true }],
  },
  audit: [{ id: "a1", at: 1, actorEmail: "admin@x", action: "assistant.plan", targetId: "trial", reason: "Changed" }],
};
const mounted: Root[] = [];
let posts: Record<string, unknown>[] = [];

beforeEach(() => {
  posts = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") { posts.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json" } }); }
    return new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); while (mounted.length) act(() => mounted.pop()?.unmount()); document.body.innerHTML = ""; });

async function show() {
  const host = document.createElement("div"); document.body.appendChild(host);
  const root = createRoot(host); mounted.push(root);
  act(() => root.render(<AssistantAdmin />));
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return host;
}
const tab = (h: HTMLElement, name: string) => act(() => ([...h.querySelectorAll('[role="tab"]')].find((b) => b.textContent === name) as HTMLButtonElement).click());

describe("AssistantAdmin", () => {
  it("shows the numbers, the cost as an estimate, and the order limits are checked in", async () => {
    const h = await show();
    expect(h.textContent).toContain("Messages today");
    expect(h.textContent).toContain("12");
    expect(h.textContent).toContain("$1.23");
    expect(h.textContent).toContain("never what a reseller wrote");
    expect(h.textContent).toContain("then their plan, then the default");
  });

  it("lists the plan limits and the resellers with their usage against the limit", async () => {
    const h = await show();
    tab(h, "Plan limits");
    expect(h.textContent).toContain("Free trial");
    expect(h.textContent).toContain("Using the default until you save a value.");
    expect(h.textContent).toContain("1000");
    tab(h, "Resellers");
    expect(h.textContent).toContain("Asha");
    expect(h.textContent).toContain("7 / 50");
    expect(h.textContent).toContain("Overrides in force");
    expect(h.textContent).toContain("launch");
  });

  it("turning a Tool Library tool on, an app off and an assistant tool off each send the change", async () => {
    const h = await show();
    tab(h, "Access");
    const sw = (label: string) => h.querySelector(`[role="switch"][aria-label="${label}"]`) as HTMLButtonElement;
    await act(async () => { sw("UGC Ads for the assistant").click(); });
    await act(async () => { sw("Lead Finder for the assistant").click(); });
    await act(async () => { sw("Find leads for the assistant").click(); });
    expect(posts).toEqual([
      expect.objectContaining({ action: "set-access", kind: "library", key: "ugc", on: true }),
      expect.objectContaining({ action: "set-access", kind: "apps", key: "lead-finder", on: false }),
      expect.objectContaining({ action: "set-access", kind: "tools", key: "find_leads", on: false }),
    ]);
    expect(h.textContent).toContain("Soon"); // a tool with nothing to open has no switch
    expect(sw("Later tool for the assistant")).toBeNull();
  });

  it("shows the audit log", async () => {
    const h = await show();
    tab(h, "Audit log");
    expect(h.textContent).toContain("admin@x");
    expect(h.textContent).toContain("plan");
  });
});
