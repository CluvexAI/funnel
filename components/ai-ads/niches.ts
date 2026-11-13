// Instant Ad Builder — business niche catalog and the AI agent's niche →
// campaign translation. Deterministic (the same niche always drafts the same
// campaign), like the creative agent, so every generated ad is testable.

import { getNicheRules } from "./agent-rules";
import type { CampaignPlan, Goal, KeywordSpec } from "./types";

export interface Niche {
  id: string;
  label: string;
}

export interface NicheCategory {
  id: string;
  label: string;
  niches: Niche[];
}

function category(id: string, label: string, labels: string[]): NicheCategory {
  return {
    id,
    label,
    niches: labels.map((text) => ({
      id: `${id}-${text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")}`,
      label: text,
    })),
  };
}

/** The niche picker's grouped list. */
export const NICHE_CATEGORIES: NicheCategory[] = [
  category("beauty", "Beauty / Wellness", [
    "Medical spas",
    "Nail Salon",
    "Permanent Makeup",
    "Salons",
    "Tanning",
    "Tattoo",
  ]),
  category("building", "Building / Repairs", [
    "Backyard / Landscaping Construction",
    "Bathroom Remodel",
    "Roofing",
    "Plumbing",
    "Electrical Services",
    "Home Cleaning",
    "Painting & Flooring",
  ]),
  category("health", "Health / Medical", [
    "Dental Clinics",
    "Physiotherapy",
    "Dermatology",
    "Eye Care",
    "Mental Health",
    "Nutrition & Diet",
  ]),
  category("auto", "Automotive", [
    "Car Dealerships",
    "Car Detailing",
    "Auto Repair",
    "Driving Schools",
    "Car Rentals",
  ]),
  category("fitness", "Fitness / Sports", [
    "Gyms & Fitness Studios",
    "Yoga Classes",
    "Personal Trainers",
    "Sports Coaching",
    "Martial Arts",
  ]),
  category("food", "Food / Beverage", [
    "Restaurants",
    "Bakeries & Cafes",
    "Catering Services",
    "Cloud Kitchens",
    "Juice & Smoothie Bars",
  ]),
  category("professional", "Professional Services", [
    "Accounting & Tax",
    "Legal Services",
    "Consulting",
    "Recruitment",
    "Business Coaching",
  ]),
  category("education", "Education / Training", [
    "Coaching Centers",
    "Online Courses",
    "Language Schools",
    "Music Classes",
    "Skill Training",
  ]),
  category("realestate", "Real Estate / Home", [
    "Real Estate Agents",
    "Property Management",
    "Interior Designers",
    "Architecture Firms",
  ]),
  category("events", "Events / Weddings", [
    "Wedding Planners",
    "Photographers",
    "Event Venues",
    "Decor & Rentals",
  ]),
  category("pets", "Pets / Animals", [
    "Pet Grooming",
    "Veterinary Clinics",
    "Pet Stores",
    "Dog Training",
  ]),
  category("travel", "Travel / Hospitality", [
    "Hotels & Resorts",
    "Travel Agencies",
    "Homestays",
    "Tour Operators",
  ]),
];

export function findNiche(idOrLabel: string): Niche | null {
  for (const cat of NICHE_CATEGORIES) {
    for (const niche of cat.niches) {
      if (niche.id === idOrLabel || niche.label === idOrLabel) return niche;
    }
  }
  return null;
}

/** What the AI agent drafts for a niche. */
export interface NicheAdDraft {
  niche: string;
  goal: Goal;
  headlines: string[];
  primaryText: string;
  descriptions: string[];
  keywords: KeywordSpec[];
  dailyBudget: number;
}

/** The offer being promoted — the second click of the 3-click flow. */
export interface NicheOffer {
  title: string;
  includes: string;
  cta: string;
  urgency: string;
}

/** The AI agent's default offer for a niche (deterministic, editable). */
export function offerFor(nicheLabel: string): NicheOffer {
  const niche = nicheLabel.trim();
  // The discount, list, button and urgency line come from the niche agent's published settings (Admin > AI agents).
  const r = getNicheRules();
  return {
    title: r.discountPct > 0 ? `${r.discountPct}% Off Your First ${niche} Visit` : `Your First ${niche} Visit`,
    includes: r.includes,
    cta: r.cta,
    urgency: r.urgency,
  };
}

/** Partial plan overrides (sub-objects merge over the wizard defaults). */
export interface PlanSeed {
  goal?: Goal;
  creative?: Partial<CampaignPlan["creative"]>;
  targeting?: Partial<CampaignPlan["targeting"]>;
  budget?: Partial<CampaignPlan["budget"]>;
}

const HEADLINE_CAP = 30; // Google RSA limit

/**
 * The AI agent's niche → campaign draft: offer-led headlines, ad copy and
 * search keywords, sized for both Meta and Google Search launches.
 */
export function nicheAdDraft(nicheLabel: string, offer?: NicheOffer): NicheAdDraft {
  const niche = nicheLabel.trim();
  const lower = niche.toLowerCase();
  const ofr = offer ?? offerFor(niche);
  const headlines = [
    ofr.title,
    `Expert ${niche} Near You`,
    `${ofr.cta} Today`,
  ].map((h) => h.slice(0, HEADLINE_CAP));
  return {
    niche,
    goal: "leads",
    headlines,
    primaryText:
      `${ofr.title} — ${ofr.urgency}. ` +
      `Looking for ${lower}? You're in the right place. ` +
      `What you get: ${ofr.includes.replace(/\n/g, ", ")}. ` +
      `Transparent pricing, fast turnaround and a satisfaction-first approach. ` +
      `${ofr.cta} today.`,
    descriptions: [ofr.includes.split("\n").map((s) => s.trim()).filter(Boolean)[0] ?? "Free consultation", ofr.includes.split("\n").map((s) => s.trim()).filter(Boolean)[1] ?? "Upfront pricing", ofr.urgency ? `${ofr.cta} — ${ofr.urgency}` : ofr.cta],
    keywords: [
      { text: `${lower} near me`, matchType: "phrase" },
      { text: `best ${lower}`, matchType: "phrase" },
      { text: `${lower} services`, matchType: "exact" },
    ],
    dailyBudget: getNicheRules().dailyBudget,
  };
}

/** The draft as wizard plan overrides (sub-objects merge over the defaults). */
export function nichePlanSeed(draft: NicheAdDraft): PlanSeed {
  return {
    goal: draft.goal,
    creative: {
      headlines: draft.headlines,
      primaryText: draft.primaryText,
      descriptions: draft.descriptions,
      cta: "Learn more",
      language: "English",
      aiGenerated: true,
    },
    targeting: { keywords: draft.keywords },
    budget: { daily: draft.dailyBudget },
  };
}
