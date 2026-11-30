/**
 * Popups — settings metadata (General / Styles) and pure document ops.
 * A page owns an ordered popup list: the list order is the priority order and
 * decides the z-index hierarchy when two popups would show at once.
 */
import {
  cloneSubtree,
  uid,
  updatePage,
  type FunnelDoc,
  type PageDoc,
  type PopupDoc,
  type PopupTrigger,
  type PopupWidth,
} from "./model";

// ─── Settings metadata ────────────────────────────────────────────────────────

export interface PopupTriggerOption {
  key: PopupTrigger;
  /** "Show popup on" select label. */
  label: string;
  hint: string;
}

export const POPUP_TRIGGERS: PopupTriggerOption[] = [
  { key: "exit", label: "Exit", hint: "Opens once when the visitor moves to leave the page." },
  { key: "load", label: "Page load", hint: "Opens as soon as the page is ready." },
  { key: "delay", label: "After delay", hint: "Opens after a number of seconds on the page." },
  { key: "scroll", label: "On scroll", hint: "Opens once the visitor scrolls past a depth of the page." },
  {
    key: "click",
    label: "On click",
    hint: 'Opens from links to #popup-<id> or any element with data-open-popup="<id>".',
  },
];

export interface PopupWidthOption {
  key: PopupWidth;
  /** "Width" select label. */
  label: string;
  cssWidth: string;
}

export const POPUP_WIDTHS: PopupWidthOption[] = [
  { key: "full", label: "Full", cssWidth: "min(960px, 94%)" },
  { key: "medium", label: "Medium", cssWidth: "min(640px, 92%)" },
  { key: "small", label: "Small", cssWidth: "min(420px, 90%)" },
];

export function popupTriggerLabel(trigger: PopupTrigger): string {
  return POPUP_TRIGGERS.find((t) => t.key === trigger)?.label ?? "Exit";
}

export function popupTriggerHint(trigger: PopupTrigger): string {
  return POPUP_TRIGGERS.find((t) => t.key === trigger)?.hint ?? "";
}

export function popupWidthCss(width: PopupWidth): string {
  return POPUP_WIDTHS.find((w) => w.key === width)?.cssWidth ?? POPUP_WIDTHS[1].cssWidth;
}

// ─── Factory ─────────────────────────────────────────────────────────────────

export function createPopup(name = "Popup"): PopupDoc {
  return {
    id: uid("popup"),
    name,
    disabled: false,
    closeOnOutside: false,
    width: "medium",
    trigger: "exit",
    delaySeconds: 5,
    scrollPercent: 50,
    overlayColor: "#000000",
    overlayOpacity: 0.5,
    background: "#ffffff",
    padding: 24,
    borderRadius: 12,
    shadow: true,
    tree: [],
  };
}

// ─── Document ops (pure) ─────────────────────────────────────────────────────

export function findPopup(page: PageDoc, popupId: string): PopupDoc | null {
  return page.popups.find((p) => p.id === popupId) ?? null;
}

function mapPopups(doc: FunnelDoc, pageId: string, fn: (popups: PopupDoc[]) => PopupDoc[]): FunnelDoc {
  const page = doc.pages.find((p) => p.id === pageId);
  if (!page) return doc;
  return updatePage(doc, pageId, { popups: fn(page.popups) });
}

/** Append a popup to a page (builds a fresh one when none is given). */
export function addPopup(doc: FunnelDoc, pageId: string, popup: PopupDoc = createPopup()): FunnelDoc {
  return mapPopups(doc, pageId, (popups) => [...popups, popup]);
}

export function updatePopup(doc: FunnelDoc, pageId: string, popupId: string, patch: Partial<PopupDoc>): FunnelDoc {
  return mapPopups(doc, pageId, (popups) => popups.map((p) => (p.id === popupId ? { ...p, ...patch, id: p.id } : p)));
}

export function removePopup(doc: FunnelDoc, pageId: string, popupId: string): FunnelDoc {
  return mapPopups(doc, pageId, (popups) => popups.filter((p) => p.id !== popupId));
}

/** Reorder within the priority list (delta -1 = higher priority). */
export function movePopup(doc: FunnelDoc, pageId: string, popupId: string, delta: number): FunnelDoc {
  const page = doc.pages.find((p) => p.id === pageId);
  if (!page) return doc;
  const index = page.popups.findIndex((p) => p.id === popupId);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= page.popups.length) return doc;
  const popups = page.popups.slice();
  const [popup] = popups.splice(index, 1);
  popups.splice(target, 0, popup);
  return updatePage(doc, pageId, { popups });
}

export function duplicatePopup(doc: FunnelDoc, pageId: string, popupId: string): FunnelDoc {
  const page = doc.pages.find((p) => p.id === pageId);
  const popup = page ? findPopup(page, popupId) : null;
  if (!page || !popup) return doc;
  const copy: PopupDoc = {
    ...popup,
    id: uid("popup"),
    name: `${popup.name} copy`,
    tree: popup.tree.map((n) => cloneSubtree(n)),
  };
  const index = page.popups.findIndex((p) => p.id === popupId);
  const popups = page.popups.slice();
  popups.splice(index + 1, 0, copy);
  return updatePage(doc, pageId, { popups });
}
