// @vitest-environment jsdom
// Website Builder > My Websites: every website card shows its status and last change, and its ⋮ menu has Discard (draft) or Delete (published), with a question first. fetch is a stand-in.
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined, replace: () => undefined }) }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

let sites = [
  { id: "site_a", name: "Cluvex Digital Solutions", slug: "cluvex", source: "ai", status: "draft", pages: 4, updatedAt: Date.UTC(2026, 10, 23), publishedAt: null, domain: null, domainLive: false },
  { id: "site_b", name: "Live Cafe", slug: "live-cafe", source: "blank", status: "published", pages: 1, updatedAt: Date.UTC(2026, 10, 22), publishedAt: 1, domain: null, domainLive: false },
];
const calls: { url: string; method: string }[] = [];
vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const method = (init?.method ?? "GET").toUpperCase();
  calls.push({ url, method });
  if (url === "/api/websites" && method === "GET") return new Response(JSON.stringify({ ok: true, sites, limit: null, canCreate: true, blockedReason: "", templates: 3 }));
  if (method === "DELETE" && url.startsWith("/api/websites/site_")) { sites = sites.filter((s) => `/api/websites/${s.id}` !== url); return new Response(JSON.stringify({ ok: true })); }
  return new Response("{}", { status: 404 });
});

const { WebsitesHome } = await import("../websites-home");

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const settle = async (ms = 60) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const button = (name: string | RegExp) => [...document.body.querySelectorAll("button")].find((b) => (typeof name === "string" ? b.textContent === name : name.test(b.getAttribute("aria-label") ?? b.textContent ?? ""))) as HTMLButtonElement;
const menuItem = (name: string) => [...document.body.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent === name) as HTMLElement;
const openMenu = async (site: string) => { await click(button(new RegExp(`^More actions for ${site}$`))); };
const click = async (el: Element | undefined | null) => { if (!el) throw new Error("not found"); await act(async () => { (el as HTMLElement).click(); }); await settle(); };

afterEach(async () => { await act(async () => root?.unmount()); host?.remove(); root = null; host = null; calls.length = 0; });

describe("My Websites", () => {
  it("shows each site as a card with its status and last modified date", async () => {
    host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
    await act(async () => { root!.render(<WebsitesHome />); });
    await settle(100);
    expect(document.body.textContent).toContain("Website & Funnel Builder");
    expect(document.body.textContent).toContain("Active"); // the published site
    expect(document.body.textContent).toContain("Draft"); // the unpublished one
    expect(document.body.textContent).toContain("Not published yet");
    expect(document.body.textContent).toMatch(/Last modified on Nov 2[23], 2026/);
    expect(document.body.textContent).toContain("/site/live-cafe");
  });

  it("offers Discard on a draft and Delete on a published site, and removes the one that was confirmed", async () => {
    host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
    await act(async () => { root!.render(<WebsitesHome />); });
    await settle(100);
    await openMenu("Cluvex Digital Solutions");
    expect(menuItem("Discard")).toBeTruthy();
    expect(menuItem("Delete")).toBeFalsy();

    await click(menuItem("Discard"));
    expect(document.body.textContent).toContain("Discard this draft?");
    await click(button("Cancel"));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false); // cancelled: nothing deleted

    await openMenu("Cluvex Digital Solutions");
    await click(menuItem("Discard"));
    await click(button("Discard draft"));
    await settle(100);
    expect(calls.find((c) => c.method === "DELETE")!.url).toBe("/api/websites/site_a");
    expect(document.body.textContent).toContain("Draft discarded.");
    expect(document.body.textContent).not.toContain("Cluvex Digital Solutions");
    expect(document.body.textContent).toContain("Live Cafe");
  });

  it("asks about a published site in words that say it goes offline", async () => {
    sites = [{ id: "site_b", name: "Live Cafe", slug: "live-cafe", source: "blank", status: "published", pages: 1, updatedAt: 1, publishedAt: 1, domain: null, domainLive: false }];
    host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
    await act(async () => { root!.render(<WebsitesHome />); });
    await settle(100);
    await openMenu("Live Cafe");
    await click(menuItem("Delete"));
    expect(document.body.textContent).toContain("Delete website?");
    expect(document.body.textContent).toContain("goes offline right away");
  });
});
