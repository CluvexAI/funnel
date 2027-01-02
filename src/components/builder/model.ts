/**
 * Builder document model (plan §7.2) — versioned JSON: Page { tree }, tree =
 * Section → Row → Column → Element, each node carries per-device styles.
 * All operations are pure functions so undo/redo is trivial (plan §5.13).
 */

import { normalizeMeta, normalizeSeo, normalizeSite, type PageSeo, type MetaTag, type SiteProfile } from "./site-seo";
import { EMPTY_TRACKING, normalizeTracking, type TrackingCode } from "./tracking";

export const SCHEMA_VERSION = 1;

// ─── Devices & styles ─────────────────────────────────────────────────────────

export type DeviceKey = "desktop" | "tablet" | "mobile";
export const DEVICES: DeviceKey[] = ["desktop", "tablet", "mobile"];

/** CSS declarations for one breakpoint (camelCase prop → CSS value). */
export type NodeStyle = Record<string, string>;
export type StyleSet = Partial<Record<DeviceKey, NodeStyle>>;

// ─── Nodes ────────────────────────────────────────────────────────────────────

export type ElementTypeName =
  | "headline"
  | "subheadline"
  | "paragraph"
  | "richText"
  | "bulletList"
  | "button"
  | "image"
  | "video"
  | "imageSlider"
  | "photoGallery"
  | "logoShowcase"
  | "blogPosts"
  | "categoryNav"
  | "socialShare"
  | "subscribe"
  | "testimonials"
  | "code"
  | "survey"
  | "quiz"
  | "calendar"
  | "services"
  | "rentals"
  | "map"
  | "svg"
  | "reviews"
  | "numberCounter"
  | "qrCode"
  | "pricingTable"
  | "countdown"
  | "minuteTimer"
  | "dayTimer"
  | "navMenu"
  | "progressBar"
  | "imageFeature"
  | "socialIcons"
  | "instagramFeed"
  | "orderConfirmation"
  | "orderForm"
  | "cart"
  | "searchBar"
  | "collectionList"
  | "featuredProducts"
  | "upsell"
  | "featuredProduct"
  | "digitalProduct"
  | "buyButton"
  | "divider"
  | "spacer"
  | "form"
  | "faq";

/** Widget prop values are schema-driven primitives. */
export type PropValue = string | number | boolean | string[] | null | undefined;
export type Props = Record<string, PropValue>;

export interface BaseNode {
  id: string;
  name: string;
  styles: StyleSet;
  /** Devices on which this node is hidden (plan §5.4 visibility). */
  hiddenDevices?: DeviceKey[];
}

export interface ContainerNode extends BaseNode {
  type: "section" | "row" | "column";
  children: AnyNode[];
  /** Columns only: width in percent of the row. */
  width?: number;
}

export interface ElementNode extends BaseNode {
  type: ElementTypeName;
  props: Props;
}

export type AnyNode = ContainerNode | ElementNode;

export function isContainer(node: AnyNode): node is ContainerNode {
  return node.type === "section" || node.type === "row" || node.type === "column";
}

/** Safe child access for any node. */
export function childrenOf(node: AnyNode): AnyNode[] {
  return isContainer(node) ? node.children : [];
}

/** Safe widget-prop access for any node. */
export function propsOf(node: AnyNode): Props {
  return isContainer(node) ? {} : node.props;
}

/** Which node types may live inside a container ("root" = page tree). */
export const ALLOWED_CHILDREN: Record<string, string[]> = {
  root: ["section"],
  section: ["row"],
  row: ["column"],
  column: [
    "headline",
    "subheadline",
    "paragraph",
    "richText",
    "bulletList",
    "button",
    "image",
    "video",
    "imageSlider",
    "photoGallery",
    "logoShowcase",
    "blogPosts",
    "categoryNav",
    "socialShare",
    "subscribe",
    "testimonials",
    "code",
    "survey",
    "quiz",
    "calendar",
    "services",
    "rentals",
    "map",
    "svg",
    "reviews",
    "numberCounter",
    "qrCode",
    "pricingTable",
    "countdown",
    "minuteTimer",
    "dayTimer",
    "navMenu",
    "progressBar",
    "imageFeature",
    "socialIcons",
    "instagramFeed",
    "orderConfirmation",
    "orderForm",
    "cart",
    "searchBar",
    "collectionList",
    "featuredProducts",
    "upsell",
    "featuredProduct",
    "digitalProduct",
    "buyButton",
    "divider",
    "spacer",
    "form",
    "faq",
  ],
};

export function canAccept(parent: AnyNode | null, child: AnyNode | string): boolean {
  const type = typeof child === "string" ? child : child.type;
  const kind = parent ? parent.type : "root";
  return (ALLOWED_CHILDREN[kind] ?? []).includes(type);
}

// ─── Pages & funnel ───────────────────────────────────────────────────────────

export type PageType = "optin" | "thankyou" | "content" | "custom" | "store";

/** When a popup opens (General → "Show popup on"). */
export type PopupTrigger = "exit" | "load" | "delay" | "scroll" | "click";

export const POPUP_TRIGGER_KEYS: PopupTrigger[] = ["exit", "load", "delay", "scroll", "click"];

/** Popup box width preset (General → Width). */
export type PopupWidth = "full" | "medium" | "small";

export const POPUP_WIDTH_KEYS: PopupWidth[] = ["full", "medium", "small"];

export interface PopupDoc {
  id: string;
  name: string;
  /** Disabled popups never fire (General → "Disable Popup"). */
  disabled: boolean;
  /** Close when the visitor clicks the backdrop (General → "Close popup on clicking outside"). */
  closeOnOutside: boolean;
  width: PopupWidth;
  trigger: PopupTrigger;
  /** Seconds to wait when trigger === "delay". */
  delaySeconds: number;
  /** Scroll depth % that fires trigger === "scroll". */
  scrollPercent: number;
  /** Backdrop behind the popup box (General → Background). */
  overlayColor: string;
  overlayOpacity: number;
  /** Popup box styles (Styles tab). */
  background: string;
  padding: number;
  borderRadius: number;
  shadow: boolean;
  /** Popup content — the same Section → Row → Column → Element vocabulary. */
  tree: AnyNode[];
}

export interface PageDoc {
  id: string;
  name: string;
  slug: string;
  pageType: PageType;
  isSystem?: boolean;
  tree: AnyNode[];
  /** Popups on this page — list order is the priority order (z-index). */
  popups: PopupDoc[];
  /** Search and share details of this page (websites). Missing = derived from the page's own text. */
  seo?: PageSeo;
  /** Code for this page only, on top of the site's (websites). */
  code?: TrackingCode;
  /** Extra <meta> tags of this page (websites), in the HTML as it is delivered. */
  meta?: MetaTag[];
}

export interface GlobalStyles {
  accent: string;
  pageBg: string;
  text: string;
  muted: string;
  font: string;
  radius: string;
  buttonBg: string;
  buttonText: string;
  /** Set from Global Styles; a page without them looks as it did before. */
  secondary?: string;
  secondaryText?: string;
  accentText?: string;
  heading?: string;
  headingFont?: string;
  border?: string;
  surface?: string;
  destructive?: string;
  scheme?: "auto" | "light" | "dark";
}

export interface FunnelDoc {
  schemaVersion: number;
  id: string;
  title: string;
  starterDesign: string;
  global: GlobalStyles;
  pipelineId: string | null;
  pages: PageDoc[];
  startPageId: string;
  /** Facebook/Google Ads snippets injected on published pages (plan §5.11). */
  tracking: TrackingCode;
  updatedAt: number;
  /** The business behind a website: name, address, profiles and the AI-crawler policy. Feeds structured data and the crawl files. */
  site?: SiteProfile;
}

// ─── Ids ──────────────────────────────────────────────────────────────────────

let idCounter = 0;

export function uid(prefix = "n"): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// ─── Node factories ───────────────────────────────────────────────────────────

/** Section content widths — the band stays full-bleed; the row inside is capped. */
export type SectionWidth = "full" | "wide" | "medium" | "small";

export const SECTION_WIDTH_OPTIONS: Array<{ key: SectionWidth; label: string; maxWidth: string; preview: number }> = [
  { key: "full", label: "Full Width", maxWidth: "100%", preview: 1 },
  { key: "wide", label: "Wide", maxWidth: "1120px", preview: 0.82 },
  { key: "medium", label: "Medium", maxWidth: "860px", preview: 0.62 },
  { key: "small", label: "Small", maxWidth: "620px", preview: 0.44 },
];

export function createColumn(width = 100): ContainerNode {
  return { id: uid("col"), type: "column", name: "Column", width, styles: {}, children: [] };
}

export function createRow(columns = 1): ContainerNode {
  return {
    id: uid("row"),
    type: "row",
    name: `Row · ${columns} col`,
    styles: {},
    // Exact fractional widths so N columns always sum to 100% (17% × 6 = 102%
    // would overflow and wrap).
    children: Array.from({ length: columns }, () => createColumn(100 / columns)),
  };
}

export function createSection(columns = 1, width: SectionWidth = "full"): ContainerNode {
  const option = SECTION_WIDTH_OPTIONS.find((o) => o.key === width) ?? SECTION_WIDTH_OPTIONS[0];
  const row = createRow(columns);
  if (option.key !== "full") {
    // Cap and centre the content while the section band stays full width.
    row.styles = { desktop: { maxWidth: option.maxWidth, marginLeft: "auto", marginRight: "auto" } };
  }
  return {
    id: uid("sec"),
    type: "section",
    name: `Section · ${option.label}`,
    styles: {},
    children: [row],
  };
}

export function createElementNode(type: ElementTypeName, props: Props): ElementNode {
  return { id: uid("el"), type, name: type, styles: {}, props };
}

export function cloneSubtree(node: AnyNode): AnyNode {
  const clone: AnyNode = { ...node, id: uid(node.type.slice(0, 3)), styles: { ...node.styles } };
  if (isContainer(clone)) {
    clone.children = clone.children.map((child) => cloneSubtree(child));
  } else {
    clone.props = { ...clone.props };
  }
  return clone;
}

// ─── Tree operations (pure) ───────────────────────────────────────────────────

export interface NodeHit {
  node: AnyNode;
  parent: AnyNode | null;
  index: number;
}

export function findNode(nodes: AnyNode[], id: string): NodeHit | null {
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.id === id) return { node, parent: null, index: i };
    if (isContainer(node)) {
      const hit = findNode(node.children, id);
      if (hit) return { node: hit.node, parent: hit.parent ?? node, index: hit.index };
    }
  }
  return null;
}

function insertInto(nodes: AnyNode[], parentId: string | null, index: number, node: AnyNode): AnyNode[] {
  if (parentId === null) {
    const next = nodes.slice();
    next.splice(Math.max(0, Math.min(index, next.length)), 0, node);
    return next;
  }
  return nodes.map((n) => {
    if (n.id === parentId && isContainer(n)) {
      const children = n.children.slice();
      children.splice(Math.max(0, Math.min(index, children.length)), 0, node);
      return { ...n, children };
    }
    if (isContainer(n) && n.children.length) {
      return { ...n, children: insertInto(n.children, parentId, index, node) };
    }
    return n;
  });
}

function removeFrom(nodes: AnyNode[], id: string): AnyNode[] {
  const result: AnyNode[] = [];
  for (const n of nodes) {
    if (n.id === id) continue;
    if (isContainer(n) && n.children.length) {
      result.push({ ...n, children: removeFrom(n.children, id) });
    } else {
      result.push(n);
    }
  }
  return result;
}

export function insertNode(nodes: AnyNode[], parentId: string | null, index: number, node: AnyNode): AnyNode[] {
  return insertInto(nodes, parentId, index, node);
}

export function removeNode(nodes: AnyNode[], id: string): AnyNode[] {
  return removeFrom(nodes, id);
}

export function moveNode(nodes: AnyNode[], id: string, parentId: string | null, index: number): AnyNode[] {
  const hit = findNode(nodes, id);
  if (!hit) return nodes;
  const fromParentId = hit.parent ? hit.parent.id : null;
  let target = index;
  if (fromParentId === parentId && hit.index < index) target -= 1;
  const pruned = removeFrom(nodes, id);
  return insertInto(pruned, parentId, target, hit.node);
}

export function duplicateNode(nodes: AnyNode[], id: string): AnyNode[] {
  const hit = findNode(nodes, id);
  if (!hit) return nodes;
  const clone = cloneSubtree(hit.node);
  return insertInto(nodes, hit.parent ? hit.parent.id : null, hit.index + 1, clone);
}

export function updateNode(nodes: AnyNode[], id: string, patch: (node: AnyNode) => AnyNode): AnyNode[] {
  return nodes.map((n) => {
    if (n.id === id) return patch(n);
    if (isContainer(n) && n.children.length) {
      return { ...n, children: updateNode(n.children, id, patch) };
    }
    return n;
  });
}

/** Shallow-merge a patch (e.g. props) into a node. */
export function patchNode(nodes: AnyNode[], id: string, patch: Record<string, unknown>): AnyNode[] {
  return updateNode(nodes, id, (n) => ({ ...n, ...patch }));
}

/** Shallow-merge widget props into an element node. */
export function patchProps(nodes: AnyNode[], id: string, patch: Props): AnyNode[] {
  return updateNode(nodes, id, (n) => (isContainer(n) ? n : { ...n, props: { ...n.props, ...patch } }));
}

// ─── Style helpers ────────────────────────────────────────────────────────────

/** Effective style at a breakpoint: desktop-first inheritance. */
export function effectiveStyle(node: AnyNode, device: DeviceKey): NodeStyle {
  const order: DeviceKey[] = device === "desktop" ? ["desktop"] : device === "tablet" ? ["desktop", "tablet"] : DEVICES;
  return order.reduce<NodeStyle>((acc, d) => ({ ...acc, ...(node.styles[d] ?? {}) }), {});
}

export function withStylePatch(node: AnyNode, device: DeviceKey, patch: NodeStyle): AnyNode {
  const current = { ...(node.styles[device] ?? {}) };
  for (const [key, value] of Object.entries(patch)) {
    if (value === "" || value == null) delete current[key];
    else current[key] = value;
  }
  const styles: StyleSet = { ...node.styles, [device]: current };
  return { ...node, styles };
}

/** True when this device stores its own value for the prop (rather than inheriting). */
export function isOverridden(node: AnyNode, device: DeviceKey, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(node.styles[device] ?? {}, prop);
}

// ─── Starter designs (plan §5.5 / §6) ─────────────────────────────────────────

export interface StarterDesign {
  key: string;
  name: string;
  swatch: string;
  global: GlobalStyles;
}

export const STARTER_DESIGNS: StarterDesign[] = [
  {
    key: "navy-violet",
    name: "Navy → Violet",
    swatch: "linear-gradient(135deg, #0f172a, #4c1d95)",
    global: {
      accent: "#8B5CF6",
      pageBg: "linear-gradient(160deg, #0f172a 0%, #1e1b4b 55%, #311042 100%)",
      text: "#FFFFFF",
      muted: "#B9AECB",
      font: "'Inter', 'Segoe UI', system-ui, sans-serif",
      radius: "14px",
      buttonBg: "linear-gradient(135deg, #8B5CF6, #A78BFA)",
      buttonText: "#FFFFFF",
    },
  },
  {
    key: "solid-dark",
    name: "Solid Dark",
    swatch: "#0E0E11",
    global: {
      accent: "#F472B6",
      pageBg: "#0E0E11",
      text: "#FFFFFF",
      muted: "#A1A1AA",
      font: "'Inter', 'Segoe UI', system-ui, sans-serif",
      radius: "12px",
      buttonBg: "#F472B6",
      buttonText: "#111114",
    },
  },
  {
    key: "pink-blush",
    name: "Pink → Blush",
    swatch: "linear-gradient(135deg, #be185d, #f9a8d4)",
    global: {
      accent: "#EC4899",
      pageBg: "linear-gradient(160deg, #7a1442 0%, #be185d 55%, #f9a8d4 100%)",
      text: "#FFFFFF",
      muted: "#FCE7F3",
      font: "'Inter', 'Segoe UI', system-ui, sans-serif",
      radius: "16px",
      buttonBg: "linear-gradient(135deg, #EC4899, #F472B6)",
      buttonText: "#FFFFFF",
    },
  },
  {
    key: "plum-pink",
    name: "Plum Pink",
    swatch: "linear-gradient(135deg, #2c1639, #7c2e64)",
    global: {
      accent: "#EE3D96",
      pageBg:
        "radial-gradient(ellipse 90% 55% at 80% 6%, rgba(236,57,142,0.30) 0%, rgba(236,57,142,0) 62%), linear-gradient(180deg, #2c1639 0%, #241335 26%, #170d22 58%, #1a1020 78%, #241419 100%)",
      text: "#FFFFFF",
      muted: "#B0A4BA",
      font: "'Inter', 'Segoe UI', system-ui, sans-serif",
      radius: "18px",
      buttonBg: "linear-gradient(135deg, #EC3A8E, #F062A6)",
      buttonText: "#FFFFFF",
    },
  },
];

export function designByKey(key: string): StarterDesign {
  return STARTER_DESIGNS.find((d) => d.key === key) ?? STARTER_DESIGNS[0];
}

// ─── Seeded pages ─────────────────────────────────────────────────────────────

function seededHeroTree(pageType: PageType): AnyNode[] {
  const hero = createSection(1);
  const column = (hero.children[0] as ContainerNode).children[0] as ContainerNode;
  hero.name = "Hero";
  hero.styles = { desktop: { paddingTop: "72px", paddingBottom: "72px", textAlign: "center" } };

  const headline = createElementNode("headline", {
    text: pageType === "thankyou" ? "You're in! 🎉" : "What If 100 Clients Pay You ₹30,000/year?",
  });
  headline.styles = { desktop: { fontSize: "clamp(2rem, 5vw, 3.25rem)", fontWeight: "800", lineHeight: "1.12" } };

  const sub = createElementNode("subheadline", {
    text:
      pageType === "thankyou"
        ? "Check your inbox — your download link is on its way."
        : "Launch a work-from-home digital agency — no course, no team, no office.",
  });
  sub.styles = { desktop: { fontSize: "1.15rem", maxWidth: "640px", margin: "0 auto" } };

  column.children.push(headline, sub);

  if (pageType === "thankyou") {
    const button = createElementNode("button", { label: "Back to home", linkType: "url", url: "/" });
    button.styles = { desktop: { marginTop: "8px" } };
    column.children.push(button);
  } else {
    const form = createElementNode("form", {
      buttonText: "Get Instant Free Access",
      showEmail: true,
      showPhone: true,
      consentEnabled: true,
      consentText:
        "I agree to be contacted about this enquiry by phone, SMS and email. I can reply STOP at any time to opt out.",
      successMessage: "You're all set! Check your inbox.",
      afterSubmit: "message",
      pageId: "",
      url: "",
    });
    form.styles = { desktop: { marginTop: "12px" } };
    column.children.push(form);
  }
  return [hero];
}

export function seedPage(pageType: PageType, name?: string): PageDoc {
  return {
    id: uid("page"),
    name: name ?? (pageType === "thankyou" ? "Thank you!" : pageType === "content" ? "Content" : "Opt-in"),
    slug: pageType === "thankyou" ? "thank-you" : pageType === "content" ? "content" : "opt-in",
    pageType,
    isSystem: pageType === "thankyou",
    tree: seededHeroTree(pageType),
    popups: [],
  };
}

/** Normalise a possibly-missing popups list (older saved documents). */
export function normalizePopups(raw: unknown): PopupDoc[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p): p is PopupDoc => !!p && typeof p === "object" && Array.isArray((p as PopupDoc).tree))
    .map((p) => ({
      id: p.id || uid("popup"),
      name: typeof p.name === "string" && p.name.trim() ? p.name : "Popup",
      disabled: p.disabled === true,
      closeOnOutside: p.closeOnOutside === true,
      width: POPUP_WIDTH_KEYS.includes(p.width) ? p.width : "medium",
      trigger: POPUP_TRIGGER_KEYS.includes(p.trigger) ? p.trigger : "exit",
      delaySeconds: Number.isFinite(p.delaySeconds) ? Number(p.delaySeconds) : 5,
      scrollPercent: Number.isFinite(p.scrollPercent) ? Number(p.scrollPercent) : 50,
      overlayColor: typeof p.overlayColor === "string" ? p.overlayColor : "#000000",
      overlayOpacity: Number.isFinite(p.overlayOpacity) ? Math.min(1, Math.max(0, Number(p.overlayOpacity))) : 0.5,
      background: typeof p.background === "string" ? p.background : "#ffffff",
      padding: Number.isFinite(p.padding) ? Number(p.padding) : 24,
      borderRadius: Number.isFinite(p.borderRadius) ? Number(p.borderRadius) : 12,
      shadow: p.shadow !== false,
      tree: p.tree,
    }));
}

export function createFunnelDoc(id: string, title: string, starterDesign: string): FunnelDoc {
  const design = designByKey(starterDesign);
  const optin = seedPage("optin");
  const thankyou = seedPage("thankyou");
  return {
    schemaVersion: SCHEMA_VERSION,
    id,
    title: title || "Untitled funnel",
    starterDesign: design.key,
    global: { ...design.global },
    pipelineId: null,
    pages: [optin, thankyou],
    startPageId: optin.id,
    tracking: { ...EMPTY_TRACKING },
    updatedAt: Date.now(),
  };
}

// ─── Page operations ──────────────────────────────────────────────────────────

export function withPages(doc: FunnelDoc, pages: PageDoc[], startPageId = doc.startPageId): FunnelDoc {
  return { ...doc, pages, startPageId, updatedAt: Date.now() };
}

export function addPage(doc: FunnelDoc, page: PageDoc): FunnelDoc {
  return withPages(doc, [...doc.pages, { ...page, slug: uniqueSlug(doc.pages, page.slug) }]);
}

export function duplicatePage(doc: FunnelDoc, pageId: string): FunnelDoc {
  const page = doc.pages.find((p) => p.id === pageId);
  if (!page) return doc;
  const copy: PageDoc = {
    ...page,
    id: uid("page"),
    name: `${page.name} copy`,
    slug: uniqueSlug(doc.pages, `${page.slug}-copy`),
    isSystem: false,
    tree: page.tree.map((n) => cloneSubtree(n)),
    popups: page.popups.map((popup) => ({
      ...popup,
      id: uid("popup"),
      tree: popup.tree.map((n) => cloneSubtree(n)),
    })),
  };
  const index = doc.pages.findIndex((p) => p.id === pageId);
  const pages = doc.pages.slice();
  pages.splice(index + 1, 0, copy);
  return withPages(doc, pages);
}

export function removePage(doc: FunnelDoc, pageId: string): FunnelDoc {
  const page = doc.pages.find((p) => p.id === pageId);
  // Guards (plan §5.7): never delete the last page, the start page, or the only Thank-you page.
  if (!page || doc.pages.length <= 1 || pageId === doc.startPageId) return doc;
  const thankyous = doc.pages.filter((p) => p.pageType === "thankyou");
  if (page.pageType === "thankyou" && thankyous.length <= 1) return doc;
  const pages = doc.pages.filter((p) => p.id !== pageId);
  return withPages(doc, pages);
}

export function movePage(doc: FunnelDoc, pageId: string, delta: number): FunnelDoc {
  const index = doc.pages.findIndex((p) => p.id === pageId);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= doc.pages.length) return doc;
  const pages = doc.pages.slice();
  const [page] = pages.splice(index, 1);
  pages.splice(target, 0, page);
  return withPages(doc, pages);
}

export function setStartPage(doc: FunnelDoc, pageId: string): FunnelDoc {
  if (!doc.pages.some((p) => p.id === pageId)) return doc;
  return { ...doc, startPageId: pageId, updatedAt: Date.now() };
}

export function updatePage(doc: FunnelDoc, pageId: string, patch: Partial<PageDoc>): FunnelDoc {
  return withPages(doc, doc.pages.map((p) => (p.id === pageId ? { ...p, ...patch } : p)));
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isValidSlug(slug: string): boolean {
  return SLUG_RE.test(slug);
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "page";
}

export function uniqueSlug(pages: PageDoc[], base: string, excludeId?: string): string {
  const root = slugify(base);
  const taken = new Set(pages.filter((p) => p.id !== excludeId).map((p) => p.slug));
  if (!taken.has(root)) return root;
  for (let i = 2; i < 100; i++) {
    const candidate = `${root}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${root}-${Date.now().toString(36)}`;
}

// ─── Migration (plan §7.2 "schema version with migrations") ───────────────────

export function migrateDoc(raw: unknown): FunnelDoc | null {
  if (!raw || typeof raw !== "object") return null;
  const input = raw as Partial<FunnelDoc>;
  if (!Array.isArray(input.pages) || input.pages.length === 0) return null;

  const pages: PageDoc[] = input.pages
    .filter((p): p is PageDoc => !!p && typeof p === "object" && Array.isArray((p as PageDoc).tree))
    .map((p) => ({
      id: p.id || uid("page"),
      name: p.name || "Page",
      slug: isValidSlug(p.slug) ? p.slug : slugify(p.slug || p.name || "page"),
      pageType: p.pageType || "custom",
      isSystem: p.isSystem,
      tree: p.tree,
      popups: normalizePopups(p.popups),
      ...(normalizeSeo(p.seo) ? { seo: normalizeSeo(p.seo) } : {}),
      ...(p.code?.header || p.code?.footer ? { code: normalizeTracking(p.code) } : {}),
      ...(normalizeMeta(p.meta).length ? { meta: normalizeMeta(p.meta) } : {}),
    }));

  const startPageId = pages.some((p) => p.id === input.startPageId) ? (input.startPageId as string) : pages[0].id;

  return {
    schemaVersion: SCHEMA_VERSION,
    id: input.id || uid("funnel"),
    title: input.title || "Untitled funnel",
    starterDesign: input.starterDesign || "navy-violet",
    global: { ...designByKey(input.starterDesign || "navy-violet").global, ...(input.global ?? {}) },
    pipelineId: input.pipelineId ?? null,
    pages,
    startPageId,
    tracking: normalizeTracking(input.tracking),
    updatedAt: input.updatedAt ?? Date.now(),
    ...(normalizeSite(input.site) ? { site: normalizeSite(input.site) } : {}),
  };
}
