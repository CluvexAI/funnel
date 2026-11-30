// The Website Builder AI Employee, step 1: read the business (category, name, what it does, main goal, tone, where) and decide how the site should work for its visitors: who they are, what they
// need, which pages and sections to lead with, the colour and mood, and which facts are still missing and will be left as clear placeholders. Pure: no network, no storage.
// Without a model the same decisions come from the rules below, so the flow never dead-ends and never invents a fact.

import { safeHex } from "@/lib/dashboard-colour";
import { cleanModelText } from "./ai-plan";
import { GOAL_LABEL, HOME_SECTIONS, PAGE_KEYS, type Goal, type HomeSection, type PageKey, type SiteBrief } from "./site-plan";

export interface BusinessAnalysis {
  /** One or two sentences: what the business is and who it is for. */
  summary: string;
  audience: string;
  /** What a visitor wants to find out or do, most important first. */
  visitorNeeds: string[];
  positioning: string;
  /** The one thing the site asks a visitor to do (follows the owner's main goal). */
  primaryAction: string;
  pages: PageKey[];
  homeSections: HomeSection[];
  /** What the services section is called ("Our menu", "Programmes"). */
  servicesTitle: string;
  style: "light" | "dark";
  accent: string;
  /** Facts the site needs and the owner has not given: they stay as obvious placeholders. */
  missingFacts: string[];
  cautions: string[];
  /** "model" when a model made the analysis, "rules" when the category rules did. */
  source: "model" | "rules";
}

/** What the owner left to the agent to decide. */
export interface Auto { pages: boolean; accent: boolean; style: boolean }

interface CategoryRule { pages: PageKey[]; sections: HomeSection[]; servicesTitle: string; accent: string; dark: boolean; audience: string; needs: string[] }

const RULES: Record<string, CategoryRule> = {
  "Restaurant & Food": { pages: ["home", "about", "services", "gallery", "contact"], sections: ["services", "gallery", "features", "testimonials"], servicesTitle: "Our menu", accent: "#E4572E", dark: false, audience: "Hungry locals and visitors deciding where to eat", needs: ["What is on the menu", "Where it is and when it is open", "How to order or book a table", "What the food and place look like"] },
  "Gym & Fitness": { pages: ["home", "about", "services", "pricing", "contact"], sections: ["features", "services", "testimonials", "faq"], servicesTitle: "Programmes", accent: "#F97316", dark: true, audience: "People who want to get fitter and need to see the training suits them", needs: ["Which programmes fit my goal", "What membership costs", "Where and when to train", "How to start"] },
  "Real Estate": { pages: ["home", "about", "services", "gallery", "contact"], sections: ["services", "gallery", "features", "faq"], servicesTitle: "Our services", accent: "#0EA5E9", dark: false, audience: "People buying, selling or renting who want an agent they can trust", needs: ["What help is offered", "Which areas are covered", "What properties look like", "How to get in touch"] },
  "Salon & Beauty": { pages: ["home", "about", "services", "gallery", "pricing", "contact"], sections: ["services", "gallery", "features", "testimonials"], servicesTitle: "Our treatments", accent: "#EC4899", dark: false, audience: "People looking for a skilled, relaxing place to look after themselves", needs: ["Which treatments are offered", "What the work and salon look like", "What it costs", "How to book"] },
  "Clinic & Health": { pages: ["home", "about", "services", "faq", "contact"], sections: ["services", "features", "faq", "testimonials"], servicesTitle: "Our services", accent: "#14B8A6", dark: false, audience: "Patients looking for clear, caring help and an easy way to book", needs: ["What care is offered", "Who the team is", "How to book a visit", "Answers to common questions"] },
  "Education & Coaching": { pages: ["home", "about", "services", "pricing", "faq", "contact"], sections: ["features", "services", "testimonials", "faq"], servicesTitle: "Courses", accent: "#6366F1", dark: false, audience: "Learners and parents comparing courses and teachers", needs: ["What is taught", "How the teaching works", "What it costs", "How to enrol"] },
  "Retail & Fashion": { pages: ["home", "about", "services", "gallery", "contact"], sections: ["gallery", "services", "features", "testimonials"], servicesTitle: "What we sell", accent: "#8B5CF6", dark: false, audience: "Shoppers looking for something specific or something new", needs: ["What is in the shop", "What it looks like", "How to buy", "Where to find the shop"] },
  "Travel & Hospitality": { pages: ["home", "about", "services", "gallery", "contact"], sections: ["gallery", "services", "features", "testimonials"], servicesTitle: "Our trips and stays", accent: "#0EA5E9", dark: false, audience: "Travellers planning a stay or a trip", needs: ["Where and what", "What it looks like", "How to book", "Who to ask"] },
  "Home Services": { pages: ["home", "about", "services", "faq", "contact"], sections: ["services", "features", "faq", "testimonials"], servicesTitle: "Our services", accent: "#F59E0B", dark: false, audience: "Home owners who need a job done and want someone reliable", needs: ["What jobs are covered", "Whether they work in my area", "How to get a quote", "Answers to common questions"] },
  Automobile: { pages: ["home", "about", "services", "pricing", "contact"], sections: ["services", "features", "faq", "testimonials"], servicesTitle: "Our services", accent: "#EF4444", dark: true, audience: "Vehicle owners who want honest advice and quick service", needs: ["What work is done", "What it costs", "Where to find the workshop", "How to book"] },
  "Professional Services": { pages: ["home", "about", "services", "faq", "contact"], sections: ["features", "services", "faq", "testimonials"], servicesTitle: "How we help", accent: "#2563EB", dark: false, audience: "People and businesses looking for dependable professional help", needs: ["What is offered", "Why trust this firm", "How the work starts", "How to get in touch"] },
  Other: { pages: ["home", "about", "services", "contact"], sections: ["features", "services", "testimonials", "faq"], servicesTitle: "What we do", accent: "#6366F1", dark: false, audience: "People looking for what this business offers", needs: ["What is offered", "Who is behind it", "How to get in touch"] },
};
const ruleFor = (category: string): CategoryRule => RULES[category] ?? RULES.Other;

const ACTION: Record<Goal, string> = { calls: "Call the business", bookings: "Book an appointment or table", leads: "Send an enquiry", sales: "Browse what is on offer", portfolio: "See the work" };

/** Facts the site would like and the owner did not give. They are placeholders on the site, never made up. */
export function missingFactsFor(b: SiteBrief): string[] {
  const out: string[] = [];
  if ((b.goal === "calls" || b.goal === "bookings") && !b.phone && !b.whatsapp) out.push("A phone or WhatsApp number (the main button needs one)");
  if (!b.email && b.goal === "leads") out.push("An email address for enquiries");
  if (!b.hours) out.push("Opening hours");
  if (!b.city) out.push("Your address or area");
  out.push("Real photos of your place, team or work");
  out.push("Your prices (none were given, so none are shown)");
  out.push("Real customer reviews (a placeholder is shown)");
  return out.slice(0, 6);
}

/** The analysis from the category rules: used with no model, a paused agent, or when the model's answer cannot be used. */
export function analysisFor(b: SiteBrief): BusinessAnalysis {
  const r = ruleFor(b.category);
  const place = b.city ? ` in ${b.city}` : "";
  const darkTone = b.tone === "luxury" || b.tone === "bold";
  return {
    summary: `${b.businessName}${place}: ${b.description}`.replace(/\s+/g, " ").slice(0, 240),
    audience: r.audience + (b.city ? `, near ${b.city}` : ""),
    visitorNeeds: r.needs.slice(0, 5),
    positioning: `A ${b.tone} ${b.category.toLowerCase()} business that is easy to understand and easy to contact.`.slice(0, 200),
    primaryAction: ACTION[b.goal] ?? GOAL_LABEL[b.goal],
    pages: r.pages,
    homeSections: r.sections,
    servicesTitle: r.servicesTitle,
    style: darkTone || r.dark ? "dark" : "light",
    accent: r.accent,
    missingFacts: missingFactsFor(b),
    cautions: [],
    source: "rules",
  };
}

const list = (v: unknown, n: number, each: number, b: SiteBrief): string[] => (Array.isArray(v) ? v : []).slice(0, n).map((x) => cleanModelText(x, each, b)).filter(Boolean);

/** A model's analysis made safe: text cleaned, lists capped, choices limited to the closed lists. Anything unusable falls back to the rules' answer for that field. */
export function validateAnalysis(raw: unknown, b: SiteBrief): BusinessAnalysis {
  const base = analysisFor(b);
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pick = (v: unknown, max: number, fb: string) => cleanModelText(v, max, b) || fb;
  const pages = [...new Set((Array.isArray(r.pages) ? r.pages : []).filter((p): p is PageKey => (PAGE_KEYS as readonly string[]).includes(p as string)))];
  const sections = [...new Set((Array.isArray(r.homeSections) ? r.homeSections : []).filter((s): s is HomeSection => (HOME_SECTIONS as readonly string[]).includes(s as string)))];
  const needs = list(r.visitorNeeds, 5, 90, b);
  const missing = list(r.missingFacts, 6, 90, b);
  const accent = safeHex(r.accent);
  return {
    summary: pick(r.summary, 240, base.summary),
    audience: pick(r.audience, 200, base.audience),
    visitorNeeds: needs.length >= 2 ? needs : base.visitorNeeds,
    positioning: pick(r.positioning, 200, base.positioning),
    primaryAction: pick(r.primaryAction, 60, base.primaryAction),
    // "contact" is always kept for a business that wants calls, bookings or enquiries: a site that cannot be reached does not meet the goal.
    pages: pages.length >= 2 ? (b.goal === "portfolio" || pages.includes("contact") ? pages : [...pages, "contact"]) : base.pages,
    homeSections: sections.length >= 2 ? sections.slice(0, 5) : base.homeSections,
    servicesTitle: pick(r.servicesTitle, 40, base.servicesTitle),
    style: r.style === "dark" ? "dark" : r.style === "light" ? "light" : base.style,
    accent: accent || base.accent,
    missingFacts: missing.length ? missing : base.missingFacts,
    cautions: list(r.cautions, 3, 140, b),
    source: "model",
  };
}

/** The brief with the agent's decisions applied, but only where the owner left the choice to it: what the owner picked is never overridden. */
export function applyAnalysis(b: SiteBrief, a: BusinessAnalysis, auto: Auto): SiteBrief {
  return {
    ...b,
    pages: auto.pages ? [...new Set<PageKey>(["home", ...a.pages])] : b.pages,
    accent: auto.accent ? a.accent : b.accent,
    style: auto.style ? a.style : b.style,
  };
}
