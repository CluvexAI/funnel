// @vitest-environment jsdom
// Section library gallery (funnel-section-library-plan §4.4): real previews, click and drag to insert, search, Blank first, Added Sections,
// and previews that never carry the canvas marker the drag code looks for.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GlobalStyles } from "../model";
import { PREBUILT_SECTIONS } from "../prebuilt";
import { SectionGallery, galleryCategories, type SectionGalleryProps } from "../section-gallery";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const global: GlobalStyles = { accent: "#6366f1", pageBg: "#ffffff", text: "#111111", muted: "#555555", font: "Inter, sans-serif", radius: "12px", buttonBg: "#6366f1", buttonText: "#ffffff" };
let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(over: Partial<SectionGalleryProps> = {}) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const props: SectionGalleryProps = { global, blank: <button data-testid="blank-tile">Full</button>, added: [], onPick: vi.fn(), onDragStart: vi.fn(), onLocate: vi.fn(), onRemove: vi.fn(), ...over };
  act(() => root!.render(<SectionGallery {...props} />));
  return { host, props };
}
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });

describe("section gallery", () => {
  it("lists Hero first and every category, with Blank section as the first chip", () => {
    const names = galleryCategories().map((c) => c.name);
    expect(names[0]).toBe("Hero");
    expect(names).toHaveLength(PREBUILT_SECTIONS.length);
    const { host } = mount();
    const chips = [...host.querySelectorAll('[aria-label="Section categories"] button')].map((b) => b.textContent);
    expect(chips[0]).toBe("Blank section");
    expect(chips.slice(1).map((t) => t?.replace(/\d+$/, ""))).toEqual(names);
  });

  it("inserts a design on click, and starts a drag on pointer down", () => {
    const { host, props } = mount();
    const first = galleryCategories()[0].templates[0];
    const card = host.querySelector(`[aria-label="Add ${first.name}"]`) as HTMLElement;
    expect(card).toBeTruthy();
    act(() => { card.click(); });
    expect(props.onPick).toHaveBeenCalledWith(first.key, first.name);
    act(() => { card.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 })); });
    expect(props.onDragStart).toHaveBeenCalledWith(first.key, first.name, expect.anything());
  });

  it("never puts the canvas marker inside a preview, so drag and drop still finds the real canvas", () => {
    const { host } = mount();
    expect(host.querySelector("[data-canvas-root]")).toBeNull();
  });

  it("shows the blank width tiles for the Blank chip, and searches every category", () => {
    const { host } = mount();
    const chip = (label: string) => [...host.querySelectorAll('[aria-label="Section categories"] button')].find((b) => b.textContent?.startsWith(label)) as HTMLElement;
    act(() => { chip("Blank section").click(); });
    expect(host.querySelector('[data-testid="blank-tile"]')).toBeTruthy();
    act(() => { chip("Newsletter").click(); });
    expect(host.querySelector('[data-testid="blank-tile"]')).toBeNull();
    expect(host.querySelector('[aria-label="Add Newsletter · Centered"]')).toBeTruthy();

    const search = host.querySelector('[aria-label="Search sections"]') as HTMLInputElement;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => { set.call(search, "pricing"); search.dispatchEvent(new Event("input", { bubbles: true })); });
    const cards = [...host.querySelectorAll('[role="button"][aria-label^="Add "]')];
    expect(cards.length).toBeGreaterThan(0);
    // Each hit names the category in its own words: the Pricing designs are called "Plans"
    expect(cards.every((c) => /pric|plan/i.test(c.getAttribute("aria-label") ?? ""))).toBe(true);
    act(() => { set.call(search, "zzzz-nothing"); search.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(host.textContent).toContain("No section matches that search.");
  });

  it("lists the sections already on the page with Locate and Remove", () => {
    const { host, props } = mount({ added: [{ id: "sec_1", name: "Hero · Centered" }, { id: "sec_2", name: "Footer" }] });
    expect(host.textContent).toContain("Added Sections");
    act(() => { (host.querySelector('[aria-label="Locate Footer"]') as HTMLElement).click(); });
    expect(props.onLocate).toHaveBeenCalledWith("sec_2");
    act(() => { (host.querySelector('[aria-label="Remove Hero · Centered"]') as HTMLElement).click(); });
    expect(props.onRemove).toHaveBeenCalledWith("sec_1");
  });
});
