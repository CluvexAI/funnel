// The fix engine. From a scan's plan it proposes concrete changes to a Website Builder site's DRAFT, and applies the ones a person accepts.
//   propose: reads the document and builds `Change`s (page titles and descriptions, share image, alt text, a FAQ block, the business profile,
//            clearer passages). Built-in rules do the work from the site's own text; when a model is available it writes better titles,
//            descriptions and passage rewrites, but only inside the facts (see ai.ts). Nothing is applied by proposing.
//   apply:   pure and idempotent: applying the same change twice gives the same document. A change that no longer fits (the text it was
//            written for has since been edited) is skipped instead of overwriting the owner's work.
// Items the app cannot do for the owner (accounts, reviews, a custom domain) become guided steps.

import { createElementNode, createSection, childrenOf, isContainer, type AnyNode, type FunnelDoc, type PageDoc } from "@/components/builder/model";
import { EMPTY_PROFILE, cleanText, cleanUrl, normalizeSeo, normalizeSite, type SiteProfile } from "@/components/builder/site-seo";
import { pageFacts, resolveSeo } from "@/lib/websites/seo";
import { WRITER_SYSTEM, askAgent, cleanAiText, describeImages, onlyKnown } from "./ai";
import type { Change, Check, FixSet, GuidedStep, SeoScan } from "./types";

const where = { origin: "https://example.invalid", prefix: "" };
const cut = (s: string, max: number): string => (s.length <= max ? s : `${s.slice(0, max - 1).replace(/\s+\S*$/, "")}…`);
const KIND_OF: Record<SeoScan["businessType"], SiteProfile["kind"]> = { local: "local", saas: "saas", ecommerce: "store", publisher: "publisher", agency: "agency", other: "other" };

const walkNodes = (nodes: AnyNode[], fn: (n: AnyNode, trail: AnyNode[]) => void, trail: AnyNode[] = []): void => {
  for (const n of nodes) { fn(n, trail); if (isContainer(n)) walkNodes(childrenOf(n), fn, [...trail, n]); }
};
/** Elements whose own `title` prop is the section heading shown above their content. Form, subscribe, cart and order widgets are left out on purpose. */
export const TITLE_TYPES: readonly string[] = ["services", "reviews", "pricingTable", "imageFeature", "logoShowcase", "blogPosts", "collectionList", "featuredProducts", "rentals", "calendar"];
const plainHtml = (h: string): string => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
/** Every heading an element carries that a "heading as a question" change may rewrite: its text, its title, or the h2 to h4 inside its HTML. */
export function headingSlots(n: AnyNode): string[] {
  if (isContainer(n)) return [];
  if (n.type === "headline" || n.type === "subheadline") return [String(n.props.text ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()];
  if (TITLE_TYPES.includes(n.type)) { const t = String(n.props.title ?? "").trim(); return t ? [t] : []; }
  if (n.type === "richText" || n.type === "code") {
    const html = String(n.type === "richText" ? n.props.html ?? "" : n.props.html ?? n.props.code ?? "");
    return [...html.matchAll(/<h[2-4][^>]*>([\s\S]*?)<\/h[2-4]>/gi)].map((m) => plainHtml(m[1])).filter(Boolean);
  }
  return [];
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
/** Rewrites one heading of an element; null when the heading is no longer what it was (edited since) so nothing is changed. */
function rewriteHeading(n: AnyNode, before: string, after: string): AnyNode | null {
  if (isContainer(n)) return null;
  if (n.type === "headline" || n.type === "subheadline") return headingSlots(n)[0] === before ? { ...n, props: { ...n.props, text: after } } : null;
  if (TITLE_TYPES.includes(n.type)) return String(n.props.title ?? "").trim() === before ? { ...n, props: { ...n.props, title: after } } : null;
  if (n.type === "richText" || n.type === "code") {
    const key = n.type === "richText" ? "html" : n.props.html !== undefined ? "html" : "code";
    const html = String(n.props[key] ?? "");
    let done = false;
    const next = html.replace(/(<h[2-4][^>]*>)([\s\S]*?)(<\/h[2-4]>)/gi, (m, a: string, inner: string, z: string) => { if (done || plainHtml(inner) !== before) return m; done = true; return `${a}${esc(after)}${z}`; });
    return done ? { ...n, props: { ...n.props, [key]: next } } : null;
  }
  return null;
}
const textOfNode = (n: AnyNode): string => (isContainer(n) ? "" : String(n.type === "richText" ? n.props.html ?? "" : n.props.text ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());

// ─── Guided steps ────────────────────────────────────────────────────────────

const GUIDED: Record<string, { title: string; steps: string[]; href?: string }> = {
  https: { title: "Secure connection", steps: ["Websites made here are served over HTTPS automatically. If you use your own domain, finish the domain connection so HTTPS turns on."], href: "/website-builder" },
  speed: { title: "Page speed", steps: ["Use smaller photos (under 300 KB each) and fewer large images at the top of the page.", "Remove sections and popups you do not use.", "Publish, then run a Full scan again to see the new speed score."] },
  "about": { title: "About page", steps: ["In the editor, add a page called About.", "Say who runs the business, where it is, and what you stand for in two or three short paragraphs.", "Link it from the menu."] },
  contact: { title: "Contact details", steps: ["Open SEO, then Business & AI, and fill in phone, email and address.", "Add a Contact page or section and link it from every page."] },
  policies: { title: "Privacy and terms", steps: ["Add a Privacy page and a Terms page (a simple page with your own wording is fine).", "Link them in the footer."] },
  author: { title: "A named person or team", steps: ["Add a short section: the owner's or team's names, photos and one line about their experience."] },
  dates: { title: "Dates and freshness", steps: ["Add the year you started in SEO, then Business & AI.", "Show 'Updated <month year>' on pages that change, such as prices and offers."] },
  reviews: { title: "Reviews and testimonials", steps: ["Ask five happy customers for a short review with their name.", "Add a Testimonials or Reviews section, and link your Google reviews page.", "Only show real reviews."] },
  sources: { title: "Links to sources", steps: ["Where you state a fact, link to a trusted source such as a government page or an industry body."] },
  "same-as": { title: "Official profiles", steps: ["Open SEO, then Business & AI, and paste your Google Business Profile, Facebook, Instagram, LinkedIn and YouTube addresses, one per line.", "If you have no Google Business Profile yet, create one at business.google.com."] },
  wikidata: { title: "Be recognised as an entity", steps: ["This takes weeks, not minutes and cannot be automated: get listed in local directories, collect reviews, and earn mentions in local news or industry sites.", "A Wikidata entry needs independent sources, so do not create one yourself until you have them."] },
  "internal-links": { title: "Link pages together", steps: ["Add a menu to every page and link related pages to each other in the text."] },
  "mobile": { title: "Mobile layout", steps: ["Open the editor, switch to Mobile and check each section reads well."] },
  "numbers": { title: "Facts and numbers", steps: ["Add the real figures you already have: years in business, prices, opening hours, results you can prove."] },
  "citability": { title: "Passages worth quoting", steps: ["Pick your three most important pages and rewrite one passage on each: a direct answer in the first sentence, 130 to 170 words, the business named, one real number."] },
  "answer-length": { title: "Answer-sized passages", steps: ["Group related points under one clear heading and write each answer as one focused passage of 80 to 220 words."] },
  "question-headings": { title: "Questions as headings", steps: ["Turn headings into the questions customers ask and answer each in the first sentence below."] },
  "ssr": { title: "Content in the page", steps: ["Websites made in Website Builder are rendered on the server, so crawlers see the text. Make sure the text is in Headline, Paragraph or Rich text elements, not only in images."] },
  "domain": { title: "Use your own domain", steps: ["A site on the platform address ranks weakly on its own. Connect a custom domain in Website Builder, then publish again."], href: "/website-builder" },
};

const guidedFor = (checkId: string): GuidedStep | null => {
  const g = GUIDED[checkId];
  return g ? { actionId: `act-${checkId}`, title: g.title, steps: g.steps, ...(g.href ? { href: g.href } : {}) } : null;
};

// ─── Proposals ───────────────────────────────────────────────────────────────

interface Ctx { doc: FunnelDoc; scan: Pick<SeoScan, "businessType" | "passages" | "checks" | "url">; name: string; useAi: boolean }
const failing = (checks: readonly Check[], id: string): boolean => checks.some((c) => c.id === id && (c.status === "fail" || c.status === "warn"));
let seq = 0;
const cid = (r: string): string => `chg-${r}-${Date.now().toString(36)}-${(seq = (seq + 1) % 1000)}`;

function findImages(page: PageDoc): { nodeId: string; url: string; alt: string; context: string }[] {
  const out: { nodeId: string; url: string; alt: string; context: string }[] = [];
  let lastHeading = "";
  walkNodes(page.tree, (n) => {
    if (isContainer(n)) return;
    if (n.type === "headline" || n.type === "subheadline") lastHeading = textOfNode(n) || lastHeading;
    if (n.type === "image") out.push({ nodeId: n.id, url: String(n.props.url ?? ""), alt: String(n.props.alt ?? "").trim(), context: lastHeading });
  });
  return out;
}

/** Questions the site can already answer from facts the owner gave. Fewer than two means there is not enough to build a FAQ from. */
export function faqFromFacts(doc: FunnelDoc, name: string): string[] {
  const s = doc.site, items: string[] = [];
  const home = doc.pages.find((p) => p.id === doc.startPageId) ?? doc.pages[0];
  const addr = s ? [s.address.street, s.address.city, s.address.region, s.address.postalCode, s.address.country].filter(Boolean).join(", ") : "";
  if (addr) items.push(`Where is ${name} located? | ${name} is at ${addr}.`);
  if (s?.hours) items.push(`What are the opening hours of ${name}? | ${name} is open ${s.hours}.`);
  const reach = [s?.phone && `by phone on ${s.phone}`, s?.email && `by email at ${s.email}`].filter(Boolean).join(" or ");
  if (reach) items.push(`How can I contact ${name}? | You can reach ${name} ${reach}.`);
  if (home) {
    const GENERIC = /^(frequently|faq|contact|about|our story|get started|ready|testimonials|what our|why choose|how it works|pricing|home)/i;
    const heads = pageFacts(home).headings.filter((h) => h.length >= 4 && h.length <= 60 && !GENERIC.test(h) && !/\?$/.test(h));
    const unique = [...new Set(heads)].slice(0, 4);
    if (unique.length >= 2) items.push(`What does ${name} offer? | ${name} offers ${unique.slice(0, -1).join(", ")} and ${unique[unique.length - 1]}.`);
  }
  return items;
}

/** The model's titles and descriptions, checked against the page's own words. Empty when no model could be used. */
async function aiSeoText(ctx: Ctx, pages: PageDoc[]): Promise<Map<string, { title: string; description: string }>> {
  const out = new Map<string, { title: string; description: string }>();
  if (!ctx.useAi || !pages.length) return out;
  const city = ctx.doc.site?.address.city ?? "";
  const src = pages.map((p) => { const f = pageFacts(p); return { id: p.id, page: p.name, text: [f.h1, ...f.headings, ...f.paragraphs].join(" ").slice(0, 1200) }; });
  const r = await askAgent("seo-geo-fix-writer", "write_fix", `${WRITER_SYSTEM} Shape: {"pages": [{"id": string, "title": string, "description": string}]}.`, JSON.stringify({ business: ctx.name, city, pages: src }), ctx.name, 1500);
  const list = Array.isArray(r.json?.pages) ? (r.json!.pages as Record<string, unknown>[]) : [];
  const own = { phone: ctx.doc.site?.phone, email: ctx.doc.site?.email };
  for (const row of list) {
    const s = src.find((x) => x.id === row.id);
    if (!s) continue;
    const known = `${s.text} ${ctx.name} ${city} ${own.phone ?? ""}`;
    const title = onlyKnown(cleanAiText(row.title, 60, own), known), description = onlyKnown(cleanAiText(row.description, 155, own), known);
    if (title || description) out.set(s.id, { title, description });
  }
  return out;
}

async function aiPassages(ctx: Ctx, wanted: { id: string; heading: string; text: string }[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ctx.useAi || !wanted.length) return out;
  const r = await askAgent("seo-geo-fix-writer", "write_fix", `${WRITER_SYSTEM} Rewrite each passage as one self-contained answer of 120 to 170 words: a direct statement first, the business named, only the facts already in the passage. Shape: {"rewrites": [{"id": string, "text": string}]}.`, JSON.stringify({ business: ctx.name, passages: wanted }), ctx.name, 2200);
  const list = Array.isArray(r.json?.rewrites) ? (r.json!.rewrites as Record<string, unknown>[]) : [];
  for (const row of list) {
    const w = wanted.find((x) => x.id === row.id);
    if (!w) continue;
    const text = onlyKnown(cleanAiText(row.text, 1400, { phone: ctx.doc.site?.phone, email: ctx.doc.site?.email }), `${w.text} ${ctx.name}`);
    const words = text.split(/\s+/).length;
    if (text && words >= 40 && words <= 220) out.set(w.id, text);
  }
  return out;
}

/** Proposes changes for the chosen plan items (`actionIds`, e.g. "act-titles"; empty = every item that can be fixed). Never touches the site. */
export async function proposeFixes(ctx: Ctx, actionIds: string[], siteRev: number): Promise<FixSet> {
  const { doc, scan, name } = ctx;
  const want = (checkId: string): boolean => failing(scan.checks, checkId) && (!actionIds.length || actionIds.includes(`act-${checkId}`));
  const changes: Change[] = [];
  const guided: GuidedStep[] = [];
  const notes: string[] = [];
  let usedAi = false;

  // Titles, descriptions and the share image.
  if (want("titles") || want("descriptions")) {
    const need: PageDoc[] = doc.pages.filter((p) => {
      const r = resolveSeo(doc, p, name, where);
      return (want("titles") && (!p.seo?.title || r.title.length < 10 || r.title.length > 65)) || (want("descriptions") && (!p.seo?.description || r.description.length < 70 || r.description.length > 170));
    });
    const ai = await aiSeoText(ctx, need.slice(0, 8));
    for (const p of need) {
      const r = resolveSeo(doc, p, name, where), f = pageFacts(p), a = ai.get(p.id);
      if (want("titles") && (!p.seo?.title || r.title.length < 10 || r.title.length > 65)) {
        const after = cut(a?.title || r.title, 60);
        if (after.length >= 10 && after !== (p.seo?.title ?? "")) { changes.push({ id: cid("t"), recipe: "page-title", actionId: "act-titles", label: `Title of ${p.name}`, pageId: p.id, field: "title", before: p.seo?.title ?? r.title, after, engine: a?.title ? "claude" : "built-in", status: "proposed" }); if (a?.title) usedAi = true; }
      }
      if (want("descriptions") && (!p.seo?.description || r.description.length < 70 || r.description.length > 170)) {
        const base = f.paragraphs.find((t) => t.length >= 70) ?? f.paragraphs.join(" ");
        const after = cut(a?.description || base, 155);
        if (after.length >= 50 && after !== (p.seo?.description ?? "")) { changes.push({ id: cid("d"), recipe: "page-description", actionId: "act-descriptions", label: `Description of ${p.name}`, pageId: p.id, field: "description", before: p.seo?.description ?? r.description, after, engine: a?.description ? "claude" : "built-in", status: "proposed" }); if (a?.description) usedAi = true; }
      }
      if (want("descriptions") && !p.seo?.image && !doc.site?.logo) {
        const img = findImages(p).map((i) => cleanUrl(i.url)).find(Boolean);
        if (img) changes.push({ id: cid("i"), recipe: "og-image", actionId: "act-descriptions", label: `Share image of ${p.name}`, pageId: p.id, field: "image", before: "", after: img, engine: "built-in", status: "proposed" });
      }
    }
  }

  // Alt text. With a model, it looks at each public picture and describes what is in it. For a picture it cannot reach (an upload that is not public yet, a
  // private address) and without a model, the wording comes from the nearest heading above the image and the business name. Always marked for review.
  if (want("alt")) {
    const todo: { page: PageDoc; im: ReturnType<typeof findImages>[number] }[] = [];
    for (const p of doc.pages) for (const im of findImages(p)) if (!im.alt && im.url) todo.push({ page: p, im });
    const seen = ctx.useAi ? await describeImages(todo.map((t) => ({ id: t.im.nodeId, url: t.im.url, context: t.im.context })), name) : new Map<string, string>();
    for (const { page: p, im } of todo) {
      const described = seen.get(im.nodeId);
      if (described) usedAi = true;
      const after = described ?? cut([im.context, name].filter((x, i, a) => x && a.indexOf(x) === i).join(" - ") || name, 120);
      changes.push({ id: cid("a"), recipe: "alt-text", actionId: "act-alt", label: `Alt text on ${p.name}`, pageId: p.id, nodeId: im.nodeId, before: "", after, review: true, engine: described ? "claude" : "built-in", status: "proposed" });
    }
    if (ctx.useAi && todo.length > seen.size) notes.push(seen.size ? "Some pictures could not be looked at (only public https pictures can be); those got wording from their heading. Check each one." : "The AI could not look at these pictures (only public https pictures can be), so the wording comes from the heading above each one. Check each one.");
  }

  // FAQ block on the home page, from facts the owner already gave.
  if (want("schema-faq") || want("question-headings")) {
    const home = doc.pages.find((p) => p.id === doc.startPageId) ?? doc.pages[0];
    if (home && pageFacts(home).faqs.length === 0) {
      const items = faqFromFacts(doc, name);
      if (items.length >= 2) changes.push({ id: cid("f"), recipe: "faq-block", actionId: failing(scan.checks, "schema-faq") ? "act-schema-faq" : "act-question-headings", label: "FAQ block on the home page", pageId: home.id, before: "", after: items.map((i) => i.replace(" | ", "\n")).join("\n\n"), value: items, engine: "built-in", status: "proposed" });
      else notes.push("A FAQ block needs a few business details first (address, opening hours, phone or email). Fill them in under SEO, then Business & AI, and ask again.");
    }
  }

  // Business profile and AI-crawler policy.
  if (want("schema-org") || want("schema-any") || want("ai-crawlers")) {
    const cur = doc.site ?? EMPTY_PROFILE, patch: Partial<SiteProfile> = {};
    if ((want("schema-org") || want("schema-any")) && !cur.businessName) patch.businessName = cleanText(name, 80);
    if ((want("schema-org") || want("schema-any")) && !doc.site) patch.kind = KIND_OF[scan.businessType];
    if (want("ai-crawlers") && cur.ai.policy !== "allow-all") patch.ai = { policy: "allow-all" };
    if (Object.keys(patch).length) changes.push({ id: cid("s"), recipe: "site-profile", actionId: want("ai-crawlers") && patch.ai ? "act-ai-crawlers" : "act-schema-org", label: "Business profile", before: JSON.stringify({ businessName: cur.businessName, ai: cur.ai.policy }), after: Object.entries(patch).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join(", "), value: patch, engine: "built-in", status: "proposed" });
  }

  // Clearer passages (needs a model: a rewrite cannot be done well by rule).
  if (want("citability") || want("answer-length")) {
    const nodes: { id: string; page: string; heading: string; text: string }[] = [];
    for (const p of doc.pages) { let heading = ""; walkNodes(p.tree, (n) => { if (isContainer(n)) return; if (n.type === "headline" || n.type === "subheadline") heading = textOfNode(n); if ((n.type === "paragraph" || n.type === "richText") && textOfNode(n).split(/\s+/).length >= 25) nodes.push({ id: n.id, page: p.id, heading, text: textOfNode(n) }); }); }
    const weak = scan.passages.weakest.map((w) => nodes.find((n) => n.text.startsWith(w.text.slice(0, 60)))).filter((n): n is (typeof nodes)[number] => !!n).slice(0, 3);
    const rewrites = await aiPassages(ctx, weak.map((w) => ({ id: w.id, heading: w.heading, text: w.text })));
    for (const w of weak) {
      const text = rewrites.get(w.id);
      if (text) { usedAi = true; changes.push({ id: cid("p"), recipe: "answer-block", actionId: failing(scan.checks, "citability") ? "act-citability" : "act-answer-length", label: `Clearer passage${w.heading ? `: ${w.heading.slice(0, 40)}` : ""}`, pageId: w.page, nodeId: w.id, before: w.text, after: text, review: true, engine: "claude", status: "proposed" }); }
    }
    if (weak.length && rewrites.size === 0) notes.push("Passage rewrites need the AI writer. It is not available right now, so follow the guided steps for those items.");
  }

  // Everything else is guided: the app cannot do it for the owner.
  const handled = new Set(changes.map((c) => c.actionId));
  for (const c of scan.checks) {
    if (c.status !== "fail" && c.status !== "warn") continue;
    const id = `act-${c.id}`;
    if (actionIds.length && !actionIds.includes(id)) continue;
    if (handled.has(id)) continue;
    const g = guidedFor(c.id);
    if (g) guided.push(g);
  }
  if (scan.checks.some((c) => ["sitemap", "robots", "llms-txt", "sitemap-robots"].includes(c.id) && (c.status === "fail" || c.status === "warn"))) notes.push("robots.txt, sitemap.xml and llms.txt are made automatically for every published Website Builder site. Publish the site, then scan again.");
  if (!doc.site?.sameAs.length && !guided.some((g) => g.actionId === "act-same-as") && failing(scan.checks, "same-as") && (!actionIds.length || actionIds.includes("act-same-as"))) { const g = guidedFor("same-as"); if (g) guided.push(g); }
  // A site on the platform address ranks weakly on its own; the fix is a custom domain, which only the owner can connect.
  if (/\/site\//.test(scan.url) && (!actionIds.length || actionIds.includes("act-domain"))) { const g = guidedFor("domain"); if (g) guided.push(g); }
  return { at: Date.now(), siteRev, changes, guided, engine: usedAi ? "claude" : "built-in", note: notes.join(" ") };
}

// ─── Applying ────────────────────────────────────────────────────────────────

/** Inserts nodes right after the node with this id (anywhere in the tree); null when the id is not found. */
const insertAfter = (nodes: AnyNode[], id: string, add: AnyNode[], skipIntro = false): AnyNode[] | null => {
  const i = nodes.findIndex((n) => n.id === id);
  if (i >= 0) {
    // After a headline, an opening paragraph (ours or the owner's) stays directly under it, so new blocks go after that.
    const next = nodes[i + 1];
    const at = skipIntro && next && !isContainer(next) && (next.type === "paragraph" || next.type === "richText") ? i + 2 : i + 1;
    return [...nodes.slice(0, at), ...add, ...nodes.slice(at)];
  }
  for (let k = 0; k < nodes.length; k++) {
    const n = nodes[k];
    if (isContainer(n)) { const r = insertAfter(n.children, id, add, skipIntro); if (r) { const copy = [...nodes]; copy[k] = { ...n, children: r }; return copy; } }
  }
  return null;
};

const mapTree = (nodes: AnyNode[], id: string, fn: (n: AnyNode) => AnyNode): AnyNode[] =>
  nodes.map((n) => (n.id === id ? fn(n) : isContainer(n) ? { ...n, children: mapTree(n.children, id, fn) } : n));

/** Applies one change to a document. Pure and idempotent. A change that no longer fits is returned unapplied (`doc` unchanged, `applied` false). */
export function applyChange(doc: FunnelDoc, c: Change): { doc: FunnelDoc; applied: boolean } {
  const page = c.pageId ? doc.pages.find((p) => p.id === c.pageId) : undefined;
  const setPage = (next: PageDoc): FunnelDoc => ({ ...doc, pages: doc.pages.map((p) => (p.id === next.id ? next : p)) });
  switch (c.recipe) {
    case "page-title": case "page-description": case "og-image": {
      if (!page || !c.field) return { doc, applied: false };
      const cur = page.seo ?? { title: "", description: "", image: "", noindex: false };
      const value = c.field === "image" ? cleanUrl(c.after) : cleanText(c.after, c.field === "title" ? 70 : 170);
      if (!value || (cur as unknown as Record<string, unknown>)[c.field] === value) return { doc, applied: false }; // nothing to write, or already written
      return { doc: setPage({ ...page, seo: normalizeSeo({ ...cur, [c.field]: value }) }), applied: true };
    }
    case "alt-text": {
      if (!page || !c.nodeId) return { doc, applied: false };
      let ok = false;
      const tree = mapTree(page.tree, c.nodeId, (n) => { if (isContainer(n) || n.type !== "image" || String(n.props.alt ?? "").trim()) return n; ok = true; return { ...n, props: { ...n.props, alt: cleanText(c.after, 160) } }; });
      return ok ? { doc: setPage({ ...page, tree }), applied: true } : { doc, applied: false };
    }
    case "faq-block": {
      if (!page || !Array.isArray(c.value) || pageFacts(page).faqs.length) return { doc, applied: false };
      const items = (c.value as unknown[]).map((x) => cleanText(x, 700)).filter((x) => x.includes("|"));
      if (items.length < 2) return { doc, applied: false };
      const sec = createSection(1, "wide");
      sec.name = "FAQ";
      sec.styles = { desktop: { padding: "56px 24px" } };
      const col = (sec.children[0] as { children: AnyNode[] }).children[0] as { children: AnyNode[] };
      col.children = [createElementNode("headline", { text: "Frequently asked questions" }), createElementNode("faq", { items })];
      // Before the last section (usually the footer), or at the end when there is only one.
      const tree = page.tree.length > 1 ? [...page.tree.slice(0, -1), sec, page.tree[page.tree.length - 1]] : [...page.tree, sec];
      return { doc: setPage({ ...page, tree }), applied: true };
    }
    case "site-profile": {
      const patch = (c.value && typeof c.value === "object" ? c.value : {}) as Partial<SiteProfile>;
      const merged = normalizeSite({ ...EMPTY_PROFILE, ...doc.site, ...patch, ai: { ...(doc.site?.ai ?? EMPTY_PROFILE.ai), ...(patch.ai ?? {}) } });
      return merged ? { doc: { ...doc, site: merged }, applied: true } : { doc, applied: false };
    }
    case "page-h1": case "heading-question": {
      if (!page || !c.nodeId) return { doc, applied: false };
      let ok = false;
      const tree = mapTree(page.tree, c.nodeId, (n) => {
        if (c.recipe === "page-h1" && (isContainer(n) || (n.type !== "headline" && n.type !== "subheadline"))) return n;
        const next = rewriteHeading(n, c.before, cleanText(c.after, 160)); // null when edited since: leave it
        if (!next) return n;
        ok = true;
        return next;
      });
      return ok ? { doc: setPage({ ...page, tree }), applied: true } : { doc, applied: false };
    }
    case "intro-answer": {
      // A short direct answer under the headline, added ABOVE the owner's own opening text, which is kept.
      if (!page || !c.nodeId) return { doc, applied: false };
      const text = cleanText(c.after, 700);
      if (!text || text.includes("[NEEDS:")) return { doc, applied: false };
      let already = false;
      walkNodes(page.tree, (n) => { if (!isContainer(n) && (n.type === "paragraph" || n.type === "richText") && textOfNode(n) === text) already = true; });
      if (already) return { doc, applied: false };
      const tree = insertAfter(page.tree, c.nodeId, [createElementNode("paragraph", { text })]);
      return tree ? { doc: setPage({ ...page, tree }), applied: true } : { doc, applied: false };
    }
    case "key-takeaways": {
      if (!page || !c.nodeId || !Array.isArray(c.value)) return { doc, applied: false };
      const items = (c.value as unknown[]).map((x) => cleanText(x, 220)).filter((x) => x && !x.includes("[NEEDS:"));
      if (items.length < 2) return { doc, applied: false };
      let already = false;
      walkNodes(page.tree, (n) => { if (!isContainer(n) && n.type === "subheadline" && /^key takeaways$/i.test(textOfNode(n))) already = true; });
      if (already) return { doc, applied: false };
      const tree = insertAfter(page.tree, c.nodeId, [createElementNode("subheadline", { text: "Key takeaways" }), createElementNode("bulletList", { items })], true);
      return tree ? { doc: setPage({ ...page, tree }), applied: true } : { doc, applied: false };
    }
    case "answer-block": {
      if (!page || !c.nodeId) return { doc, applied: false };
      let ok = false;
      const tree = mapTree(page.tree, c.nodeId, (n) => {
        if (isContainer(n) || (n.type !== "paragraph" && n.type !== "richText") || textOfNode(n) !== c.before) return n; // edited since: leave it
        ok = true;
        const text = cleanText(c.after, 1400);
        return { ...n, props: n.type === "paragraph" ? { ...n.props, text } : { ...n.props, html: `<p>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>` } };
      });
      return ok ? { doc: setPage({ ...page, tree }), applied: true } : { doc, applied: false };
    }
  }
}

/** Applies the accepted changes in order. Returns the new document and which ones took effect. */
export function applyChanges(doc: FunnelDoc, changes: Change[]): { doc: FunnelDoc; applied: string[]; skipped: string[] } {
  let cur = doc;
  const applied: string[] = [], skipped: string[] = [];
  for (const c of changes) { const r = applyChange(cur, c); cur = r.doc; (r.applied ? applied : skipped).push(c.id); }
  return { doc: cur, applied, skipped };
}

