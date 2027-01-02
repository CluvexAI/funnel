/**
 * The AI Design Agent's edits, section by section. The model never returns markup: it returns a short list of operations on the
 * page's sections and elements, which are checked here and applied with the same pure tree functions the editor uses.
 * Used by the server (to describe the page and check the reply) and by the editor (to apply it as one undo step).
 */
import {
  childrenOf,
  cloneSubtree,
  duplicateNode,
  findNode,
  insertNode,
  isContainer,
  moveNode,
  removeNode,
  updateNode,
  updatePage,
  type AnyNode,
  type ElementNode,
  type FunnelDoc,
  type GlobalStyles,
  type PropValue,
} from "./model";
import { PREBUILT_SECTIONS, type PrebuiltTemplate } from "./prebuilt";

export type ContentPatch = Record<string, string | string[]>;

export type DesignOp =
  | { op: "add"; template: string; at?: number; content?: Array<{ i: number; set: ContentPatch }> }
  | { op: "edit"; id: string; set?: ContentPatch; style?: Record<string, string> }
  | { op: "remove"; id: string }
  | { op: "move"; id: string; to: number }
  | { op: "duplicate"; id: string }
  | { op: "theme"; set: Partial<GlobalStyles> };

export const MAX_OPS = 30;
const MAX_TEXT = 2000;

const allTemplates = (): PrebuiltTemplate[] => PREBUILT_SECTIONS.flatMap((c) => c.templates);
const templateByKey = (key: string) => allTemplates().find((t) => t.key === key);

/** The elements of a section in reading order (rows and columns are layout only). */
export function elementsOf(node: AnyNode): ElementNode[] {
  return isContainer(node) ? childrenOf(node).flatMap(elementsOf) : [node];
}

/** Nothing on the page but empty sections. */
export const isBlankPage = (tree: AnyNode[]): boolean => tree.every((s) => elementsOf(s).length === 0);

/** A section's own words, for lists: its first headline, else its stored name. */
export function sectionTitle(section: AnyNode): string {
  const words = elementsOf(section)
    .filter((e) => e.type === "headline" || e.type === "subheadline")
    .map((e) => (typeof e.props.text === "string" ? e.props.text.replace(/<[^>]*>/g, "").trim() : ""))
    .find(Boolean);
  return words || section.name || "Section";
}

// Props that carry markup, code or addresses the model could invent. It may not write these.
const BLOCKED_PROP = /html|code|svg|embed|script|^src$|^url$|image|video|^id$|pageId/i;
const LINK_PROP = /^(url|href|link)$/i;
const SAFE_LINK = /^(https:\/\/|mailto:|tel:|#|\/(?!\/))/i;
const STYLE_KEYS = new Set([
  "color", "background", "backgroundColor", "textAlign", "fontSize", "fontWeight", "fontFamily", "lineHeight", "letterSpacing",
  "padding", "paddingTop", "paddingBottom", "paddingLeft", "paddingRight", "margin", "marginTop", "marginBottom", "marginLeft",
  "marginRight", "borderRadius", "border", "boxShadow", "maxWidth",
]);
const safeCss = (v: unknown): v is string => typeof v === "string" && v.length < 300 && !/url\s*\(|expression|@import|[<>{};\\]/i.test(v);
const THEME_KEYS: (keyof GlobalStyles)[] = ["accent", "pageBg", "text", "muted", "font", "radius", "buttonBg", "buttonText", "secondary", "heading", "headingFont", "border", "surface", "destructive"];

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const clip = (s: string) => s.slice(0, MAX_TEXT).replace(/<\/?[a-z!][^>]*>/gi, "");

function cleanContent(raw: unknown): ContentPatch {
  const out: ContentPatch = {};
  if (!isRecord(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (LINK_PROP.test(k)) {
      if (typeof v === "string" && SAFE_LINK.test(v.trim())) out[k] = v.trim().slice(0, 500);
    } else if (BLOCKED_PROP.test(k)) continue;
    else if (typeof v === "string") out[k] = clip(v);
    else if (Array.isArray(v) && v.every((x) => typeof x === "string")) out[k] = v.slice(0, 20).map((x) => clip(x as string));
  }
  return out;
}

const cleanStyle = (raw: unknown, keys: Set<string>): Record<string, string> =>
  isRecord(raw) ? (Object.fromEntries(Object.entries(raw).filter(([k, v]) => keys.has(k) && safeCss(v))) as Record<string, string>) : {};

/** Keep only well-formed, safe operations. Anything else the model sent is dropped. */
export function validateOps(raw: unknown): DesignOp[] {
  if (!Array.isArray(raw)) return [];
  const out: DesignOp[] = [];
  for (const o of raw.slice(0, MAX_OPS)) {
    if (!isRecord(o)) continue;
    const id = typeof o.id === "string" ? o.id : "";
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : undefined);
    if (o.op === "add" && typeof o.template === "string" && templateByKey(o.template)) {
      const content = (Array.isArray(o.content) ? o.content : [])
        .filter(isRecord)
        .map((c) => ({ i: num(c.i) ?? -1, set: cleanContent(c.set) }))
        .filter((c) => c.i >= 0 && Object.keys(c.set).length);
      out.push({ op: "add", template: o.template, at: num(o.at), content });
    } else if (o.op === "edit" && id) {
      const set = cleanContent(o.set);
      const style = cleanStyle(o.style, STYLE_KEYS);
      if (Object.keys(set).length || Object.keys(style).length) out.push({ op: "edit", id, set, style });
    } else if ((o.op === "remove" || o.op === "duplicate") && id) out.push({ op: o.op, id });
    else if (o.op === "move" && id && num(o.to) !== undefined) out.push({ op: "move", id, to: num(o.to)! });
    else if (o.op === "theme") {
      const set = cleanStyle(o.set, new Set<string>(THEME_KEYS));
      if (Object.keys(set).length) out.push({ op: "theme", set });
    }
  }
  return out;
}

/** Only props the element already has, and only with the same kind of value, so a widget never gets a shape it cannot draw. */
function patchContent(node: AnyNode, set: ContentPatch): AnyNode {
  if (isContainer(node)) return node;
  const props: Record<string, PropValue> = { ...node.props };
  for (const [k, v] of Object.entries(set)) {
    const current = props[k];
    if (current === undefined) continue;
    if (Array.isArray(current) ? Array.isArray(v) : typeof current === "string" && typeof v === "string") props[k] = v;
  }
  return { ...node, props };
}

function buildSection(key: string, content: Array<{ i: number; set: ContentPatch }> = []): AnyNode | null {
  const template = templateByKey(key);
  if (!template) return null;
  let section = cloneSubtree(template.build());
  const slots = elementsOf(section);
  for (const c of content) {
    const slot = slots[c.i];
    if (slot) section = updateNode([section], slot.id, (n) => patchContent(n, c.set))[0];
  }
  return { ...section, name: template.name };
}

/** Apply the operations to one page. Each one that cannot be done (an id that is gone) is skipped and counted. */
export function applyOps(doc: FunnelDoc, pageId: string, ops: DesignOp[]): { doc: FunnelDoc; done: string[]; skipped: number } {
  const page = doc.pages.find((p) => p.id === pageId);
  if (!page) return { doc, done: [], skipped: ops.length };
  // The empty starter section makes way for the first real one.
  let tree = isBlankPage(page.tree) && ops.some((o) => o.op === "add") ? [] : page.tree;
  let global = doc.global;
  const done: string[] = [];
  let skipped = 0;
  const nameOf = (n: AnyNode) => (isContainer(n) ? sectionTitle(n) : n.name || n.type).slice(0, 48);

  for (const op of ops) {
    if (op.op === "theme") {
      global = { ...global, ...op.set };
      done.push("Updated the site colors and fonts");
      continue;
    }
    if (op.op === "add") {
      const section = buildSection(op.template, op.content);
      if (!section) { skipped++; continue; }
      tree = insertNode(tree, null, Math.min(op.at ?? tree.length, tree.length), section);
      done.push(`Added “${nameOf(section)}”`);
      continue;
    }
    const hit = findNode(tree, op.id);
    if (!hit) { skipped++; continue; }
    const label = nameOf(hit.node);
    if (op.op === "remove") {
      tree = removeNode(tree, op.id);
      done.push(`Removed “${label}”`);
    } else if (op.op === "duplicate") {
      tree = duplicateNode(tree, op.id);
      done.push(`Duplicated “${label}”`);
    } else if (op.op === "move") {
      if (hit.parent) { skipped++; continue; } // only whole sections are reordered
      // `to` is the final position; moveNode takes an index in the list before the node is taken out.
      const to = Math.min(op.to, tree.length - 1);
      tree = moveNode(tree, op.id, null, to > hit.index ? to + 1 : to);
      done.push(`Moved “${label}”`);
    } else {
      const before = JSON.stringify(hit.node);
      let after: AnyNode = hit.node;
      tree = updateNode(tree, op.id, (n) => {
        const next = patchContent(n, op.set ?? {});
        after = op.style && Object.keys(op.style).length
          ? { ...next, styles: { ...next.styles, desktop: { ...next.styles.desktop, ...op.style } } }
          : next;
        return after;
      });
      if (JSON.stringify(after) === before) { skipped++; continue; }
      done.push(`Edited “${label}”`);
    }
  }

  if (!done.length) return { doc, done, skipped };
  return { doc: { ...updatePage(doc, pageId, { tree }), global }, done, skipped };
}

/** What the model is told about the page: sections in order, each with its elements and their editable text. */
export function outlineOf(tree: AnyNode[]) {
  return tree.map((section, index) => ({
    index,
    id: section.id,
    title: sectionTitle(section).slice(0, 80),
    elements: elementsOf(section).map((e) => ({
      id: e.id,
      type: e.type,
      text: Object.fromEntries(
        Object.entries(e.props)
          .filter(([k, v]) => !BLOCKED_PROP.test(k) && (typeof v === "string" || (Array.isArray(v) && v.every((x) => typeof x === "string"))) && String(v).length > 0)
          .map(([k, v]) => [k, typeof v === "string" ? v.slice(0, 300) : v]),
      ),
    })),
  }));
}

/** The names of an element's props the model may rewrite. */
const writable = (e: ElementNode): string[] =>
  Object.entries(e.props)
    .filter(([k, v]) => !BLOCKED_PROP.test(k) && !LINK_PROP.test(k) && !/^(linkType|imagePosition|align|alt|afterSubmit)$/.test(k) && (typeof v === "string" || (Array.isArray(v) && v.every((x) => typeof x === "string"))))
    .map(([k, v]) => (Array.isArray(v) ? `${k}[]` : k));

/** The ready-made sections the model may add: one line each, with every element's position, type and rewritable props. */
export function templateCatalogue(): string {
  return PREBUILT_SECTIONS.flatMap((c) =>
    c.templates.map((t) => `${t.key} [${c.name}] ${elementsOf(t.build()).map((e, i) => `${i}:${e.type}(${writable(e).join(",")})`).join(" ")}`),
  ).join("\n");
}
