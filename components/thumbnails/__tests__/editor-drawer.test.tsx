// @vitest-environment jsdom
// The thumbnail editor covers the whole window. It is drawn on <body> (not inside the page, whose own layer sits below the top bar and sidebar and hid the top buttons),
// its Save and Download buttons are there, and the page behind it does not scroll while it is open.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { brief, spec } from "@/lib/thumbnails/__tests__/fixtures";
import { EditorDrawer, type AiBackground } from "../editor-drawer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ai: AiBackground = { available: false, price: 1, make: async () => ({ ok: false, error: "no" }) };
let page: HTMLElement;
let root: Root;

const mount = (over: Partial<Parameters<typeof EditorDrawer>[0]> = {}) => {
  const props = { spec: spec(), brief: brief(), title: "My video", saving: "idle" as const, exporting: false, ai, onChange: vi.fn(), onClose: vi.fn(), onDownload: vi.fn(), onSave: vi.fn(), ...over };
  act(() => { root.render(<EditorDrawer {...props} />); });
  return props;
};
const button = (text: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.includes(text)) as HTMLButtonElement | undefined;

beforeEach(() => {
  document.body.innerHTML = "";
  page = document.createElement("div");
  page.id = "page-content";
  document.body.appendChild(page);
  root = createRoot(page);
});
afterEach(() => { act(() => root.unmount()); document.body.style.overflow = ""; });

describe("the thumbnail editor", () => {
  it("is drawn on the page root, above the top bar and sidebar, not inside the page content", () => {
    mount();
    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog).toBeTruthy();
    expect(dialog.parentElement).toBe(document.body);
    expect(page.contains(dialog)).toBe(false);
    expect(Number(dialog.style.zIndex)).toBeGreaterThan(60); // above the sidebar (50) and the other layers in globals.css
  });
  it("has the top buttons, with Save and each download doing what they say", () => {
    const p = mount();
    expect(button("Back to thumbnails")).toBeTruthy();
    act(() => button("Save")!.click());
    expect(p.onSave).toHaveBeenCalledTimes(1);
    act(() => button("Download JPG")!.click());
    act(() => button("Download PNG")!.click());
    expect((p.onDownload as Mock).mock.calls).toEqual([["jpg"], ["png"]]);
    act(() => button("Back to thumbnails")!.click());
    expect(p.onClose).toHaveBeenCalled();
  });
  it("keeps the buttons in a bar that stays at the top, with room above it", () => {
    mount();
    const bar = button("Save")!.parentElement as HTMLElement;
    expect(bar.style.position).toBe("sticky");
    expect(bar.style.top).toBe("0px");
    expect(parseFloat(bar.style.paddingTop)).toBeGreaterThan(0.5);
  });
  it("gives each column its own always-visible scrollbar", () => {
    mount();
    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement;
    const scrollers = [...dialog.querySelectorAll(".tg-scroll")];
    expect(scrollers.length).toBe(2);
    expect(dialog.querySelector("aside")?.classList.contains("tg-scroll")).toBe(true);
  });
  it("stops the page behind from scrolling while it is open, and lets it scroll again after", () => {
    document.body.style.overflow = "auto";
    mount();
    expect(document.body.style.overflow).toBe("hidden");
    act(() => root.unmount());
    expect(document.body.style.overflow).toBe("auto");
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    root = createRoot(page);
  });
  it("closes with Escape, but not while typing in a field", () => {
    const p = mount();
    const field = document.body.querySelector("input.input") as HTMLInputElement;
    act(() => { field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(p.onClose).not.toHaveBeenCalled();
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(p.onClose).toHaveBeenCalledTimes(1);
  });
  it("shows what is happening: saving, saved, not saved", () => {
    mount({ saving: "saving" });
    expect(document.body.textContent).toContain("Saving…");
    mount({ saving: "saved" });
    expect(document.body.textContent).toContain("✓ Saved");
    mount({ saving: "error" });
    expect(document.body.textContent).toContain("Not saved");
    expect(button("Download JPG")!.disabled).toBe(false); // a download renders the saved design, so it still works
  });
  it("disables the buttons while a file is being prepared", () => {
    mount({ exporting: true });
    expect(button("Save")!.disabled).toBe(true);
    expect([...document.body.querySelectorAll("button")].filter((b) => b.textContent === "Preparing…").every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
  });
});
