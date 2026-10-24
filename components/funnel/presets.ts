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
