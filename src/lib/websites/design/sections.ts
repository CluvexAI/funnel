// The section library: every block a template is made of, in any tone. Each section is a function from a context (theme, page links, the
// business's wording) to builder nodes, so a template is a list of section names and the content that fills them.

import type { AnyNode } from "@/components/builder/model";
import { templateElement as el } from "@/components/builder/prebuilt";
import { band, body, button, cardStyle, cards, cell, eyebrow, h1, h2, h3, heroBackground, note, photo, single, toneOf, type Theme, type Tone } from "./kit";

export interface Content {
  hero: { eyebrow: string; a: string; b: string; sub: string; cta1: string; cta2: string };
  features: [string, string][];
  services: [string, string][];
  steps: [string, string][];
  about: { title: string; text: string; bullets: string[] };
  faq: [string, string][];
  team: string[];
  cta: { title: string; text: string; label: string };
  /** Shown on the "pricing on a photo" section. */
  pricing?: { title: string; text: string };
  gallery: string[];
}

export interface Ctx {
  t: Theme;
  /** Page ids by key, for buttons. */
  go: Record<string, string>;
  name: string;
  menu: { key: string; label: string }[];
  c: Content;
  /** Footer tone: dark by default (about two thirds of the reference sites), light on the "Clean" look. */
  footerTone: "dark" | "light";
}

const NUM = (i: number) => String(i + 1).padStart(2, "0");
const sectionHead = (ctx: Ctx, tone: Tone, kicker: string, title: string, text?: string): AnyNode[] => {
  const s = toneOf(ctx.t, tone);
  return [eyebrow(ctx.t, s, kicker), h2(ctx.t, s, title), ...(text ? [body(ctx.t, s, text, { maxWidth: "640px" })] : [])];
};

// ─── Header and heroes ──────────────────────────────────────────────────────

export function header(ctx: Ctx, tone: "light" | "dark"): AnyNode {
  const s = toneOf(ctx.t, tone);
  return band("wide", [[
    cell([el("headline", { text: ctx.name }, { fontFamily: ctx.t.headingFont, fontSize: "1.3rem", fontWeight: "800", letterSpacing: "-0.01em", color: s.text })], 24),
    cell([el("navMenu", { items: ctx.menu.map((m) => `${m.label} | ?page=${m.key}`), align: "center" }, { fontFamily: ctx.t.bodyFont, fontWeight: "600", fontSize: "0.86rem", color: s.text })], 52),
    cell([button(ctx.t, s, ctx.c.cta.label, ctx.go.contact)], 24),
  ]], s.bg, { padding: "16px 24px", borderBottom: `1px solid ${s.line}` });
}

export function heroOverlay(ctx: Ctx): AnyNode {
  const { t, c } = ctx, s = toneOf(t, "dark");
  return band("wide", [single([
    eyebrow(t, s, c.hero.eyebrow), h1(t, s, c.hero.a), h1(t, s, c.hero.b, s.accent),
    body(t, s, c.hero.sub, { maxWidth: "560px", fontSize: "1.1rem" }),
    el("spacer", { height: 8 }), button(t, s, c.hero.cta1, ctx.go.contact), button(t, s, c.hero.cta2, ctx.go.services, "ghost"),
  ])], t.dark, { padding: "128px 24px 112px", ...heroBackground(t) });
}

/** A dark hero with a framed picture beside the words. */
export function heroSolid(ctx: Ctx): AnyNode {
  const { t, c } = ctx, s = toneOf(t, "dark");
  return band("wide", [[
    cell([eyebrow(t, s, c.hero.eyebrow), h1(t, s, c.hero.a), h1(t, s, c.hero.b, s.accent), body(t, s, c.hero.sub, { fontSize: "1.08rem" }), el("spacer", { height: 6 }), button(t, s, c.hero.cta1, ctx.go.contact), button(t, s, c.hero.cta2, ctx.go.services, "ghost")], 58),
    cell([photo(t, s, "Add your photo", 440)], 42),
  ]], t.dark, { padding: "104px 24px", ...heroBackground(t) });
}

export function heroSplit(ctx: Ctx): AnyNode {
  const { t, c } = ctx, s = toneOf(t, "surface");
  return band("wide", [[
    cell([eyebrow(t, s, c.hero.eyebrow), h1(t, s, c.hero.a), h1(t, s, c.hero.b, s.accent), body(t, s, c.hero.sub, { fontSize: "1.08rem" }), el("spacer", { height: 6 }), button(t, s, c.hero.cta1, ctx.go.contact), button(t, s, c.hero.cta2, ctx.go.services, "ghost")], 54),
    cell([photo(t, s, "Add your photo", 460)], 46),
  ]], s.bg, { padding: "96px 24px" });
}

// ─── Content sections ───────────────────────────────────────────────────────

export function ctaBand(ctx: Ctx): AnyNode {
  const { t, c } = ctx, s = toneOf(t, "brand");
  return band("medium", [single([el("headline", { text: c.cta.title }, { fontFamily: t.headingFont, fontSize: "clamp(1.8rem, 4vw, 2.6rem)", fontWeight: "800", lineHeight: "1.1", color: s.text, textAlign: "center" }), body(t, s, c.cta.text, { textAlign: "center", color: s.text }), el("spacer", { height: 6 }), button(t, s, c.cta.label, ctx.go.contact)], { alignItems: "center" })], s.bg, { padding: "72px 24px" });
}

export function featureGrid(ctx: Ctx, tone: Tone = "light"): AnyNode {
  const { t, c } = ctx, s = toneOf(t, tone);
  const items = c.features.map(([title, text], i) => [el("paragraph", { text: NUM(i) }, { fontFamily: t.headingFont, fontSize: "1.5rem", fontWeight: "800", color: s.accent }), h3(t, s, title), note(t, s, text)]);
  return band("wide", [single(sectionHead(ctx, tone, "Why choose us", `Why ${ctx.name}`)), ...cards(4, items, cardStyle(s))], s.bg);
}

export function servicesGrid(ctx: Ctx, tone: Tone = "surface", limit = 6): AnyNode {
  const { t, c } = ctx, s = toneOf(t, tone);
  const items = c.services.slice(0, limit).map(([title, text]) => [photo(t, s, "Add your photo", 150), h3(t, s, title), note(t, s, text)]);
  return band("wide", [single(sectionHead(ctx, tone, "What we do", "Our services")), ...cards(3, items, { ...cardStyle(s), padding: "16px 16px 22px" })], s.bg);
}

export function steps(ctx: Ctx, tone: Tone = "dark"): AnyNode {
  const { t, c } = ctx, s = toneOf(t, tone);
  const items = c.steps.map(([title, text], i) => [el("paragraph", { text: NUM(i) }, { fontFamily: t.headingFont, fontSize: "2.4rem", fontWeight: "800", color: s.accent, lineHeight: "1" }), h3(t, s, title), note(t, s, text)]);
  return band("wide", [single(sectionHead(ctx, tone, "How it works", "Simple from the first call")), ...cards(c.steps.length, items, { padding: "20px 14px", borderTop: `2px solid ${s.accent}`, gap: "10px" })], s.bg);
}

export function imageText(ctx: Ctx, opts: { flip?: boolean; tone?: Tone; kicker: string; title: string; text: string; bullets?: string[]; button?: { label: string; page: string } }): AnyNode {
  const { t } = ctx, s = toneOf(t, opts.tone ?? "light");
  const words = cell([
    eyebrow(t, s, opts.kicker), h2(t, s, opts.title), body(t, s, opts.text),
    ...(opts.bullets ? [el("bulletList", { items: opts.bullets }, { fontFamily: t.bodyFont, color: s.text, fontSize: "0.96rem" })] : []),
    ...(opts.button ? [button(t, s, opts.button.label, ctx.go[opts.button.page])] : []),
  ], 52, { justifyContent: "center" });
  const pic = cell([photo(t, s, "Add your photo", 380)], 48);
  return band("wide", [opts.flip ? [pic, words] : [words, pic]], s.bg);
}

export function pricingOnImage(ctx: Ctx): AnyNode {
  const { t, c } = ctx, dark = toneOf(t, "dark"), card = toneOf(t, "light");
  const p = c.pricing ?? { title: "Straightforward pricing", text: "Tell us what you need and we will give you a clear price." };
  return band("wide", [[cell([eyebrow(t, card, "Pricing"), h2(t, card, p.title), body(t, card, p.text), el("spacer", { height: 4 }), button(t, card, "Get a quote", ctx.go.contact)], 56, { background: "#FFFFFF", borderRadius: "20px", padding: "40px", margin: "4px auto", boxShadow: "0 30px 80px rgba(0,0,0,0.35)" })]], dark.bg, { padding: "96px 24px", ...heroBackground(t) });
}

export function testimonials(ctx: Ctx, tone: Tone = "surface"): AnyNode {
  const { t } = ctx, s = toneOf(t, tone);
  const one = [el("paragraph", { text: "★★★★★" }, { color: s.accent, letterSpacing: "0.12em" }), body(t, s, "Add a real review from one of your customers here.", { color: s.text }), note(t, s, "Customer name · Role")];
  return band("wide", [single(sectionHead(ctx, tone, "Reviews", "What customers say")), ...cards(3, [one, one, one], cardStyle(s))], s.bg);
}

export function galleryBand(ctx: Ctx, tone: Tone = "light"): AnyNode {
  const { t, c } = ctx, s = toneOf(t, tone);
  return band("wide", [single(sectionHead(ctx, tone, "Gallery", "A look at our work")), single([el("photoGallery", { items: c.gallery.map((g) => `| ${g}`), columns: "3" })])], s.bg);
}

export function team(ctx: Ctx, tone: Tone = "light"): AnyNode {
  const { t, c } = ctx, s = toneOf(t, tone);
  const items = c.team.map((role) => [photo(t, s, "Add a photo", 230), h3(t, s, "Team member name"), note(t, s, role)]);
  return band("wide", [single(sectionHead(ctx, tone, "The team", "Meet the people behind it")), ...cards(3, items, { ...cardStyle(s), padding: "14px 14px 20px" })], s.bg);
}

export function faqSection(ctx: Ctx, tone: "light" | "surface" = "surface"): AnyNode {
  const { t, c } = ctx, s = toneOf(t, tone);
  return band("medium", [single([...sectionHead(ctx, tone, "FAQ", "Questions, answered"), el("faq", { items: c.faq.map(([q, a]) => `${q} | ${a}`) })])], s.bg);
}

export function contactSection(ctx: Ctx): AnyNode {
  const { t } = ctx, s = toneOf(t, "light");
  const details = [el("bulletList", { items: ["Phone: add your number", "Email: add your email", "Address: add your address", "Hours: add your opening hours"] }, { fontFamily: t.bodyFont, color: s.text })];
  return band("wide", [[
    cell([eyebrow(t, s, "Contact"), h2(t, s, "Let us know how we can help"), body(t, s, "Send a message and we will reply as soon as we can."), ...details, el("map", { address: "", embedUrl: "", height: 240 })], 46),
    cell([el("form", { title: "Send us a message", buttonText: "Send message", showEmail: true, showPhone: true, consentEnabled: true, consentText: "I agree to be contacted about this enquiry by phone, SMS and email. I can reply STOP at any time to opt out.", successMessage: "Thanks! We will get back to you soon.", afterSubmit: "message", pageId: "", url: "" })], 54),
  ]], s.bg);
}

export function pageTitle(ctx: Ctx, title: string, text: string): AnyNode {
  const { t } = ctx, s = toneOf(t, "surface");
  return band("wide", [single([eyebrow(t, s, ctx.name), h1(t, s, title), body(t, s, text, { maxWidth: "620px" })])], s.bg, { padding: "72px 24px 56px" });
}

// ─── Footer ─────────────────────────────────────────────────────────────────

export function footer(ctx: Ctx): AnyNode {
  const { t } = ctx, s = toneOf(t, ctx.footerTone === "dark" ? "dark" : "surface");
  const links = ctx.menu.map((m) => m.label);
  const col = (title: string, lines: string[]): AnyNode[] => [el("paragraph", { text: title }, { fontFamily: t.bodyFont, fontSize: "0.74rem", fontWeight: "800", letterSpacing: "0.14em", textTransform: "uppercase", color: s.text }), el("bulletList", { items: lines }, { fontFamily: t.bodyFont, color: s.muted, fontSize: "0.9rem" })];
  return band("wide", [
    [
      cell([el("headline", { text: ctx.name }, { fontFamily: t.headingFont, fontSize: "1.3rem", fontWeight: "800", color: s.text }), note(t, s, "Add a short line about your business here.")], 34),
      cell(col("Explore", links.slice(0, 4)), 22),
      cell(col("More", links.slice(4).concat(["Privacy", "Terms"])), 22),
      cell(col("Contact", ["Add your phone", "Add your email", "Add your address"]), 22),
    ],
    single([note(t, s, `© ${new Date().getFullYear()} ${ctx.name}. All rights reserved.`, { borderTop: `1px solid ${s.line}`, paddingTop: "18px" })]),
  ], s.bg, { padding: "64px 24px 28px" });
}
