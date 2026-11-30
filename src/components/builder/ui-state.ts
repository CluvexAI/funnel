/**
 * Builder workspace UI state (plan §7.1): panel layout, mode, device and zoom —
 * persisted per user in localStorage and restored on reopen.
 */
import { useSyncExternalStore } from "react";
import { remoteKey } from "@/lib/sync/remote-key";
import type { DeviceKey } from "./model";

const UI_KEY = "cluvex:builder-ui";
const UI_EVENT = "cluvex:builder-ui-updated";

// Per signed-in user, stored in InsForge (see lib/sync/remote-key.ts); the old localStorage key is read once to migrate it up.
const uiKey = remoteKey("ui", UI_KEY);

export type BuilderMode = "design" | "focus" | "preview";
export type ZoomKey = "fit" | "50" | "75" | "100" | "125";
export type LeftTab = "add" | "layers" | "pages";
export type RightTab = "inspector" | "globals";

export interface BuilderUiState {
  appNavCollapsed: boolean;
  leftPanel: { collapsed: boolean; width: number; tab: LeftTab };
  rightPanel: { collapsed: boolean; width: number; tab: RightTab; autoOpenOnSelect: boolean };
  mode: BuilderMode;
  device: DeviceKey;
  zoom: ZoomKey;
}

export const DEFAULT_UI_STATE: BuilderUiState = {
  appNavCollapsed: true,
  leftPanel: { collapsed: false, width: 300, tab: "add" },
  rightPanel: { collapsed: false, width: 340, tab: "inspector", autoOpenOnSelect: true },
  mode: "design",
  device: "desktop",
  zoom: "fit",
};

/** Logical device widths (plan §4.4): the canvas renders at true width and scales to fit. */
export const LOGICAL_WIDTH: Record<DeviceKey, number> = {
  desktop: 1280,
  tablet: 768,
  mobile: 390,
};

const ZOOM_PERCENT: Record<ZoomKey, number | null> = { fit: null, "50": 50, "75": 75, "100": 100, "125": 125 };

const clampWidth = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
};

/** Pure merge of a stored payload over the defaults (clamped, unknown keys ignored). */
export function mergeUiState(raw: unknown): BuilderUiState {
  const input = (raw && typeof raw === "object" ? raw : {}) as Partial<BuilderUiState>;
  const left = (input.leftPanel ?? {}) as Partial<BuilderUiState["leftPanel"]>;
  const right = (input.rightPanel ?? {}) as Partial<BuilderUiState["rightPanel"]>;
  return {
    appNavCollapsed: typeof input.appNavCollapsed === "boolean" ? input.appNavCollapsed : DEFAULT_UI_STATE.appNavCollapsed,
    leftPanel: {
      collapsed: typeof left.collapsed === "boolean" ? left.collapsed : DEFAULT_UI_STATE.leftPanel.collapsed,
      width: clampWidth(left.width, 240, 420, DEFAULT_UI_STATE.leftPanel.width),
      tab: left.tab === "layers" || left.tab === "pages" ? left.tab : "add",
    },
    rightPanel: {
      collapsed: typeof right.collapsed === "boolean" ? right.collapsed : DEFAULT_UI_STATE.rightPanel.collapsed,
      width: clampWidth(right.width, 280, 480, DEFAULT_UI_STATE.rightPanel.width),
      tab: right.tab === "globals" ? "globals" : "inspector",
      autoOpenOnSelect: typeof right.autoOpenOnSelect === "boolean" ? right.autoOpenOnSelect : DEFAULT_UI_STATE.rightPanel.autoOpenOnSelect,
    },
    mode: input.mode === "focus" || input.mode === "preview" ? input.mode : "design",
    device: input.device === "tablet" || input.device === "mobile" ? input.device : "desktop",
    zoom: input.zoom === "50" || input.zoom === "75" || input.zoom === "100" || input.zoom === "125" ? input.zoom : "fit",
  };
}

/**
 * Canvas scale (plan §4.4): "fit" fills the available width (never above 100 %);
 * fixed zooms are exact percentages.
 */
export function computeScale(zoom: ZoomKey, logicalWidth: number, availWidth: number): number {
  const fixed = ZOOM_PERCENT[zoom];
  if (fixed != null) return fixed / 100;
  if (!logicalWidth || !availWidth) return 1;
  return Math.min(1, availWidth / logicalWidth);
}

// ─── Store ────────────────────────────────────────────────────────────────────

let cacheRaw: string | null = null;
let cacheState: BuilderUiState = DEFAULT_UI_STATE;
let cacheReady = false;

function readState(): BuilderUiState {
  if (typeof window === "undefined") return DEFAULT_UI_STATE;
  const raw = uiKey.get();
  if (!cacheReady || raw !== cacheRaw) {
    cacheReady = true;
    cacheRaw = raw;
    try {
      cacheState = mergeUiState(raw ? JSON.parse(raw) : null);
    } catch {
      cacheState = DEFAULT_UI_STATE;
    }
  }
  return cacheState;
}

function subscribe(onChange: () => void): () => void {
  const handleStorage = (e: StorageEvent) => {
    if (e.key === UI_KEY || e.key === null) onChange();
  };
  window.addEventListener("storage", handleStorage);
  window.addEventListener(UI_EVENT, onChange);
  const offRemote = uiKey.subscribe(onChange);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(UI_EVENT, onChange);
    offRemote();
  };
}

export function useUiState(): BuilderUiState {
  return useSyncExternalStore(subscribe, readState, () => DEFAULT_UI_STATE);
}

export function setUiState(patch: Partial<BuilderUiState>): void {
  if (typeof window === "undefined") return;
  const next = mergeUiState({ ...readState(), ...patch });
  cacheState = next;
  const raw = JSON.stringify(next);
  cacheRaw = raw;
  uiKey.set(raw);
  window.dispatchEvent(new Event(UI_EVENT));
}

export function toggleAppNav(collapsed: boolean): void {
  setUiState({ appNavCollapsed: collapsed });
}
