import { DEFAULT_PAGE_STATE, type PageState } from "./state";

export interface MagnetPreset {
  title: string;
  headline: string;
  subheadline: string;
  badge: string;
  buttonText: string;
  counter: number;
  benefits: string[];
  templateKey: string;
  accent: string;
  layoutKey: string;
}

export const PRESET_MAGNETS: Record<string, MagnetPreset> = {
  "new-customer-offer": {
    title: "New Customer Exclusive Growth Package",
    headline: "Double Your Client Revenue in the Next 90 Days",
    subheadline:
      "Get the exact 10-step client acquisition playbook used by 850+ top consultants and digital agencies.",
    badge: "🔥 LIMITED-TIME INVITATION — FREE DOWNLOAD",
    buttonText: "Claim My Free Growth Playbook →",
    counter: 842,
    benefits: [
      "The 10 Clients → ₹3L/month predictable revenue roadmap",
      "Plug-and-play cold outreach & WhatsApp conversation scripts",
      "Pricing psychology matrix to stop discounting your fees",
      "Automated lead capture & follow-up workflow templates",
    ],
    templateKey: "gradient-midnight-plum",
    accent: "",
    layoutKey: "split-hero",
  },
  "free-download": {
    title: "Agency Operations & Automation Guide",
    headline: "Automate 80% of Your Agency Daily Operations",
    subheadline:
      "Free step-by-step PDF blueprint & checklist to eliminate manual busywork and deliver client work faster.",
    badge: "⚡ INSTANT DIGITAL ACCESS — ZERO COST",
    buttonText: "Download Free PDF Blueprint Now →",
    counter: 1205,
    benefits: [
      "Save 15+ hours every week with automated onboarding",
      "5 CRM automation recipes that run in the background",
      "Client retention checklist to stop churn before it starts",
      "Ready-to-import Zapier & Webhook workflow templates",
    ],
    templateKey: "gradient-midnight-zinc",
    accent: "#3B82F6",
    layoutKey: "split-hero",
  },
  "live-webinar-oct": {
    title: "Live High-Ticket Agency Masterclass",
    headline: "How to Close ₹50,000+ Monthly Retainers with AI",
    subheadline:
      "Join our exclusive live workshop on building, packaging, and selling AI-powered solutions to local businesses.",
    badge: "🔴 LIVE WORKSHOP — LIMITED SEATS",
    buttonText: "Reserve My Free Seat for the Masterclass →",
    counter: 419,
    benefits: [
      "Live teardown of a ₹3,60,000 annual client sales pitch",
      "How to position AI tools without coding or technical skill",
      "Direct Q&A session with agency founders",
      "Free replay & slide deck provided to all attendees",
    ],
    templateKey: "gradient-orchid-night",
    accent: "#F43F5E",
    layoutKey: "split-hero",
  },
};

export const SLUG_BY_ID: Record<string, string> = {
  lm1: "new-customer-offer",
  lm2: "free-download",
  lm3: "live-webinar-oct",
};

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export function titleCaseSlug(slug: string): string {
  return slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function magnetStateForSlug(slug: string): PageState {
  const preset = PRESET_MAGNETS[slug];
  const source = preset ?? PRESET_MAGNETS["new-customer-offer"];

  return {
    ...DEFAULT_PAGE_STATE,
    headline: preset ? preset.headline : `Unlock Exclusive Access to ${titleCaseSlug(slug)}`,
    subheadline: preset
      ? preset.subheadline
      : "Enter your contact details below to receive instant access to this resource directly in your inbox.",
    buttonText: source.buttonText,
    layoutKey: source.layoutKey,
    benefits: source.benefits.map((text, i) => ({ id: `p${slug}-${i}`, text, enabled: true })),
    urgencyBadge: source.badge,
    showSignupCounter: true,
    headStartCount: source.counter,
    starRating: 5,
    designAccentColor: source.accent,
    designTemplateKey: source.templateKey,
    designAuroraBackground: true,
  };
}

/**
 * Starters that open the guided editor (instead of the drag-and-drop builder), keyed by starter key. Each is a set of
 * overrides on the editor's blank page — the Discount / coupon starter lands on the Bold layout with a one-step form.
 */
export const GUIDED_STARTER_STATES: Record<string, Partial<PageState>> = {
  "discount-coupon": {
    headline: "Get your exclusive discount",
    subheadline: "Enter your details to unlock a special offer just for you.",
    buttonText: "Reveal my discount",
    urgencyBadge: "OFFER ENDS SOON",
    layoutKey: "bold",
    designTemplateKey: "gradient-plum-pink",
    designAccentColor: "",
    benefits: [
      { id: "b1", text: "Instant discount code", enabled: true },
      { id: "b2", text: "Exclusive subscriber-only deal", enabled: true },
      { id: "b3", text: "No strings attached", enabled: true },
    ],
    whatsInside: [],
    starRating: 0,
    formShowEmail: true,
    formShowPhone: false,
    formOneQuestionAtATime: false,
    boosterEventEnabled: false,
    formConsentEnabled: false,
    formAskPhoneTwice: false,
  },
  "local-offer": {
    headline: "Get your exclusive new-customer offer",
    subheadline: "Enter your details to unlock a special deal at our local business.",
    buttonText: "Claim my offer",
    urgencyBadge: "LIMITED-TIME LOCAL OFFER",
    layoutKey: "bold",
    designTemplateKey: "gradient-plum-pink",
    designAccentColor: "",
    benefits: [],
    whatsInside: [
      { id: "w1", text: "Special price for first-time customers", enabled: true },
      { id: "w2", text: "Friendly, local service you can trust", enabled: true },
      { id: "w3", text: "Redeem in-store or by appointment", enabled: true },
    ],
    starRating: 0,
    formShowEmail: true,
    formShowPhone: true,
    formAskPhoneTwice: false,
    formOneQuestionAtATime: false,
    formConsentEnabled: false,
    boosterEventEnabled: false,
  },
  "book-appointment": {
    headline: "Book your appointment in minutes",
    subheadline: "Leave your details and we'll confirm your preferred time.",
    buttonText: "Request my appointment",
    urgencyBadge: "SLOTS FILL UP FAST",
    layoutKey: "magazine",
    designTemplateKey: "gradient-plum-pink",
    designAccentColor: "",
    benefits: [],
    whatsInside: [
      { id: "w1", text: "Quick and easy booking", enabled: true },
      { id: "w2", text: "Pick a time that suits you", enabled: true },
      { id: "w3", text: "Friendly reminder before your visit", enabled: true },
    ],
    starRating: 0,
    formShowEmail: true,
    formShowPhone: true,
    formAskPhoneTwice: false,
    formOneQuestionAtATime: false,
    formConsentEnabled: false,
    boosterEventEnabled: false,
  },
  "free-quote": {
    headline: "Get your free, no-obligation quote",
    subheadline: "Tell us what you need and we'll send you a fast, fair estimate.",
    buttonText: "Get my free quote",
    urgencyBadge: "FREE FOR A LIMITED TIME",
    layoutKey: "split-hero",
    designTemplateKey: "gradient-plum-pink",
    designAccentColor: "",
    benefits: [],
    whatsInside: [
      { id: "w1", text: "Fast response, usually same day", enabled: true },
      { id: "w2", text: "Transparent, upfront pricing", enabled: true },
      { id: "w3", text: "No obligation to book", enabled: true },
    ],
    starRating: 0,
    formShowEmail: true,
    formShowPhone: true,
    formAskPhoneTwice: false,
    formOneQuestionAtATime: false,
    formConsentEnabled: false,
    boosterEventEnabled: false,
  },
  "restaurant-cafe": {
    headline: "Enjoy a free treat on your first visit",
    subheadline: "Join our list to unlock a welcome offer and reserve your table.",
    buttonText: "Claim my free treat",
    urgencyBadge: "THIS WEEK ONLY",
    layoutKey: "showcase",
    designTemplateKey: "gradient-plum-pink",
    designAccentColor: "",
    benefits: [],
    whatsInside: [
      { id: "w1", text: "A tasty welcome offer", enabled: true },
      { id: "w2", text: "Priority table reservations", enabled: true },
      { id: "w3", text: "First to hear about specials & events", enabled: true },
    ],
    starRating: 0,
    formShowEmail: true,
    formShowPhone: true,
    formAskPhoneTwice: false,
    formOneQuestionAtATime: false,
    formConsentEnabled: false,
    boosterEventEnabled: false,
  },
  "free-trial": {
    headline: "Claim your free trial pass",
    subheadline: "Sign up to try your first session completely free.",
    buttonText: "Get my free pass",
    urgencyBadge: "LIMITED PASSES AVAILABLE",
    layoutKey: "split-hero",
    designTemplateKey: "gradient-plum-pink",
    designAccentColor: "",
    benefits: [],
    whatsInside: [
      { id: "w1", text: "Your first session on us", enabled: true },
      { id: "w2", text: "No membership required to try", enabled: true },
      { id: "w3", text: "Friendly, expert guidance", enabled: true },
    ],
    starRating: 0,
    formShowEmail: true,
    formShowPhone: true,
    formAskPhoneTwice: false,
    formOneQuestionAtATime: false,
    formConsentEnabled: false,
    boosterEventEnabled: false,
  },
  "free-guide": {
    headline: "Get my free step-by-step guide",
    subheadline: "Download the guide and start getting results faster.",
    buttonText: "Download the guide",
    urgencyBadge: "FREE FOR A LIMITED TIME",
    layoutKey: "split-hero",
    designTemplateKey: "gradient-plum-pink",
    designAccentColor: "",
    benefits: [],
    whatsInside: [
      { id: "w1", text: "Instant access, no waiting", enabled: true },
      { id: "w2", text: "Simple steps you can follow today", enabled: true },
      { id: "w3", text: "Save hours of trial and error", enabled: true },
    ],
    starRating: 0,
    formShowEmail: true,
    formShowPhone: false,
    formAskPhoneTwice: false,
    formOneQuestionAtATime: false,
    formConsentEnabled: false,
    boosterEventEnabled: false,
  },
  "checklist": {
    headline: "The free checklist that saves you time",
    subheadline: "Grab the exact checklist so nothing slips through the cracks.",
    buttonText: "Send me the checklist",
    urgencyBadge: "FREE DOWNLOAD",
    layoutKey: "minimal",
    designTemplateKey: "gradient-plum-pink",
    designAccentColor: "",
    benefits: [],
    whatsInside: [
      { id: "w1", text: "Everything in one simple list", enabled: true },
      { id: "w2", text: "Never miss an important step", enabled: true },
      { id: "w3", text: "Free to download and keep", enabled: true },
    ],
    starRating: 0,
    formShowEmail: true,
    formShowPhone: false,
    formAskPhoneTwice: false,
    formOneQuestionAtATime: false,
    formConsentEnabled: false,
    boosterEventEnabled: false,
  },
  "webinar": {
    headline: "Join the free masterclass",
    subheadline: "Save your seat for the free training and learn how it's done.",
    buttonText: "Save my free seat",
    urgencyBadge: "LIMITED SEATS AVAILABLE",
    layoutKey: "showcase",
    designTemplateKey: "gradient-plum-pink",
    designAccentColor: "",
    benefits: [],
    whatsInside: [
      { id: "w1", text: "A live, step-by-step training", enabled: true },
      { id: "w2", text: "Q&A with the expert", enabled: true },
      { id: "w3", text: "Replay sent if you can't make it", enabled: true },
    ],
    starRating: 0,
    formShowEmail: true,
    formShowPhone: false,
    formAskPhoneTwice: false,
    formOneQuestionAtATime: false,
    formConsentEnabled: false,
    boosterEventEnabled: false,
  },
  "newsletter": {
    headline: "Join the newsletter",
    subheadline: "Get my best tips delivered straight to your inbox every week.",
    buttonText: "Subscribe free",
    urgencyBadge: "FREE FOR A LIMITED TIME",
    layoutKey: "showcase",
    designTemplateKey: "gradient-plum-pink",
    designAccentColor: "",
    benefits: [],
    whatsInside: [
      { id: "w1", text: "One practical tip every week", enabled: true },
      { id: "w2", text: "No spam, unsubscribe anytime", enabled: true },
      { id: "w3", text: "Join a growing community", enabled: true },
    ],
    starRating: 0,
    formShowEmail: true,
    formShowPhone: false,
    formAskPhoneTwice: false,
    formOneQuestionAtATime: false,
    formConsentEnabled: false,
    boosterEventEnabled: false,
  },
  "case-study": {
    headline: "See the results for yourself",
    subheadline: "Download the free case study and see exactly how it was done.",
    buttonText: "Send me the case study",
    urgencyBadge: "FREE DOWNLOAD",
    layoutKey: "showcase",
    designTemplateKey: "gradient-plum-pink",
    designAccentColor: "",
    benefits: [],
    whatsInside: [
      { id: "w1", text: "The real numbers, start to finish", enabled: true },
      { id: "w2", text: "The exact steps we followed", enabled: true },
      { id: "w3", text: "Lessons you can apply today", enabled: true },
    ],
    starRating: 0,
    formShowEmail: true,
    formShowPhone: false,
    formAskPhoneTwice: false,
    formOneQuestionAtATime: false,
    formConsentEnabled: false,
    boosterEventEnabled: false,
  },
  "free-consult": {
    headline: "Book your free consultation",
    subheadline: "Tell us a bit about you and we'll be in touch to schedule your free call.",
    buttonText: "Request my free call",
    urgencyBadge: "FREE FOR A LIMITED TIME",
    layoutKey: "split-hero",
    designTemplateKey: "gradient-plum-pink",
    designAccentColor: "",
    benefits: [],
    whatsInside: [
      { id: "w1", text: "A no-pressure, free session", enabled: true },
      { id: "w2", text: "Personalised advice for your situation", enabled: true },
      { id: "w3", text: "Clear next steps to move forward", enabled: true },
    ],
    starRating: 0,
    formShowEmail: true,
    formShowPhone: true,
    formAskPhoneTwice: false,
    formOneQuestionAtATime: false,
    formConsentEnabled: false,
    boosterEventEnabled: false,
  },
};
