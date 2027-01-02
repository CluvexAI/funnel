"use client";

/**
 * Visual page builder workspace (plan §4–§6):
 *  · collapsible/resizable left & right panels with icon rails (§4.1–4.2)
 *  · true-width device canvas with zoom-to-fit (§4.4)
 *  · pointer-based drag & drop with insertion indicators, auto-scroll and
 *    keyboard alternatives (§5), mini toolbar and clickable breadcrumb (§6)
 *  · Design / Focus / Preview modes (§4.3) with sandboxed preview forms (§8)
 */
import { type ReactElement, Fragment, Suspense, use, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Inspector } from "@/components/builder/inspector";
import {
  addPage,
  childrenOf,
  cloneSubtree,
  createFunnelDoc,
  createRow,
  createSection,
  createElementNode,
  duplicateNode,
  duplicatePage,
  findNode,
  insertNode,
  isContainer,
  moveNode,
  movePage,
  patchProps,
  removeNode,
  removePage,
  SECTION_WIDTH_OPTIONS,
  seedPage,
  setStartPage,
  STARTER_DESIGNS,
  updatePage,
  updateNode,
  withStylePatch,
  type AnyNode,
  type DeviceKey,
  type ElementTypeName,
  type FunnelDoc,
  type GlobalStyles,
  type NodeStyle,
  type PageDoc,
  type PopupDoc,
  type SectionWidth,
} from "@/components/builder/model";
import {
  axisOf,
  dropCheck,
  gapRect,
  insertionIndex,
  moveIntoContainer,
  planDrop,
  validDropPositions,
  wrapInSection,
  type DragPayload,
  type DropPlan,
  type KbdSpot,
  type Rect,
} from "@/components/builder/dnd";
import { QUICK_ADD_GROUPS, widgetOf } from "@/components/builder/registry";
import { PREBUILT_SECTIONS, buildPrebuilt } from "@/components/builder/prebuilt";
import { DesignAgentPanel } from "./design-agent-panel";
import { GlobalStylesPanel as SiteStylesPanel } from "./global-styles-panel";
import { LayersPanel } from "./layers-panel";
import { ElementsPanel } from "./elements-panel";
import { EditorIcon } from "./editor-icons";
import { freshNode, type CatalogItem } from "./element-catalog";
import { SiteHeader } from "./site-header";
import { FilesView } from "@/components/websites/files/files-view";
import { applyOps, isBlankPage, sectionTitle, type DesignOp } from "./design-ops";
import { DomainSettings } from "@/components/websites/domain/domain-settings";
import type { BioDomain } from "@/lib/link-in-bio/shared";
import { SectionGallery } from "@/components/builder/section-gallery";
import { buildStarterTree, starterByKey } from "@/components/builder/starters";
import { loadInstalls, MARKETPLACE_APPS, MARKETPLACE_AUTHOR, saveInstalls, subscribeInstalls, toggleInstall } from "@/components/builder/marketplace";
import { installStore, isStoreInstalled, uninstallStore } from "@/components/builder/store";
import { buildButtonPreset, BUTTON_PRESETS } from "@/components/builder/buttons";
import { buildFormPreset, FORM_PRESETS } from "@/components/builder/form-presets";
import { buildSocialIconPreset, SOCIAL_ICON_PRESETS, SOCIAL_PLATFORMS, socialIconStyle } from "@/components/builder/social-presets";
import { buildTimerPreset, TIMER_PRESETS, timerBoxStyle } from "@/components/builder/timer-presets";
import { buildImagePreset, IMAGE_PRESETS } from "@/components/builder/image-presets";
import { buildProgressPreset, PROGRESS_PRESETS, progressBarStyle } from "@/components/builder/progress-presets";
import { buildSocialWidget, SOCIAL_WIDGET_PRESETS } from "@/components/builder/social-widgets";
import { EMPTY_TRACKING, normalizeTracking, TRACKING_SNIPPETS, type TrackingCode } from "@/components/builder/tracking";
import { addPopup, createPopup, duplicatePopup, findPopup, movePopup, removePopup, updatePopup } from "@/components/builder/popups";
import { PopupFrame, PopupHost } from "@/components/builder/popup-runtime";
import { PopupListPanel, PopupSettingsPanel } from "@/components/builder/popup-panel";
import { placeholderImage } from "@/components/builder/media";
import { DocRenderer, type DocRendererProps, type NodeAction } from "@/components/builder/renderer";
import { DEVICE_LABEL } from "@/components/builder/styles";
import {
  computeScale,
  LOGICAL_WIDTH,
  setUiState,
  useUiState,
  type BuilderMode,
  type ZoomKey,
} from "@/components/builder/ui-state";
import { saveBuilderDoc, useBuilderDoc } from "@/components/builder/storage";
import { PageSettings } from "@/components/websites/page/page-settings";
import { pageHealth } from "@/lib/websites/page-health";
import { CUSTOM_CODE_NOTICE } from "@/lib/websites/custom-code";
import { getMagnetSlug, setMagnetSlug, useFunnel } from "@/components/funnel/storage";
import { SLUG_BY_ID, slugify } from "@/components/funnel/presets";

type SaveState = "saved" | "unsaved";

const ZOOMS: ZoomKey[] = ["fit", "50", "75", "100", "125"];

/** Quick Add category rail (plan §5.3 element library). */
const ADD_CATEGORIES: Array<{ key: "quick" | "sections" | "rows" | "elements" | "prebuilt" | "marketplace" | "store" | "buttons" | "forms" | "social" | "timers" | "images" | "progress" | "socialWidgets"; label: string; isNew?: boolean }> = [
  { key: "quick", label: "Quick Add" },
  { key: "prebuilt", label: "Sections" },
  { key: "sections", label: "Blank Sections" },
  { key: "rows", label: "Rows" },
  { key: "elements", label: "Elements" },
  { key: "marketplace", label: "Widget Marketplace" },
  { key: "store", label: "Store" },
  { key: "buttons", label: "Buttons" },
  { key: "forms", label: "Forms, Surveys And Quizzes", isNew: true },
  { key: "social", label: "Social Media Icons" },
  { key: "timers", label: "Countdown Timers" },
  { key: "images", label: "Images" },
  { key: "progress", label: "Progress Bars" },
  { key: "socialWidgets", label: "Social widgets" },
];

// ─── DOM measurement helpers (client coords already include canvas scale) ─────

function shellOf(id: string | null): HTMLElement | null {
  if (typeof document === "undefined") return null;
  return id
    ? (document.querySelector(`[data-bid="${id}"]`) as HTMLElement | null)
    : (document.querySelector("[data-canvas-root]") as HTMLElement | null);
}

function rectFor(id: string | null): Rect | null {
  const el = shellOf(id);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function childIdsOf(tree: AnyNode[], parentId: string | null): string[] {
  if (parentId === null) return tree.map((n) => n.id);
  const hit = findNode(tree, parentId);
  return hit ? childrenOf(hit.node).map((n) => n.id) : [];
}

function childRectsFor(tree: AnyNode[], parentId: string | null): Rect[] {
  return childIdsOf(tree, parentId)
    .map((id) => rectFor(id))
    .filter((r): r is Rect => r != null);
}

function lineFor(tree: AnyNode[], plan: DropPlan): Rect | null {
  const container = rectFor(plan.parentId);
  if (!container) return null;
  const parentType = plan.parentId === null ? "section" : (findNode(tree, plan.parentId)?.node.type ?? "section");
  return gapRect(container, childRectsFor(tree, plan.parentId), plan.index, axisOf(parentType));
}

function nodePath(tree: AnyNode[], id: string): AnyNode[] {
  const path: AnyNode[] = [];
  let currentId = id;
  for (let i = 0; i < 12; i++) {
    const hit = findNode(tree, currentId);
    if (!hit) break;
    path.unshift(hit.node);
    if (!hit.parent) break;
    currentId = hit.parent.id;
  }
  return path;
}

function makeNode(payload: DragPayload): AnyNode | null {
  if (payload.kind === "move") return null;
  const type = payload.type;
  if (type.startsWith("prebuilt:")) return buildPrebuilt(type.slice("prebuilt:".length));
  if (type.startsWith("button:")) return buildButtonPreset(type.slice("button:".length));
  if (type.startsWith("form:")) return buildFormPreset(type.slice("form:".length));
  if (type.startsWith("social:")) return buildSocialIconPreset(type.slice("social:".length));
  if (type.startsWith("timer:")) return buildTimerPreset(type.slice("timer:".length));
  if (type.startsWith("image:")) return buildImagePreset(type.slice("image:".length));
  if (type.startsWith("progress:")) return buildProgressPreset(type.slice("progress:".length));
  if (type.startsWith("sw:")) return buildSocialWidget(type.slice("sw:".length));
  const sectionMatch = type.match(/^section(?:-(full|wide|medium|small))?$/);
  if (sectionMatch) return createSection(1, (sectionMatch[1] as SectionWidth) ?? "full");
  const rowMatch = type.match(/^row-(\d)$/);
  if (rowMatch) return createRow(Number(rowMatch[1]));
  const widget = widgetOf(type);
  if (widget) return createElementNode(type as ElementTypeName, { ...widget.defaultProps });
  return null;
}

// ─── Workspace chrome (§4.1–4.2) ─────────────────────────────────────────────

function Divider({
  side,
  collapsed,
  onToggle,
  onResize,
}: {
  side: "left" | "right";
  collapsed: boolean;
  onToggle: () => void;
  onResize: (delta: number) => void;
}) {
  const startRef = useRef<{ x: number; moved: boolean } | null>(null);
  const chevron = collapsed ? (side === "left" ? "▶" : "◀") : side === "left" ? "◀" : "▶";
  const action = collapsed ? `Expand ${side} panel` : `Collapse ${side} panel`;

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${side} panel`}
      onDoubleClick={onToggle}
      onPointerDown={(e) => {
        if (collapsed) return;
        startRef.current = { x: e.clientX, moved: false };
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const start = startRef.current;
        if (!start) return;
        const delta = e.clientX - start.x;
        if (Math.abs(delta) > 2) {
          start.moved = true;
          start.x = e.clientX;
          onResize(side === "left" ? delta : -delta);
        }
      }}
      onPointerUp={() => {
        startRef.current = null;
      }}
      style={{
        width: 7,
        cursor: collapsed ? "pointer" : "col-resize",
        background: "var(--border)",
        position: "relative",
        flexShrink: 0,
        touchAction: "none",
      }}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-label={action}
        title={action}
        style={{
          position: "absolute",
          top: "50%",
          left: "50%",
          transform: "translate(-50%, -50%)",
          width: 18,
          height: 56,
          borderRadius: 6,
          border: "1px solid var(--border)",
          background: "var(--bg-panel)",
          color: "var(--text-muted)",
          fontSize: "9px",
          cursor: "pointer",
          padding: 0,
        }}
      >
        {chevron}
      </button>
    </div>
  );
}

function RailButton({ icon, label, active, onClick }: { icon: string; label: string; active?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-expanded={active ?? undefined}
      style={{
        width: 36,
        height: 36,
        margin: "6px auto",
        borderRadius: 8,
        border: active ? "1px solid var(--border-accent)" : "1px solid transparent",
        background: active ? "var(--accent-glow)" : "transparent",
        color: active ? "var(--accent-light)" : "var(--text-muted)",
        cursor: "pointer",
        fontSize: "15px",
        display: "block",
      }}
    >
      {icon}
    </button>
  );
}

// ─── Global styles panel (§7.3) ───────────────────────────────────────────────

function GlobalStylesPanel({ global, onChange }: { global: GlobalStyles; onChange: (patch: Partial<GlobalStyles>) => void }) {
  const field = (label: string, key: keyof GlobalStyles, placeholder: string) => (
    <div key={key} style={{ marginBottom: 10 }}>
      <label style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--text-label)", display: "block", marginBottom: 4 }}>{label}</label>
      <input
        value={global[key]}
        placeholder={placeholder}
        onChange={(e) => onChange({ [key]: e.target.value })}
        style={{ width: "100%", padding: "6px 8px", fontSize: "0.78rem", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-primary)", boxSizing: "border-box" }}
      />
    </div>
  );
  return (
    <div style={{ padding: 12 }}>
      <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginBottom: 10 }}>
        Restyles every page of this magnet (plan §5.5 global styles).
      </div>
      <label style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--text-label)", display: "block", marginBottom: 6 }}>Starter design</label>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginBottom: 14 }}>
        {STARTER_DESIGNS.map((design) => (
          <button
            key={design.key}
            type="button"
            onClick={() => onChange(design.global)}
            title={design.name}
            style={{ height: 38, borderRadius: 8, cursor: "pointer", background: design.swatch, border: "1px solid var(--border)", color: "var(--white)", fontSize: "0.62rem", fontWeight: 700, textShadow: "0 1px 4px color-mix(in srgb, var(--black) 60%, transparent)" }}
          >
            {design.name}
          </button>
        ))}
      </div>
      {field("Accent color", "accent", "var(--accent)")}
      {field("Page background", "pageBg", "linear-gradient(160deg, var(--slate-900), var(--c-311042))")}
      {field("Text color", "text", "var(--white)")}
      {field("Muted text", "muted", "var(--c-b9aecb)")}
      {field("Button background", "buttonBg", "linear-gradient(135deg, var(--accent), var(--accent-light))")}
      {field("Button text", "buttonText", "var(--white)")}
      {field("Radius", "radius", "14px")}
      {field("Font stack", "font", "'Inter', system-ui, sans-serif")}
    </div>
  );
}

// ─── Add A Section dialog diagram (plan §5.3 section presets) ────────────────

function SectionTile({
  option,
  onPick,
  onDragStart,
}: {
  option: (typeof SECTION_WIDTH_OPTIONS)[number];
  onPick: () => void;
  onDragStart: (e: React.PointerEvent) => void;
}) {
  return (
    <button
      type="button"
      aria-label={`Add ${option.label} section`}
      title={`Add ${option.label} section`}
      onPointerDown={(e) => {
        if (e.button === 0) onDragStart(e);
      }}
      onClick={onPick}
      style={{
        padding: 12,
        borderRadius: 10,
        border: "1px solid var(--border)",
        background: "var(--bg-elevated)",
        cursor: "grab",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 8,
        touchAction: "none",
        userSelect: "none",
      }}
    >
      <SectionDiagram ratio={option.preview} />
      <span style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-primary)" }}>{option.label}</span>
    </button>
  );
}

function SectionDiagram({ ratio }: { ratio: number }) {
  return (
    <div
      style={{
        width: "100%",
        height: 44,
        border: "1px solid var(--border)",
        borderRadius: 6,
        background: "var(--bg-panel)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          width: `${Math.max(14, ratio * 92)}%`,
          height: 16,
          borderRadius: 4,
          background: "var(--border)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 5px",
          color: "var(--text-muted)",
          fontSize: 8,
          boxSizing: "border-box",
        }}
      >
        <span>←</span>
        <span>→</span>
      </div>
    </div>
  );
}

// ─── Tracking code editor (Header/Footer snippets, plan §5.11) ───────────────

function TrackingEditor({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const lines = value.split("\n").length;
  return (
    <div style={{ display: "flex", border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden", background: "var(--c-1e1e24)" }}>
      <div
        ref={gutterRef}
        aria-hidden="true"
        style={{
          width: 38,
          flexShrink: 0,
          padding: "8px 4px",
          background: "var(--c-16161b)",
          color: "var(--gray-500)",
          fontSize: "0.68rem",
          lineHeight: 1.5,
          textAlign: "right",
          fontFamily: "monospace",
          overflow: "hidden",
          userSelect: "none",
        }}
      >
        {Array.from({ length: Math.max(lines, 1) }, (_, i) => (
          <div key={i}>{i + 1}</div>
        ))}
      </div>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onScroll={(e) => {
          if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
        }}
        spellCheck={false}
        placeholder="Paste your tracking code here…"
        style={{
          flex: 1,
          minHeight: 320,
          resize: "vertical",
          background: "transparent",
          color: "var(--gray-200)",
          fontFamily: "monospace",
          fontSize: "0.75rem",
          lineHeight: 1.5,
          padding: "8px",
          border: "none",
          outline: "none",
          whiteSpace: "pre",
          overflowX: "auto",
        }}
      />
    </div>
  );
}

// ─── Builder page ─────────────────────────────────────────────────────────────

/**
 * What makes the same editor work for something other than a lead magnet (a website): where the document comes from, how it is saved
 * and published, and where "Back" goes. Absent = the lead-magnet behaviour, unchanged.
 */
export interface EditorSite {
  /** Where the website's own web address is connected. */
  domain?: BioDomain | null;
  domainEndpoint?: string;
  initialDoc: FunnelDoc;
  /** Autosave. Resolves true when the server holds the change. */
  save: (doc: FunnelDoc) => Promise<boolean>;
  publish: (doc: FunnelDoc) => Promise<{ ok: boolean; message: string; liveUrl?: string }>;
  /** Where the published site is, when it already is. */
  liveUrl?: string | null;
  previewUrl: string;
  backHref: string;
  /** Shown above the canvas: the address of the page being edited, without the page slug. */
  pathBase: string;
  /** The page to open on, instead of the start page. */
  initialPageId?: string;
  /** Open with the section library showing (a funnel step's Edit), not the blank Quick Add list. */
  startInLibrary?: boolean;
}

type SitePanel = "pages" | "elements" | "layers" | "styles" | "agent";
const SITE_PANELS: Array<{ key: SitePanel; label: string }> = [
  { key: "pages", label: "Pages" },
  { key: "elements", label: "Elements" },
  { key: "layers", label: "Layers" },
  { key: "styles", label: "Global styles" },
  { key: "agent", label: "AI Design Agent" },
];

export function BuilderContent({ magnetId, site }: { magnetId: string; site?: EditorSite }) {
  const stored = useBuilderDoc(magnetId);
  const guidedState = useFunnel(magnetId);
  const searchParams = useSearchParams();
  const ui = useUiState();
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  const [urlMode] = useState(() => searchParams.get("mode"));
  const [urlPreviewExited, setUrlPreviewExited] = useState(false);
  const seedTitle = searchParams.get("title") || guidedState?.headline || "New customer offer";
  const starterKey = searchParams.get("starter");
  // Guided starters (Discount / coupon, Free consult / call) belong in the guided editor, not the drag-and-drop builder.
  const guidedStarter = !!starterByKey(starterKey)?.guided;
  useEffect(() => {
    if (!guidedStarter) return;
    window.location.replace(`/lead-magnets/${magnetId}/editor?title=${encodeURIComponent(seedTitle)}&starter=${starterKey}`);
  }, [guidedStarter, magnetId, seedTitle, starterKey]);
  const seeded = useMemo(() => {
    const base = createFunnelDoc(magnetId, seedTitle, "navy-violet");
    const starter = starterByKey(starterKey);
    if (!starter || starter.blank) return base;
    // Pre-build the opt-in page from the chosen starter.
    return { ...base, pages: base.pages.map((p) => (p.pageType === "optin" ? { ...p, tree: buildStarterTree(starter) } : p)) };
  }, [magnetId, seedTitle, starterKey]);

  const [docOverride, setDocOverride] = useState<FunnelDoc | null>(null);
  const [pageIdOverride, setPageIdOverride] = useState<string | null>(site?.initialPageId ?? null);
  const doc = docOverride ?? site?.initialDoc ?? stored ?? seeded;
  const currentPageId = pageIdOverride ?? doc.startPageId;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [past, setPast] = useState<FunnelDoc[]>([]);
  const [future, setFuture] = useState<FunnelDoc[]>([]);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [toast, setToast] = useState<{ message: string; undo?: () => void } | null>(null);
  // Website mode: a publish in flight, and where the live site is.
  const [publishing, setPublishing] = useState(false);
  const [liveUrl, setLiveUrl] = useState<string | null>(site?.liveUrl ?? null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [showSectionPicker, setShowSectionPicker] = useState(false);
  const [sectionPickerTarget, setSectionPickerTarget] = useState<string | null>(null);
  const [showTracking, setShowTracking] = useState(false);
  const [trackingTab, setTrackingTab] = useState<"header" | "footer">("header");
  const [trackingDraft, setTrackingDraft] = useState<TrackingCode>(EMPTY_TRACKING);
  // Popups (per page): drawer view + which popup is being edited on the canvas.
  const [popupDrawer, setPopupDrawer] = useState<"closed" | "list" | "settings">("closed");
  const [editingPopupId, setEditingPopupId] = useState<string | null>(null);
  const [popupSettingsTab, setPopupSettingsTab] = useState<"general" | "styles">("general");
  const [addCategory, setAddCategory] = useState<
    "quick" | "sections" | "rows" | "elements" | "prebuilt" | "marketplace" | "store" | "buttons" | "forms" | "social" | "timers" | "images" | "progress" | "socialWidgets"
  >(site ? "prebuilt" : "quick");
  // Website editor: the sidebar is one stack of panels (one open at a time), led by the AI Design Agent.
  const [sitePanel, setSitePanel] = useState<SitePanel | null>("agent");
  // Websites keep the inspector closed until it is asked for, without changing the saved layout of the funnel builder.
  const [siteInspector, setSiteInspector] = useState(false);
  // Website editor: what the top bar's tabs show under it.
  const [siteView, setSiteView] = useState<"design" | "page" | "files" | "domain">("design");
  const [marketplaceTab, setMarketplaceTab] = useState<"all" | "installed">("all");
  const [marketplaceSearch, setMarketplaceSearch] = useState("");
  const [socialWidgetSearch, setSocialWidgetSearch] = useState("");
  const [installs, setInstalls] = useState<string[]>(() => loadInstalls());
  useEffect(() => subscribeInstalls(() => setInstalls(loadInstalls())), []);
  const [search, setSearch] = useState("");
  const [dragView, setDragView] = useState<{ x: number; y: number; label: string; copy: boolean; line: Rect | null; targetLabel: string | null } | null>(null);
  const [kbdDrag, setKbdDrag] = useState<{ payload: DragPayload; label: string; spots: KbdSpot[]; idx: number } | null>(null);
  const [ariaMsg, setAriaMsg] = useState("");
  const [availWidth, setAvailWidth] = useState(1100);
  const [frameHeight, setFrameHeight] = useState(600);
  const [leftWidth, setLeftWidth] = useState(ui.leftPanel.width);
  const [rightWidth, setRightWidth] = useState(ui.rightPanel.width);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const saveTimer = useRef<number | null>(null);
  const dragActiveRef = useRef(false);
  const suppressClickRef = useRef(false);

  const activeMode: BuilderMode = ui.mode === "design" && urlMode === "preview" && !urlPreviewExited ? "preview" : ui.mode;
  const page: PageDoc | null = useMemo(
    () => doc.pages.find((p) => p.id === currentPageId) ?? doc.pages[0] ?? null,
    [doc, currentPageId],
  );
  const editingPopup: PopupDoc | null = useMemo(
    () => (page && editingPopupId ? findPopup(page, editingPopupId) : null),
    [page, editingPopupId],
  );
  // The tree currently being edited: the page tree, or the popup's content tree
  // while a popup is open on the canvas. Every edit op routes through editTree.
  const activeTree: AnyNode[] = editingPopup ? editingPopup.tree : (page?.tree ?? []);
  const selectedNode: AnyNode | null = useMemo(
    () => (selectedId ? findNode(activeTree, selectedId)?.node ?? null : null),
    [activeTree, selectedId],
  );

  // ── Document commands (pure model ops + one undo step each) ──
  const applyDoc = useCallback(
    (next: FunnelDoc) => {
      setPast((p) => [...p.slice(-49), doc]);
      setFuture([]);
      setDocOverride(next);
      setSaveState("unsaved");
    },
    [doc],
  );

  const editPage = useCallback(
    (updater: (p: PageDoc) => PageDoc) => {
      if (!page) return;
      applyDoc(updatePage(doc, page.id, updater(page)));
    },
    [applyDoc, doc, page],
  );

  const editTree = useCallback(
    (updater: (tree: AnyNode[]) => AnyNode[]) => {
      if (!page) return;
      if (editingPopup) {
        applyDoc(updatePopup(doc, page.id, editingPopup.id, { tree: updater(editingPopup.tree) }));
        return;
      }
      editPage((p) => ({ ...p, tree: updater(p.tree) }));
    },
    [applyDoc, doc, editPage, editingPopup, page],
  );

  // Autosave (debounced).
  useEffect(() => {
    if (saveState !== "unsaved") return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      if (site) {
        void site.save(doc).then((ok) => setSaveState(ok ? "saved" : "unsaved"));
        return;
      }
      const slug = getMagnetSlug(magnetId);
      saveBuilderDoc(slug ? [magnetId, slug] : [magnetId], doc);
      setSaveState("saved");
    }, 700);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [doc, saveState, magnetId, site]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Canvas measurement (§4.4): ResizeObserver callbacks update state outside effects.
  useEffect(() => {
    const viewport = viewportRef.current;
    const frame = frameRef.current;
    if (!viewport || !frame) return;
    const vpObserver = new ResizeObserver((entries) => {
      for (const entry of entries) setAvailWidth(Math.max(320, entry.contentRect.width - 48));
    });
    const frameObserver = new ResizeObserver((entries) => {
      for (const entry of entries) setFrameHeight(Math.max(320, entry.contentRect.height));
    });
    vpObserver.observe(viewport);
    frameObserver.observe(frame);
    return () => {
      vpObserver.disconnect();
      frameObserver.disconnect();
    };
  }, [activeMode, mounted]);

  const undo = useCallback(() => {
    if (!past.length) return;
    const prev = past[past.length - 1];
    setPast(past.slice(0, -1));
    setFuture([doc, ...future]);
    setDocOverride(prev);
    setSaveState("unsaved");
  }, [doc, future, past]);

  const redo = useCallback(() => {
    if (!future.length) return;
    setPast([...past, doc]);
    setDocOverride(future[0]);
    setFuture(future.slice(1));
    setSaveState("unsaved");
  }, [doc, future, past]);

  // ── Drop commit (§5.3: one undo step + toast with Undo) ──
  const commitDrop = useCallback(
    (payload: DragPayload, spot: DropPlan, copy: boolean) => {
      if (!page) return;
      let label = spot.label;
      if (payload.kind === "move") {
        const hit = findNode(activeTree, payload.id);
        if (!hit) return;
        label = `${hit.node.name || hit.node.type} ${spot.label}`;
        if (copy) {
          const clone = cloneSubtree(hit.node);
          editTree((tree) => {
            const pruned = removeNode(tree, payload.id);
            const node = spot.wrap === "section" ? wrapInSection(clone) : clone;
            return insertNode(pruned, spot.parentId, spot.index, node);
          });
          setSelectedId(null);
        } else if (spot.wrap === "section") {
          editTree((tree) => {
            const pruned = removeNode(tree, payload.id);
            return insertNode(pruned, spot.parentId, spot.index, wrapInSection(hit.node));
          });
          setSelectedId(payload.id);
        } else {
          editTree((tree) => moveNode(tree, payload.id, spot.parentId, spot.index));
          setSelectedId(payload.id);
        }
      } else {
        const node = makeNode(payload);
        if (!node) return;
        label = `${widgetOf(node.type)?.name ?? node.name} ${spot.label}`;
        const placed = spot.wrap === "section" ? wrapInSection(node) : node;
        editTree((tree) => insertNode(tree, spot.parentId, spot.index, placed));
        setSelectedId(placed.id);
      }
      setAriaMsg(`Dropped ${label}`);
      setToast({ message: `Dropped — ${label}`, undo });
    },
    [activeTree, editTree, page, undo],
  );

  // ── Pointer drag state machine (§5.4) ──
  const startDrag = useCallback(
    (payload: DragPayload, e: React.PointerEvent, label: string) => {
      // Websites are built with clicks and the AI agent, not by dragging.
      if (site || activeMode === "preview" || dragActiveRef.current) return;
      // Plan §5.4: dragging is disabled while a text element is being edited —
      // exit editing first (Esc/blur), otherwise selection would eat the drag.
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && focused.isContentEditable) return;
      const startX = e.clientX;
      const startY = e.clientY;
      let active = false;
      let alt = e.altKey;
      let spot: DropPlan | null = null;

      const cleanup = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("keydown", onKey);
        window.removeEventListener("blur", onCancel);
        dragActiveRef.current = false;
        // A completed drag also fires a click on the source — swallow it once.
        if (active) {
          suppressClickRef.current = true;
          window.setTimeout(() => {
            suppressClickRef.current = false;
          }, 250);
        }
        setDragView(null);
      };
      const onCancel = () => cleanup();

      const refreshSpot = (x: number, y: number): { spot: DropPlan | null; line: Rect | null } => {
        if (!page) return { spot: null, line: null };
        const payloadType =
          payload.kind === "move" ? (findNode(activeTree, payload.id)?.node.type ?? "") : payload.type;
        // Auto-scroll near viewport edges (§5.3).
        const vp = viewportRef.current;
        if (vp) {
          const r = vp.getBoundingClientRect();
          const edge = 64;
          const speed = (dist: number) => Math.min(26, (edge - dist) / 2 + 6);
          if (y < r.top + edge) vp.scrollBy({ top: -speed(r.top + edge - y) });
          else if (y > r.bottom - edge) vp.scrollBy({ top: speed(y - (r.bottom - edge)) });
          if (x < r.left + edge) vp.scrollBy({ left: -speed(r.left + edge - x) });
          else if (x > r.right - edge) vp.scrollBy({ left: speed(x - (r.right - edge)) });
        }

        const under = document
          .elementsFromPoint(x, y)
          .find((el) => (el as HTMLElement).dataset && (el as HTMLElement).dataset.bid) as HTMLElement | undefined;
        const hoveredId = under?.dataset.bid;
        if (!hoveredId) {
          // Dropped on the canvas background: place at the page level
          // (auto-wrapping elements in a new section, §5.2).
          const overCanvas = document
            .elementsFromPoint(x, y)
            .some((el) => (el as HTMLElement).dataset && (el as HTMLElement).dataset.canvasRoot !== undefined);
          if (!overCanvas) return { spot: null, line: null };
          const rootCheck = dropCheck(activeTree, payloadType, null);
          if (!rootCheck.ok) return { spot: null, line: null };
          const spot: DropPlan = {
            parentId: null,
            index: activeTree.length,
            wrap: rootCheck.wrap === "section" ? "section" : null,
            label: "at the page end",
          };
          return { spot, line: lineFor(activeTree, spot) };
        }
        const hovered = findNode(activeTree, hoveredId)?.node;
        if (!hovered) return { spot: null, line: null };
        const rect = under!.getBoundingClientRect();
        const hoveredIsContainer = isContainer(hovered);
        const axis = axisOf(hoveredIsContainer ? hovered.type : "column");
        const ratio = axis === "horizontal" ? (x - rect.left) / Math.max(1, rect.width) : (y - rect.top) / Math.max(1, rect.height);
        const side: "before" | "after" | "inside" = hoveredIsContainer && ratio > 0.32 && ratio < 0.68 ? "inside" : ratio < 0.5 ? "before" : "after";
        const insideIndex = side === "inside" ? insertionIndex(childRectsFor(activeTree, hoveredId), { x, y }, axisOf(hovered.type)) : undefined;

        const planned = planDrop(activeTree, payloadType, hoveredId, side, {
          moveId: payload.kind === "move" ? payload.id : undefined,
          device: ui.device,
          insideIndex,
        });
        return { spot: planned, line: planned ? lineFor(activeTree, planned) : null };
      };

      const onMove = (ev: PointerEvent) => {
        if (!active && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
        if (!active) {
          active = true;
          dragActiveRef.current = true;
          setAriaMsg(`Picked up ${label}`);
        }
        alt = ev.altKey;
        const result = refreshSpot(ev.clientX, ev.clientY);
        spot = result.spot;
        setDragView({ x: ev.clientX, y: ev.clientY, label, copy: alt, line: result.line, targetLabel: spot ? spot.label : null });
      };

      const onUp = (ev: PointerEvent) => {
        if (!active) {
          cleanup();
          return;
        }
        const result = refreshSpot(ev.clientX, ev.clientY);
        spot = result.spot;
        cleanup();
        if (spot) commitDrop(payload, spot, alt);
        else {
          setAriaMsg(`Cancelled drag of ${label}`);
          setToast({ message: `Cancelled — nothing here accepts ${label}.` });
        }
      };

      const onKey = (ev: KeyboardEvent) => {
        if (ev.key === "Escape") {
          ev.preventDefault();
          cleanup();
          setAriaMsg(`Cancelled drag of ${label}`);
        }
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("keydown", onKey);
      window.addEventListener("blur", onCancel);
      setDragView({ x: startX, y: startY, label, copy: alt, line: null, targetLabel: null });
    },
    [activeMode, activeTree, commitDrop, page, site, ui.device],
  );

  // ── Keyboard drag (§5.6): Space lifts, arrows walk valid spots, Enter drops ──
  const liftKeyboard = useCallback(
    (payload: DragPayload, label: string) => {
      if (!page) return;
      const type = payload.kind === "move" ? (findNode(activeTree, payload.id)?.node.type ?? "") : payload.type;
      const spots = validDropPositions(activeTree, type, payload.kind === "move" ? payload.id : undefined);
      if (!spots.length) {
        setAriaMsg(`Nowhere to place ${label} on this page`);
        return;
      }
      setKbdDrag({ payload, label, spots, idx: 0 });
      setAriaMsg(`Picked up ${label}. Use arrow keys to choose a position, Enter to drop.`);
    },
    [activeTree, page],
  );

  const commitKeyboard = useCallback(() => {
    if (!kbdDrag || !page) return;
    const spot = kbdDrag.spots[kbdDrag.idx];
    const plan: DropPlan = {
      ...spot,
      label: `at position ${kbdDrag.idx + 1} of ${kbdDrag.spots.length}`,
    };
    commitDrop(kbdDrag.payload, plan, false);
    setKbdDrag(null);
  }, [commitDrop, kbdDrag, page]);

  const moveNodeAction = useCallback(
    (action: NodeAction, id: string) => {
      if (!page) return;
      const hit = findNode(activeTree, id);
      if (!hit) return;
      if (action === "duplicate") {
        editTree((tree) => duplicateNode(tree, id));
      } else if (action === "delete") {
        editTree((tree) => removeNode(tree, id));
        setSelectedId(null);
      } else if (action === "parent") {
        setSelectedId(hit.parent ? hit.parent.id : null);
      } else if (action === "settings") {
        setSiteInspector(true);
        setUiState({ rightPanel: { ...ui.rightPanel, collapsed: false, tab: "inspector" } });
      } else if (action === "save") {
        setToast({ message: "Saved assets library is on the roadmap — this section stays in the page for now." });
      } else {
        const parentId = hit.parent ? hit.parent.id : null;
        const target = action === "up" ? hit.index - 1 : hit.index + 1;
        if (target < 0) return;
        editTree((tree) => moveNode(tree, id, parentId, target));
      }
    },
    [activeTree, editTree, page],
  );

  // ── Keyboard shortcuts (§4.2, §6.1) ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      // While typing — inputs OR inline contentEditable text editing — no editor
      // shortcut may fire (plan §12): Space/Delete/Ctrl+D would eat the text.
      const editing =
        Boolean(target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) ||
        Boolean(target && target.isContentEditable) ||
        Boolean(document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable);
      if (editing) return;
      const mod = e.ctrlKey || e.metaKey;

      if (showSectionPicker) {
        if (e.key === "Escape") {
          e.preventDefault();
          setShowSectionPicker(false);
        }
        return;
      }

      if (kbdDrag) {
        if (["ArrowDown", "ArrowRight"].includes(e.key)) {
          e.preventDefault();
          setKbdDrag((d) => (d ? { ...d, idx: (d.idx + 1) % d.spots.length } : d));
          setAriaMsg("Moved to next position");
          return;
        }
        if (["ArrowUp", "ArrowLeft"].includes(e.key)) {
          e.preventDefault();
          setKbdDrag((d) => (d ? { ...d, idx: (d.idx - 1 + d.spots.length) % d.spots.length } : d));
          setAriaMsg("Moved to previous position");
          return;
        }
        if (e.key === "Enter") {
          e.preventDefault();
          commitKeyboard();
          return;
        }
        if (e.key === "Escape" || e.key === " ") {
          e.preventDefault();
          setKbdDrag(null);
          setAriaMsg("Cancelled");
          return;
        }
      }

      if (mod && e.key === "[") {
        e.preventDefault();
        setUiState({ leftPanel: { ...ui.leftPanel, collapsed: !ui.leftPanel.collapsed } });
      } else if (mod && e.key === "]") {
        e.preventDefault();
        if (site) setSiteInspector((v) => !v);
        else setUiState({ rightPanel: { ...ui.rightPanel, collapsed: !ui.rightPanel.collapsed } });
      } else if (mod && e.key === "\\") {
        e.preventDefault();
        const focus = ui.leftPanel.collapsed && ui.rightPanel.collapsed;
        setUiState({
          leftPanel: { ...ui.leftPanel, collapsed: !focus },
          rightPanel: { ...ui.rightPanel, collapsed: !focus },
          appNavCollapsed: !focus || ui.appNavCollapsed,
        });
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        setUiState({ mode: activeMode === "preview" ? "design" : "preview" });
        setUrlPreviewExited(true);
      } else if (mod && (e.key === "+" || e.key === "=")) {
        e.preventDefault();
        setUiState({ zoom: "125" });
      } else if (mod && e.key === "-") {
        e.preventDefault();
        setUiState({ zoom: "50" });
      } else if (mod && e.key === "0") {
        e.preventDefault();
        setUiState({ zoom: "fit" });
      } else if (e.key === "Escape") {
        if (activeMode === "preview") {
          setUiState({ mode: "design" });
          setUrlPreviewExited(true);
        } else {
          setSelectedId(null);
        }
      } else if (e.key === " " && selectedId && !kbdDrag) {
        e.preventDefault();
        const hit = findNode(page?.tree ?? [], selectedId);
        if (hit) liftKeyboard({ kind: "move", id: selectedId }, hit.node.name || hit.node.type);
      } else if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (mod && (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))) {
        e.preventDefault();
        redo();
      } else if (mod && e.key.toLowerCase() === "d" && selectedId) {
        e.preventDefault();
        moveNodeAction("duplicate", selectedId);
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedId) {
        e.preventDefault();
        moveNodeAction("delete", selectedId);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });


  if (!mounted || !page) {
    return <div style={{ minHeight: "60vh", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)" }}>Loading builder…</div>;
  }

  const slug = getMagnetSlug(magnetId) ?? SLUG_BY_ID[magnetId] ?? slugify(doc.title);
  const previewUrl = site ? site.previewUrl : `/f/${slug}?preview=true`;
  const device = ui.device;
  const logicalWidth = LOGICAL_WIDTH[device];
  const scale = computeScale(ui.zoom, logicalWidth, availWidth);

  const publish = () => {
    if (site) {
      if (publishing) return; // a second click while the first is still working would publish twice
      setPublishing(true);
      void site.publish(doc)
        .then((r) => { if (r.ok) { setSaveState("saved"); if (r.liveUrl) setLiveUrl(r.liveUrl); } setToast({ message: r.message }); })
        .finally(() => setPublishing(false));
      return;
    }
    setMagnetSlug(magnetId, slug);
    saveBuilderDoc([magnetId, slug], doc);
    setSaveState("saved");
    setToast({ message: `✓ Published! Live at /f/${slug}` });
  };

  const storeInstalled = isStoreInstalled(doc);
  const installStorePages = () => {
    applyDoc(installStore(doc));
    setToast({ message: "Store installed — Products List, Product details, Cart, Checkout and Thank you added.", undo });
  };
  const removeStorePages = () => {
    if (!isStoreInstalled(doc)) return;
    applyDoc(uninstallStore(doc));
    setToast({ message: "Store removed — the store pages were deleted.", undo });
  };

  // Tracking code (Header / Footer snippets) — plan §5.11.
  const openTracking = () => {
    setTrackingDraft(normalizeTracking(doc.tracking));
    setTrackingTab("header");
    setShowTracking(true);
  };
  const saveTracking = () => {
    applyDoc({ ...doc, tracking: trackingDraft });
    setShowTracking(false);
    setToast({ message: "Tracking code saved — runs on published pages.", undo });
  };
  const insertTrackingSnippet = (snippet: (typeof TRACKING_SNIPPETS)[number]) => {
    setTrackingDraft((draft) => ({
      ...draft,
      [trackingTab]: draft[trackingTab] ? `${draft[trackingTab]}\n\n${snippet.code}` : snippet.code,
    }));
  };

  // ── Popups (per page; list order = priority order) ──────────────────────────
  const patchPopup = (patch: Partial<PopupDoc>) => {
    if (!page || !editingPopup) return;
    applyDoc(updatePopup(doc, page.id, editingPopup.id, patch));
  };
  const createNewPopup = () => {
    if (!page) return;
    const popup = createPopup();
    applyDoc(addPopup(doc, page.id, popup));
    setEditingPopupId(popup.id);
    setPopupSettingsTab("general");
    setPopupDrawer("settings");
    setSelectedId(null);
  };
  const editPopup = (popupId: string) => {
    setEditingPopupId(popupId);
    setPopupSettingsTab("general");
    setPopupDrawer("settings");
    setSelectedId(null);
  };
  const exitPopupEdit = () => {
    setEditingPopupId(null);
    setSelectedId(null);
    setPopupDrawer("list");
  };
  const deletePopup = (popupId: string) => {
    if (!page) return;
    applyDoc(removePopup(doc, page.id, popupId));
    if (editingPopupId === popupId) {
      setEditingPopupId(null);
      setSelectedId(null);
      setPopupDrawer("list");
    }
    setToast({ message: "Popup deleted.", undo });
  };

  // Existing form/survey/quiz elements anywhere in the funnel ("Add Existing").
  const flattenNodes = (nodes: AnyNode[]): AnyNode[] =>
    nodes.flatMap((n) => [n, ...flattenNodes(childrenOf(n))]);
  const existingForms = doc.pages.flatMap((p) =>
    flattenNodes(p.tree)
      .filter((n) => n.type === "form" || n.type === "survey" || n.type === "quiz" || n.type === "subscribe" || n.type === "orderForm")
      .map((node) => ({ page: p, node })),
  );

  const insertExistingForm = (source: AnyNode) => {
    if (!page) return;
    const clone = cloneSubtree(source);
    let tree = activeTree;
    let host: AnyNode | null = selectedId ? findNode(tree, selectedId)?.node ?? null : null;
    while (host) {
      const check = dropCheck(tree, clone.type, host);
      if (check.ok && !check.wrap) break;
      host = findNode(tree, host.id)?.parent ?? null;
    }
    if (host) tree = insertNode(tree, host.id, childrenOf(host).length, clone);
    else tree = insertNode(tree, null, tree.length, clone);
    editTree(() => tree);
    setSelectedId(clone.id);
    setToast({ message: `Added ${widgetOf(clone.type)?.name ?? clone.name}`, undo });
  };

  // "Move to section" — move an element/row into another section of this page.
  const moveToSection = (nodeId: string, targetId: string) => {
    if (!page) return;
    const target = moveIntoContainer(activeTree, nodeId, targetId);
    if (!target) {
      setToast({ message: "That element can't move into this section." });
      return;
    }
    editTree((tree) => moveNode(tree, nodeId, target.parentId, target.index));
    setSelectedId(nodeId);
    const targetName = findNode(activeTree, targetId)?.node.name ?? "section";
    setToast({ message: `Moved to ${targetName}`, undo });
  };

  const addQuick = (type: string, afterSectionId?: string | null) => {
    if (suppressClickRef.current) return; // pointer drag already handled it
    if (!page) return;
    const node = makeNode({ kind: "new", type });
    if (!node) return;
    let tree = activeTree;
    let placed: AnyNode = node;

    // Insert after a specific section — used by the "+" inserter and the picker.
    if (afterSectionId) {
      const hit = findNode(tree, afterSectionId);
      const rootCheck = dropCheck(tree, type, null);
      if (!hit || !rootCheck.ok) return;
      if (rootCheck.wrap === "section") placed = wrapInSection(node);
      tree = insertNode(tree, null, hit.index + 1, placed);
      editTree(() => tree);
      setSelectedId(placed.id);
      setToast({ message: `Added ${widgetOf(node.type)?.name ?? node.name}`, undo });
      return;
    }

    // Click-to-add (plan §5.1): insert into the nearest container that accepts the
    // type; otherwise auto-wrap in a Section → Row → Column.
    let host: AnyNode | null = selectedId ? findNode(tree, selectedId)?.node ?? null : null;
    while (host) {
      const check = dropCheck(tree, type, host);
      if (check.ok && !check.wrap) break;
      host = findNode(tree, host.id)?.parent ?? null;
    }
    if (host) {
      tree = insertNode(tree, host.id, childrenOf(host).length, node);
    } else {
      const rootCheck = dropCheck(tree, type, null);
      placed = rootCheck.ok && rootCheck.wrap === "section" ? wrapInSection(node) : node;
      tree = insertNode(tree, null, tree.length, placed);
    }
    editTree(() => tree);
    setSelectedId(placed.id);
    setToast({ message: `Added ${widgetOf(node.type)?.name ?? node.name}`, undo });
  };

  const applyAgentOps = (pageId: string, ops: DesignOp[]) => {
    const out = applyOps(doc, pageId, ops);
    if (out.done.length) {
      applyDoc(out.doc);
      setPageIdOverride(pageId);
      setEditingPopupId(null);
      setSelectedId((id) => (id && out.doc.pages.some((p) => p.id === pageId && findNode(p.tree, id)) ? id : null));
    }
    return { done: out.done, skipped: out.skipped };
  };

  /** Puts a design from the Elements library on the page: a popup becomes a popup, a section goes after the selected one, anything
      smaller goes into the selected column (or a new section of its own). */
  const insertDesign = (item: CatalogItem) => {
    if (!page) return;
    if (item.popup) {
      const popup = item.popup();
      applyDoc(addPopup(doc, page.id, popup));
      setEditingPopupId(popup.id);
      setPopupSettingsTab("general");
      setPopupDrawer("settings");
      setSelectedId(null);
      return;
    }
    const node = freshNode(item);
    let tree = !editingPopup && isBlankPage(activeTree) && node.type === "section" ? [] : activeTree;
    const path = selectedId ? nodePath(tree, selectedId) : [];
    let placed: AnyNode = node;
    const column = [...path].reverse().find((n) => n.type === "column");
    if (node.type !== "section" && node.type !== "row" && column) {
      tree = insertNode(tree, column.id, childrenOf(column).length, node);
    } else {
      if (node.type === "row") { const wrap = createSection(1); wrap.children = [node]; placed = wrap; }
      else if (node.type !== "section") placed = wrapInSection(node);
      const after = path[0] ? tree.findIndex((n) => n.id === path[0].id) : -1;
      tree = insertNode(tree, null, after >= 0 ? after + 1 : tree.length, placed);
    }
    editTree(() => tree);
    setSelectedId(placed.id);
    setAriaMsg(`Added ${item.name}`);
  };
  const locate = (id: string) => {
    setSelectedId(id);
    (document.querySelector(`[data-bid="${id}"]`) as HTMLElement | null)?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  const leftTab = site ? (sitePanel === "elements" ? "add" : sitePanel) : ui.leftPanel.tab;
  const rightCollapsed = site ? !siteInspector : ui.rightPanel.collapsed;
  const toggleRight = () => (site ? setSiteInspector((v) => !v) : setUiState({ rightPanel: { ...ui.rightPanel, collapsed: !ui.rightPanel.collapsed } }));
  const openIndex = SITE_PANELS.findIndex((p) => p.key === sitePanel);
  const panelHeader = (p: (typeof SITE_PANELS)[number]) => (
    <button
      key={p.key}
      type="button"
      aria-expanded={sitePanel === p.key}
      onClick={() => setSitePanel(sitePanel === p.key ? null : p.key)}
      style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "10px 12px", border: "none", borderBottom: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-secondary)", fontSize: "0.7rem", fontWeight: 800, letterSpacing: "0.07em", textTransform: "uppercase", cursor: "pointer", textAlign: "left", flexShrink: 0 }}
    >
      <span aria-hidden style={{ width: 8 }}>{sitePanel === p.key ? "⌄" : "›"}</span>
      <EditorIcon name={p.key} size={14} />
      {p.label}
    </button>
  );

  const toggleHidden = (id: string) =>
    editTree((tree) =>
      updateNode(tree, id, (n) => {
        const hidden = n.hiddenDevices ?? [];
        return { ...n, hiddenDevices: hidden.includes(device) ? hidden.filter((x) => x !== device) : [...hidden, device] };
      }),
    );

  const setMode = (mode: BuilderMode) => {
    setUrlPreviewExited(true);
    if (mode === "focus") {
      setUiState({ mode: "design", leftPanel: { ...ui.leftPanel, collapsed: true }, rightPanel: { ...ui.rightPanel, collapsed: true }, appNavCollapsed: true });
    } else {
      setUiState({ mode, appNavCollapsed: mode === "preview" ? true : ui.appNavCollapsed });
    }
  };

  const quickItems: Array<{ type: string; name: string; icon: string; group: string; isNew?: boolean }> = [
    { type: "section", name: "Section (boxed)", icon: "⬒", group: "Layout" },
    ...[1, 2, 3, 4, 5, 6].map((n) => ({ type: `row-${n}`, name: `Row · ${n} column${n > 1 ? "s" : ""}`, icon: "▤", group: "Layout" })),
    ...QUICK_ADD_GROUPS.flatMap((group) =>
      group.types.map((type) => {
        const widget = widgetOf(type)!;
        return { type, name: widget.name, icon: widget.icon, group: group.label, isNew: widget.isNew };
      }),
    ),
  ];
  const filteredQuick = quickItems.filter((item) => item.name.toLowerCase().includes(search.toLowerCase()));
  const groups = Array.from(new Set(filteredQuick.map((i) => i.group)));
  const categoryGroups =
    addCategory === "rows"
      ? groups
          .filter((g) => g === "Layout")
          .map((g) => ({ group: g, items: filteredQuick.filter((i) => i.group === g && i.type !== "section") }))
      : addCategory === "elements"
        ? groups
            .filter((g) => g !== "Layout")
            .map((g) => ({ group: g, items: filteredQuick.filter((i) => i.group === g) }))
        : groups.map((g) => ({ group: g, items: filteredQuick.filter((i) => i.group === g) }));
  const marketplaceApps = MARKETPLACE_APPS.filter((app) =>
    marketplaceTab === "installed" ? installs.includes(app.key) : true,
  ).filter((app) =>
    `${app.name} ${app.description}`.toLowerCase().includes(marketplaceSearch.trim().toLowerCase()),
  );
  const breadcrumb = selectedId ? nodePath(activeTree, selectedId) : [];

  // Shared editor wiring for the tree being edited (page tree or popup tree).
  const editorDocProps: Omit<DocRendererProps, "tree"> = {
    global: doc.global,
    mode: "editor",
    pipelineId: doc.pipelineId,
    device,
    selectedId,
    dragOverParentId: null,
    onSelect: setSelectedId,
    onEditText: (id, propKey, value) => editTree((tree) => patchProps(tree, id, { [propKey]: value })),
    onPatchProps: (id, patch) => editTree((tree) => patchProps(tree, id, patch)),
    onNavigate: (pageId) => {
      setPageIdOverride(pageId);
      setSelectedId(null);
      setEditingPopupId(null);
    },
    onStartDrag: (node, e) => startDrag({ kind: "move", id: node.id }, e, node.name || node.type),
    onAction: moveNodeAction,
    moveTargets: activeTree.map((n) => ({ id: n.id, label: n.name || n.type })),
    onMoveTo: moveToSection,
    onInsertAfter: (id) => {
      setSectionPickerTarget(id);
      setShowSectionPicker(true);
    },
  };

  const leftTabs: Array<{ key: "add" | "layers" | "pages"; icon: string; label: string }> = [
    { key: "add", icon: "＋", label: "Quick Add" },
    { key: "layers", icon: "☰", label: "Layers" },
    { key: "pages", icon: "📄", label: "Pages" },
  ];
  const rightTabs: Array<{ key: "inspector" | "globals"; icon: string; label: string }> = [
    { key: "inspector", icon: "⚙", label: "Inspector" },
    { key: "globals", icon: "🎨", label: "Global styles" },
  ];

  // A website is edited full screen. The console's sidebar and header sit above anything inside the page, so it is drawn on the body.
  // (Website mode only renders after its site has loaded in the browser, so there is a body to draw on.)
  const fullScreen = (node: ReactElement) => (site ? createPortal(<div className="wb-editor" style={{ position: "fixed", inset: 0, zIndex: 60, overflow: "hidden", background: "var(--bg-base)" }}>{node}</div>, document.body) : node);

  // ── Preview mode (§4.3 / §8): chrome hidden, page interactive, sandboxed forms ──
  if (activeMode === "preview") {
    return fullScreen(
      <div style={{ display: "flex", flexDirection: "column", height: "100vh", background: "var(--c-0b0b10)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", background: "var(--bg-panel)", borderBottom: "1px solid var(--border)" }}>
          <strong style={{ fontSize: "0.8rem" }}>👁 Preview</strong>
          <span style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>Forms are sandboxed — no leads are created.</span>
          <div style={{ marginLeft: "auto", display: "flex", gap: 6, alignItems: "center" }}>
            {(Object.keys(LOGICAL_WIDTH) as DeviceKey[]).map((d) => (
              <button key={d} type="button" onClick={() => setUiState({ device: d })} style={{ padding: "5px 10px", fontSize: "0.72rem", borderRadius: 8, cursor: "pointer", border: `1px solid ${device === d ? "var(--border-accent)" : "var(--border)"}`, background: device === d ? "var(--accent-glow)" : "transparent", color: device === d ? "var(--accent-light)" : "var(--text-muted)" }}>
                {DEVICE_LABEL[d]}
              </button>
            ))}
            <select value={ui.zoom} onChange={(e) => setUiState({ zoom: e.target.value as ZoomKey })} aria-label="Zoom" style={{ padding: "5px 8px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-primary)", fontSize: "0.72rem" }}>
              {ZOOMS.map((z) => (
                <option key={z} value={z}>
                  {z === "fit" ? "Fit" : `${z}%`}
                </option>
              ))}
            </select>
            <button type="button" onClick={() => { setUiState({ mode: "design" }); setUrlPreviewExited(true); }} style={{ padding: "6px 14px", borderRadius: 8, border: "none", background: "var(--accent)", color: "var(--white)", fontWeight: 700, fontSize: "0.75rem", cursor: "pointer" }}>
              ← Back to editing
            </button>
          </div>
        </div>
        <div style={{ flex: 1, overflow: "hidden", position: "relative", display: "flex", flexDirection: "column" }}>
          <div style={{ flex: 1, overflow: "auto", padding: 24 }}>
            <div style={{ width: logicalWidth * scale, height: frameHeight * scale, margin: "0 auto", boxShadow: "0 22px 60px color-mix(in srgb, var(--black) 50%, transparent)", borderRadius: 10, overflow: "hidden" }}>
              <div ref={frameRef} style={{ width: logicalWidth, transform: `scale(${scale})`, transformOrigin: "top left" }}>
                <DocRenderer
                  tree={page.tree}
                  global={doc.global}
                  mode="preview"
                  pipelineId={doc.pipelineId}
                  device={device}
                  onNavigate={(pageId) => {
                    setPageIdOverride(pageId);
                    setSelectedId(null);
                  }}
                />
              </div>
            </div>
          </div>
          <PopupHost popups={page.popups} global={doc.global} mode="preview" pipelineId={doc.pipelineId} position="absolute" />
        </div>
        <div aria-live="polite" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>{ariaMsg}</div>
      </div>
    );
  }

  return fullScreen(
    <div style={{ display: "flex", flexDirection: "column", background: "var(--bg-base)", height: "100vh" }}>
      {/* ── Top bar (§4.1 toolbar) ── */}
      {site ? (
        <SiteHeader
          backHref={site.backHref}
          title={doc.title}
          pages={doc.pages}
          pageId={page.id}
          onPage={(id) => { setPageIdOverride(id); setSelectedId(null); setEditingPopupId(null); setPopupDrawer((d) => (d === "settings" ? "list" : d)); }}
          address={`${typeof window !== "undefined" ? window.location.origin : ""}${site.pathBase}/${page.slug}`}
          previewUrl={previewUrl}
          liveUrl={liveUrl}
          saveState={saveState === "saved" ? "saved" : "unsaved"}
          device={device}
          onDevice={(d) => setUiState({ device: d })}
          zoom={ui.zoom}
          zoomPercent={Math.round(scale * 100)}
          onZoom={(z) => setUiState({ zoom: z })}
          onSeo={() => { setSelectedId(null); setSiteView("page"); }}
          seoScore={pageHealth(doc, page).score}
          onFiles={() => { setSelectedId(null); setSiteView("files"); }}
          onDomain={site.domainEndpoint ? () => { setSelectedId(null); setSiteView("domain"); } : undefined}
          view={siteView}
          onDesign={() => setSiteView("design")}
          onPopups={() => setPopupDrawer("list")}
          onSections={() => { setSectionPickerTarget(null); setShowSectionPicker(true); }}
          onTracking={openTracking}
          onPreview={() => setMode("preview")}
          onUndo={past.length ? undo : undefined}
          onRedo={future.length ? redo : undefined}
          onSave={() => void site.save(doc).then((ok) => { setSaveState(ok ? "saved" : "unsaved"); setToast({ message: ok ? "Saved" : "Could not save. Check your connection and try again." }); })}
          onPublish={publish}
          publishing={publishing}
          panelOpen={!rightCollapsed}
          onPanel={toggleRight}
        />
      ) : (
      <header style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", borderBottom: "1px solid var(--border)", background: "var(--bg-panel)", flexWrap: "wrap" }}>
        <Link href={`/lead-magnets/${magnetId}/editor`} style={{ fontSize: "0.8rem", color: "var(--text-secondary)", textDecoration: "none" }}>
          ← Back
        </Link>
        <strong style={{ fontSize: "0.86rem" }}>{doc.title}</strong>
        <span style={{ fontSize: "0.66rem", padding: "3px 9px", borderRadius: 999, border: "1px solid var(--border)", color: saveState === "saved" ? "var(--emerald-400)" : "var(--text-muted)" }}>
          {saveState === "saved" ? "Saved ✓" : "Unsaved ●"}
        </span>

        <select
          aria-label="Switch page"
          value={page.id}
          onChange={(e) => {
            setPageIdOverride(e.target.value);
            setSelectedId(null);
            setEditingPopupId(null);
            setPopupDrawer((d) => (d === "settings" ? "list" : d));
          }}
          style={{ padding: "5px 8px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-primary)", fontSize: "0.78rem" }}
        >
          {doc.pages.map((p) => (
            <option key={p.id} value={p.id}>
              Page: {p.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={openTracking}
          title="Tracking code — Facebook & Google Ads (Header / Footer)"
          aria-label="Tracking code"
          style={{
            padding: "5px 10px",
            borderRadius: 8,
            border: "1px solid var(--border)",
            background: "transparent",
            color: "var(--text-secondary)",
            cursor: "pointer",
            fontFamily: "monospace",
            fontSize: "0.72rem",
          }}
        >
          {"</>"}
        </button>
        <button
          type="button"
          onClick={() => setPopupDrawer(popupDrawer === "closed" ? "list" : "closed")}
          title="Popups — create and manage page popups"
          aria-label="Popups"
          aria-expanded={popupDrawer !== "closed"}
          style={{
            padding: "5px 10px",
            borderRadius: 8,
            border: `1px solid ${popupDrawer !== "closed" ? "var(--border-accent)" : "var(--border)"}`,
            background: popupDrawer !== "closed" ? "var(--accent-glow)" : "transparent",
            color: "var(--text-secondary)",
            cursor: "pointer",
            fontSize: "0.72rem",
          }}
        >
          ⬡ Popups
        </button>

        <div style={{ display: "flex", gap: 4, marginLeft: "auto", alignItems: "center", flexWrap: "wrap" }}>
          {/* Mode switcher (§4.3) */}
          <div style={{ display: "flex", border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden" }}>
            {([["design", "Design"], ["focus", "Focus"], ["preview", "Preview"]] as Array<[BuilderMode, string]>).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setMode(mode)}
                title={mode === "focus" ? "Focus mode (Ctrl+\\)" : mode === "preview" ? "Preview mode (Ctrl+Shift+P)" : "Design mode"}
                style={{ padding: "5px 11px", fontSize: "0.72rem", border: "none", cursor: "pointer", background: (mode === "focus" ? ui.leftPanel.collapsed && ui.rightPanel.collapsed : activeMode === mode) ? "var(--accent-glow)" : "transparent", color: (mode === "focus" ? ui.leftPanel.collapsed && ui.rightPanel.collapsed : activeMode === mode) ? "var(--accent-light)" : "var(--text-muted)" }}
              >
                {label}
              </button>
            ))}
          </div>

          <button type="button" onClick={() => setUiState({ leftPanel: { ...ui.leftPanel, collapsed: !ui.leftPanel.collapsed } })} title="Toggle elements panel (Ctrl+[)" aria-label="Toggle elements panel" aria-expanded={!ui.leftPanel.collapsed} style={{ padding: "5px 9px", borderRadius: 8, border: `1px solid ${!ui.leftPanel.collapsed ? "var(--border-accent)" : "var(--border)"}`, background: !ui.leftPanel.collapsed ? "var(--accent-glow)" : "transparent", color: "var(--text-secondary)", cursor: "pointer" }}>
            ◧
          </button>
          <button type="button" onClick={toggleRight} title="Toggle inspector (Ctrl+])" aria-label="Toggle inspector" aria-expanded={!rightCollapsed} style={{ padding: "5px 9px", borderRadius: 8, border: `1px solid ${!rightCollapsed ? "var(--border-accent)" : "var(--border)"}`, background: !rightCollapsed ? "var(--accent-glow)" : "transparent", color: "var(--text-secondary)", cursor: "pointer" }}>
            ◨
          </button>

          {(Object.keys(LOGICAL_WIDTH) as DeviceKey[]).map((d) => (
            <button key={d} type="button" title={DEVICE_LABEL[d]} onClick={() => setUiState({ device: d })} style={{ padding: "5px 10px", fontSize: "0.72rem", borderRadius: 8, cursor: "pointer", border: `1px solid ${device === d ? "var(--border-accent)" : "var(--border)"}`, background: device === d ? "var(--accent-glow)" : "transparent", color: device === d ? "var(--accent-light)" : "var(--text-muted)" }}>
              {DEVICE_LABEL[d]}
            </button>
          ))}
          <select value={ui.zoom} onChange={(e) => setUiState({ zoom: e.target.value as ZoomKey })} aria-label="Zoom" style={{ padding: "5px 8px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-primary)", fontSize: "0.72rem" }}>
            {ZOOMS.map((z) => (
              <option key={z} value={z}>
                {z === "fit" ? "Fit" : `${z}%`}
              </option>
            ))}
          </select>
          <span style={{ fontSize: "0.66rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>
            {`Editing ${DEVICE_LABEL[device]} · `}{Math.round(scale * 100)}%
          </span>
          <button type="button" onClick={undo} disabled={!past.length} title="Undo (Ctrl+Z)" style={{ padding: "5px 10px", borderRadius: 8, border: "1px solid var(--border)", background: "transparent", color: "var(--text-secondary)", cursor: past.length ? "pointer" : "not-allowed", opacity: past.length ? 1 : 0.5 }}>
            ↶
          </button>
          <button type="button" onClick={redo} disabled={!future.length} title="Redo (Ctrl+Y)" style={{ padding: "5px 10px", borderRadius: 8, border: "1px solid var(--border)", background: "transparent", color: "var(--text-secondary)", cursor: future.length ? "pointer" : "not-allowed", opacity: future.length ? 1 : 0.5 }}>
            ↷
          </button>
          <Link href={previewUrl} target="_blank" style={{ padding: "5px 12px", borderRadius: 8, border: "1px solid var(--border)", color: "var(--text-secondary)", textDecoration: "none", fontSize: "0.75rem" }}>
            Open ↗
          </Link>
          <button type="button" onClick={publish} disabled={publishing} style={{ padding: "6px 16px", borderRadius: 8, border: "none", background: "var(--accent)", color: "var(--white)", fontWeight: 800, fontSize: "0.78rem", cursor: publishing ? "wait" : "pointer", opacity: publishing ? 0.7 : 1 }}>
            {publishing ? "Publishing…" : "Publish"}
          </button>
        </div>
      </header>
      )}


      <div style={{ display: "flex", flex: 1, minHeight: 0, position: "relative" }}>
        {siteView === "page" && site && (
          <div style={{ position: "absolute", inset: 0, zIndex: 70 }}>
            <PageSettings key={page.id} siteId={magnetId} doc={doc} pageId={page.id} origin={typeof window !== "undefined" ? window.location.origin : ""} slug={site.pathBase.replace(/^\/site\//, "")}
              onChange={applyDoc} onMakeHome={(id) => applyDoc({ ...doc, startPageId: id })} />
          </div>
        )}
        {siteView === "files" && site && (
          <div style={{ position: "absolute", inset: 0, zIndex: 70 }}>
            <FilesView siteId={magnetId} doc={doc} siteName={doc.title} />
          </div>
        )}
        {siteView === "domain" && site?.domainEndpoint && (
          <div style={{ position: "absolute", inset: 0, zIndex: 70 }}>
            <DomainSettings siteId={magnetId} endpoint={site.domainEndpoint} onPublish={publish} publishing={publishing} onRenamed={(name) => applyDoc({ ...doc, title: name })} />
          </div>
        )}
        {/* ── Left panel (§4.1) ── */}
        <div style={{ display: "flex", flexShrink: 0 }}>
          {ui.leftPanel.collapsed && (
            <div style={{ width: 48, background: "var(--bg-panel)", borderRight: "1px solid var(--border)" }}>
              <RailButton icon="▶" label="Expand elements panel" onClick={() => setUiState({ leftPanel: { ...ui.leftPanel, collapsed: false } })} />
              {leftTabs.map((t) => (
                <RailButton key={t.key} icon={t.icon} label={t.label} onClick={() => setUiState({ leftPanel: { ...ui.leftPanel, collapsed: false, tab: t.key } })} />
              ))}
            </div>
          )}
          <div style={{ position: "relative", width: ui.leftPanel.collapsed ? 0 : site ? Math.max(320, leftWidth) : leftWidth, overflow: "hidden", transition: "width 180ms ease-out", display: "flex", flexDirection: "column", background: "var(--bg-panel)", borderRight: "1px solid var(--border)" }}>
            {site ? SITE_PANELS.slice(0, openIndex < 0 ? SITE_PANELS.length : openIndex + 1).map(panelHeader) : (
            <div style={{ display: "flex", borderBottom: "1px solid var(--border)" }}>
              {leftTabs.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setUiState({ leftPanel: { ...ui.leftPanel, tab: t.key } })}
                  style={{ flex: 1, padding: "9px 4px", fontSize: "0.72rem", fontWeight: 700, background: ui.leftPanel.tab === t.key ? "var(--accent-glow)" : "transparent", color: ui.leftPanel.tab === t.key ? "var(--accent-light)" : "var(--text-muted)", border: "none", borderBottom: ui.leftPanel.tab === t.key ? "2px solid var(--accent)" : "2px solid transparent", cursor: "pointer" }}
                >
                  {t.label}
                </button>
              ))}
            </div>
            )}

            {site && sitePanel === "elements" && (
              <ElementsPanel
                global={doc.global}
                tree={activeTree}
                onInsert={insertDesign}
                onLocate={locate}
                onRemove={(id) => moveNodeAction("delete", id)}
                extra={(category) =>
                  category === "store" ? (
                    <button type="button" onClick={storeInstalled ? removeStorePages : installStorePages} style={{ display: "block", width: "100%", padding: "9px 10px", border: "none", borderBottom: "1px solid var(--border)", background: "transparent", color: "var(--accent)", fontWeight: 700, fontSize: "0.78rem", textAlign: "left", cursor: "pointer" }}>
                      {storeInstalled ? "− Remove store pages" : "+ Create store"}
                    </button>
                  ) : category === "forms" && existingForms.length ? (
                    <div style={{ borderBottom: "1px solid var(--border)", paddingBottom: 4 }}>
                      <div style={{ padding: "8px 10px 2px", fontSize: "0.68rem", color: "var(--text-muted)" }}>Already on this site</div>
                      {existingForms.map(({ page: from, node }) => (
                        <button key={node.id} type="button" onClick={() => insertExistingForm(node)} style={{ display: "block", width: "100%", padding: "6px 10px", border: "none", background: "transparent", color: "var(--text-primary)", fontSize: "0.76rem", textAlign: "left", cursor: "pointer" }}>
                          {String(("props" in node && node.props.title) || node.type)} · {from.name}
                        </button>
                      ))}
                    </div>
                  ) : null
                }
              />
            )}

            {!site && leftTab === "add" && (
              <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
                {/* Category rail: Quick Add · Sections · Rows · Elements */}
                <div
                  style={{
                    width: 92,
                    flexShrink: 0,
                    borderRight: "1px solid var(--border)",
                    padding: "8px 6px",
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                    overflowY: "auto",
                  }}
                >
                  {ADD_CATEGORIES.map((cat) => (
                    <button
                      key={cat.key}
                      type="button"
                      aria-pressed={addCategory === cat.key}
                      onClick={() => setAddCategory(cat.key)}
                      style={{
                        padding: "8px 6px",
                        borderRadius: 8,
                        border: addCategory === cat.key ? "1px solid var(--border-accent)" : "1px solid transparent",
                        background: addCategory === cat.key ? "var(--accent-glow)" : "transparent",
                        color: addCategory === cat.key ? "var(--accent-light)" : "var(--text-secondary)",
                        fontSize: "0.68rem",
                        fontWeight: 700,
                        cursor: "pointer",
                        textAlign: "left",
                      }}
                    >
                      {cat.label}
                      {cat.isNew && (
                        <span
                          style={{
                            marginLeft: 6,
                            background: "var(--amber-400)",
                            color: "var(--bg-panel)",
                            fontSize: "0.52rem",
                            fontWeight: 800,
                            padding: "1px 6px",
                            borderRadius: 999,
                          }}
                        >
                          New
                        </span>
                      )}
                    </button>
                  ))}
                </div>

                <div style={{ flex: 1, overflowY: "auto", padding: 10 }}>
                  {addCategory === "socialWidgets" ? (
                    <>
                      <div style={{ fontSize: "0.85rem", fontWeight: 800, color: "var(--text-primary)", marginBottom: 8 }}>
                        Social widgets
                      </div>
                      <input
                        value={socialWidgetSearch}
                        onChange={(e) => setSocialWidgetSearch(e.target.value)}
                        placeholder="🔍 Search"
                        aria-label="Search social widgets"
                        style={{ width: "100%", padding: "7px 9px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-primary)", fontSize: "0.76rem", marginBottom: 10, boxSizing: "border-box" }}
                      />
                      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        {SOCIAL_WIDGET_PRESETS.filter((preset) =>
                          `${preset.name} ${preset.description}`.toLowerCase().includes(socialWidgetSearch.trim().toLowerCase()),
                        ).map((preset) => (
                          <div
                            key={preset.key}
                            role="button"
                            tabIndex={0}
                            title="Drag onto the canvas or click to insert"
                            aria-label={`Add ${preset.name}`}
                            onPointerDown={(e) => {
                              if (e.button === 0) startDrag({ kind: "new", type: `sw:${preset.key}` }, e, preset.name);
                            }}
                            onClick={() => addQuick(`sw:${preset.key}`)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                addQuick(`sw:${preset.key}`);
                              }
                            }}
                            style={{
                              padding: 12,
                              borderRadius: 10,
                              border: "1px solid var(--border)",
                              background: "var(--bg-elevated)",
                              cursor: "grab",
                              touchAction: "none",
                              userSelect: "none",
                            }}
                          >
                            {preset.key === "instagram-feed" ? (
                              <div
                                aria-hidden="true"
                                style={{ border: "1px solid var(--border)", borderRadius: 10, overflow: "hidden", background: "var(--bg-panel)", marginBottom: 10 }}
                              >
                                <div style={{ display: "flex", alignItems: "center", gap: 6, padding: 8 }}>
                                  <div
                                    style={{
                                      width: 22,
                                      height: 22,
                                      borderRadius: "50%",
                                      background: "linear-gradient(135deg, var(--accent), color-mix(in srgb, var(--accent) 55%, var(--c-2a1230)))",
                                      color: "var(--white)",
                                      fontSize: "0.62rem",
                                      fontWeight: 800,
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                    }}
                                  >
                                    Y
                                  </div>
                                  <div>
                                    <div style={{ fontSize: "0.62rem", fontWeight: 800, color: "var(--text-primary)" }}>Your brand</div>
                                    <div style={{ fontSize: "0.55rem", color: "var(--text-muted)" }}>@yourbrand</div>
                                  </div>
                                  <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
                                    {[
                                      ["740", "Posts"],
                                      ["3.3M", "Followers"],
                                      ["1.5K", "Following"],
                                    ].map(([count, label]) => (
                                      <div key={label} style={{ textAlign: "center" }}>
                                        <div style={{ fontSize: "0.58rem", fontWeight: 900, color: "var(--text-primary)" }}>{count}</div>
                                        <div style={{ fontSize: "0.48rem", color: "var(--text-muted)" }}>{label}</div>
                                      </div>
                                    ))}
                                    <span style={{ padding: "3px 8px", borderRadius: 999, background: "var(--accent)", color: "var(--white)", fontSize: "0.55rem", fontWeight: 800 }}>
                                      + Follow
                                    </span>
                                  </div>
                                </div>
                                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 2, padding: 8, paddingTop: 0 }}>
                                  {Array.from({ length: 8 }, (_, i) => (
                                    <img
                                      key={i}
                                      src={placeholderImage(`Post ${i + 1}`, 120, 90)}
                                      alt=""
                                      style={{ width: "100%", aspectRatio: "4 / 3", objectFit: "cover", borderRadius: 4, display: "block" }}
                                    />
                                  ))}
                                </div>
                              </div>
                            ) : (
                              <div
                                aria-hidden="true"
                                style={{
                                  height: 56,
                                  borderRadius: 10,
                                  border: "1px solid var(--border)",
                                  background: "var(--bg-panel)",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  gap: 8,
                                  marginBottom: 10,
                                  fontSize: "1.1rem",
                                }}
                              >
                                {preset.key === "social-icons" ? "🌐 𝕏 ▶ ✉" : "⇪ f 𝕏 in"}
                              </div>
                            )}
                            <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                              <span style={{ fontSize: "1.15rem", width: 30, textAlign: "center", flexShrink: 0 }}>
                                {preset.key === "instagram-feed" ? "◎" : preset.key === "social-icons" ? "🌐" : "⇪"}
                              </span>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontSize: "0.8rem", fontWeight: 800, color: "var(--text-primary)" }}>{preset.name}</div>
                                <div style={{ fontSize: "0.68rem", color: "var(--text-secondary)", marginTop: 2, lineHeight: 1.5 }}>
                                  {preset.description}
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : addCategory === "progress" ? (
                    <>
                      <div style={{ fontSize: "0.85rem", fontWeight: 800, color: "var(--text-primary)", marginBottom: 10 }}>
                        Progress Bars
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        {PROGRESS_PRESETS.map((preset) => {
                          const chrome = progressBarStyle(preset.variant);
                          return (
                            <div
                              key={preset.key}
                              role="button"
                              tabIndex={0}
                              title="Drag onto the canvas or click to insert"
                              aria-label={`Add ${preset.name} progress bar`}
                              onPointerDown={(e) => {
                                if (e.button === 0) startDrag({ kind: "new", type: `progress:${preset.key}` }, e, `${preset.name} bar`);
                              }}
                              onClick={() => addQuick(`progress:${preset.key}`)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  addQuick(`progress:${preset.key}`);
                                }
                              }}
                              style={{
                                padding: 12,
                                borderRadius: 10,
                                border: "1px solid var(--border)",
                                background: "var(--bg-elevated)",
                                cursor: "grab",
                                touchAction: "none",
                                userSelect: "none",
                              }}
                            >
                              <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-primary)", marginBottom: 8 }}>
                                {preset.name}
                              </div>
                              <div
                                aria-hidden="true"
                                style={{
                                  width: "100%",
                                  height: preset.variant === "underline" ? 6 : 12,
                                  overflow: "hidden",
                                  ...chrome.track,
                                }}
                              >
                                <div style={{ width: "72%", height: "100%", ...chrome.fill }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  ) : addCategory === "images" ? (
                    <>
                      <div style={{ fontSize: "0.85rem", fontWeight: 800, color: "var(--text-primary)", marginBottom: 10 }}>
                        Images — sizes &amp; shapes
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                        {IMAGE_PRESETS.map((preset) => {
                          const ratio = preset.styles["--img-ratio"] ?? "16 / 7";
                          const radius = preset.styles["--img-radius"] ?? "12px";
                          const [rw, rh] = ratio.split("/").map((v) => Number(v));
                          const previewHeight = 68;
                          const previewWidth = Math.round(previewHeight * ((rw && rh ? rw / rh : 2.3) || 1));
                          return (
                            <div
                              key={preset.key}
                              role="button"
                              tabIndex={0}
                              title="Drag onto the canvas or click to insert"
                              aria-label={`Add ${preset.name} image`}
                              onPointerDown={(e) => {
                                if (e.button === 0) startDrag({ kind: "new", type: `image:${preset.key}` }, e, `${preset.name} image`);
                              }}
                              onClick={() => addQuick(`image:${preset.key}`)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  addQuick(`image:${preset.key}`);
                                }
                              }}
                              style={{
                                padding: 10,
                                borderRadius: 10,
                                border: "1px solid var(--border)",
                                background: "var(--bg-elevated)",
                                cursor: "grab",
                                touchAction: "none",
                                userSelect: "none",
                              }}
                            >
                              <div style={{ height: previewHeight, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 8 }}>
                                <img
                                  src={placeholderImage(preset.name, 320, 220)}
                                  alt=""
                                  aria-hidden="true"
                                  style={{ width: previewWidth, height: previewHeight, borderRadius: radius, objectFit: "cover", maxWidth: "100%" }}
                                />
                              </div>
                              <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--text-primary)", textAlign: "center" }}>
                                {preset.name}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  ) : addCategory === "timers" ? (
                    <>
                      <div style={{ fontSize: "0.85rem", fontWeight: 800, color: "var(--text-primary)", marginBottom: 10 }}>
                        Countdown Timers
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        {TIMER_PRESETS.map((preset) => (
                          <div
                            key={preset.key}
                            role="button"
                            tabIndex={0}
                            title="Drag onto the canvas or click to insert"
                            aria-label={`Add ${preset.name}`}
                            onPointerDown={(e) => {
                              if (e.button === 0) startDrag({ kind: "new", type: `timer:${preset.key}` }, e, preset.name);
                            }}
                            onClick={() => addQuick(`timer:${preset.key}`)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                addQuick(`timer:${preset.key}`);
                              }
                            }}
                            style={{
                              padding: 12,
                              borderRadius: 10,
                              border: "1px solid var(--border)",
                              background: "var(--bg-elevated)",
                              cursor: "grab",
                              touchAction: "none",
                              userSelect: "none",
                            }}
                          >
                            <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-primary)", marginBottom: 8 }}>
                              {preset.name}
                            </div>
                            <div style={{ display: "flex", gap: 6, justifyContent: "center", flexWrap: "wrap" }}>
                              {(preset.kind === "minute"
                                ? (["Min", "Sec"] as const)
                                : (["Days", "Hrs", "Min", "Sec"] as const)
                              ).map((unit) => (
                                <div
                                  key={unit}
                                  aria-hidden="true"
                                  style={{
                                    minWidth: 42,
                                    padding: preset.variant === "minimal" ? "3px 8px" : "7px 9px",
                                    textAlign: "center",
                                    ...timerBoxStyle(preset.variant),
                                  }}
                                >
                                  <div style={{ fontSize: "1.05rem", fontWeight: 900, color: "inherit", lineHeight: 1.15, fontVariantNumeric: "tabular-nums" }}>
                                    {unit === "Days" ? "02" : unit === "Hrs" ? "14" : unit === "Min" ? "37" : "09"}
                                  </div>
                                  <div style={{ fontSize: "0.52rem", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "inherit", opacity: 0.75 }}>
                                    {unit}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : addCategory === "social" ? (
                    <>
                      <div style={{ fontSize: "0.85rem", fontWeight: 800, color: "var(--text-primary)", marginBottom: 10 }}>
                        Social Media Icons
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        {SOCIAL_ICON_PRESETS.map((preset) => (
                          <div
                            key={preset.key}
                            role="button"
                            tabIndex={0}
                            title="Drag onto the canvas or click to insert"
                            aria-label={`Add ${preset.name} social icons`}
                            onPointerDown={(e) => {
                              if (e.button === 0) startDrag({ kind: "new", type: `social:${preset.key}` }, e, `${preset.name} icons`);
                            }}
                            onClick={() => addQuick(`social:${preset.key}`)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                addQuick(`social:${preset.key}`);
                              }
                            }}
                            style={{
                              padding: 12,
                              borderRadius: 10,
                              border: "1px solid var(--border)",
                              background: "var(--bg-elevated)",
                              cursor: "grab",
                              touchAction: "none",
                              userSelect: "none",
                            }}
                          >
                            <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-primary)", marginBottom: 8 }}>
                              {preset.name}
                            </div>
                            <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
                              {SOCIAL_PLATFORMS.map((platform) => (
                                <span
                                  key={platform.key}
                                  aria-hidden="true"
                                  style={{
                                    width: 32,
                                    height: 32,
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    fontSize: "0.85rem",
                                    fontWeight: 800,
                                    ...socialIconStyle(preset.variant, platform.key),
                                  }}
                                >
                                  {platform.glyph}
                                </span>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : addCategory === "forms" ? (
                    <>
                      <div style={{ fontSize: "0.85rem", fontWeight: 800, color: "var(--text-primary)", marginBottom: 8 }}>
                        Create Forms, Surveys Or Quizzes
                      </div>

                      <div style={{ fontSize: "0.65rem", fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--text-muted)", margin: "4px 0 6px" }}>
                        Create
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 14 }}>
                        {([
                          ["form", "Create New Form", "▤"],
                          ["survey", "Create New Survey", "☷"],
                          ["quiz", "Create New Quiz", "☑"],
                        ] as const).map(([type, label, icon]) => (
                          <div
                            key={type}
                            role="button"
                            tabIndex={0}
                            title={`Add a new ${label.toLowerCase()}`}
                            aria-label={label}
                            onClick={() => addQuick(type)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                addQuick(type);
                              }
                            }}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 10,
                              padding: "10px 12px",
                              borderRadius: 8,
                              border: "1px solid var(--border-accent)",
                              background: "color-mix(in srgb, var(--accent) 10%, var(--bg-elevated))",
                              cursor: "pointer",
                            }}
                          >
                            <span style={{ fontSize: "1rem", width: 26, textAlign: "center" }}>{icon}</span>
                            <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--text-primary)" }}>{label}</span>
                          </div>
                        ))}
                      </div>

                      <div style={{ fontSize: "0.65rem", fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--text-muted)", margin: "4px 0 6px" }}>
                        Add Existing
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 14 }}>
                        {existingForms.length === 0 ? (
                          <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", padding: "10px 12px", border: "1px dashed var(--border)", borderRadius: 8 }}>
                            No forms yet — create one above and reuse it on any page.
                          </div>
                        ) : (
                          existingForms.map(({ page: sourcePage, node }) => (
                            <div
                              key={node.id}
                              role="button"
                              tabIndex={0}
                              title="Insert a copy of this form on the current page"
                              aria-label={`Add existing ${widgetOf(node.type)?.name ?? node.name} from ${sourcePage.name}`}
                              onClick={() => insertExistingForm(node)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  insertExistingForm(node);
                                }
                              }}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 10,
                                padding: "10px 12px",
                                borderRadius: 8,
                                border: "1px solid color-mix(in srgb, var(--emerald-400) 40%, transparent)",
                                background: "color-mix(in srgb, var(--emerald-400) 8%, transparent)",
                                cursor: "pointer",
                              }}
                            >
                              <span style={{ fontSize: "1rem", width: 26, textAlign: "center" }}>▤</span>
                              <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--text-primary)" }}>
                                {widgetOf(node.type)?.name ?? node.name}
                                <span style={{ display: "block", fontSize: "0.62rem", color: "var(--text-muted)", fontWeight: 500 }}>
                                  on {sourcePage.name}
                                </span>
                              </span>
                            </div>
                          ))
                        )}
                      </div>

                      <div style={{ fontSize: "0.65rem", fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--text-muted)", margin: "4px 0 6px" }}>
                        Form types
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        {FORM_PRESETS.map((preset) => (
                          <div
                            key={preset.key}
                            role="button"
                            tabIndex={0}
                            title="Drag onto the canvas or click to insert"
                            aria-label={`Add ${preset.name}`}
                            onPointerDown={(e) => {
                              if (e.button === 0) startDrag({ kind: "new", type: `form:${preset.key}` }, e, preset.name);
                            }}
                            onClick={() => addQuick(`form:${preset.key}`)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                addQuick(`form:${preset.key}`);
                              }
                            }}
                            style={{
                              padding: "10px 12px",
                              borderRadius: 8,
                              border: "1px solid var(--border)",
                              background: "var(--bg-elevated)",
                              cursor: "grab",
                              textAlign: "left",
                              touchAction: "none",
                              userSelect: "none",
                            }}
                          >
                            <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--text-primary)" }}>{preset.name}</div>
                            <div style={{ fontSize: "0.62rem", color: "var(--text-muted)", marginTop: 2 }}>
                              {String(preset.props.title ?? "")} · {String(preset.props.buttonText ?? "")}
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : addCategory === "buttons" ? (
                    <>
                      <div style={{ fontSize: "0.85rem", fontWeight: 800, color: "var(--text-primary)", marginBottom: 10 }}>Add a button</div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {BUTTON_PRESETS.map((preset) => (
                          <div
                            key={preset.key}
                            role="button"
                            tabIndex={0}
                            title="Drag onto the canvas or click to insert"
                            aria-label={`Add ${preset.name} button`}
                            onPointerDown={(e) => {
                              if (e.button === 0) startDrag({ kind: "new", type: `button:${preset.key}` }, e, `${preset.name} button`);
                            }}
                            onClick={() => addQuick(`button:${preset.key}`)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                addQuick(`button:${preset.key}`);
                              }
                            }}
                            style={{
                              padding: 12,
                              borderRadius: 10,
                              border: "1px solid var(--border)",
                              background: "var(--bg-elevated)",
                              cursor: "grab",
                              touchAction: "none",
                              userSelect: "none",
                              display: "flex",
                              justifyContent: "center",
                            }}
                          >
                            <span
                              aria-hidden="true"
                              style={{
                                ...(preset.styles as React.CSSProperties),
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontSize: "0.95rem",
                                pointerEvents: "none",
                                width: preset.styles.width === "100%" ? "100%" : undefined,
                              }}
                            >
                              Button
                            </span>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : addCategory === "store" ? (
                    <>
                      <div style={{ fontSize: "0.85rem", fontWeight: 800, color: "var(--text-primary)", marginBottom: 8 }}>Store</div>
                      {!storeInstalled ? (
                        <div style={{ padding: 14, borderRadius: 10, border: "1px solid var(--border)", background: "var(--bg-elevated)" }}>
                          <div style={{ fontSize: "0.82rem", fontWeight: 800, color: "var(--text-primary)" }}>🛍 Sell products on your funnel</div>
                          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", margin: "6px 0 12px", lineHeight: 1.6 }}>
                            Installing the Store adds five ready-made pages — Products List, Product details, Cart,
                            Checkout and Thank you — with the buttons already wired between them.
                          </div>
                          <button
                            type="button"
                            onClick={installStorePages}
                            style={{ width: "100%", padding: "10px 14px", borderRadius: 8, border: "none", background: "var(--accent)", color: "var(--white)", fontWeight: 800, fontSize: "0.78rem", cursor: "pointer" }}
                          >
                            Install Store
                          </button>
                        </div>
                      ) : (
                        <div style={{ padding: 14, borderRadius: 10, border: "1px solid color-mix(in srgb, var(--emerald-400) 40%, transparent)", background: "color-mix(in srgb, var(--emerald-400) 8%, transparent)" }}>
                          <div style={{ fontSize: "0.82rem", fontWeight: 800, color: "var(--emerald-400)" }}>✓ Store installed</div>
                          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", margin: "6px 0 12px", lineHeight: 1.7 }}>
                            Products List · Product details · Cart · Checkout · Thank you!
                          </div>
                          <div style={{ display: "flex", gap: 8 }}>
                            <button
                              type="button"
                              onClick={() => setUiState({ leftPanel: { ...ui.leftPanel, tab: "pages" } })}
                              style={{ flex: 1, padding: "9px 10px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-primary)", fontWeight: 700, fontSize: "0.72rem", cursor: "pointer" }}
                            >
                              View store pages
                            </button>
                            <button
                              type="button"
                              onClick={removeStorePages}
                              style={{ flex: 1, padding: "9px 10px", borderRadius: 8, border: "1px solid var(--red-400)", background: "transparent", color: "var(--red-400)", fontWeight: 700, fontSize: "0.72rem", cursor: "pointer" }}
                            >
                              Uninstall store
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  ) : addCategory === "marketplace" ? (
                    <>
                      <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
                        {([["all", "All Apps"], ["installed", "Installed"]] as const).map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            aria-pressed={marketplaceTab === key}
                            onClick={() => setMarketplaceTab(key)}
                            style={{
                              padding: "6px 12px",
                              borderRadius: 999,
                              border: `1px solid ${marketplaceTab === key ? "var(--border-accent)" : "var(--border)"}`,
                              background: marketplaceTab === key ? "var(--accent-glow)" : "var(--bg-elevated)",
                              color: marketplaceTab === key ? "var(--accent-light)" : "var(--text-secondary)",
                              fontSize: "0.7rem",
                              fontWeight: 700,
                              cursor: "pointer",
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <input
                        value={marketplaceSearch}
                        onChange={(e) => setMarketplaceSearch(e.target.value)}
                        placeholder="🔍 Search Apps"
                        aria-label="Search marketplace apps"
                        style={{ width: "100%", padding: "7px 9px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-primary)", fontSize: "0.76rem", marginBottom: 10, boxSizing: "border-box" }}
                      />
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {marketplaceApps.map((app) => {
                          const installed = installs.includes(app.key);
                          return (
                            <div
                              key={app.key}
                              style={{ display: "flex", gap: 10, padding: 10, borderRadius: 10, border: "1px solid var(--border)", background: "var(--bg-elevated)" }}
                            >
                              <img src={placeholderImage(app.name, 120, 120)} alt="" width={56} height={56} style={{ borderRadius: 8, flexShrink: 0 }} />
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: "0.78rem", fontWeight: 800, color: "var(--text-primary)" }}>{app.name}</div>
                                <div style={{ fontSize: "0.62rem", color: "var(--text-muted)" }}>{MARKETPLACE_AUTHOR}</div>
                                <div style={{ fontSize: "0.68rem", color: "var(--text-secondary)", margin: "5px 0 8px", lineHeight: 1.5 }}>{app.description}</div>
                                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                  <span
                                    style={{
                                      fontSize: "0.62rem",
                                      fontWeight: 800,
                                      padding: "3px 9px",
                                      borderRadius: 999,
                                      border: app.price === "Paid" ? "1px solid var(--red-400)" : "1px solid var(--emerald-400)",
                                      color: app.price === "Paid" ? "var(--red-400)" : "var(--emerald-400)",
                                    }}
                                  >
                                    {app.price}
                                  </span>
                                  <button
                                    type="button"
                                    title={installed ? "Click to uninstall" : "Install widget"}
                                    onClick={() => {
                                      const next = toggleInstall(installs, app.key);
                                      setInstalls(next);
                                      saveInstalls(next);
                                    }}
                                    style={{
                                      marginLeft: "auto",
                                      padding: "7px 14px",
                                      borderRadius: 8,
                                      border: "none",
                                      background: installed ? "color-mix(in srgb, var(--emerald-400) 15%, transparent)" : "var(--accent)",
                                      color: installed ? "var(--emerald-400)" : "var(--white)",
                                      fontWeight: 800,
                                      fontSize: "0.72rem",
                                      cursor: "pointer",
                                    }}
                                  >
                                    {installed ? "✓ Installed" : "⊙ Install"}
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                        {marketplaceApps.length === 0 && (
                          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", textAlign: "center", padding: "18px 8px" }}>
                            {marketplaceTab === "installed"
                              ? "No widgets installed yet — browse All Apps."
                              : "No apps match your search."}
                          </div>
                        )}
                      </div>
                    </>
                  ) : addCategory === "prebuilt" ? (
                    <SectionGallery
                      global={doc.global}
                      blank={SECTION_WIDTH_OPTIONS.map((option) => (
                        <SectionTile
                          key={option.key}
                          option={option}
                          onDragStart={(e) => startDrag({ kind: "new", type: `section-${option.key}` }, e, `${option.label} section`)}
                          onPick={() => {
                            addQuick(`section-${option.key}`, sectionPickerTarget);
                            setSectionPickerTarget(null);
                          }}
                        />
                      ))}
                      added={activeTree.map((n) => ({ id: n.id, name: sectionTitle(n) }))}
                      onPick={(key) => {
                        addQuick(`prebuilt:${key}`, sectionPickerTarget);
                            setSectionPickerTarget(null);
                      }}
                      onDragStart={(key, name, e) => startDrag({ kind: "new", type: `prebuilt:${key}` }, e, name)}
                      onLocate={(id) => {
                        setSelectedId(id);
                        (document.querySelector(`[data-bid="${id}"]`) as HTMLElement | null)?.scrollIntoView({ block: "center", behavior: "smooth" });
                      }}
                      onRemove={(id) => {
                        moveNodeAction("delete", id);
                        setToast({ message: "Removed the section", undo });
                      }}
                      onExpand={() => { setSectionPickerTarget(null); setShowSectionPicker(true); }}
                      />
                  ) : addCategory === "sections" ? (
                    <>
                      <div style={{ fontSize: "0.85rem", fontWeight: 800, color: "var(--text-primary)", marginBottom: 8 }}>Add A Section</div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                        {SECTION_WIDTH_OPTIONS.map((option) => (
                          <SectionTile
                            key={option.key}
                            option={option}
                            onDragStart={(e) => startDrag({ kind: "new", type: `section-${option.key}` }, e, `${option.label} section`)}
                            onPick={() => {
                              addQuick(`section-${option.key}`, sectionPickerTarget);
                              setSectionPickerTarget(null);
                            }}
                          />
                        ))}
                      </div>
                    </>
                  ) : (
                    <>
                      <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search elements…" aria-label="Search elements" style={{ width: "100%", padding: "7px 9px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-primary)", fontSize: "0.76rem", marginBottom: 10, boxSizing: "border-box" }} />
                      {categoryGroups.map(({ group, items }) => (
                        <div key={group} style={{ marginBottom: 12 }}>
                          <div style={{ fontSize: "0.65rem", fontWeight: 800, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>{group}</div>
                          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                            {items.map((item) => (
                              <div
                                key={item.type}
                                role="button"
                                tabIndex={0}
                                title="Drag onto the canvas, click to add, or press Space to place with the keyboard"
                                aria-label={`Add ${item.name}`}
                                onPointerDown={(e) => {
                                  if (e.button === 0) startDrag({ kind: "new", type: item.type }, e, item.name);
                                }}
                                onClick={() =>
                                  item.type === "section"
                                    ? (setSectionPickerTarget(null), setShowSectionPicker(true))
                                    : addQuick(item.type)
                                }
                                onKeyDown={(e) => {
                                  if (e.key === " ") {
                                    e.preventDefault();
                                    liftKeyboard({ kind: "new", type: item.type }, item.name);
                                  } else if (e.key === "Enter") {
                                    e.preventDefault();
                                    if (item.type === "section") {
                                      setSectionPickerTarget(null);
                                      setShowSectionPicker(true);
                                    } else addQuick(item.type);
                                  }
                                }}
                                style={{ padding: "9px 6px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-elevated)", fontSize: "0.68rem", textAlign: "center", cursor: "grab", color: "var(--text-primary)", touchAction: "none", userSelect: "none", position: "relative" }}
                              >
                                {item.isNew && (
                                  <span
                                    style={{
                                      position: "absolute",
                                      top: -7,
                                      right: -5,
                                      background: "var(--amber-400)",
                                      color: "var(--bg-panel)",
                                      fontSize: "0.55rem",
                                      fontWeight: 800,
                                      padding: "2px 7px",
                                      borderRadius: 999,
                                      lineHeight: 1.3,
                                    }}
                                  >
                                    New
                                  </span>
                                )}
                                <div style={{ fontSize: "1rem", marginBottom: 2 }}>{item.icon}</div>
                                {item.name}
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </div>
            )}

            {leftTab === "layers" && (
              <div style={{ flex: 1, overflowY: "auto" }}>
                <LayersPanel tree={activeTree} device={device} selectedId={selectedId} onSelect={site ? locate : setSelectedId} onToggleHidden={toggleHidden} />
              </div>
            )}

            {leftTab === "pages" && (
              <div style={{ flex: 1, overflowY: "auto", padding: 10 }}>
                {doc.pages.map((p, index) => (
                  <Fragment key={p.id}>
                    {p.pageType === "store" && doc.pages[index - 1]?.pageType !== "store" && (
                      <div
                        style={{
                          fontSize: "0.62rem",
                          fontWeight: 800,
                          letterSpacing: "0.08em",
                          textTransform: "uppercase",
                          color: "var(--text-muted)",
                          margin: "10px 2px 6px",
                        }}
                      >
                        Store pages
                      </div>
                    )}
                    <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "7px 8px", borderRadius: 8, border: `1px solid ${p.id === page.id ? "var(--border-accent)" : "var(--border)"}`, background: p.id === page.id ? "var(--accent-glow)" : "var(--bg-elevated)", marginBottom: 6 }}>
                    <div style={{ flex: 1, minWidth: 0 }} onClick={() => { setPageIdOverride(p.id); setSelectedId(null); }} role="button">
                      {renamingId === p.id ? (
                        <input
                          autoFocus
                          defaultValue={p.name}
                          onBlur={(e) => {
                            const name = e.target.value.trim() || p.name;
                            applyDoc(updatePage(doc, p.id, { name }));
                            setRenamingId(null);
                          }}
                          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                          style={{ width: "100%", fontSize: "0.74rem", padding: "2px 4px", borderRadius: 6, border: "1px solid var(--accent)" }}
                        />
                      ) : (
                        <div onDoubleClick={() => setRenamingId(p.id)} style={{ fontSize: "0.74rem", fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", cursor: "pointer" }}>
                          {p.name}
                          {p.id === doc.startPageId && <span style={{ fontSize: "0.6rem", color: "var(--accent-light)", marginLeft: 6 }}>★ start</span>}
                        </div>
                      )}
                      <div style={{ fontSize: "0.6rem", color: "var(--text-muted)" }}>/{p.slug}</div>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                      <button type="button" aria-label={`Move ${p.name} up`} onClick={() => applyDoc(movePage(doc, p.id, -1))} disabled={index === 0} style={{ fontSize: "0.6rem", border: "none", background: "none", cursor: index === 0 ? "default" : "pointer", color: "var(--text-muted)", padding: 0 }}>▲</button>
                      <button type="button" aria-label={`Move ${p.name} down`} onClick={() => applyDoc(movePage(doc, p.id, 1))} disabled={index === doc.pages.length - 1} style={{ fontSize: "0.6rem", border: "none", background: "none", cursor: index === doc.pages.length - 1 ? "default" : "pointer", color: "var(--text-muted)", padding: 0 }}>▼</button>
                    </div>
                    <button type="button" title="Duplicate page" aria-label={`Duplicate ${p.name}`} onClick={() => applyDoc(duplicatePage(doc, p.id))} style={{ border: "none", background: "none", cursor: "pointer", color: "var(--text-muted)", fontSize: "0.72rem", padding: 0 }}>⧉</button>
                    <button type="button" title="Set as start page" aria-label={`Set ${p.name} as start page`} onClick={() => applyDoc(setStartPage(doc, p.id))} style={{ border: "none", background: "none", cursor: "pointer", color: p.id === doc.startPageId ? "var(--accent-light)" : "var(--text-muted)", fontSize: "0.72rem", padding: 0 }}>★</button>
                    <button
                      type="button"
                      title="Delete page"
                      aria-label={`Delete ${p.name}`}
                      onClick={() => {
                        const next = removePage(doc, p.id);
                        if (next === doc) setToast({ message: "Can't delete the start page or the only Thank-you page." });
                        else {
                          applyDoc(next);
                          if (page.id === p.id) setPageIdOverride(next.startPageId);
                        }
                      }}
                      style={{ border: "none", background: "none", cursor: "pointer", color: "var(--red-400)", fontSize: "0.72rem", padding: 0 }}
                    >
                      🗑
                    </button>
                  </div>
                  </Fragment>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    const created = seedPage("content", "New page");
                    applyDoc(addPage(doc, created));
                    setPageIdOverride(created.id);
                  }}
                  style={{ width: "100%", padding: "8px", borderRadius: 8, border: "1px dashed var(--border-accent)", background: "transparent", color: "var(--accent-light)", fontSize: "0.74rem", cursor: "pointer", marginTop: 4 }}
                >
                  + Add new page
                </button>
              </div>
            )}

            {site && sitePanel === "styles" && (
              <div style={{ flex: 1, overflowY: "auto" }}>
                <SiteStylesPanel global={doc.global} onChange={(patch) => applyDoc({ ...doc, global: { ...doc.global, ...patch } })} />
              </div>
            )}
            {/* Stays mounted while another panel is open, so a reply in progress still lands. */}
            {site && (
              <div style={{ flex: 1, minHeight: 0, display: sitePanel === "agent" ? "flex" : "none", flexDirection: "column" }}>
                <DesignAgentPanel
                  siteId={magnetId}
                  doc={doc}
                  pageId={page.id}
                  selected={selectedNode && !editingPopup ? { id: selectedNode.id, name: isContainer(selectedNode) ? sectionTitle(selectedNode) : selectedNode.name || selectedNode.type } : null}
                  onClearSelection={() => setSelectedId(null)}
                  onApply={applyAgentOps}
                  onUndo={undo}
                  onTheme={(patch) => applyDoc({ ...doc, global: { ...doc.global, ...patch } })}
                />
              </div>
            )}
            {site && openIndex >= 0 && SITE_PANELS.slice(openIndex + 1).map(panelHeader)}
            {site && sitePanel !== "agent" && (
              <button type="button" aria-label="Open the AI Design Agent" title="AI Design Agent" onClick={() => setSitePanel("agent")} style={{ position: "absolute", right: 10, bottom: 4, width: 30, height: 30, borderRadius: "50%", border: "2px solid var(--bg-panel)", cursor: "pointer", zIndex: 5, boxShadow: "0 8px 22px rgba(0,0,0,0.4)", background: "radial-gradient(circle at 35% 30%, #fff, #4f8dfd 45%, #0b1020)" }} />
            )}
          </div>
          <Divider
            side="left"
            collapsed={ui.leftPanel.collapsed}
            onToggle={() => setUiState({ leftPanel: { ...ui.leftPanel, collapsed: !ui.leftPanel.collapsed } })}
            onResize={(delta) => setLeftWidth((w) => Math.min(420, Math.max(240, w + delta)))}
          />
        </div>

        {/* ── Canvas (§4.4 true-width + zoom-to-fit) ── */}
        <main style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", background: "var(--bg-base)" }}>
          <div style={{ display: site && !breadcrumb.length ? "none" : "flex", order: site ? 2 : 0, alignItems: "center", gap: 8, padding: "6px 12px", fontSize: "0.7rem", color: "var(--text-muted)", borderBottom: "1px solid var(--border)", background: site ? "var(--bg-panel)" : undefined }}>
            <span style={{ fontFamily: "monospace" }}>
              {site ? site.pathBase : `/lead-magnets/${magnetId}`}/{page.slug}
            </span>
            {breadcrumb.map((node, i) => (
              <span key={node.id} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                {i > 0 && <span>›</span>}
                <button type="button" onClick={() => setSelectedId(node.id)} title={`Select ${node.name}`} style={{ border: "none", background: i === breadcrumb.length - 1 ? "var(--accent-glow)" : "transparent", color: i === breadcrumb.length - 1 ? "var(--accent-light)" : "var(--text-secondary)", fontSize: "0.7rem", cursor: "pointer", borderRadius: 5, padding: "2px 5px" }}>
                  {node.name || node.type}
                </button>
              </span>
            ))}
            {!breadcrumb.length && <span>Page</span>}
            <span style={{ marginLeft: "auto" }}>Editing {DEVICE_LABEL[device]}</span>
          </div>

          <div ref={viewportRef} style={{ flex: 1, overflow: "auto", padding: 24, position: "relative" }}>
            <div style={{ width: logicalWidth * scale, height: frameHeight * scale, margin: "0 auto", boxShadow: "0 22px 60px color-mix(in srgb, var(--black) 35%, transparent)", borderRadius: 10, overflow: "hidden", transition: "width 180ms ease-out", position: "relative" }}>
              <div ref={frameRef} style={{ width: logicalWidth, transform: `scale(${scale})`, transformOrigin: "top left", position: "relative" }}>
                {editingPopup ? (
                  <>
                    {/* The page behind the popup — static, dimmed by the popup overlay. */}
                    <div aria-hidden="true" style={{ pointerEvents: "none" }}>
                      <DocRenderer tree={page.tree} global={doc.global} mode="preview" pipelineId={doc.pipelineId} device={device} />
                    </div>
                    <PopupFrame
                      popup={editingPopup}
                      position="absolute"
                      onClose={exitPopupEdit}
                      settingsButton={
                        <button
                          type="button"
                          onClick={() => setPopupDrawer("settings")}
                          style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "9px 18px", borderRadius: 8, border: "none", background: "var(--blue-600)", color: "var(--white)", fontWeight: 800, fontSize: "0.82rem", cursor: "pointer", boxShadow: "0 10px 26px color-mix(in srgb, var(--blue-600) 45%, transparent)" }}
                        >
                          <span aria-hidden="true">⚙</span> Popup Settings
                        </button>
                      }
                    >
                      <DocRenderer {...editorDocProps} tree={editingPopup.tree} canvasBackground={editingPopup.background} />
                    </PopupFrame>
                  </>
                ) : site && (activeTree.length === 0 || (sitePanel === "agent" && isBlankPage(activeTree))) ? (
                  <div data-canvas-root style={{ minHeight: 560, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", padding: 32, background: doc.global.pageBg, color: doc.global.text, fontFamily: doc.global.font }}>
                    <div style={{ fontSize: "2.6rem", fontWeight: 800, lineHeight: 1.15, maxWidth: 620 }}>Your website is ready to come to life.</div>
                    <p style={{ color: doc.global.muted, maxWidth: 520 }}>Use AI to design, build and publish your site. Type to the assistant to get started.</p>
                  </div>
                ) : (
                  <DocRenderer {...editorDocProps} tree={activeTree} />
                )}
              </div>
            </div>
          </div>
        </main>

        {/* ── Right panel (§4.1 inspector + §7.3 global styles) ── */}
        <div style={{ display: "flex", flexShrink: 0 }}>
          <Divider
            side="right"
            collapsed={rightCollapsed}
            onToggle={toggleRight}
            onResize={(delta) => setRightWidth((w) => Math.min(480, Math.max(280, w + delta)))}
          />
          <div style={{ width: rightCollapsed ? 0 : rightWidth, overflow: "hidden", transition: "width 180ms ease-out", display: "flex", flexDirection: "column", background: "var(--bg-panel)", borderLeft: "1px solid var(--border)" }}>
            <div style={{ display: "flex", borderBottom: "1px solid var(--border)" }}>
              {rightTabs.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setUiState({ rightPanel: { ...ui.rightPanel, tab: t.key } })}
                  style={{ flex: 1, padding: "9px 4px", fontSize: "0.72rem", fontWeight: 700, background: ui.rightPanel.tab === t.key ? "var(--accent-glow)" : "transparent", color: ui.rightPanel.tab === t.key ? "var(--accent-light)" : "var(--text-muted)", border: "none", borderBottom: ui.rightPanel.tab === t.key ? "2px solid var(--accent)" : "2px solid transparent", cursor: "pointer" }}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div style={{ flex: 1, overflowY: "auto" }}>
              {ui.rightPanel.tab === "inspector" ? (
                <Inspector
                  node={selectedNode}
                  device={device}
                  pages={doc.pages}
                  onPatchProps={(patch) => selectedId && editTree((tree) => patchProps(tree, selectedId, patch))}
                  onStylePatch={(patch: NodeStyle) => selectedId && editTree((tree) => updateNode(tree, selectedId, (n) => withStylePatch(n, device, patch)))}
                  onResetDeviceStyles={() => selectedId && editTree((tree) => updateNode(tree, selectedId, (n) => ({ ...n, styles: { ...n.styles, [device]: {} } })))}
                  onToggleHidden={(d) => selectedId && editTree((tree) => updateNode(tree, selectedId, (n) => ({ ...n, hiddenDevices: (n.hiddenDevices ?? []).includes(d) ? (n.hiddenDevices ?? []).filter((x) => x !== d) : [...(n.hiddenDevices ?? []), d] })))}
                  onDuplicate={() => selectedId && moveNodeAction("duplicate", selectedId)}
                  onDelete={() => selectedId && moveNodeAction("delete", selectedId)}
                />
              ) : (
                <GlobalStylesPanel global={doc.global} onChange={(patch) => applyDoc({ ...doc, global: { ...doc.global, ...patch } })} />
              )}
            </div>
          </div>
          {rightCollapsed && !site && (
            <div style={{ width: 48, background: "var(--bg-panel)", borderLeft: "1px solid var(--border)" }}>
              <RailButton icon="◀" label="Expand inspector" onClick={() => setUiState({ rightPanel: { ...ui.rightPanel, collapsed: false } })} />
              {rightTabs.map((t) => (
                <RailButton key={t.key} icon={t.icon} label={t.label} onClick={() => setUiState({ rightPanel: { ...ui.rightPanel, collapsed: false, tab: t.key } })} />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Drag overlay: ghost + insertion line + keyboard position (§5.3) ── */}
      {dragView && (
        <div aria-hidden="true" style={{ position: "fixed", inset: 0, zIndex: 80, pointerEvents: "none" }}>
          {dragView.line && (
            <div style={{ position: "fixed", left: dragView.line.left, top: dragView.line.top, width: dragView.line.width, height: dragView.line.height, background: "var(--accent)", borderRadius: 2, boxShadow: "0 0 10px color-mix(in srgb, var(--c-ec398e) 90%, transparent)" }} />
          )}
          {dragView.line && dragView.targetLabel && (
            <div style={{ position: "fixed", left: dragView.line.left + 6, top: dragView.line.top - 22, background: "var(--accent)", color: "var(--white)", fontSize: "0.62rem", fontWeight: 700, padding: "3px 8px", borderRadius: 999, whiteSpace: "nowrap" }}>
              Insert {dragView.targetLabel}
            </div>
          )}
          <div style={{ position: "fixed", left: dragView.x + 14, top: dragView.y + 14, background: "var(--c-171226)", color: "var(--white)", border: "1px solid color-mix(in srgb, var(--white) 25%, transparent)", borderRadius: 8, padding: "5px 10px", fontSize: "0.72rem", fontWeight: 700, opacity: 0.92, whiteSpace: "nowrap" }}>
            {dragView.copy ? "➕ copy " : "✥ "}
            {dragView.label}
          </div>
        </div>
      )}
      {kbdDrag && page && (
        <div aria-hidden="true" style={{ position: "fixed", inset: 0, zIndex: 80, pointerEvents: "none" }}>
          {(() => {
            const spot = kbdDrag.spots[kbdDrag.idx];
            const plan: DropPlan = { ...spot, wrap: null, label: "" };
            const line = lineFor(activeTree, plan);
            return line ? (
              <>
                <div style={{ position: "fixed", left: line.left, top: line.top, width: line.width, height: line.height, background: "var(--accent)", borderRadius: 2, boxShadow: "0 0 10px color-mix(in srgb, var(--c-ec398e) 90%, transparent)" }} />
                <div style={{ position: "fixed", left: line.left + 6, top: line.top - 22, background: "var(--accent)", color: "var(--white)", fontSize: "0.62rem", fontWeight: 700, padding: "3px 8px", borderRadius: 999, whiteSpace: "nowrap" }}>
                  {kbdDrag.label} — position {kbdDrag.idx + 1} of {kbdDrag.spots.length}
                </div>
              </>
            ) : null;
          })()}
        </div>
      )}

      {/* ── Popups drawer: priority list + Popup Settings (General / Styles) ── */}
      {popupDrawer !== "closed" && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Popup"
          style={{
            position: "fixed",
            top: 0,
            right: 0,
            bottom: 0,
            width: "min(380px, 94vw)",
            zIndex: 96,
            background: "var(--bg-panel)",
            borderLeft: "1px solid var(--border)",
            boxShadow: "-24px 0 60px color-mix(in srgb, var(--black) 45%, transparent)",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 16px", borderBottom: "1px solid var(--border)" }}>
            <strong style={{ fontSize: "0.95rem", color: "var(--text-primary)" }}>Popup</strong>
            <button
              type="button"
              aria-label="Close"
              onClick={() => setPopupDrawer("closed")}
              style={{ border: "none", background: "none", color: "var(--text-muted)", fontSize: "1rem", cursor: "pointer" }}
            >
              ✕
            </button>
          </div>
          {popupDrawer === "settings" && editingPopup ? (
            <PopupSettingsPanel popup={editingPopup} tab={popupSettingsTab} onTab={setPopupSettingsTab} onPatch={patchPopup} />
          ) : (
            <div style={{ flex: 1, overflowY: "auto" }}>
              <PopupListPanel
                popups={page.popups}
                onCreate={createNewPopup}
                onEdit={editPopup}
                onMove={(popupId, delta) => applyDoc(movePopup(doc, page.id, popupId, delta))}
                onDuplicate={(popupId) => applyDoc(duplicatePopup(doc, page.id, popupId))}
                onDelete={deletePopup}
              />
            </div>
          )}
        </div>
      )}

      {/* ── Tracking Code panel: Header / Footer snippets (plan §5.11) ── */}
      {showTracking && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Tracking Code"
          onClick={saveTracking}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 95,
            background: "color-mix(in srgb, var(--black) 55%, transparent)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(760px, 100%)",
              background: "var(--bg-panel)",
              border: "1px solid var(--border)",
              borderRadius: 14,
              padding: 18,
              boxShadow: "0 30px 80px color-mix(in srgb, var(--black) 50%, transparent)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <strong style={{ fontSize: "0.95rem", color: "var(--text-primary)" }}>Tracking Code</strong>
              <button
                type="button"
                aria-label="Close"
                onClick={saveTracking}
                style={{ border: "none", background: "none", color: "var(--text-muted)", fontSize: "1rem", cursor: "pointer" }}
              >
                ✕
              </button>
            </div>

            {site && <p role="note" style={{ margin: "0 0 10px", fontSize: "0.72rem", color: "var(--text-muted)" }}>{CUSTOM_CODE_NOTICE}</p>}

            <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
              {(["header", "footer"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  aria-pressed={trackingTab === tab}
                  onClick={() => setTrackingTab(tab)}
                  style={{
                    flex: 1,
                    padding: "10px 12px",
                    borderRadius: 8,
                    border: `1px solid ${trackingTab === tab ? "var(--border-accent)" : "var(--border)"}`,
                    background: trackingTab === tab ? "var(--accent-glow)" : "var(--bg-elevated)",
                    color: trackingTab === tab ? "var(--accent-light)" : "var(--text-secondary)",
                    fontWeight: 700,
                    fontSize: "0.78rem",
                    cursor: "pointer",
                  }}
                >
                  {tab === "header" ? "Header Tracking" : "Footer Tracking"}
                </button>
              ))}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>Insert:</span>
              {TRACKING_SNIPPETS.map((snippet) => (
                <button
                  key={snippet.key}
                  type="button"
                  title={`Add the ${snippet.name} template to the ${trackingTab} tab`}
                  onClick={() => insertTrackingSnippet(snippet)}
                  style={{
                    padding: "5px 10px",
                    borderRadius: 999,
                    border: "1px solid var(--border)",
                    background: "var(--bg-elevated)",
                    color: "var(--text-primary)",
                    fontSize: "0.68rem",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  + {snippet.name}
                </button>
              ))}
            </div>

            <TrackingEditor
              value={trackingDraft[trackingTab]}
              onChange={(next) => setTrackingDraft((draft) => ({ ...draft, [trackingTab]: next }))}
            />

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 12 }}>
              <span style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>
                Scripts run on published pages — Preview stays sandboxed so test visits never fire real pixels.
              </span>
              <button
                type="button"
                onClick={saveTracking}
                style={{ padding: "8px 18px", borderRadius: 8, border: "none", background: "var(--accent)", color: "var(--white)", fontWeight: 800, fontSize: "0.78rem", cursor: "pointer" }}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Add A Section dialog: the section library, with the blank width presets as its first entry ── */}
      {showSectionPicker && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Add A Section"
          onClick={() => setShowSectionPicker(false)}
          style={{ position: "fixed", inset: 0, zIndex: 95, background: "color-mix(in srgb, var(--black) 55%, transparent)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: "min(980px, 100%)", maxHeight: "88vh", display: "flex", flexDirection: "column", background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 14, padding: 18, boxShadow: "0 30px 80px color-mix(in srgb, var(--black) 50%, transparent)" }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
              <strong style={{ fontSize: "0.95rem", color: "var(--text-primary)" }}>Add A Section</strong>
              <button type="button" aria-label="Close" onClick={() => setShowSectionPicker(false)} style={{ border: "none", background: "none", color: "var(--text-muted)", fontSize: "1rem", cursor: "pointer" }}>✕</button>
            </div>
            <div style={{ overflowY: "auto", minHeight: 0 }}>
              <SectionGallery
                  global={doc.global}
                  wide
                  blank={SECTION_WIDTH_OPTIONS.map((option) => (
                    <SectionTile
                      key={option.key}
                      option={option}
                      onDragStart={(e) => startDrag({ kind: "new", type: `section-${option.key}` }, e, `${option.label} section`)}
                      onPick={() => {
                        addQuick(`section-${option.key}`, sectionPickerTarget);
                    setShowSectionPicker(false);
                    setSectionPickerTarget(null);
                      }}
                    />
                  ))}
                  added={activeTree.map((n) => ({ id: n.id, name: sectionTitle(n) }))}
                  onPick={(key) => {
                    addQuick(`prebuilt:${key}`, sectionPickerTarget);
                    setShowSectionPicker(false);
                    setSectionPickerTarget(null);
                  }}
                  onDragStart={(key, name, e) => startDrag({ kind: "new", type: `prebuilt:${key}` }, e, name)}
                  onLocate={(id) => {
                    setSelectedId(id);
                    (document.querySelector(`[data-bid="${id}"]`) as HTMLElement | null)?.scrollIntoView({ block: "center", behavior: "smooth" });
                  }}
                  onRemove={(id) => {
                    moveNodeAction("delete", id);
                    setToast({ message: "Removed the section", undo });
                  }}
                  />
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div role="status" style={{ position: "fixed", bottom: 18, left: "50%", transform: "translateX(-50%)", background: "var(--bg-elevated)", border: "1px solid var(--border-accent)", color: "var(--text-primary)", padding: "10px 18px", borderRadius: 10, fontSize: "0.8rem", zIndex: 90, boxShadow: "0 18px 40px color-mix(in srgb, var(--black) 40%, transparent)", display: "flex", gap: 12, alignItems: "center" }}>
          <span>{toast.message}</span>
          {toast.undo && (
            <button type="button" onClick={() => { toast.undo?.(); setToast(null); }} style={{ border: "none", background: "none", color: "var(--accent-light)", fontWeight: 700, cursor: "pointer", fontSize: "0.8rem" }}>
              Undo
            </button>
          )}
        </div>
      )}
      <div aria-live="polite" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
        {ariaMsg}
      </div>
    </div>
  );
}

