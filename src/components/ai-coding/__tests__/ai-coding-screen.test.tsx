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

const READY = { ok: true, enabled: true, configured: true, ready: true, queued: 0, pricePerRun: 40, creditsPerDollar: 60, balance: 100, maxProjects: 20, models: ["claude-sonnet-5-6", "claude-haiku-5-5"] };
const PROJECT = { id: "p_0123456789ab", name: "Dental site", createdAt: 1, updatedAt: 2, runs: 1, credits: 12, canResume: false };
const PAGE = '<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><h1>Hello</h1></body></html>';

let status: Record<string, unknown>;
let kinds: { key: string; label: string; blurb: string }[] = [];
let run: () => Response;

beforeEach(() => {
  calls.length = 0;
  status = READY;
  kinds = [];
  run = () => stream([{ type: "done", ok: true, result: "ok", credits: 0, metered: true }]);
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.endsWith("/api/ai-coding/status")) return json(status);
    if (url.endsWith("/api/ai-coding/projects") && method === "GET") return json({ ok: true, projects: [PROJECT], kinds });
    if (url.endsWith("/api/ai-coding/projects") && method === "POST") return json({ ok: true, project: { ...PROJECT, id: "p_aaaaaaaaaaaa", name: "New", runs: 0 } }, 201);
    if (url.endsWith("/tree")) return json({ ok: true, files: ["index.html", "style.css"] });
    if (url.includes("/file?path=index.html")) return json({ ok: true, content: PAGE });
    if (url.includes("/file?path=style.css")) return json({ ok: true, content: "h1{color:red}" });
    if (url.endsWith("/run")) return run();
    if (method === "PUT" && url.endsWith("/file")) return json({ ok: true });
    if (method === "PATCH") return json({ ok: true, project: { ...PROJECT, canResume: false } });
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
const choose = async (el: HTMLSelectElement, value: string) => {
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, value); el.dispatchEvent(new Event("change", { bubbles: true })); });
  await settle();
};
const press = async (el: HTMLElement, init: KeyboardEventInit) => { await act(async () => { el.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init })); }); await settle(); };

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

describe("a new project", () => {
  const KINDS = [
    { key: "blank", label: "Blank", blurb: "An empty project." },
    { key: "mobile", label: "Mobile app (Expo)", blurb: "React Native with Expo." },
  ];

  it("offers no kind picker when the server lists none, and sends only the name", async () => {
    const c = await open();
    await click(button(c, "New project"));
    expect(c.querySelector("select[aria-label='Kind of project']")).toBeNull();
    await type(c.querySelector("input[placeholder='New project name']") as HTMLInputElement, "Shop");
    await click(button(c, "Add"));
    expect(calls.find((x) => x.method === "POST" && x.url.endsWith("/projects"))?.body).toEqual({ name: "Shop" });
  });

  it("lets the person start from a kind, says what it is, and sends it", async () => {
    kinds = KINDS;
    const c = await open();
    await click(button(c, "New project"));
    const select = c.querySelector("select[aria-label='Kind of project']") as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(["Blank", "Mobile app (Expo)"]);
    await choose(select, "mobile");
    expect(c.textContent).toContain("React Native with Expo.");
    await type(c.querySelector("input[placeholder='New project name']") as HTMLInputElement, "Phone app");
    await click(button(c, "Add"));
    expect(calls.find((x) => x.method === "POST" && x.url.endsWith("/projects"))?.body).toEqual({ name: "Phone app", kind: "mobile" });
  });

  it("shows a failed start in plain words and keeps what was typed", async () => {
    kinds = KINDS;
    const c = await open();
    const mocked = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const original = mocked.getMockImplementation()!;
    mocked.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith("/api/ai-coding/projects") && init?.method === "POST"
        ? json({ ok: false, error: "The coding agent is not running. Try again in a moment.", code: "runner_error" }, 502)
        : original(input, init));
    await click(button(c, "New project"));
    await choose(c.querySelector("select[aria-label='Kind of project']") as HTMLSelectElement, "mobile");
    await type(c.querySelector("input[placeholder='New project name']") as HTMLInputElement, "Phone app");
    await click(button(c, "Add"));
    expect(c.textContent).toContain("The coding agent is not running. Try again in a moment.");
    expect((c.querySelector("input[placeholder='New project name']") as HTMLInputElement).value).toBe("Phone app");
    expect((c.querySelector("select[aria-label='Kind of project']") as HTMLSelectElement).value).toBe("mobile");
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
    await click(button(c, "Send"));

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

  it("sends 'plan' when plan only is chosen", async () => {
    const c = await open();
    await click(button(c, "Dental site"));
    await choose(c.querySelector<HTMLSelectElement>("select[aria-label=Mode]")!, "plan");
    await type(c.querySelector("textarea")!, "what would you change?");
    await click(button(c, "Send"));
    expect((calls.find((x) => x.url.endsWith("/run"))!.body as { mode: string }).mode).toBe("plan");
  });

  it("shows the reason when a run is refused, and lets the person try again", async () => {
    run = () => json({ ok: false, error: "Not enough Build Credits (10 left, 40 needed to start a run). Ask your admin to top up.", code: "credits" }, 402);
    const c = await open();
    await click(button(c, "Dental site"));
    await type(c.querySelector("textarea")!, "build");
    await click(button(c, "Send"));
    expect(c.textContent).toContain("Not enough Build Credits (10 left, 40 needed");
    expect(button(c, "Send").disabled).toBe(true); // empty box again, ready for a new request
    await type(c.querySelector("textarea")!, "build again");
    expect(button(c, "Send").disabled).toBe(false);
  });

  it("does not run an empty request", async () => {
    const c = await open();
    await click(button(c, "Dental site"));
    expect(button(c, "Send").disabled).toBe(true);
    await type(c.querySelector("textarea")!, "   ");
    expect(button(c, "Send").disabled).toBe(true);
  });
});

describe("the composer", () => {
  it("sends on Enter, adds a new line on Shift+Enter, and never sends an empty box", async () => {
    const c = await open();
    await click(button(c, "Dental site"));
    const box = c.querySelector("textarea")!;
    await press(box, { key: "Enter" });
    expect(calls.some((x) => x.url.endsWith("/run"))).toBe(false); // nothing typed yet
    await type(box, "make it blue");
    await press(box, { key: "Enter", shiftKey: true });
    expect(calls.some((x) => x.url.endsWith("/run"))).toBe(false);
    await press(box, { key: "Enter" });
    expect(calls.filter((x) => x.url.endsWith("/run"))).toHaveLength(1);
  });

  it("says why Send is locked: no running agent, or no project chosen", async () => {
    status = { ...READY, ready: false };
    const c = await open();
    expect(c.textContent).toContain("Send is locked until the coding agent is running.");
    await click(button(c, "Dental site"));
    await type(c.querySelector("textarea")!, "build");
    expect(button(c, "Send").disabled).toBe(true);
    await press(c.querySelector("textarea")!, { key: "Enter" });
    expect(calls.some((x) => x.url.endsWith("/run"))).toBe(false); // Enter does not get round the lock
    document.body.innerHTML = "";
    status = READY;
    const again = await open();
    expect(again.textContent).toContain("Send is locked until you choose or add a project.");
    expect(button(again, "Send").disabled).toBe(true);
  });

  it("offers the models the admin allows in the model chip and sends the one chosen; the default sends none", async () => {
    const c = await open();
    await click(button(c, "Dental site"));
    expect(button(c, "Default").textContent).toContain("medium"); // the chip shows the model and the effort
    await click(c.querySelector<HTMLButtonElement>("button[aria-label='Model and effort']")!);
    const menu = c.querySelector("[role=dialog]")!;
    expect([...menu.querySelectorAll("button")].map((b) => b.textContent?.replace(/\s+/g, " ").trim().split(",")[0])).toEqual(["Default (recommended)Sonnet 5.6", "Sonnet 5.6", "Haiku 5.5"]);
    await click([...menu.querySelectorAll("button")].find((b) => b.textContent === "Haiku 5.5")!);
    expect(c.querySelector("[role=dialog]")).toBeNull();
    await type(c.querySelector("textarea")!, "hello");
    await click(button(c, "Send"));
    expect(calls.find((x) => x.url.endsWith("/run"))!.body).toEqual({ prompt: "hello", mode: "edit", model: "claude-haiku-5-5" });
  });

  it("sends the effort only when it was changed", async () => {
    const c = await open();
    await click(button(c, "Dental site"));
    await click(c.querySelector<HTMLButtonElement>("button[aria-label='Model and effort']")!);
    const range = c.querySelector<HTMLInputElement>("input[aria-label=Effort]")!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(range, "3"); range.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(c.querySelector("[role=dialog]")!.textContent).toContain("(xhigh)");
    await type(c.querySelector("textarea")!, "think hard");
    await click(button(c, "Send"));
    expect(calls.find((x) => x.url.endsWith("/run"))!.body).toEqual({ prompt: "think hard", mode: "edit", effort: "xhigh" });
  });

  it("lists only the default when one model is allowed", async () => {
    status = { ...READY, models: ["claude-sonnet-5-6"] };
    const c = await open();
    await click(button(c, "Dental site"));
    await click(c.querySelector<HTMLButtonElement>("button[aria-label='Model and effort']")!);
    expect(c.querySelectorAll("[role=dialog] button").length).toBe(2); // the default and that one model, named
  });

  it("attaches a text file into the project and tells the agent where it is; refuses what it cannot take", async () => {
    const c = await open();
    await click(button(c, "Dental site"));
    const input = c.querySelector<HTMLInputElement>("input[type=file]")!;
    const good = new File(["name,phone\nA,1"], "my leads.csv", { type: "text/csv" });
    const image = new File(["x"], "logo.png", { type: "image/png" });
    await act(async () => { Object.defineProperty(input, "files", { value: [good, image], configurable: true }); input.dispatchEvent(new Event("change", { bubbles: true })); });
    await settle();
    const put = calls.find((x) => x.method === "PUT")!;
    expect(put.url).toContain("/file");
    expect(put.body).toEqual({ path: "attachments/my-leads.csv", content: "name,phone\nA,1", expected: null });
    expect(c.textContent).toContain("my leads.csv");
    expect(c.textContent).toContain("logo.png (text files only)");
    await type(c.querySelector("textarea")!, "import them");
    await click(button(c, "Send"));
    expect((calls.find((x) => x.url.endsWith("/run"))!.body as { prompt: string }).prompt).toBe("import them\n\nFiles I attached (already in the project): attachments/my-leads.csv");
    expect(c.textContent).not.toContain("📎"); // cleared once sent
  });
});

describe("a new session", () => {
  it("clears the conversation and tells the server to forget it, and keeps the project", async () => {
    const c = await open();
    await click(button(c, "Dental site"));
    await type(c.querySelector("textarea")!, "xyzzy plan 42");
    await click(button(c, "Send"));
    expect(c.textContent).toContain("xyzzy plan 42");
    await click(button(c, "New session"));
    const patch = calls.find((x) => x.method === "PATCH")!;
    expect(patch.url).toContain("/api/ai-coding/projects/p_0123456789ab");
    expect(patch.body).toEqual({ newSession: true });
    expect(c.textContent).not.toContain("xyzzy plan 42");
    expect(c.textContent).toContain("Dental site"); // the project is still there
  });

  it("is not offered until a project is chosen", async () => {
    const c = await open();
    expect(button(c, "New session").disabled).toBe(true);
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
