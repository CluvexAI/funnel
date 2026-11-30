// @vitest-environment jsdom
// Websites > Build with AI in a browser-like page: the owner leaves pages and colour to the AI Employee, it builds the site, and the dialog shows what the agent understood before the editor opens. fetch is a stand-in.
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pushed: string[] = [];
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: (u: string) => pushed.push(u), replace: () => undefined }) }));

const sent: { url: string; body: Record<string, unknown>; method: string }[] = [];
let deleteOk = true;
let engine: "claude" | "rules" = "claude";
vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
  sent.push({ url, body, method: (init?.method ?? "GET").toUpperCase() });
  if (url.startsWith("/api/websites/site_") && init?.method === "DELETE") return new Response(JSON.stringify({ ok: deleteOk }), { status: deleteOk ? 200 : 500 });
  if (url === "/api/websites/generate") {
    return new Response(JSON.stringify({ ok: true, id: "site_1", engine, provider: "anthropic", analysis: {
      summary: "A family restaurant in Kolkata serving Bengali home-style food.", audience: "Locals looking for a homely meal", visitorNeeds: ["What is on the menu", "How to book a table"], positioning: "Warm.", primaryAction: "Book a table",
      pages: ["home", "services", "gallery", "contact"], servicesTitle: "Our menu", style: "light", accent: "#C2410C", missingFacts: ["Photos of the dishes", "Opening hours"], cautions: [], source: engine === "claude" ? "model" : "rules",
    } }), { status: 201 });
  }
  return new Response("{}", { status: 404 });
});

let closed = 0;
const { CreateWebsiteDialog } = await import("../create-website-dialog");

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const settle = async (ms = 60) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const button = (name: string | RegExp) => [...document.body.querySelectorAll("button")].find((b) => (typeof name === "string" ? b.textContent === name : name.test(b.textContent ?? ""))) as HTMLButtonElement;
const click = async (el: Element | undefined | null) => { if (!el) throw new Error("not found"); await act(async () => { (el as HTMLElement).click(); }); await settle(); };
const typeInto = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
};

afterEach(async () => { await act(async () => root?.unmount()); host?.remove(); root = null; host = null; sent.length = 0; pushed.length = 0; engine = "claude"; deleteOk = true; closed = 0; vi.restoreAllMocks(); });

async function openAiForm() {
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
  await act(async () => { root!.render(<CreateWebsiteDialog onClose={() => { closed += 1; }} canCreate blockedReason="" businessName="Kaltivater Groups" />); });
  await click(document.querySelector('[role="radio"][aria-checked]:nth-child(2)'));
  await click(button("Continue"));
}

describe("Build with AI", () => {
  it("leaves pages and colour to the AI Employee until the owner picks them, then shows what the agent understood", async () => {
    await openAiForm();
    expect(document.body.textContent).toContain("analyses your business category");
    expect(document.body.textContent).toContain("the AI Employee will pick the pages");
    expect(document.body.textContent).toContain("the AI Employee will pick a colour");
    await typeInto(document.getElementById("ai-d") as HTMLTextAreaElement, "A family restaurant serving home-style Bengali food.");
    await click(button("Generate website"));
    await settle(100);
    const req = sent.find((s) => s.url === "/api/websites/generate")!.body;
    expect(req).toMatchObject({ businessName: "Kaltivater Groups", category: "Other", goal: "leads" });
    expect(req.pages).toBeUndefined(); // not chosen: left to the agent
    expect(req.accent).toBeUndefined();
    const report = document.querySelector('[data-testid="agent-report"]')!;
    expect(report.textContent).toContain("How I read your business");
    expect(report.textContent).toContain("Book a table");
    expect(report.textContent).toContain("What is on the menu");
    expect(report.textContent).toContain("Home, Services, Gallery, Contact");
    expect(report.textContent).toContain("Still to fill in");
    expect(report.textContent).toContain("Photos of the dishes");
    expect(document.body.textContent).toContain("Nothing is published");
    expect(pushed).toEqual([]); // the editor opens when the owner asks for it
    await click(button("Open the editor"));
    expect(pushed).toEqual(["/website-builder/site_1/editor"]);
  });

  it("sends the pages the owner picked, and says plainly when only the category rules were used", async () => {
    engine = "rules";
    await openAiForm();
    await typeInto(document.getElementById("ai-d") as HTMLTextAreaElement, "A family restaurant serving home-style Bengali food.");
    await click([...document.body.querySelectorAll("button[aria-pressed]")].find((b) => b.textContent === "FAQ"));
    await click(button("Generate website"));
    await settle(100);
    expect(sent.find((s) => s.url === "/api/websites/generate")!.body.pages).toEqual(["faq"]);
    expect(document.body.textContent).toContain("The AI model was not available");
  });

  const buildOne = async () => {
    await openAiForm();
    await typeInto(document.getElementById("ai-d") as HTMLTextAreaElement, "A family restaurant serving home-style Bengali food.");
    await click(button("Generate website"));
    await settle(100);
    expect(document.querySelector('[data-testid="agent-report"]')).not.toBeNull();
  };

  it("goes Back to the form with the answers kept, and leaves the draft in the websites list", async () => {
    await buildOne();
    await click(button("Back"));
    expect(document.querySelector('[data-testid="agent-report"]')).toBeNull();
    expect((document.getElementById("ai-d") as HTMLTextAreaElement).value).toContain("family restaurant");
    expect(sent.some((x) => x.method === "DELETE")).toBe(false);
    expect(pushed).toEqual([]);
  });

  it("Discard asks first, deletes the draft, and closes", async () => {
    await buildOne();
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    await click(button("Discard"));
    expect(ask).toHaveBeenCalled();
    expect(sent.some((x) => x.method === "DELETE")).toBe(false); // said no: nothing deleted
    ask.mockReturnValue(true);
    await click(button("Discard"));
    expect(sent.find((x) => x.method === "DELETE")!.url).toBe("/api/websites/site_1");
    expect(closed).toBe(1);
    expect(pushed).toEqual([]);
  });

  it("keeps the dialog open and says so when the draft cannot be deleted", async () => {
    await buildOne();
    deleteOk = false;
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await click(button("Discard"));
    expect(document.body.textContent).toContain("Could not discard the draft");
    expect(closed).toBe(0);
  });

  it("closing with the cross just closes: the draft stays and the editor does not open", async () => {
    await buildOne();
    await click(document.querySelector('button[aria-label="Close"]'));
    expect(closed).toBe(1);
    expect(pushed).toEqual([]);
    expect(sent.some((x) => x.method === "DELETE")).toBe(false);
  });
});
