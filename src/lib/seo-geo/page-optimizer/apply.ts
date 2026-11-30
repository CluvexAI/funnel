// From a Page Optimizer fix kit to typed changes on a Website Builder page's DRAFT. The same contract as the rest of the fix engine: nothing is published, every
// change is shown before and after and accepted one by one, apply is idempotent and skips text the owner has since edited, and anything that still has a
// [NEEDS: ...] gap is never written to the site.

import { childrenOf, isContainer, type AnyNode, type FunnelDoc, type PageDoc } from "@/components/builder/model";
import { headingSlots } from "../fixes";
import type { Change } from "../types";
import type { FixKit } from "./kit";

const textOf = (n: AnyNode): string => (isContainer(n) ? "" : String(n.type === "richText" ? n.props.html ?? "" : n.props.text ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
const hasGap = (s: string): boolean => s.includes("[NEEDS:");

/** A stable id from what a change does, so the same proposal has the same id when it is computed again at apply time. */
function idOf(...parts: string[]): string {
  let h = 5381;
  for (const ch of parts.join("\u0001")) h = ((h << 5) + h + ch.charCodeAt(0)) >>> 0;
  return `chg-po-${h.toString(36)}`;
}

/** Every element of a page in page order, with its container. */
function elements(tree: AnyNode[]): AnyNode[] {
  const out: AnyNode[] = [];
  const walk = (nodes: AnyNode[]) => { for (const n of nodes) { if (isContainer(n)) walk(childrenOf(n)); else out.push(n); } };
  walk(tree);
  return out;
}

export interface KitChanges { changes: Change[]; notes: string[] }

/** The changes that put this kit onto this page of a site. Empty parts are left out and explained in `notes`. */
export function changesFromKit(page: PageDoc, kit: FixKit): KitChanges {
  const changes: Change[] = [];
  const notes: string[] = [];
  const els = elements(page.tree);
  const h1 = els.find((n) => n.type === "headline");
  const base = { actionId: "act-page-optimizer", pageId: page.id, status: "proposed" as const };
  const engine = "built-in" as const;

  if (!kit.title.keep && kit.title.suggested) {
    if (hasGap(kit.title.suggested)) notes.push("The title needs a fact first.");
    else changes.push({ ...base, id: idOf("t", page.id, kit.title.suggested), recipe: "page-title", label: "Page title", field: "title", before: page.seo?.title || kit.title.current, after: kit.title.suggested, engine });
  }
  if (!kit.description.keep && kit.description.suggested) {
    if (hasGap(kit.description.suggested)) notes.push("The description needs a fact first.");
    else changes.push({ ...base, id: idOf("d", page.id, kit.description.suggested), recipe: "page-description", label: "Meta description", field: "description", before: page.seo?.description || kit.description.current, after: kit.description.suggested, engine });
  }
  if (!kit.h1.keep && kit.h1.suggested && h1) {
    if (textOf(h1) !== kit.h1.suggested && !hasGap(kit.h1.suggested)) changes.push({ ...base, id: idOf("h", h1.id, kit.h1.suggested), recipe: "page-h1", label: "Main heading (H1)", nodeId: h1.id, before: textOf(h1), after: kit.h1.suggested, engine });
  } else if (!kit.h1.keep && !h1) notes.push("This page has no Headline element, so the main heading was not changed.");
  if (!kit.intro.keep && kit.intro.suggested) {
    if (hasGap(kit.intro.suggested)) notes.push("The opening answer needs facts first: add them and check again.");
    else if (h1) changes.push({ ...base, id: idOf("i", h1.id, kit.intro.suggested), recipe: "intro-answer", label: "Opening answer under the heading (your own text stays below it)", nodeId: h1.id, before: "", after: kit.intro.suggested, engine });
  }
  if (kit.takeaways.length) {
    if (kit.takeaways.some(hasGap)) notes.push("The key takeaways need facts first.");
    else if (h1) changes.push({ ...base, id: idOf("k", h1.id, kit.takeaways.join("|")), recipe: "key-takeaways", label: "Key takeaways list", nodeId: h1.id, before: "", after: kit.takeaways.map((t) => `- ${t}`).join("\n"), value: kit.takeaways, engine });
  }
  for (const q of kit.questionHeadings) {
    const node = els.find((n) => n.id !== h1?.id && headingSlots(n).includes(q.from));
    if (node) changes.push({ ...base, id: idOf("q", node.id, q.to), recipe: "heading-question", label: "Heading as a question", nodeId: node.id, before: q.from, after: q.to, review: true, engine });
  }
  for (const rw of kit.rewrites ?? []) {
    const node = els.find((n) => (n.type === "paragraph" || n.type === "richText") && textOf(n) === rw.from);
    if (node && !hasGap(rw.to)) changes.push({ ...base, id: idOf("w", node.id, rw.to), recipe: "answer-block", label: `Rewrite a passage${rw.heading ? ` under "${rw.heading.slice(0, 50)}"` : ""}`, nodeId: node.id, before: rw.from, after: rw.to, review: true, engine });
    else if (!node) notes.push(`A passage rewrite was left out: its text is not an editable paragraph on this page (it may be in a block this tool does not edit).`);
  }
  if (kit.faq.length) {
    const answered = kit.faq.filter((x) => !hasGap(x.a));
    if (kit.faq.length > answered.length) notes.push(`${kit.faq.length - answered.length} FAQ question${kit.faq.length - answered.length === 1 ? " needs" : "s need"} facts first, so ${kit.faq.length - answered.length === 1 ? "it was" : "they were"} left out.`);
    if (answered.length >= 2 && !els.some((n) => n.type === "faq")) changes.push({ ...base, id: idOf("f", page.id, answered.map((x) => x.q).join("|")), recipe: "faq-block", label: "FAQ block (the site adds the FAQ markup by itself)", before: "", after: answered.map((x) => `${x.q}\n${x.a}`).join("\n\n"), value: answered.map((x) => `${x.q} | ${x.a}`), engine });
    else if (answered.length === 1) notes.push("Only one FAQ answer is ready; a FAQ block needs at least two.");
  }
  return { changes, notes };
}

/** The page of a site that a public address points at: by its path, else the start page. */
export function pageForUrl(doc: FunnelDoc, url: string): PageDoc | undefined {
  let seg = "";
  try { const parts = new URL(url).pathname.split("/").filter(Boolean); seg = (parts[0] === "site" ? parts[2] : parts[parts.length - 1]) ?? ""; } catch { /* use the start page */ }
  return doc.pages.find((p) => seg && p.slug === seg.toLowerCase()) ?? doc.pages.find((p) => p.id === doc.startPageId) ?? doc.pages[0];
}
