/**
 * The website editor's Elements library: the category rail (Quick Add, Sections, Popups, …), the groups in each category and the
 * ready designs in each group. A count shown in the panel is always the real number of designs in that group.
 * Everything is built from the editor's own sections and widgets, so whatever is inserted stays fully editable.
 */
import { PREBUILT_SECTIONS, templateElement, templateSection } from "./prebuilt";
import { createPopup } from "./popups";
import { WIDGETS } from "./registry";
import {
  childrenOf,
  cloneSubtree,
  createRow,
  createSection,
  isContainer,
  type AnyNode,
  type ContainerNode,
  type ElementTypeName,
  type NodeStyle,
  type PopupDoc,
  type Props,
} from "./model";

export interface CatalogItem {
  key: string;
  name: string;
  /** A section, a row or a single element. */
  build: () => AnyNode;
  /** Popups make a popup instead of putting something on the page. */
  popup?: () => PopupDoc;
}
export interface CatalogGroup { key: string; name: string; items: CatalogItem[] }
export interface CatalogCategory {
  key: string;
  label: string;
  icon: string;
  /** "Added X": the element types counted on the page for this category ("section" counts sections). */
  added?: { label: string; types: string[] };
  groups: CatalogGroup[];
}

// ─── building blocks ──────────────────────────────────────────────────────────

const el = (type: ElementTypeName, props: Props = {}, style?: NodeStyle): AnyNode =>
  templateElement(type, { ...structuredClone(WIDGETS[type].defaultProps), ...props }, style);
const band = (children: AnyNode[], style: NodeStyle = { padding: "40px 24px" }): AnyNode => templateSection("wide", children, style);
const columns = (cells: AnyNode[][], gap = "20px"): AnyNode => {
  const row = createRow(cells.length);
  row.styles = { desktop: { gap } };
  childrenOf(row).forEach((c, i) => { (c as ContainerNode).children = cells[i]; });
  return row;
};
const rowSection = (row: AnyNode, style: NodeStyle = { padding: "32px 24px" }): AnyNode => {
  const s = createSection(1, "wide");
  s.children = [row];
  s.styles = { desktop: style };
  return s;
};

const group = (key: string, name: string, items: Array<[string, () => AnyNode]>): CatalogGroup => ({
  key,
  name,
  items: items.map(([label, build], i) => ({ key: `${key}-${i + 1}`, name: label, build })),
});

/** Every base design in every look, until there are `max`. */
function variants(key: string, name: string, bases: Array<[string, () => AnyNode]>, looks: Array<[string, (n: AnyNode) => AnyNode]>, max: number): CatalogGroup {
  const out: Array<[string, () => AnyNode]> = [];
  for (const [look, apply] of looks) for (const [base, build] of bases) if (out.length < max) out.push([`${base} · ${look}`, () => apply(build())]);
  return group(key, name, out);
}

// ─── looks ────────────────────────────────────────────────────────────────────

const paint = (style: NodeStyle) => (n: AnyNode): AnyNode => ({ ...n, styles: { ...n.styles, desktop: { ...n.styles.desktop, ...style } } });
const dark = (background: string): NodeStyle => ({ background, "--text": "#ffffff", "--muted": "#c8d0e0", borderRadius: "18px" });
const light = (background: string, text = "#14213d", muted = "#4b5568"): NodeStyle => ({ background, "--text": text, "--muted": muted, borderRadius: "18px" });
const alignLeft = (n: AnyNode): AnyNode =>
  isContainer(n)
    ? { ...n, children: n.children.map(alignLeft) }
    : { ...n, styles: { ...n.styles, desktop: { ...n.styles.desktop, textAlign: "left", marginLeft: "0", marginRight: "auto" } } };

const SURFACES: Array<[string, NodeStyle]> = [
  ["Classic", {}],
  ["Soft grey", light("#f4f6fa")],
  ["White card", { ...light("#ffffff"), border: "1px solid #e3e7ef", boxShadow: "0 14px 40px rgba(20,33,61,0.08)" }],
  ["Night", dark("#0b1220")],
  ["Navy fade", dark("linear-gradient(180deg, #14243f 0%, #0b1730 100%)")],
  ["Sky", light("linear-gradient(180deg, #eef6ff 0%, #dbeafe 100%)")],
  ["Cream", light("#fbf6ec", "#3a2f1c", "#6b5d45")],
  ["Mint", light("#ecfdf5", "#064e3b", "#3f6b5c")],
  ["Blush", light("#fff1f5", "#500724", "#7f4a5c")],
  ["Plum", dark("linear-gradient(135deg, #2e1065 0%, #581c87 100%)")],
  ["Ocean", dark("linear-gradient(135deg, #0c4a6e 0%, #0f766e 100%)")],
  ["Charcoal", dark("#17171c")],
];
const SECTION_LOOKS: Array<[string, (n: AnyNode) => AnyNode]> = [
  ...SURFACES.map(([name, s]): [string, (n: AnyNode) => AnyNode] => [name, paint(s)]),
  ...SURFACES.map(([name, s]): [string, (n: AnyNode) => AnyNode] => [`${name}, left`, (n) => paint(s)(alignLeft(n))]),
];

// ─── Sections ─────────────────────────────────────────────────────────────────

const SECTION_ORDER: Array<[string, string]> = [
  ["welcome", "Hero"], ["about", "About"], ["features", "Features"], ["services", "Services"], ["plan-selection", "Pricing"],
  ["testimonials", "Testimonials"], ["team", "Team"], ["cta", "Call to Action"], ["stats", "Stats"], ["partners", "Logos"],
  ["faqs", "FAQ"], ["gallery", "Gallery"], ["steps", "Steps"], ["contact", "Contact"], ["newsletter", "Newsletter"], ["footer", "Footer"],
];

function sectionGroups(): CatalogGroup[] {
  const known = SECTION_ORDER.flatMap(([key, name]) => {
    const c = PREBUILT_SECTIONS.find((x) => x.key === key);
    return c ? [{ c, name }] : [];
  });
  const rest = PREBUILT_SECTIONS.filter((c) => !SECTION_ORDER.some(([k]) => k === c.key)).map((c) => ({ c, name: c.name }));
  return [...known, ...rest].map(({ c, name }) => variants(`sec-${c.key}`, name, c.templates.map((t): [string, () => AnyNode] => [t.name, t.build]), SECTION_LOOKS, 35));
}

// ─── Wireframes: plain grey layouts to be filled in ───────────────────────────

const GREY: NodeStyle = { background: "#eceef2", borderRadius: "10px", minHeight: "150px" };
const pic = (h = "150px"): AnyNode => el("image", { url: "", alt: "Picture placeholder" }, { ...GREY, minHeight: h });
const title = (text: string, size = "2rem", align = "center"): AnyNode => el("headline", { text }, { fontSize: size, textAlign: align, color: "var(--text)" });
const words = (text: string, align = "center"): AnyNode => el("paragraph", { text }, { textAlign: align, color: "var(--muted)" });
const cta = (label: string, style: NodeStyle = {}): AnyNode => el("button", { label, linkType: "url", url: "#" }, { background: "#3f4654", color: "#ffffff", margin: "0 auto", ...style });
const card = (): AnyNode[] => [pic("120px"), title("Card title", "1.15rem"), words("A short line about this card.")];

const WIRE_LOOKS: Array<[string, (n: AnyNode) => AnyNode]> = [
  ["Plain", (n) => n],
  ["Grey", paint(light("#f3f4f6", "#1f2430", "#596070"))],
  ["Outlined", paint({ border: "2px dashed #c5cad4", borderRadius: "14px" })],
  ["Dark", paint(dark("#20242e"))],
  ["Roomy", paint({ padding: "88px 24px" })],
  ["Compact", paint({ padding: "18px 16px" })],
  ["Left", alignLeft],
  ["Narrow", paint({ maxWidth: "760px", marginLeft: "auto", marginRight: "auto" })],
  ["Grey, left", (n) => paint(light("#f3f4f6", "#1f2430", "#596070"))(alignLeft(n))],
  ["Dark, left", (n) => paint(dark("#20242e"))(alignLeft(n))],
];

const wire = (key: string, name: string, bases: Array<[string, () => AnyNode]>): CatalogGroup => variants(`wire-${key}`, name, bases, WIRE_LOOKS, 20);

function wireframeGroups(): CatalogGroup[] {
  return [
    wire("hero", "Hero", [["Centered", () => band([title("Headline goes here", "2.6rem"), words("One sentence that explains the offer."), cta("Button")], { padding: "56px 24px" })], ["Split", () => rowSection(columns([[title("Headline goes here", "2.2rem", "left"), words("One sentence that explains the offer.", "left"), cta("Button", { margin: "0" })], [pic("280px")]]))]]),
    wire("cards", "Cards", [["Three", () => rowSection(columns([card(), card(), card()]))], ["Four", () => rowSection(columns([card(), card(), card(), card()]))]]),
    wire("spotlight", "Spotlight", [["Picture left", () => rowSection(columns([[pic("260px")], [title("Spotlight title", "1.8rem", "left"), words("Describe the one thing to notice.", "left")]]))], ["Picture right", () => rowSection(columns([[title("Spotlight title", "1.8rem", "left"), words("Describe the one thing to notice.", "left")], [pic("260px")]]))]]),
    wire("slideshow", "Slideshow", [["Slides", () => band([el("imageSlider")])], ["Titled", () => band([title("Slideshow title"), el("imageSlider")])]]),
    wire("text", "Text", [["One column", () => band([title("Section title"), words("Write a short paragraph here.")])], ["Two columns", () => rowSection(columns([[title("Section title", "1.5rem", "left")], [words("Write a short paragraph here.", "left")]]))]]),
    wire("list", "List", [["Bullets", () => band([title("What you get"), el("bulletList")])], ["Two lists", () => rowSection(columns([[el("bulletList")], [el("bulletList")]]))]]),
    wire("collage", "Collage", [["Two over three", () => { const s = createSection(1, "wide"); s.children = [columns([[pic("220px")], [pic("220px")]]) as ContainerNode, columns([[pic()], [pic()], [pic()]]) as ContainerNode]; s.styles = { desktop: { padding: "32px 24px" } }; return s; }], ["One and two", () => rowSection(columns([[pic("320px")], [pic(), pic()]]))]]),
    wire("business", "Business Info", [["Three columns", () => rowSection(columns([[title("Visit", "1.1rem"), words("Your address")], [title("Hours", "1.1rem"), words("Your opening hours")], [title("Contact", "1.1rem"), words("Your phone and email")]]))], ["With map", () => rowSection(columns([[title("Find us", "1.5rem", "left"), words("Your address and hours", "left")], [el("map")]]))]]),
    wire("banner", "Banner", [["Line and button", () => rowSection(columns([[title("Banner message", "1.4rem", "left")], [cta("Button")]]), { padding: "18px 24px", background: "#eceef2" })], ["Stacked", () => band([title("Banner message", "1.6rem"), cta("Button")], { padding: "28px 24px", background: "#eceef2" })]]),
    wire("footers", "Footers", [["Centered", () => band([el("navMenu"), el("divider"), words("© Your business")])], ["Columns", () => rowSection(columns([[title("Your business", "1.1rem", "left"), words("A short line about you.", "left")], [el("navMenu")], [el("socialIcons")]]))]]),
  ];
}

// ─── Containers ───────────────────────────────────────────────────────────────

const empties = (n: number, cell: NodeStyle = {}): AnyNode => {
  const row = createRow(n);
  row.styles = { desktop: { gap: "16px" } };
  childrenOf(row).forEach((c) => { c.styles = { desktop: cell }; });
  return rowSection(row);
};
const CELL_LOOKS: Array<[string, NodeStyle]> = [
  ["Plain", {}], ["Grey cells", { background: "#f3f4f6", padding: "16px", borderRadius: "10px" }], ["Bordered cells", { border: "1px solid #d9dde5", padding: "16px", borderRadius: "10px" }],
  ["Shadow cells", { boxShadow: "0 10px 28px rgba(20,33,61,0.1)", padding: "18px", borderRadius: "14px" }], ["Dark cells", { background: "#17171c", "--text": "#ffffff", "--muted": "#c8d0e0", padding: "18px", borderRadius: "12px" }],
];

function containerGroups(): CatalogGroup[] {
  const grid = (cols: number, rows: number, cell: NodeStyle) => () => {
    const s = createSection(1, "wide");
    s.children = Array.from({ length: rows }, () => (empties(cols, cell) as ContainerNode).children[0]);
    s.styles = { desktop: { padding: "32px 24px" } };
    return s;
  };
  const strip = (style: NodeStyle) => () => band([], { padding: "28px 24px", minHeight: "90px", ...style });
  return [
    group("cont-columns", "Columns", [1, 2, 3, 4].flatMap((n) => CELL_LOOKS.map(([look, cell]): [string, () => AnyNode] => [`${n} column${n > 1 ? "s" : ""} · ${look}`, () => empties(n, cell)]))),
    group("cont-grids", "Grids", [[2, 2], [3, 2], [4, 2], [3, 3]].flatMap(([c, r]) => CELL_LOOKS.map(([look, cell]): [string, () => AnyNode] => [`${c} × ${r} · ${look}`, grid(c, r, cell)]))),
    group("cont-strips", "Strips", [...SURFACES.map(([name, s]): [string, () => AnyNode] => [name, strip(s)]), ...SURFACES.slice(0, 8).map(([name, s]): [string, () => AnyNode] => [`${name}, tall`, strip({ ...s, minHeight: "220px" })])]),
    group("cont-spacers", "Spacers & Dividers", [
      ...["16", "32", "64", "96", "128"].map((h): [string, () => AnyNode] => [`Space ${h}px`, () => el("spacer", { height: h })]),
      ...([["Line", { borderTop: "1px solid #d9dde5" }], ["Thick line", { borderTop: "4px solid #d9dde5" }], ["Dashed", { borderTop: "2px dashed #9aa3b2" }], ["Dotted", { borderTop: "3px dotted #9aa3b2" }], ["Short accent", { borderTop: "4px solid var(--accent)", width: "64px", margin: "0 auto" }]] as Array<[string, NodeStyle]>)
        .map(([name, s]): [string, () => AnyNode] => [name, () => el("divider", {}, s)]),
    ]),
  ];
}

// ─── Text ─────────────────────────────────────────────────────────────────────

type Look = [string, NodeStyle];
const TYPE_LOOKS: Look[] = [
  ["Left", { textAlign: "left" }], ["Centered", { textAlign: "center" }], ["Serif", { fontFamily: "Georgia, 'Times New Roman', serif", textAlign: "center" }],
  ["Light", { fontWeight: "300", textAlign: "center" }], ["Heavy", { fontWeight: "900", textAlign: "center" }], ["Spaced caps", { textTransform: "uppercase", letterSpacing: "0.12em", textAlign: "center" }],
  ["Accent", { color: "var(--accent)", textAlign: "center" }], ["Gradient", { background: "linear-gradient(90deg, #2563eb, #9333ea)", WebkitBackgroundClip: "text", color: "transparent", textAlign: "center" }],
  ["Tight", { letterSpacing: "-0.03em", lineHeight: "1.05", textAlign: "center" }], ["Muted", { color: "var(--muted)", textAlign: "center" }],
];
const textItems = (type: ElementTypeName, props: Props, base: NodeStyle, looks: Look[]): Array<[string, () => AnyNode]> =>
  looks.map(([name, s]) => [name, () => el(type, props, { color: "var(--text)", ...base, ...s })]);

function textGroups(): CatalogGroup[] {
  const themed: Look[] = ([["Blue", "#dbeafe", "#1e3a8a"], ["Green", "#dcfce7", "#14532d"], ["Amber", "#fef3c7", "#78350f"], ["Rose", "#ffe4e6", "#881337"], ["Violet", "#ede9fe", "#4c1d95"], ["Slate", "#e2e8f0", "#0f172a"]] as const)
    .flatMap(([name, bg, fg]): Look[] => [[`${name} highlight`, { background: bg, color: fg, padding: "14px 18px", borderRadius: "10px" }], [`${name} side bar`, { borderLeft: `5px solid ${fg}`, color: fg, background: bg, padding: "10px 16px" }]]);
  const lists: Look[] = [["Plain", {}], ["Boxed", { border: "1px solid #d9dde5", padding: "16px 20px", borderRadius: "12px" }], ["Tinted", { background: "#f3f4f6", padding: "16px 20px", borderRadius: "12px" }], ["Large", { fontSize: "1.2rem" }], ["Small", { fontSize: "0.9rem" }], ["Two columns", { columnCount: "2" }], ["Serif", { fontFamily: "Georgia, serif" }], ["Bold", { fontWeight: "700" }], ["Accent", { color: "var(--accent)" }], ["Dark card", { background: "#17171c", color: "#ffffff", "--text": "#ffffff", padding: "18px 22px", borderRadius: "14px" }]];
  return [
    group("text-titles", "Titles", textItems("headline", { text: "Your headline" }, { fontSize: "2.4rem" }, TYPE_LOOKS.slice(0, 7))),
    group("text-subtitles", "Subtitles", textItems("subheadline", { text: "A supporting line that explains the offer." }, { fontSize: "1.25rem" }, TYPE_LOOKS)),
    group("text-paragraphs", "Paragraphs", textItems("paragraph", { text: "Tell your story here. Explain the value and keep it concrete." }, { fontSize: "1rem", lineHeight: "1.7" }, TYPE_LOOKS)),
    group("text-themed", "Themed Text", themed.map(([name, s]) => [name, () => el("paragraph", { text: "Draw the eye to one important line." }, { fontWeight: "600", ...s })])),
    group("text-lists", "Lists", lists.map(([name, s]) => [name, () => el("bulletList", { items: ["First point", "Second point", "Third point"] }, s)])),
  ];
}

// ─── Buttons ──────────────────────────────────────────────────────────────────

const PALETTE: Array<[string, string]> = [["Blue", "#2563eb"], ["Black", "#0b0b0f"], ["Emerald", "#059669"], ["Rose", "#e11d48"], ["Violet", "#7c3aed"], ["Amber", "#b45309"]];
const btn = (label: string, style: NodeStyle): AnyNode => el("button", { label, linkType: "url", url: "#" }, { border: "none", borderRadius: "8px", padding: "13px 26px", fontWeight: "700", margin: "0 auto", color: "#ffffff", ...style });

function buttonGroups(): CatalogGroup[] {
  const solid = (c: string): NodeStyle => ({ background: c });
  const outline = (c: string): NodeStyle => ({ background: "transparent", color: c, border: `2px solid ${c}` });
  const pair = (a: NodeStyle, b: NodeStyle) => () => rowSection(columns([[btn("Get started", { ...a, margin: "0 0 0 auto" })], [btn("Learn more", { ...b, margin: "0 auto 0 0" })]], "12px"), { padding: "14px" });
  return [
    group("btn-themed", "Themed Buttons", [
      ...PALETTE.slice(0, 5).map(([n, c]): [string, () => AnyNode] => [`${n} solid`, () => btn("Get started", solid(c))]),
      ...PALETTE.slice(0, 5).map(([n, c]): [string, () => AnyNode] => [`${n} outline`, () => btn("Get started", outline(c))]),
    ]),
    group("btn-texticon", "Text & Icon", ["Get started →", "✓ Sign up free", "★ See plans", "▶ Watch video", "✉ Email us", "☎ Call now", "⤓ Download", "🛒 Buy now", "📅 Book a time", "💬 Chat with us"].map((label, i) => [label, () => btn(label, solid(PALETTE[i % PALETTE.length][1]))])),
    group("btn-icons", "Icon Buttons", ["→", "▶", "✓", "★", "✉", "☎", "⤓", "🛒", "📅", "💬", "♥", "＋"].map((icon, i) => [`Round ${icon}`, () => btn(icon, { ...solid(PALETTE[i % PALETTE.length][1]), borderRadius: "999px", width: "52px", height: "52px", padding: "0", fontSize: "1.2rem" })])),
    group("btn-groups", "Button Groups", PALETTE.flatMap(([n, c]): Array<[string, () => AnyNode]> => [[`${n} pair`, pair(solid(c), outline(c))], [`${n} pill pair`, pair({ ...solid(c), borderRadius: "999px" }, { ...outline(c), borderRadius: "999px" })]])),
    group("btn-links", "Link Buttons", PALETTE.flatMap(([n, c]): Array<[string, () => AnyNode]> => [[`${n} link`, () => btn("Read more →", { background: "transparent", color: c, padding: "4px 0" })], [`${n} underline`, () => btn("Read more", { background: "transparent", color: c, textDecoration: "underline", padding: "4px 0", borderRadius: "0" })]])),
  ];
}

// ─── Media ────────────────────────────────────────────────────────────────────

const FRAMES: Look[] = [
  ["Square corners", {}], ["Rounded", { borderRadius: "16px" }], ["Soft shadow", { borderRadius: "14px", boxShadow: "0 18px 44px rgba(20,33,61,0.18)" }], ["White frame", { border: "10px solid #ffffff", boxShadow: "0 10px 30px rgba(0,0,0,0.15)" }],
  ["Black frame", { border: "8px solid #0b0b0f" }], ["Accent frame", { border: "4px solid var(--accent)", borderRadius: "14px" }], ["Polaroid", { borderStyle: "solid", borderColor: "#ffffff", borderWidth: "12px 12px 48px", boxShadow: "0 14px 34px rgba(0,0,0,0.18)" }],
  ["Circle", { borderRadius: "50%", aspectRatio: "1 / 1", maxWidth: "320px", margin: "0 auto" }], ["Arch", { borderRadius: "999px 999px 12px 12px", maxWidth: "320px", margin: "0 auto" }], ["Offset shadow", { boxShadow: "14px 14px 0 rgba(37,99,235,0.25)" }],
];
const SIZES: Look[] = [["Wide", {}], ["Medium", { maxWidth: "560px", margin: "0 auto" }], ["Small", { maxWidth: "320px", margin: "0 auto" }], ["Banner", { aspectRatio: "3 / 1" }]];

function mediaGroups(): CatalogGroup[] {
  const image = (style: NodeStyle) => () => el("image", {}, style);
  return [
    group("media-images", "Images", SIZES.flatMap(([size, a]) => [["", {}], [" rounded", { borderRadius: "16px" }], [" shadow", { boxShadow: "0 18px 44px rgba(20,33,61,0.18)" }]].map(([suffix, b]): [string, () => AnyNode] => [`${size}${suffix as string}`, image({ ...a, ...(b as NodeStyle) })]))),
    group("media-frames", "Image Frames", FRAMES.map(([name, s]) => [name, image(s)])),
    group("media-galleries", "Galleries", [
      ...[2, 3, 4, 5].flatMap((n) => [true, false].map((captions): [string, () => AnyNode] => [`${n} columns${captions ? " with captions" : ""}`, () => el("photoGallery", { columns: n, showCaptions: captions })])),
      ["Slider", () => el("imageSlider")], ["Slider, no dots", () => el("imageSlider", { showDots: false })], ["Auto slider", () => el("imageSlider", { autoplay: true })], ["Boxed gallery", () => el("photoGallery", {}, { border: "1px solid #d9dde5", padding: "16px", borderRadius: "14px" })],
    ]),
    group("media-video", "Video", [...FRAMES.slice(0, 7).map(([name, s]): [string, () => AnyNode] => [name, () => el("video", {}, s)]), ...SIZES.slice(0, 4).map(([name, s]): [string, () => AnyNode] => [`${name} player`, () => el("video", {}, s)])]),
    group("media-logos", "Logo Strips", SURFACES.map(([name, s]) => [name, () => el("logoShowcase", {}, { ...s, padding: "24px" })])),
    group("media-imagetext", "Image & Text", [...SURFACES.slice(0, 6).map(([name, s]): [string, () => AnyNode] => [`Left · ${name}`, () => el("imageFeature", { imagePosition: "left" }, { ...s, padding: "24px" })]), ...SURFACES.slice(0, 5).map(([name, s]): [string, () => AnyNode] => [`Right · ${name}`, () => el("imageFeature", { imagePosition: "right" }, { ...s, padding: "24px" })])]),
  ];
}

// ─── Decorative ───────────────────────────────────────────────────────────────

const svg = (body: string, height: number, w = 1200, h = 100, stretch = true): (() => AnyNode) => () =>
  el("svg", { svg: `<svg viewBox="0 0 ${w} ${h}" width="${stretch ? "100%" : height}" height="${height}" preserveAspectRatio="${stretch ? "none" : "xMidYMid meet"}">${body}</svg>`, height: 0 }, { color: "var(--accent)", textAlign: "center" });
const fill = (d: string) => `<path d="${d}" fill="currentColor"/>`;
const stroke = (d: string, width = 4, extra = "") => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;

function decorativeGroups(): CatalogGroup[] {
  const dividers: Array<[string, string]> = [
    ["Wave", "M0 50 C200 100 400 0 600 50 S1000 100 1200 50 V100 H0Z"], ["Double wave", "M0 60 C150 20 300 100 450 60 S750 20 900 60 S1100 100 1200 60 V100 H0Z"], ["Curve", "M0 100 Q600 0 1200 100Z"], ["Dip", "M0 0 Q600 100 1200 0 V100 H0Z"],
    ["Slant", "M0 100 L1200 0 V100Z"], ["Slant back", "M0 0 L1200 100 H0Z"], ["Triangle", "M0 100 L600 0 L1200 100Z"], ["Notch", "M0 40 H540 L600 100 L660 40 H1200 V100 H0Z"],
    ["Zigzag", "M0 100 L100 40 L200 100 L300 40 L400 100 L500 40 L600 100 L700 40 L800 100 L900 40 L1000 100 L1100 40 L1200 100Z"], ["Steps", "M0 100 V75 H300 V50 H600 V25 H900 V0 H1200 V100Z"], ["Hills", "M0 100 Q150 10 300 100 Q450 30 600 100 Q750 0 900 100 Q1050 40 1200 100Z"], ["Mountains", "M0 100 L220 20 L380 70 L600 0 L820 65 L1000 25 L1200 100Z"],
  ];
  const lines: Array<[string, string]> = [
    ["Straight", stroke("M10 20 H1190")], ["Heavy", stroke("M10 20 H1190", 10)], ["Hairline", stroke("M10 20 H1190", 1)], ["Dashed", stroke("M10 20 H1190", 4, 'stroke-dasharray="18 14"')], ["Dotted", stroke("M10 20 H1190", 6, 'stroke-dasharray="0.1 20"')],
    ["Double", stroke("M10 14 H1190 M10 28 H1190", 3)], ["Wavy", stroke("M10 20 q30 -20 60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t60 0 t40 0", 3)], ["Zigzag", stroke("M10 30 l40 -20 l40 20 l40 -20 l40 20 l40 -20 l40 20 l40 -20 l40 20 l40 -20 l40 20 l40 -20 l40 20 l40 -20 l40 20 l40 -20 l40 20 l40 -20 l40 20 l40 -20 l40 20 l40 -20 l40 20 l40 -20 l40 20 l40 -20 l40 20 l40 -20 l40 20 l40 -20", 3)],
    ["Centre dot", `${stroke("M10 20 H560 M640 20 H1190", 2)}<circle cx="600" cy="20" r="10" fill="currentColor"/>`], ["Diamond", `${stroke("M10 20 H560 M640 20 H1190", 2)}${fill("M600 6 L616 20 L600 34 L584 20Z")}`], ["Short", stroke("M520 20 H680", 8)], ["Fade ends", stroke("M10 20 H200 M240 20 H960 M1000 20 H1190", 3)],
  ];
  const shapes: Array<[string, string]> = [
    ["Circle", `<circle cx="50" cy="50" r="46" fill="currentColor"/>`], ["Ring", `<circle cx="50" cy="50" r="40" fill="none" stroke="currentColor" stroke-width="12"/>`], ["Square", fill("M8 8 H92 V92 H8Z")], ["Rounded square", `<rect x="8" y="8" width="84" height="84" rx="20" fill="currentColor"/>`],
    ["Triangle", fill("M50 6 L96 92 H4Z")], ["Diamond", fill("M50 4 L96 50 L50 96 L4 50Z")], ["Pentagon", fill("M50 4 L96 38 L78 94 H22 L4 38Z")], ["Hexagon", fill("M26 8 H74 L98 50 L74 92 H26 L2 50Z")],
    ["Star", fill("M50 4 L61 37 H96 L68 58 L79 92 L50 72 L21 92 L32 58 L4 37 H39Z")], ["Burst", fill("M50 2 L58 24 L78 10 L74 34 L98 34 L80 50 L98 66 L74 66 L78 90 L58 76 L50 98 L42 76 L22 90 L26 66 L2 66 L20 50 L2 34 L26 34 L22 10 L42 24Z")], ["Blob", fill("M62 8 C86 14 96 38 90 60 S66 96 42 90 S4 66 10 42 S38 2 62 8Z")], ["Half circle", fill("M4 72 A46 46 0 0 1 96 72Z")],
  ];
  const badges = ["New", "Best seller", "Limited offer", "Free", "Popular", "Sale", "Verified", "Premium", "Open now", "Coming soon", "Recommended", "Save more"];
  const icons: Array<[string, string]> = [
    ["Check", stroke("M4 13 L10 19 L20 6", 2.5)], ["Arrow", stroke("M4 12 H20 M13 5 L20 12 L13 19", 2)], ["Heart", fill("M12 21 C2 14 2 5 8 4 C10 4 12 6 12 7 C12 6 14 4 16 4 C22 5 22 14 12 21Z")], ["Star", fill("M12 2 L15 9 H22 L16.5 13.5 L18.5 21 L12 16.5 L5.5 21 L7.5 13.5 L2 9 H9Z")],
    ["Bolt", fill("M13 2 L4 14 H11 L10 22 L20 9 H13Z")], ["Shield", stroke("M12 3 L20 6 V12 C20 17 16 20 12 21 C8 20 4 17 4 12 V6Z", 2)], ["Clock", stroke("M12 3 a9 9 0 1 0 0.01 0 M12 7 V12 L16 14", 2)], ["Phone", stroke("M5 3 H9 L11 8 L8.5 10 C10 13 11 14 14 15.5 L16 13 L21 15 V19 C21 20 20 21 19 21 C10 20 4 14 3 5 C3 4 4 3 5 3", 1.8)],
    ["Mail", stroke("M3 6 H21 V18 H3Z M3 7 L12 13 L21 7", 2)], ["Pin", stroke("M12 22 C6 15 5 12 5 9 a7 7 0 0 1 14 0 c0 3 -1 6 -7 13 M12 7 a2 2 0 1 0 0.01 0", 2)], ["Gift", stroke("M4 11 H20 V21 H4Z M3 7 H21 V11 H3Z M12 7 V21 M12 7 C9 7 7 3 10 3 C12 3 12 7 12 7 C12 7 12 3 14 3 C17 3 15 7 12 7", 1.8)], ["Rocket", stroke("M12 2 C17 6 17 12 15 17 H9 C7 12 7 6 12 2 M9 13 L5 18 L9 17 M15 13 L19 18 L15 17 M12 19 V22", 1.8)],
  ];
  return [
    group("deco-dividers", "Shape Dividers", dividers.map(([name, d]) => [name, svg(fill(d), 80)])),
    group("deco-lines", "Lines", lines.map(([name, body]) => [name, svg(body, 40, 1200, 40)])),
    group("deco-shapes", "Shapes", shapes.map(([name, body]) => [name, svg(body, 96, 100, 100, false)])),
    group("deco-badges", "Badges", badges.map((label, i) => { const c = PALETTE[i % PALETTE.length][1]; return [label, () => el("paragraph", { text: label.toUpperCase() }, { display: "table", margin: "0 auto", padding: "6px 14px", borderRadius: "999px", fontSize: "0.75rem", fontWeight: "800", letterSpacing: "0.08em", color: i % 2 ? c : "#ffffff", background: i % 2 ? "transparent" : c, border: `2px solid ${c}` })]; })),
    group("deco-icons", "Icons", icons.map(([name, body]) => [name, svg(body, 56, 24, 24, false)])),
  ];
}

// ─── Contact & Forms, Embed & Social, Forms, Store ────────────────────────────

const formLook = (props: Props, style: NodeStyle) => () => el("form", props, style);

function contactGroups(): CatalogGroup[] {
  const boxed: NodeStyle = { border: "1px solid #d9dde5", borderRadius: "14px", padding: "24px", maxWidth: "520px", margin: "0 auto" };
  return [
    group("contact-forms", "Contact Forms", [
      ["Name and email", formLook({ title: "Contact us", showPhone: false }, {})], ["Name, email, phone", formLook({ title: "Contact us" }, {})], ["Call back", formLook({ title: "Request a call back", buttonText: "Call me", showEmail: false }, {})],
      ["Boxed", formLook({ title: "Send a message" }, boxed)], ["Card shadow", formLook({ title: "Send a message" }, { ...boxed, boxShadow: "0 18px 44px rgba(20,33,61,0.14)", border: "none" })], ["Dark card", formLook({ title: "Talk to us" }, { ...boxed, ...dark("#17171c") })],
      ["Quote request", formLook({ title: "Get a free quote", buttonText: "Send request" }, boxed)], ["Book a visit", formLook({ title: "Book a visit", buttonText: "Book" }, boxed)], ["Consult", formLook({ title: "Free consultation", buttonText: "Reserve my spot" }, { ...boxed, ...light("#f4f6fa") })],
    ]),
    group("contact-subscribe", "Subscribe", SURFACES.slice(0, 10).map(([name, s]) => [name, () => el("subscribe", {}, { ...s, padding: "24px" })])),
    group("contact-info", "Contact Info", SURFACES.slice(0, 10).map(([name, s]) => [name, () => band([title("Get in touch", "1.6rem"), words("Phone: [your phone]  ·  Email: [your email]"), words("[Your address]")], { padding: "32px 24px", ...s })])),
    group("contact-maps", "Maps", [220, 320, 420, 520].flatMap((height) => ([["", {}], [" rounded", { borderRadius: "16px", overflow: "hidden" }], [" framed", { border: "8px solid #ffffff", boxShadow: "0 12px 32px rgba(0,0,0,0.14)" }]] as Look[]).map(([suffix, s]): [string, () => AnyNode] => [`${height}px${suffix}`, () => el("map", { height }, s)]))),
    group("contact-social", "Social Bars", SURFACES.slice(0, 9).map(([name, s]) => [name, () => el("socialIcons", {}, { ...s, padding: "16px" })])),
  ];
}

function embedGroups(): CatalogGroup[] {
  const align: Array<[string, string]> = [["left", "left"], ["center", "centered"], ["right", "right"]];
  const socials = SURFACES.slice(0, 4).flatMap(([name, s]) => align.map(([a, label]): [string, () => AnyNode] => [`${name}, ${label}`, () => el("socialIcons", { align: a }, { ...s, padding: "14px" })]));
  return [
    group("embed-icons", "Social Icons", socials),
    group("embed-follow", "Follow", SURFACES.slice(0, 9).map(([name, s]) => [name, () => band([title("Follow us", "1.3rem"), el("socialIcons")], { padding: "24px", ...s })])),
    group("embed-share", "Share", SURFACES.map(([name, s]) => [name, () => el("socialShare", {}, { ...s, padding: "14px" })])),
    group("embed-embeds", "Embeds", [
      ["Map", () => el("map")], ["Video", () => el("video")], ["Instagram feed", () => el("instagramFeed")], ["Calendar", () => el("calendar")], ["QR code", () => el("qrCode")], ["Custom HTML", () => el("code")],
      ["Reviews", () => el("reviews")], ["Survey", () => el("survey")], ["Quiz", () => el("quiz")], ["Blog posts", () => el("blogPosts")], ["Countdown", () => el("countdown")], ["Progress bar", () => el("progressBar")],
    ]),
  ];
}

const formGroups = (): CatalogGroup[] => [
  group("forms-all", "Add a form", [
    ["Payment form", () => el("orderForm")], ["One-click upsell", () => el("upsell")], ["New form", () => el("form")], ["Subscribe form", () => el("subscribe")], ["Survey", () => el("survey")], ["Quiz", () => el("quiz")],
  ]),
];

const storeGroups = (): CatalogGroup[] => [
  group("store-blocks", "Store blocks", [
    ["Product grid", () => el("featuredProducts")], ["Product", () => el("featuredProduct")], ["Add to cart", () => el("buyButton")], ["Cart icon", () => el("cart")], ["Collection list", () => el("collectionList")], ["Search bar", () => el("searchBar")],
  ]),
];

// ─── Popups ───────────────────────────────────────────────────────────────────
// Only the kinds the popup engine can really run: a centred box (three widths) with any trigger.

function popupGroups(): CatalogGroup[] {
  const make = (key: string, name: string, base: Partial<PopupDoc>, body: () => AnyNode[]): CatalogGroup => {
    const looks = SURFACES.map(([look, s]): [string, string] => [look, s.background ?? "#ffffff"]);
    const items = looks.map(([look, background], i) => {
      const darkOne = ["Night", "Navy fade", "Plum", "Ocean", "Charcoal"].includes(look);
      const content = () => band(body(), { padding: "8px", ...(darkOne ? { "--text": "#ffffff", "--muted": "#c8d0e0" } : { "--text": "#14213d", "--muted": "#4b5568" }) });
      return {
        key: `${key}-${i + 1}`,
        name: `${name} · ${look}`,
        build: () => paint({ background, borderRadius: "14px", padding: "18px" })(content()),
        popup: (): PopupDoc => ({ ...createPopup(name), ...base, background, tree: [content()] }),
      };
    });
    return { key, name, items };
  };
  return [
    make("pop-lightbox", "Lightbox", { width: "medium", trigger: "delay" }, () => [title("Before you go", "1.8rem"), words("Add the one thing you want visitors to know."), cta("Learn more")]),
    make("pop-fullscreen", "Fullscreen", { width: "full", trigger: "load", padding: 48 }, () => [title("Your big announcement", "2.6rem"), words("Add the details here."), cta("Take a look")]),
    make("pop-yesno", "Yes / No", { width: "small", trigger: "exit" }, () => [title("Would you like our free guide?", "1.5rem"), cta("Yes, send it"), words("No thanks")]),
    make("pop-countdown", "Countdown", { width: "medium", trigger: "delay" }, () => [title("This offer ends soon", "1.7rem"), el("minuteTimer"), cta("Claim it")]),
    make("pop-coupon", "Coupon", { width: "small", trigger: "exit" }, () => [title("[Your discount] off", "1.9rem"), words("Use code [YOUR CODE] at checkout."), cta("Shop now")]),
    make("pop-cartsaver", "Cart Saver", { width: "medium", trigger: "exit" }, () => [title("Your cart is waiting", "1.7rem"), words("Finish your order before you leave."), cta("Back to my cart")]),
    make("pop-survey", "Survey", { width: "medium", trigger: "scroll" }, () => [title("One quick question", "1.5rem"), el("survey")]),
    make("pop-video", "Video", { width: "medium", trigger: "click" }, () => [title("Watch this first", "1.5rem"), el("video")]),
    make("pop-subscribe", "Sign-up", { width: "small", trigger: "delay" }, () => [title("Get our updates", "1.5rem"), el("subscribe")]),
  ];
}

// ─── the rail ─────────────────────────────────────────────────────────────────

const TEXT_TYPES = ["headline", "subheadline", "paragraph", "richText", "bulletList"];
const MEDIA_TYPES = ["image", "video", "imageSlider", "photoGallery", "logoShowcase", "imageFeature"];

function build(): CatalogCategory[] {
  const sections = sectionGroups();
  const text = textGroups();
  const media = mediaGroups();
  const buttons = buttonGroups();
  const pick = (groups: CatalogGroup[], key: string, n: number) => groups.find((g) => g.key === key)!.items.slice(0, n);
  const quick: CatalogGroup[] = [
    { key: "quick-sections", name: "Sections", items: sections.slice(0, 6).map((g) => ({ ...g.items[0], name: g.name })) },
    { key: "quick-text", name: "Text", items: [...pick(text, "text-titles", 2), ...pick(text, "text-paragraphs", 2), ...pick(text, "text-lists", 1)] },
    { key: "quick-buttons", name: "Buttons", items: pick(buttons, "btn-themed", 6) },
    { key: "quick-media", name: "Media", items: [...pick(media, "media-images", 2), ...pick(media, "media-video", 2), ...pick(media, "media-galleries", 2)] },
  ];
  return [
    { key: "quick", label: "Quick Add", icon: "plus", groups: quick },
    { key: "sections", label: "Sections", icon: "sections", added: { label: "Added Sections", types: ["section"] }, groups: sections },
    { key: "popups", label: "Popups", icon: "popup", groups: popupGroups() },
    { key: "wireframes", label: "Wireframes", icon: "wireframe", added: { label: "Added Sections", types: ["section"] }, groups: wireframeGroups() },
    { key: "containers", label: "Containers", icon: "columns", added: { label: "Added Container", types: ["row"] }, groups: containerGroups() },
    { key: "text", label: "Text", icon: "text", added: { label: "Added Heading", types: TEXT_TYPES }, groups: text },
    { key: "buttons", label: "Buttons", icon: "pointer", groups: buttons },
    { key: "media", label: "Media", icon: "image", added: { label: "Added Media Items", types: MEDIA_TYPES }, groups: media },
    { key: "decorative", label: "Decorative", icon: "sparkle", groups: decorativeGroups() },
    { key: "contact", label: "Contact & Forms", icon: "mail", groups: contactGroups() },
    { key: "embed", label: "Embed & Social", icon: "share", groups: embedGroups() },
    { key: "forms", label: "Forms", icon: "file", groups: formGroups() },
    { key: "store", label: "Store", icon: "cart", groups: storeGroups() },
  ];
}

let cache: CatalogCategory[] | null = null;
/** Built on first use: the designs themselves are only made when previewed or inserted. */
export const catalog = (): CatalogCategory[] => (cache ??= build());

/** A fresh copy of a design, with new ids. */
export const freshNode = (item: CatalogItem): AnyNode => cloneSubtree(item.build());
