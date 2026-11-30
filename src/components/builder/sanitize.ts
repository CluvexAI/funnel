/**
 * HTML sanitizer for the Code widget (plan §10: custom code is restricted —
 * scripts, event handlers and unsafe URL schemes are stripped; everything else
 * is unwrapped to plain content). Allow-list based, DOMParser driven.
 */

const REMOVE_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "IFRAME",
  "OBJECT",
  "EMBED",
  "LINK",
  "META",
  "BASE",
  "FORM",
  "NOSCRIPT",
  "TEMPLATE",
  "SVG",
  "MATH",
]);

const ALLOWED_TAGS = new Set([
  "P", "DIV", "SPAN", "BR", "HR",
  "H1", "H2", "H3", "H4", "H5", "H6",
  "UL", "OL", "LI",
  "STRONG", "EM", "B", "I", "U", "S", "MARK", "SMALL", "SUP", "SUB", "DEL", "INS",
  "A", "IMG", "BLOCKQUOTE", "CODE", "PRE",
  "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TH", "TD", "CAPTION",
  "FIGURE", "FIGCAPTION", "DETAILS", "SUMMARY", "LABEL", "ABBR", "CITE", "Q", "TIME",
]);

const ALLOWED_ATTRS = new Set([
  "href",
  "src",
  "alt",
  "title",
  "class",
  "target",
  "rel",
  "colspan",
  "rowspan",
  "start",
  "type",
  "datetime",
  "width",
  "height",
]);

const URL_ATTRS = new Set(["href", "src"]);

function safeUrl(value: string, attr: string): string | null {
  const url = value.trim();
  if (!url) return null;
  if (/^(https?:|mailto:|tel:|#|\/(?!\/)|\.\.?\/)/i.test(url)) return url;
  if (attr === "src" && /^data:image\/(png|jpe?g|gif|webp|avif);base64,/i.test(url)) return url;
  return null;
}

/** Returns sanitized HTML safe to inject into the page. */
export function sanitizeHtml(html: string): string {
  if (!html || typeof DOMParser === "undefined") return "";
  const doc = new DOMParser().parseFromString(`<div id="__root">${html}</div>`, "text/html");
  const root = doc.body.querySelector("#__root");
  if (!root) return "";

  const visit = (node: Element): void => {
    for (const child of Array.from(node.children)) visit(child);

    if (REMOVE_TAGS.has(node.tagName)) {
      node.remove();
      return;
    }
    for (const attr of Array.from(node.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on") || name === "style" || !ALLOWED_ATTRS.has(name)) {
        node.removeAttribute(attr.name);
        continue;
      }
      if (URL_ATTRS.has(name)) {
        const safe = safeUrl(attr.value, name);
        if (safe) node.setAttribute(name, safe);
        else node.removeAttribute(attr.name);
      }
    }
    if (node.tagName === "A") {
      node.setAttribute("rel", "noopener noreferrer");
    }
    if (!ALLOWED_TAGS.has(node.tagName)) {
      // Unknown-but-safe tags keep their children as plain content.
      node.replaceWith(...Array.from(node.childNodes));
    }
  };

  for (const child of Array.from(root.children)) visit(child);
  return root.innerHTML;
}

// ─── Inline SVG (dedicated allow-list — the HTML sanitizer strips SVG) ────────

const SVG_REMOVE_TAGS = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "FOREIGNOBJECT", "A", "USE", "AUDIO", "VIDEO", "ANIMATE", "ANIMATEMOTION", "ANIMATETRANSFORM", "SET"]);

const SVG_ALLOWED_TAGS = new Set([
  "SVG", "G", "PATH", "CIRCLE", "ELLIPSE", "RECT", "LINE", "POLYLINE", "POLYGON",
  "DEFS", "LINEARGRADIENT", "RADIALGRADIENT", "STOP", "CLIPPATH", "MASK", "PATTERN", "SYMBOL",
  "TEXT", "TSPAN", "TITLE", "DESC",
]);

const SVG_ALLOWED_ATTRS = new Set([
  "viewbox", "width", "height", "xmlns", "preserveaspectratio",
  "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin",
  "stroke-dasharray", "stroke-dashoffset", "stroke-opacity", "opacity", "clip-rule", "clip-path", "transform",
  "d", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "points", "dx", "dy",
  "offset", "stop-color", "stop-opacity", "gradientunits", "gradienttransform", "patternunits",
  "id", "class", "text-anchor", "dominant-baseline", "font-size", "font-family", "font-weight", "font-style",
  "xmlns:xlink", "version",
]);

/** Returns sanitized inline SVG markup safe to inject into the page. */
export function sanitizeSvg(svg: string): string {
  if (!svg || typeof DOMParser === "undefined") return "";
  // The HTML parser handles inline <svg> foreign content (and keeps attribute
  // case like viewBox); the wrapper div itself is never unwrapped.
  const doc = new DOMParser().parseFromString(`<div id="__root">${svg}</div>`, "text/html");
  const root = doc.body.querySelector("#__root");
  if (!root) return "";

  const visit = (node: Element): void => {
    for (const child of Array.from(node.children)) visit(child);

    const tag = node.tagName.toUpperCase();
    if (SVG_REMOVE_TAGS.has(tag)) {
      node.remove();
      return;
    }
    for (const attr of Array.from(node.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on") || name === "style" || (!SVG_ALLOWED_ATTRS.has(name) && name !== "href" && name !== "xlink:href")) {
        node.removeAttribute(attr.name);
        continue;
      }
      if (name === "href" || name === "xlink:href") {
        // Only same-document fragment references (no external loads).
        if (attr.value.trim().startsWith("#")) node.setAttribute(name, attr.value.trim());
        else node.removeAttribute(attr.name);
      }
    }
    if (!SVG_ALLOWED_TAGS.has(tag)) node.replaceWith(...Array.from(node.childNodes));
  };

  for (const child of Array.from(root.children)) visit(child);
  return root.innerHTML;
}
