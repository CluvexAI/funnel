// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { migrateDoc, type FunnelDoc } from "@/components/builder/model";
import { PageSettings } from "../page/page-settings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ""; root = null; vi.unstubAllGlobals(); vi.useRealTimers(); });

const start = migrateDoc({ title: "Smile", pages: [{ id: "p1", name: "Home", slug: "home", tree: [] }] })!;
let latest: FunnelDoc = start;
let undo = () => {};
function Harness() {
  const [doc, setDoc] = useState(start);
  latest = doc;
  undo = () => setDoc(start);
  return <PageSettings siteId="s1" doc={doc} pageId="p1" origin="https://app.test" slug="smile" onChange={(d) => { latest = d; setDoc(d); }} onMakeHome={() => undefined} />;
}
const mount = () => { const host = document.body.appendChild(document.createElement("div")); root = createRoot(host); act(() => root!.render(<Harness />)); return host; };
const button = (host: Element, label: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label)!;

describe("Page tab", () => {
  it("fills the page from Optimize with AI, and Undo is shown", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, suggestion: { title: "Family dentist", description: "Gentle care.", faqs: [] } }) })));
    const host = mount();
    const wait = () => act(async () => { await vi.advanceTimersByTimeAsync(700); });
    await act(async () => { button(host, "Optimize with AI").click(); });
    await wait();
    await wait();
    expect(latest.pages[0].seo).toMatchObject({ title: "Family dentist", description: "Gentle care." });
    act(() => undo());
    await wait();
    expect(host.textContent).not.toContain("Family dentist");
    expect(latest.pages[0].seo).toBeUndefined();
  });

  it("hides the page from search, and keeps the change when the tab is closed at once", () => {
    const host = mount();
    act(() => { button(host, "Hidden").click(); });
    act(() => { button(host, "Discoverability").click(); });
    expect(host.querySelector('[role="switch"]')!.getAttribute("aria-checked")).toBe("false");
    act(() => root!.unmount()); root = null;
    expect(latest.pages[0].seo?.noindex ?? true).toBe(true);
  });

  it("adds a custom meta tag", () => {
    const host = mount();
    act(() => { button(host, "Custom code").click(); });
    act(() => { button(host, "Add a tag").click(); });
    for (const [label, value] of [["Meta tag 1 name", "google-site-verification"], ["Meta tag 1 content", "abc"]]) {
      const input = host.querySelector(`[aria-label="${label}"]`) as HTMLInputElement;
      act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
    }
    act(() => root!.unmount()); root = null;
    expect(latest.pages[0].meta).toEqual([{ name: "google-site-verification", content: "abc" }]);
  });

  it("shows the API's message when the AI is not available", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({ error: "Not enough credits." }) })));
    const host = mount();
    await act(async () => { button(host, "Optimize with AI").click(); await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); });
    expect(host.querySelector('[role="status"]')!.textContent).toBe("Not enough credits.");
  });
});
