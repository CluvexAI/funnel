// @vitest-environment jsdom
// The Ideal Customer Persona page: needs the form filled, shows the cost, shows a made set with its assumptions, and says plainly when it fails.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { IdealPersonaApp } from "../ideal-persona-app";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const persona = {
  name: "Priya, the busy professional", tagline: "I have no time", whoTheyAre: "A marketing manager who wants straighter teeth.",
  demographics: { age: "30-40", role: "Manager", income: "", location: "Pune", household: "" },
  goals: ["A straighter smile"], pains: ["Long treatment"], triggers: [], objections: ["Price"], channels: ["Instagram"],
  messaging: { headline: "Straighter in months", hooks: [], proof: [], avoid: [] }, notAFit: [],
};
const made = { id: "ip_0123456789", createdAt: 1_700_000_000_000, input: { businessName: "Bright Dental", market: "Pune" }, personas: [persona], assumptions: ["You serve adults only"] };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const mounted: Root[] = [];
let posts: Record<string, unknown>[] = [];
let postReply: { status: number; body: unknown };

beforeEach(() => {
  posts = [];
  postReply = { status: 200, body: { ok: true, set: made } };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/api/ideal-persona") && init?.method === "POST") { posts.push(JSON.parse(String(init.body))); return json(postReply.body, postReply.status); }
    if (url.endsWith("/api/ideal-persona")) return json({ ok: true, sets: [], price: 2, balance: 10 });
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
  act(() => root.render(<IdealPersonaApp />));
  await tick();
  return host;
}
const field = (host: HTMLElement, id: string) => host.querySelector(`#${id}`) as HTMLInputElement & HTMLTextAreaElement & HTMLSelectElement;
const create = (host: HTMLElement) => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Create personas") || b.textContent === "Writing…") as HTMLButtonElement;
function type(el: HTMLElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
function fill(host: HTMLElement) {
  type(field(host, "ip-name"), "Bright Dental");
  type(field(host, "ip-offer"), "Whitening and braces for adults who want a straighter smile.");
  type(field(host, "ip-market"), "Pune");
}

describe("IdealPersonaApp", () => {
  it("keeps the button off until the form is filled, and shows the cost for the number asked", async () => {
    const host = await show();
    expect(create(host).disabled).toBe(true);
    fill(host);
    expect(create(host).disabled).toBe(false);
    expect(host.textContent).toContain("4 credits · 10 left");
    type(field(host, "ip-count"), "3");
    expect(host.textContent).toContain("6 credits · 10 left");
  });

  it("sends the form and shows the persona and what was assumed", async () => {
    const host = await show();
    fill(host);
    act(() => { create(host).click(); });
    await tick();
    expect(host.querySelector('article[aria-label^="Persona 1: Priya"]')).not.toBeNull();
    expect(posts).toEqual([expect.objectContaining({ businessName: "Bright Dental", market: "Pune", count: 2 })]);
    expect(host.textContent).toContain("Straighter in months");
    expect(host.textContent).toContain("You serve adults only");
  });

  it("says plainly when the personas could not be written", async () => {
    postReply = { status: 503, body: { ok: false, error: "The persona writer is not set up yet." } };
    const host = await show();
    fill(host);
    act(() => { create(host).click(); });
    await tick();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("The persona writer is not set up yet.");
    expect(host.querySelector("article")).toBeNull();
    expect(create(host).disabled).toBe(false);
  });
});
