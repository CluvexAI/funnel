// @vitest-environment jsdom
// Popups — settings (General/Styles), priority-order ops and the trigger engine.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addPopup,
  createPopup,
  duplicatePopup,
  findPopup,
  movePopup,
  POPUP_TRIGGERS,
  POPUP_WIDTHS,
  popupTriggerLabel,
  popupWidthCss,
  removePopup,
  updatePopup,
} from "../popups";
import { attachPopupTriggers } from "../popup-runtime";
import {
  childrenOf,
  createElementNode,
  createFunnelDoc,
  createSection,
  duplicatePage,
  insertNode,
  migrateDoc,
  type FunnelDoc,
  type PopupDoc,
} from "../model";

function docWithPopup(popup?: PopupDoc): { doc: FunnelDoc; pageId: string } {
  const doc = createFunnelDoc("lm1", "T", "navy-violet");
  const pageId = doc.startPageId;
  return { doc: addPopup(doc, pageId, popup ?? createPopup()), pageId };
}

describe("popup settings model", () => {
  it("creates a popup with the General defaults from the spec", () => {
    const popup = createPopup();
    expect(popup.name).toBe("Popup");
    expect(popup.disabled).toBe(false);
    expect(popup.closeOnOutside).toBe(false);
    expect(popup.width).toBe("medium");
    expect(popup.trigger).toBe("exit");
    expect(popup.delaySeconds).toBe(5);
    expect(popup.scrollPercent).toBe(50);
    expect(popup.overlayColor).toBe("#000000");
    expect(popup.overlayOpacity).toBe(0.5);
    expect(popup.background).toBe("#ffffff");
    expect(popup.padding).toBe(24);
    expect(popup.borderRadius).toBe(12);
    expect(popup.shadow).toBe(true);
    expect(popup.tree).toEqual([]);
  });

  it("exposes the Show popup on / Width option lists", () => {
    expect(POPUP_TRIGGERS.map((t) => t.label)).toEqual(["Exit", "Page load", "After delay", "On scroll", "On click"]);
    expect(POPUP_WIDTHS.map((w) => w.label)).toEqual(["Full", "Medium", "Small"]);
    expect(popupTriggerLabel("delay")).toBe("After delay");
    expect(popupWidthCss("medium")).toBe(POPUP_WIDTHS[1].cssWidth);
    expect(popupWidthCss("full")).toContain("min(");
    for (const trigger of POPUP_TRIGGERS) expect(trigger.hint).toBeTruthy();
  });
});

describe("popup document ops", () => {
  it("keeps the priority order through add / move / duplicate / remove", () => {
    const first = { ...createPopup("First") };
    const second = { ...createPopup("Second") };
    const third = { ...createPopup("Third") };
    const seeded = docWithPopup(first);
    let doc = seeded.doc;
    const pageId = seeded.pageId;
    doc = addPopup(doc, pageId, second);
    doc = addPopup(doc, pageId, third);
    let names = doc.pages[0].popups.map((p) => p.name);
    expect(names).toEqual(["First", "Second", "Third"]);

    // Reorder = priority order (move up raises priority).
    doc = movePopup(doc, pageId, third.id, -1);
    names = doc.pages[0].popups.map((p) => p.name);
    expect(names).toEqual(["First", "Third", "Second"]);

    // Duplicate inserts a copy right after the original with fresh ids.
    doc = duplicatePopup(doc, pageId, first.id);
    const popups = doc.pages[0].popups;
    expect(popups.map((p) => p.name)).toEqual(["First", "First copy", "Third", "Second"]);
    expect(popups[1].id).not.toBe(first.id);

    doc = removePopup(doc, pageId, popups[1].id);
    expect(doc.pages[0].popups.map((p) => p.name)).toEqual(["First", "Third", "Second"]);
  });

  it("clones popup content when a page is duplicated", () => {
    const seeded = docWithPopup();
    let doc = seeded.doc;
    const pageId = seeded.pageId;
    const popup = doc.pages[0].popups[0];
    const section = createSection(1);
    const columnId = childrenOf(childrenOf(section)[0])[0].id;
    const tree = insertNode([section], columnId, 0, createElementNode("headline", { text: "Hi" }));
    doc = updatePopup(doc, pageId, popup.id, { tree });

    const copy = duplicatePage(doc, pageId);
    const copiedPopup = copy.pages[1].popups[0];
    expect(copiedPopup.id).not.toBe(popup.id);
    expect(copiedPopup.tree[0].id).not.toBe(section.id);
    expect(copiedPopup.tree).toHaveLength(1);
  });

  it("patches popup settings without replacing identity fields", () => {
    const { doc, pageId } = docWithPopup();
    const popup = findPopup(doc.pages[0], doc.pages[0].popups[0].id)!;
    const next = updatePopup(doc, pageId, popup.id, {
      name: "Exit offer",
      disabled: true,
      closeOnOutside: true,
      width: "small",
      trigger: "delay",
      delaySeconds: 8,
      overlayOpacity: 0.8,
      background: "#101014",
    });
    const patched = findPopup(next.pages[0], popup.id)!;
    expect(patched.id).toBe(popup.id);
    expect(patched.name).toBe("Exit offer");
    expect(patched.disabled).toBe(true);
    expect(patched.closeOnOutside).toBe(true);
    expect(patched.width).toBe("small");
    expect(patched.trigger).toBe("delay");
    expect(patched.delaySeconds).toBe(8);
    expect(patched.overlayOpacity).toBe(0.8);
    expect(patched.background).toBe("#101014");
  });

  it("migrates old documents — popups normalized or empty", () => {
    const missing = migrateDoc({ pages: [{ id: "p", name: "P", slug: "p", pageType: "optin", tree: [] }] })!;
    expect(missing.pages[0].popups).toEqual([]);

    const migrated = migrateDoc({
      pages: [
        {
          id: "p",
          name: "P",
          slug: "p",
          pageType: "optin",
          tree: [],
          popups: [
            { id: "x", name: "Promo", tree: [], width: "huge", trigger: "teleport", overlayOpacity: 4 },
            { nope: true },
          ],
        },
      ],
    })!;
    const [popup] = migrated.pages[0].popups;
    expect(migrated.pages[0].popups).toHaveLength(1);
    expect(popup.name).toBe("Promo");
    expect(popup.width).toBe("medium");
    expect(popup.trigger).toBe("exit");
    expect(popup.overlayOpacity).toBe(1);
  });
});

describe("popup triggers (runtime)", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
    document.documentElement.removeAttribute("style");
  });

  const popupWith = (patch: Partial<PopupDoc>): PopupDoc => ({ ...createPopup(), ...patch });

  it("fires Page load and After delay popups on their timers", () => {
    vi.useFakeTimers();
    const opened: string[] = [];
    const cleanup = attachPopupTriggers(
      [
        popupWith({ id: "load", trigger: "load" }),
        popupWith({ id: "delay", trigger: "delay", delaySeconds: 3 }),
      ],
      (id) => opened.push(id),
    );

    expect(opened).toEqual([]);
    vi.advanceTimersByTime(0);
    expect(opened).toEqual(["load"]);
    vi.advanceTimersByTime(2999);
    expect(opened).toEqual(["load"]);
    vi.advanceTimersByTime(1);
    expect(opened).toEqual(["load", "delay"]);
    cleanup();
  });

  it("fires Exit popups when the pointer leaves the document", () => {
    const opened: string[] = [];
    const cleanup = attachPopupTriggers([popupWith({ id: "exit", trigger: "exit" })], (id) => opened.push(id));
    document.dispatchEvent(new MouseEvent("mouseleave"));
    document.dispatchEvent(new MouseEvent("mouseleave"));
    expect(opened).toEqual(["exit"]); // fires once
    cleanup();
    document.dispatchEvent(new MouseEvent("mouseleave"));
    expect(opened).toEqual(["exit"]); // cleaned up
  });

  it("fires On scroll popups past the configured depth", () => {
    Object.defineProperty(document.documentElement, "scrollHeight", { value: 2000, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 1000, configurable: true });
    Object.defineProperty(window, "scrollY", { value: 400, configurable: true });

    const opened: string[] = [];
    const cleanup = attachPopupTriggers(
      [popupWith({ id: "deep", trigger: "scroll", scrollPercent: 50 }), popupWith({ id: "shallow", trigger: "scroll", scrollPercent: 30 })],
      (id) => opened.push(id),
    );
    window.dispatchEvent(new Event("scroll"));
    expect(opened).toEqual(["shallow"]); // 40% depth — deep wants 50%

    Object.defineProperty(window, "scrollY", { value: 700, configurable: true });
    window.dispatchEvent(new Event("scroll"));
    expect(opened).toEqual(["shallow", "deep"]);
    cleanup();
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  });

  it("fires On click popups from #popup-<id> links and data-open-popup elements", () => {
    const opened: string[] = [];
    const cleanup = attachPopupTriggers([popupWith({ id: "click1", trigger: "click" })], (id) => opened.push(id));

    const link = document.createElement("a");
    link.setAttribute("href", "#popup-click1");
    document.body.appendChild(link);
    link.click();
    expect(opened).toEqual(["click1"]);

    const button = document.createElement("button");
    button.setAttribute("data-open-popup", "click1");
    document.body.appendChild(button);
    button.click();
    expect(opened).toEqual(["click1"]); // still once

    cleanup();
  });

  it("skips disabled popups", () => {
    vi.useFakeTimers();
    const opened: string[] = [];
    const cleanup = attachPopupTriggers(
      [popupWith({ id: "off", trigger: "load", disabled: true }), popupWith({ id: "on", trigger: "load" })],
      (id) => opened.push(id),
    );
    vi.advanceTimersByTime(0);
    expect(opened).toEqual(["on"]);
    cleanup();
  });
});
