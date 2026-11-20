// Turns a Content Creation draft into a NEW page of a Website Builder site (the plan's "new page" recipe). The page is added to the draft only: never published,
// and the owner's existing pages are not touched. Anything that still has a [NEEDS: ...] gap is left out and listed, and a page whose heading or opening answer has a
// gap is refused: a new page must be real from its first sentence.

import { addPage, createElementNode, createSection, uid, type AnyNode, type FunnelDoc, type PageDoc } from "@/components/builder/model";
import { cleanText } from "@/components/builder/site-seo";
import { NEEDS_RE, type ContentDraft } from "./types";

const gap = (s: string): boolean => new RegExp(NEEDS_RE.source).test(s);
const plain = (s: string, max: number): string => cleanText(s, max);

function band(name: string, nodes: AnyNode[], padding = "40px 24px"): AnyNode {
  const sec = createSection(1, "wide");
  sec.name = name;
  sec.styles = { desktop: { padding } };
  const col = (sec.children[0] as { children: AnyNode[] }).children[0] as { children: AnyNode[] };
  col.children = nodes;
  return sec;
}

export interface NewPage { page: PageDoc; skipped: string[]; outline: { kind: string; text: string }[] }

export function draftToPage(draft: ContentDraft, phone = ""): { ok: true; value: NewPage } | { ok: false; error: string } {
  if (!draft.h1.trim() || gap(draft.h1)) return { ok: false, error: "The main heading still has a gap to fill in. Fill it in Content Creation, then add the page." };
  if (!draft.intro.trim() || gap(draft.intro)) return { ok: false, error: "The opening answer still has a gap to fill in. Fill it in Content Creation, then add the page." };
  const skipped: string[] = [];
  const outline: NewPage["outline"] = [{ kind: "Heading", text: draft.h1 }, { kind: "Opening answer", text: draft.intro }];
  const top: AnyNode[] = [createElementNode("headline", { text: plain(draft.h1, 160) }), createElementNode("paragraph", { text: plain(draft.intro, 700) })];
  const takeaways = draft.takeaways.filter((t) => !gap(t));
  if (draft.takeaways.length > takeaways.length) skipped.push(`${draft.takeaways.length - takeaways.length} key takeaway${draft.takeaways.length - takeaways.length === 1 ? "" : "s"} with a gap`);
  if (takeaways.length >= 3) {
    top.push(createElementNode("subheadline", { text: "Key takeaways" }), createElementNode("bulletList", { items: takeaways.map((t) => plain(t, 200)) }));
    outline.push({ kind: "Key takeaways", text: takeaways.join(" · ") });
  } else if (takeaways.length) skipped.push("the key takeaways (fewer than three are ready)");
  const tree: AnyNode[] = [band("Intro", top, "56px 24px 24px")];
  for (const s of draft.sections) {
    if (gap(s.heading) || gap(s.body)) { skipped.push(`the section "${s.heading.replace(NEEDS_RE, "…").slice(0, 60)}" (it has a gap)`); continue; }
    tree.push(band(plain(s.heading, 60), [createElementNode("subheadline", { text: plain(s.heading, 160) }), createElementNode("paragraph", { text: plain(s.body, 1400) })]));
    outline.push({ kind: "Section", text: s.heading });
  }
  const faqs = draft.faqs.filter((f) => !gap(f.q) && !gap(f.a));
  if (draft.faqs.length > faqs.length) skipped.push(`${draft.faqs.length - faqs.length} FAQ answer${draft.faqs.length - faqs.length === 1 ? "" : "s"} with a gap`);
  if (faqs.length >= 2) {
    tree.push(band("FAQ", [createElementNode("headline", { text: "Frequently asked questions" }), createElementNode("faq", { items: faqs.map((f) => `${plain(f.q, 200)} | ${plain(f.a, 500)}`) })], "56px 24px"));
    outline.push({ kind: "FAQ", text: `${faqs.length} questions (the site adds the FAQ markup by itself)` });
  } else if (faqs.length) skipped.push("the FAQ (fewer than two answers are ready)");
  if (draft.cta.trim() && !gap(draft.cta)) {
    const call: AnyNode[] = [createElementNode("paragraph", { text: plain(draft.cta, 300) })];
    const tel = phone.replace(/[^\d+]/g, "");
    if (tel.length >= 6) call.push(createElementNode("button", { label: "Call us", linkType: "url", url: `tel:${tel}` }));
    tree.push(band("Call to action", call));
    outline.push({ kind: "Call to action", text: draft.cta });
  } else if (draft.cta.trim()) skipped.push("the call to action (it has a gap)");
  const page: PageDoc = {
    id: uid("page"), name: plain(draft.h1, 60), slug: draft.slug || plain(draft.h1, 60), pageType: "content", tree, popups: [],
    seo: { title: gap(draft.title) ? "" : plain(draft.title, 70), description: gap(draft.description) ? "" : plain(draft.description, 180), image: "", noindex: false },
  };
  return { ok: true, value: { page, skipped, outline } };
}

/** The document with the page added after the existing ones. The slug is made unique among the site's pages. */
export const withNewPage = (doc: FunnelDoc, page: PageDoc): { doc: FunnelDoc; page: PageDoc } => {
  const next = addPage(doc, page);
  return { doc: next, page: next.pages[next.pages.length - 1] };
};
