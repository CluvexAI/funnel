/**
 * Style engine (plan §7.2): compiles node styles into scoped CSS classes with
 * per-breakpoint media queries (desktop-first inheritance, plan §5.6).
 */
import { isContainer, type AnyNode, type DeviceKey, type NodeStyle, type GlobalStyles} from "./model";

/**
 * Breakpoints (plan §5.6) as **named container queries** (plan §4.4): they
 * evaluate against the canvas width (the device frame's logical width), not the
 * browser window. The container is named so the queries can never fall back to
 * viewport matching — a mobile override stays on mobile, everywhere.
 */
export const CONTAINER_NAME = "builder-canvas";

export const DEVICE_QUERY: Record<DeviceKey, string | null> = {
  desktop: null,
  tablet: "(max-width: 1023px)",
  mobile: "(max-width: 767px)",
};

/** Full @container at-rule header for a device (desktop has no query). */
export function containerQuery(device: DeviceKey): string | null {
  const query = DEVICE_QUERY[device];
  return query ? `@container ${CONTAINER_NAME} ${query}` : null;
}

/** @deprecated use DEVICE_QUERY — kept for callers that only need labels-free queries. */
export const DEVICE_MEDIA = DEVICE_QUERY;

export const DEVICE_LABEL: Record<DeviceKey, string> = {
  desktop: "Desktop",
  tablet: "Tablet",
  mobile: "Mobile",
};

export function toKebab(prop: string): string {
  return prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

export function cssBlock(selector: string, style: NodeStyle): string {
  const decls = Object.entries(style)
    .filter(([, value]) => value !== "" && value != null)
    .map(([prop, value]) => `${toKebab(prop)}: ${value};`)
    .join(" ");
  return decls ? `${selector}{${decls}}` : "";
}

/** Structural defaults so containers lay out — and stay visible — even before the user styles them. */
export function baseStyleFor(node: AnyNode): NodeStyle {
  switch (node.type) {
    case "section":
      return {
        position: "relative",
        width: "100%",
        boxSizing: "border-box",
        padding: "28px 20px",
        margin: "8px 0",
      };
    case "row":
      // Column gutters come from column margins (not `gap`) so N columns of
      // width% always fit on one line instead of wrapping.
      return {
        display: "flex",
        flexWrap: "wrap",
        alignItems: "stretch",
        columnGap: "0",
        rowGap: "10px",
        width: "100%",
        boxSizing: "border-box",
        padding: "12px",
        margin: "8px 0",
      };
    case "column":
      return {
        display: "flex",
        flexDirection: "column",
        gap: "12px",
        flexGrow: "0",
        flexShrink: "0",
        // Basis subtracts the column's own 16px horizontal margins, so any
        // number of columns sums to exactly 100% (no overflow → no wrapping).
        flexBasis: `calc(${node.width ?? 100}% - 16px)`,
        maxWidth: `calc(${node.width ?? 100}% - 16px)`,
        minWidth: "0",
        boxSizing: "border-box",
        padding: "12px 10px",
        margin: "4px 8px",
      };
    default:
      return { width: "100%", margin: "4px 0" };
  }
}

function mobileBaseFor(node: AnyNode): NodeStyle {
  // Columns stack full-width on phones unless the user overrides (plan §5.6).
  return node.type === "column" ? { flexBasis: "100%", maxWidth: "100%" } : {};
}

function classOf(node: AnyNode): string {
  return `b-${node.id}`;
}

export function nodeCss(node: AnyNode, defaults: NodeStyle = {}): string {
  const sel = `.${classOf(node)}`;
  let css = cssBlock(sel, themed(node, { ...baseStyleFor(node), ...defaults, ...(node.styles.desktop ?? {}) }));

  const tablet = { ...node.styles.tablet };
  if (Object.keys(tablet).length) {
    css += `\n${containerQuery("tablet")}{${cssBlock(sel, tablet)}}`;
  }

  const mobile = { ...mobileBaseFor(node), ...(node.styles.mobile ?? {}) };
  if (Object.keys(mobile).length) {
    css += `\n${containerQuery("mobile")}{${cssBlock(sel, mobile)}}`;
  }

  for (const device of node.hiddenDevices ?? []) {
    const query = containerQuery(device);
    if (query) css += `\n${query}{${sel}{display:none!important;}}`;
    else css += `\n${sel}{display:none!important;}`;
  }
  return css;
}

export function treeCss(nodes: AnyNode[], defaultsFor: (node: AnyNode) => NodeStyle = () => ({})): string {
  return nodes
    .map((node) => [nodeCss(node, defaultsFor(node)), isContainer(node) ? treeCss(node.children, defaultsFor) : ""].filter(Boolean).join("\n"))
    .join("\n");
}

/** CSS custom properties for global styles (plan §5.5 theme variables). The optional ones are written only when set. */
export function globalCss(global: GlobalStyles, selector = ":root"): string {
  const safe = (v: string) => v.replace(/[<>{};]/g, "");
  const vars: Array<[string, string | undefined]> = [
    ["--accent", global.accent], ["--page-bg", global.pageBg], ["--text", global.text], ["--muted", global.muted], ["--font", global.font],
    ["--radius", global.radius], ["--btn-bg", global.buttonBg], ["--btn-text", global.buttonText], ["--secondary", global.secondary],
    ["--secondary-text", global.secondaryText], ["--accent-text", global.accentText], ["--heading", global.heading],
    ["--heading-font", global.headingFont], ["--border-color", global.border], ["--surface", global.surface], ["--destructive", global.destructive],
  ];
  return `${selector}{${vars.filter((v): v is [string, string] => !!v[1]).map(([k, v]) => `${k}:${safe(v)};`).join("")}}`;
}

/** Headings take the heading colour and font; a section with its own text colour keeps its headings readable with it. */
function themed(node: AnyNode, style: NodeStyle): NodeStyle {
  const out: Record<string, unknown> = { ...style };
  if (out["--text"] && !out["--heading"]) out["--heading"] = out["--text"];
  if (node.type === "headline") {
    if (out.color === "var(--text)") out.color = "var(--heading, var(--text))";
    if (!out.fontFamily) out.fontFamily = "var(--heading-font, inherit)";
  }
  return out as NodeStyle;
}

/**
 * Stepper math for size fields (font size, spacing…): returns the next CSS size
 * for a +1/-1 arrow press. Understands px/rem/em/pt/%; falls back to 16px when
 * the value is empty or non-numeric (e.g. `clamp(…)`).
 */
export function stepSizeValue(value: string | undefined, dir: 1 | -1, fallback = 16): string {
  const match = (value ?? "").trim().match(/^(-?[\d.]+)\s*(px|rem|em|pt|%)?$/i);
  const unit = match?.[2]?.toLowerCase() ?? "px";
  const step = unit === "rem" || unit === "em" ? 0.1 : 1;
  const min = unit === "rem" || unit === "em" ? 0.1 : 1;
  const base = match && match[1] ? parseFloat(match[1]) : fallback;
  const next = Math.max(min, Math.round((base + dir * step) * 100) / 100);
  return `${next}${unit}`;
}

// ─── Element position (left / center / right / justify) ─────────────────────

export type ElementPosition = "left" | "center" | "right" | "justify";

/** Derive an element's position from its effective styles. */
export function elementPositionOf(styles: NodeStyle): ElementPosition {
  if (styles.width === "100%") return "justify";
  if (styles.marginLeft === "auto" && styles.marginRight === "auto") return "center";
  if (styles.marginLeft === "auto") return "right";
  return "left";
}

/**
 * Style patch that positions an element within its column: auto margins place a
 * shrink-to-fit box left/center/right, justify stretches it to full width.
 * Explicit widths (image sizes, custom px) are preserved.
 */
export function elementPositionPatch(position: ElementPosition, currentWidth?: string): NodeStyle {
  if (position === "justify") {
    return { width: "100%", marginLeft: "auto", marginRight: "auto" };
  }
  const patch: NodeStyle = {
    marginLeft: position === "left" ? "0" : "auto",
    marginRight: position === "right" ? "0" : "auto",
  };
  // Only shrink elements that currently stretch full width.
  if (currentWidth === "100%") patch.width = "fit-content";
  return patch;
}
