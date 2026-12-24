// @vitest-environment jsdom
// The AI Coding Agent screen, against a pretend server: what it shows when the tool is off, how a run is shown while it streams,
// what a refused run looks like, and that the preview cannot reach the Cluvex page.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AiCodingScreen } from "../ai-coding-screen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Root[] = [];
const calls: { method: string; url: string; body?: unknown }[] = [];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const stream = (lines: object[]) =>
  new Response(new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode(lines.map((l) => JSON.stringify(l)).join("\n") + "\n")); c.close(); } }), { headers: { "content-type": "application/x-ndjson" } });

const READY = { ok: true, enabled: true, configured: true, ready: true, queued: 0, pricePerRun: 40, creditsPerDollar: 60, balance: 100, maxProjects: 20 };
const PROJECT = { id: "p_0123456789ab", name: "Dental site", createdAt: 1, updatedAt: 2, runs: 1, credits: 12, canResume: false };
const PAGE = '<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><h1>Hello</h1></body></html>';

let status: Record<string, unknown>;
let run: () => Response;

beforeEach(() => {
  calls.length = 0;
  status = READY;
  run = () => stream([{ type: "done", ok: true, result: "ok", credits: 0, metered: true }]);
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.endsWith("/api/ai-coding/status")) return json(status);
    if (url.endsWith("/api/ai-coding/projects") && method === "GET") return json({ ok: true, projects: [PROJECT] });
    if (url.endsWith("/tree")) return json({ ok: true, files: ["index.html", "style.css"] });
    if (url.includes("/file?path=index.html")) return json({ ok: true, content: PAGE });
    if (url.includes("/file?path=style.css")) return json({ ok: true, content: "h1{color:red}" });
    if (url.endsWith("/run")) return run();
    return json({ ok: false, error: "not found" }, 404);
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  while (mounted.length) act(() => mounted.pop()?.unmount());
  document.body.innerHTML = "";
});

const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

async function open(): Promise<HTMLElement> {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push(root);
  await act(async () => root.render(<AiCodingScreen />));
  await settle();
  return container;
}
const button = (c: HTMLElement, text: string) => [...c.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(text)) as HTMLButtonElement;
const type = async (el: HTMLTextAreaElement | HTMLInputElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
};
const click = async (el: HTMLElement) => { await act(async () => el.click()); await settle(); };

describe("when the tool is not available", () => {
  it("says it is switched off and shows no project controls", async () => {
    status = { ...READY, enabled: false, configured: false, ready: false };
    const c = await open();
    expect(c.textContent).toContain("The AI Coding Agent is switched off.");
    expect(c.textContent).not.toContain("Projects");
    expect(calls.some((x) => x.url.includes("/projects"))).toBe(false);
  });

  it("says the runner is not set up, or not running, in plain words", async () => {
    status = { ...READY, configured: false, ready: false };
    expect((await open()).textContent).toContain("Ask your admin to connect the coding runner");
    document.body.innerHTML = "";
    status = { ...READY, ready: false };
    expect((await open()).textContent).toContain("not running right now");
  });
});

describe("a run", () => {
  it("shows the files, then the steps as they arrive, the credits used, and does not show dollars", async () => {
    run = () => stream([
      { type: "queued", position: 2 },
      { type: "session", sessionId: "s-1" },
      { type: "text", text: "I will build a landing page." },
      { type: "tool", name: "Write", input: { file_path: "index.html" } },
      { type: "changes", files: [{ path: "index.html", before: "", after: "x" }] },
      { type: "done", ok: true, result: "Built it", credits: 12, metered: true, turns: 2 },
    ]);
    const c = await open();
    expect(c.textContent).toContain("100 credits");
    await click(button(c, "Dental site"));
    expect(c.textContent).toContain("index.html");
    expect(c.textContent).toContain("style.css");

    await type(c.querySelector("textarea")!, "build a landing page");
    await click(button(c, "Run"));

    const body = calls.find((x) => x.url.endsWith("/run"))!.body as { prompt: string; mode: string };
    expect(body).toEqual({ prompt: "build a landing page", mode: "edit" });
    expect(c.textContent).toContain("build a landing page");
    expect(c.textContent).toContain("I will build a landing page.");
    expect(c.textContent).toContain("Wrote index.html");
    expect(c.textContent).toContain("Done · 12 credits");
    expect(c.textContent).not.toMatch(/\$|costUsd|usd/i);
    // the file list and the balance are read again after the run
    expect(calls.filter((x) => x.url.endsWith("/tree")).length).toBeGreaterThanOrEqual(2);
    expect(calls.filter((x) => x.url.endsWith("/api/ai-coding/status")).length).toBeGreaterThanOrEqual(2);
  });

  it("sends 'plan' when plan-only is ticked", async () => {
    const c = await open();
    await click(button(c, "Dental site"));
    await click(c.querySelector<HTMLInputElement>("input[type=checkbox]")!);
    await type(c.querySelector("textarea")!, "what would you change?");
    await click(button(c, "Run"));
    expect((calls.find((x) => x.url.endsWith("/run"))!.body as { mode: string }).mode).toBe("plan");
  });

  it("shows the reason when a run is refused, and lets the person try again", async () => {
    run = () => json({ ok: false, error: "Not enough Build Credits (10 left, 40 needed to start a run). Ask your admin to top up.", code: "credits" }, 402);
    const c = await open();
    await click(button(c, "Dental site"));
    await type(c.querySelector("textarea")!, "build");
    await click(button(c, "Run"));
    expect(c.textContent).toContain("Not enough Build Credits (10 left, 40 needed");
    expect(button(c, "Run").disabled).toBe(true); // empty box again, ready for a new request
    await type(c.querySelector("textarea")!, "build again");
    expect(button(c, "Run").disabled).toBe(false);
  });

  it("does not run an empty request", async () => {
    const c = await open();
    await click(button(c, "Dental site"));
    expect(button(c, "Run").disabled).toBe(true);
    await type(c.querySelector("textarea")!, "   ");
    expect(button(c, "Run").disabled).toBe(true);
  });
});

describe("the preview", () => {
  it("is built from the project's own files and is sandboxed away from the Cluvex page", async () => {
    const c = await open();
    await click(button(c, "Dental site"));
    await click(button(c, "Preview"));
    const frame = c.querySelector("iframe")!;
    expect(frame).toBeTruthy();
    const sandbox = frame.getAttribute("sandbox") ?? "";
    expect(sandbox).toContain("allow-scripts");
    expect(sandbox).not.toContain("allow-same-origin");
    const doc = frame.getAttribute("srcdoc") ?? "";
    expect(doc).toContain("<style>h1{color:red}</style>"); // style.css inlined
    expect(doc).toContain("Content-Security-Policy");
    expect(doc).toContain("<h1>Hello</h1>");
  });
});
