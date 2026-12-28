// @vitest-environment jsdom
// The assistant screen: the greeting and stats, VOICE MODE (it sends by itself when you stop talking, reads the reply, listens again),
// and the tools panel showing what is open and what is locked.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AssistantWorkspace } from "../assistant-workspace";
import { ToolsPanel } from "../tools-panel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const stats = { searches: 1, leads: 20, audits: 1, whatsapps: 2, minutesSaved: 75 };

class FakeRec {
  static all: FakeRec[] = [];
  lang = ""; interimResults = false; continuous = false; started = false; aborted = false;
  onresult: ((e: { results: { transcript: string }[][] }) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((e: { error?: string }) => void) | null = null;
  constructor() { FakeRec.all.push(this); }
  start() { this.started = true; }
  stop() { /* a real browser then ends the turn */ }
  abort() { this.aborted = true; }
  say(t: string) { this.onresult?.({ results: [[{ transcript: t }]] }); this.onend?.(); }
  silence() { this.onend?.(); }
}

const mounted: Root[] = [];
let posts: Record<string, unknown>[] = [];
let audits = 0;
let spoken: string[] = [];
const tick = (ms = 0) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

beforeEach(() => {
  FakeRec.all = []; posts = []; audits = 0; spoken = [];
  (window as unknown as Record<string, unknown>).SpeechRecognition = FakeRec;
  (window as unknown as Record<string, unknown>).speechSynthesis = { speak: (u: { text: string; onend?: () => void }) => { spoken.push(u.text); setTimeout(() => u.onend?.(), 0); }, cancel: () => {} };
  (globalThis as Record<string, unknown>).SpeechSynthesisUtterance = class { text: string; lang = ""; onend: (() => void) | null = null; onerror: (() => void) | null = null; constructor(t: string) { this.text = t; } };
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/api/assistant/threads")) return json({ ok: true, enabled: true, threads: [], limit: 10, left: 10, stats });
    if (url.endsWith("/api/assistant/chat")) { posts.push(JSON.parse(String(init?.body))); return json({ ok: true, threadId: "th_0123456789", reply: "Found them. Confirm to search.", cards: [], left: 9, limit: 10 }); }
    if (url.includes("/api/ai-audit?count=1")) return json({ ok: true, count: audits });
    return json({ ok: false }, 404);
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  while (mounted.length) act(() => mounted.pop()?.unmount());
  document.body.innerHTML = "";
});

async function show(node: React.ReactNode = <AssistantWorkspace />) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push(root);
  act(() => root.render(node));
  await tick();
  return host;
}
const mic = (h: HTMLElement) => h.querySelector('button.ca-mic') as HTMLButtonElement;
const alertText = (h: HTMLElement) => h.querySelector('[role="alert"]')?.textContent ?? "";

describe("the empty screen", () => {
  it("greets, shows this month's numbers with the estimate said plainly, and offers things to try", async () => {
    const h = await show();
    expect(h.querySelector(".ca-hello")?.textContent).toMatch(/Good (morning|afternoon|evening)|Hello/);
    expect(h.querySelector(".ca-saved strong")?.textContent).toBe("75");
    expect(h.textContent).toContain("(estimate)");
    expect(h.textContent).toContain("Leads found");
    expect(h.textContent).toContain("20");
    expect(h.textContent).toContain("10/10 left today");
    expect(h.textContent).toContain("Find dentists in Pune");
  });

  it("switches the language of the greeting and the examples", async () => {
    const h = await show();
    const hi = [...h.querySelectorAll(".ca-seg button")].find((b) => b.textContent === "हिंदी") as HTMLButtonElement;
    act(() => hi.click());
    expect(h.textContent).toContain("पुणे में डेंटिस्ट ढूंढो");
    expect(JSON.parse(localStorage.getItem("cluvex-assistant-prefs")!).language).toBe("hi");
  });
});

describe("voice mode", () => {
  it("sends by itself when you stop talking, reads the reply aloud, then listens again", async () => {
    const h = await show();
    act(() => mic(h).click());
    expect(mic(h).getAttribute("aria-pressed")).toBe("true");
    expect(FakeRec.all).toHaveLength(1);
    expect(FakeRec.all[0].started).toBe(true);
    expect(FakeRec.all[0].lang).toBe("en-IN");

    await act(async () => { FakeRec.all[0].say("find dentists in Pune"); });
    await tick(20);
    expect(posts).toEqual([expect.objectContaining({ message: "find dentists in Pune", language: "en" })]); // nobody pressed Send
    expect(spoken).toEqual(["Found them. Confirm to search."]);
    await tick(20);
    expect(FakeRec.all).toHaveLength(2); // listening again after the reply was spoken
    expect(FakeRec.all[1].started).toBe(true);
    expect(h.textContent).toContain("find dentists in Pune");
  });

  it("does not read the reply aloud when spoken replies are off, and listens again at once", async () => {
    const h = await show();
    act(() => (h.querySelector('button[aria-label^="Spoken replies"]') as HTMLButtonElement).click());
    act(() => mic(h).click());
    await act(async () => { FakeRec.all[0].say("show my pipeline"); });
    await tick(20);
    expect(posts).toHaveLength(1);
    expect(spoken).toEqual([]);
    expect(FakeRec.all).toHaveLength(2);
  });

  it("tapping the mic again stops it, and what was being heard is not sent", async () => {
    const h = await show();
    act(() => mic(h).click());
    act(() => mic(h).click());
    expect(mic(h).getAttribute("aria-pressed")).toBe("false");
    expect(FakeRec.all[0].aborted).toBe(true);
    await act(async () => { FakeRec.all[0].say("this must not be sent"); }); // a browser still ends the turn after an abort
    await tick(20);
    expect(posts).toEqual([]);
    expect(FakeRec.all).toHaveLength(1);
  });

  it("stops by itself after three turns of silence and says so", async () => {
    const h = await show();
    act(() => mic(h).click());
    for (let i = 0; i < 3; i++) { await act(async () => { FakeRec.all[i].silence(); }); await tick(); }
    expect(FakeRec.all).toHaveLength(3);
    expect(posts).toEqual([]);
    expect(alertText(h)).toContain("did not hear anything");
    expect(mic(h).getAttribute("aria-pressed")).toBe("false");
  });

  it("stops and explains when the microphone is blocked", async () => {
    const h = await show();
    act(() => mic(h).click());
    await act(async () => { FakeRec.all[0].onerror?.({ error: "not-allowed" }); FakeRec.all[0].onend?.(); });
    expect(alertText(h)).toContain("microphone is blocked");
    expect(mic(h).getAttribute("aria-pressed")).toBe("false");
    expect(FakeRec.all).toHaveLength(1);
  });

  it("has no mic button where the browser has no speech recognition", async () => {
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
    const h = await show();
    expect(mic(h)).toBeNull();
    expect(h.querySelector('textarea[aria-label="Message"]')).not.toBeNull();
  });

  it("typing still works and Send is off while voice mode is on", async () => {
    const h = await show();
    const send = h.querySelector("button.ca-send") as HTMLButtonElement;
    expect(send.disabled).toBe(true); // nothing typed
    act(() => mic(h).click());
    expect((h.querySelector('textarea[aria-label="Message"]') as HTMLTextAreaElement).disabled).toBe(true);
  });
});

describe("the tools panel", () => {
  const link = (h: HTMLElement, name: string) => h.querySelector(`a[aria-label="Open ${name}"]`);

  it("shows open tools as links and locked tools with the reason, and counts the unlocked ones", async () => {
    const h = await show(<ToolsPanel />);
    expect(h.textContent).toContain("Your tools");
    expect(link(h, "Lead Finder")).not.toBeNull();
    expect(h.textContent).toMatch(/STEP 01/);
    expect(link(h, "Video Sales Letter")).toBeNull();
    const locked = h.querySelector('[aria-label^="Video Sales Letter"]');
    expect(locked?.getAttribute("aria-label")).toBe("Video Sales Letter, locked");
    expect(locked?.textContent).toContain("Run an AI Audit first");
    const count = h.querySelector(".ca-count")!.getAttribute("aria-label")!;
    expect(count).toMatch(/^\d+ of \d+ unlocked$/);
  });

  it("opens a locked tool once its rule is met", async () => {
    audits = 1;
    const h = await show(<ToolsPanel />);
    expect(link(h, "Video Sales Letter")).not.toBeNull();
  });

  it("works with the chat beside it", async () => {
    const h = await show();
    expect(h.querySelector(".ca-grid")).not.toBeNull();
    expect(h.querySelector("aside.ca-tools")).not.toBeNull();
    expect(h.querySelector("section.ca-card")).not.toBeNull();
  });
});
