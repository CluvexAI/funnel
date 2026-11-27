// Turns a site plan into a builder document (FunnelDoc) using the editor's own elements, so the whole drag-and-drop builder works on
// the result. Deterministic: the same plan always gives the same site. Placeholders are written as obvious "Add your ..." text, never
// as invented facts.

import { normalizeSeo, normalizeSite } from "@/components/builder/site-seo";
import { SCHEMA_VERSION, createFunnelDoc, uid, type AnyNode, type FunnelDoc, type GlobalStyles, type PageDoc } from "@/components/builder/model";
import { templateElement as el, templateSection as section } from "@/components/builder/prebuilt";
import { EMPTY_TRACKING } from "@/components/builder/tracking";
import { PAGE_LABEL, type HomeSection, type PageKey, type SitePlan } from "./site-plan";

const HEAD = { fontSize: "clamp(1.8rem, 4.5vw, 2.8rem)", fontWeight: "900", lineHeight: "1.12", color: "var(--text)" };
const SUB = { fontSize: "1.05rem", color: "var(--muted)", lineHeight: "1.7" };
const H2 = { fontSize: "clamp(1.4rem, 3.4vw, 2rem)", fontWeight: "800", lineHeight: "1.2", color: "var(--text)" };
const BAND = { background: "color-mix(in srgb, var(--accent) 12%, transparent)", padding: "40px 24px", borderRadius: "18px" };

export function siteGlobal(plan: SitePlan): GlobalStyles {
  const dark = plan.brief.style === "dark";
  const accent = plan.brief.accent;
  return {
    accent,
    pageBg: dark ? "#0B1020" : "#FFFFFF",
    text: dark ? "#F4F6FB" : "#12213F",
    muted: dark ? "#A8B3C7" : "#4A5568",
    font: "'Inter', 'Segoe UI', system-ui, sans-serif",
    radius: "12px",
    buttonBg: accent,
    buttonText: "#FFFFFF",
  };
}

type Ids = Record<PageKey, string>;

function ctaButton(plan: SitePlan, ids: Ids): AnyNode {
  const { goal, phone, whatsapp } = plan.brief;
  if (goal === "calls" && phone) return el("button", { label: "Call now", linkType: "phone", url: phone, pageId: "" });
  if (whatsapp && (goal === "bookings" || goal === "calls")) return el("button", { label: "Chat on WhatsApp", linkType: "whatsapp", url: whatsapp, pageId: "" });
  const label = goal === "bookings" ? "Book now" : goal === "sales" ? "See what we offer" : goal === "portfolio" ? "See our work" : "Get in touch";
  const target: PageKey = goal === "sales" ? "services" : goal === "portfolio" ? "gallery" : "contact";
  return el("button", { label, linkType: "page", url: "/", pageId: ids[target] ?? ids.contact ?? ids.home ?? "" });
}

const hero = (plan: SitePlan, ids: Ids): AnyNode =>
  section("wide", [
    el("headline", { text: plan.copy.heroTitle }, HEAD),
    el("subheadline", { text: plan.copy.heroSubtitle }, SUB),
    ctaButton(plan, ids),
  ], { padding: "56px 24px 40px" });

const features = (plan: SitePlan): AnyNode =>
  section("wide", [
    el("headline", { text: "Why choose us" }, H2),
    el("bulletList", { items: plan.copy.features.map((f) => `${f.title}: ${f.text}`) }),
  ]);

const services = (plan: SitePlan): AnyNode =>
  section("wide", [
    el("services", { title: plan.servicesTitle || "What we do", items: plan.copy.services.map((s) => `${s.name} | ${s.text} | ${s.price}`) }),
  ]);

const about = (plan: SitePlan): AnyNode =>
  section("medium", [
    el("headline", { text: `About ${plan.brief.businessName || "us"}` }, H2),
    el("paragraph", { text: plan.copy.about }, SUB),
    el("imageFeature", { url: "", alt: "Add your photo", title: "Add your photo", description: "Replace this with a real photo of your team or place.", imagePosition: "right" }),
  ]);

const gallery = (): AnyNode =>
  section("wide", [
    el("headline", { text: "Our work" }, H2),
    el("photoGallery", { items: ["| Add your photo", "| Add your photo", "| Add your photo", "| Add your photo"], columns: "2" }),
  ]);

const pricing = (plan: SitePlan): AnyNode =>
  section("wide", [
    el("headline", { text: "Pricing" }, H2),
    el("paragraph", { text: "Add your real prices here. Plans below are placeholders to edit." }, SUB),
    el("pricingTable", { title: "Our plans", buttonText: "Get started", items: plan.copy.services.slice(0, 3).map((s, i) => `${s.name} | Add price | ${s.text}${i === 1 ? " | popular" : ""}`) }),
  ]);

const testimonials = (): AnyNode =>
  section("wide", [
    el("headline", { text: "What customers say" }, H2),
    el("testimonials", { showStars: false, items: ["[Add a real testimonial from a customer here.] | Customer name | Role | 5"] }),
  ]);

const faq = (plan: SitePlan): AnyNode =>
  section("medium", [
    el("headline", { text: "Questions" }, H2),
    el("faq", { items: plan.copy.faqs.map((f) => `${f.q} | ${f.a}`) }),
  ]);

const cta = (plan: SitePlan, ids: Ids): AnyNode =>
  section("wide", [el("headline", { text: plan.copy.ctaTitle }, H2), el("paragraph", { text: plan.copy.ctaText }, SUB), ctaButton(plan, ids)], BAND);

function contact(plan: SitePlan): AnyNode {
  const b = plan.brief;
  const lines = [b.phone && `Phone: ${b.phone}`, b.whatsapp && `WhatsApp: ${b.whatsapp}`, b.email && `Email: ${b.email}`, b.city && `Location: ${b.city}`, b.hours && `Hours: ${b.hours}`].filter(Boolean) as string[];
  const items: AnyNode[] = [el("headline", { text: "Get in touch" }, H2)];
  items.push(lines.length ? el("bulletList", { items: lines }) : el("paragraph", { text: "Add your phone, email and address here." }, SUB));
  items.push(el("form", { title: "Send us a message", buttonText: "Send", showEmail: true, showPhone: true, consentEnabled: true, consentText: "I agree to be contacted about this enquiry by phone, SMS and email. I can reply STOP at any time to opt out.", successMessage: "Thanks! We will get back to you soon.", afterSubmit: "message", pageId: "", url: "" }));
  if (b.city) items.push(el("map", { address: b.city, embedUrl: "", height: 320 }));
  return section("medium", items);
}

/** The home page after the hero: the standard order, or the order the AI Employee chose (from the closed list of sections). */
const HOME_BLOCKS: Record<HomeSection, (plan: SitePlan) => AnyNode> = { features, services, gallery: () => gallery(), testimonials: () => testimonials(), faq };
const homeBody = (plan: SitePlan): AnyNode[] => (plan.homeSections?.length ? plan.homeSections : (["features", "services", "testimonials"] as HomeSection[])).map((k) => HOME_BLOCKS[k](plan));

const SECTIONS: Record<PageKey, (plan: SitePlan, ids: Ids) => AnyNode[]> = {
  home: (p, ids) => [hero(p, ids), ...homeBody(p), cta(p, ids)],
  about: (p) => [about(p), features(p)],
  services: (p, ids) => [services(p), cta(p, ids)],
  gallery: (p, ids) => [gallery(), cta(p, ids)],
  pricing: (p, ids) => [pricing(p), faq(p)],
  faq: (p, ids) => [faq(p), cta(p, ids)],
  contact: (p) => [contact(p)],
};

function navBar(plan: SitePlan, keys: PageKey[]): AnyNode {
  return section("full", [
    el("navMenu", { items: keys.map((k) => `${PAGE_LABEL[k]} | ?page=${k}`), align: "center" }, { padding: "14px 16px", fontWeight: "700" }),
  ], { borderBottom: "1px solid color-mix(in srgb, var(--text) 12%, transparent)" });
}

function footer(plan: SitePlan): AnyNode {
  const b = plan.brief;
  const parts = [`© ${new Date().getFullYear()} ${b.businessName || "Your business"}`, b.city, b.phone].filter(Boolean);
  return section("full", [el("paragraph", { text: parts.join("  ·  ") }, { textAlign: "center", fontSize: "0.85rem", color: "var(--muted)" })], { padding: "28px 16px" });
}

/** Builds the document. Home is always first and is the start page. */
export function planToDoc(plan: SitePlan, id: string): FunnelDoc {
  const wanted = plan.brief.pages.includes("home") ? plan.brief.pages : (["home", ...plan.brief.pages] as PageKey[]);
  const keys = [...new Set(wanted)].sort((a, b) => ["home", "about", "services", "gallery", "pricing", "faq", "contact"].indexOf(a) - ["home", "about", "services", "gallery", "pricing", "faq", "contact"].indexOf(b));
  const ids = Object.fromEntries(keys.map((k) => [k, uid("page")])) as Ids;
  const base = createFunnelDoc(id, plan.brief.businessName || "My website", "navy-violet");
  const pages: PageDoc[] = keys.map((k) => ({
    id: ids[k], name: PAGE_LABEL[k], slug: k, pageType: "content", tree: [navBar(plan, keys), ...SECTIONS[k](plan, ids), footer(plan)], popups: [],
  }));
  // Search and AI details come only from what the owner gave in the brief: nothing is made up.
  const b = plan.brief;
  const site = normalizeSite({ businessName: b.businessName, kind: b.category ? "local" : "other", language: /^[a-z]{2}/i.test(b.language) ? b.language.slice(0, 2).toLowerCase() : "en", phone: b.phone, email: b.email, hours: b.hours, address: { city: b.city }, ai: { policy: "allow-all" } });
  const homeSeo = normalizeSeo({ title: b.businessName ? [b.businessName, [b.category, b.city && `in ${b.city}`].filter(Boolean).join(" ")].filter(Boolean).join(" | ") : "", description: b.description, image: "", noindex: false });
  const withSeo = pages.map((pg) => (pg.id === ids.home && homeSeo ? { ...pg, seo: homeSeo } : pg));
  return { ...base, schemaVersion: SCHEMA_VERSION, title: plan.brief.businessName || "My website", starterDesign: "custom", global: siteGlobal(plan), pipelineId: null, pages: withSeo, startPageId: ids.home, tracking: { ...EMPTY_TRACKING }, updatedAt: Date.now(), ...(site ? { site } : {}) };
}

/** A blank site: one Home page with a nav bar and one empty section so the "+" inserter shows. */
export function blankDoc(name: string, id: string, accent = "#6366F1"): FunnelDoc {
  const base = createFunnelDoc(id, name, "navy-violet");
  const homeId = uid("page");
  const page: PageDoc = { id: homeId, name: "Home", slug: "home", pageType: "content", tree: [section("wide", [], { padding: "56px 24px" })], popups: [] };
  const plan: SitePlan = { brief: { businessName: name, description: "", category: "Other", city: "", phone: "", whatsapp: "", email: "", hours: "", goal: "leads", pages: ["home"], tone: "friendly", language: "English", accent, style: "light" }, copy: { tagline: "", heroTitle: "", heroSubtitle: "", about: "", features: [], services: [], faqs: [], ctaTitle: "", ctaText: "" } };
  return { ...base, title: name, starterDesign: "custom", global: siteGlobal(plan), pipelineId: null, pages: [page], startPageId: homeId, tracking: { ...EMPTY_TRACKING }, updatedAt: Date.now() };
}
