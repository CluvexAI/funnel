// Client Portals — the create-flow category map (single source of truth).
//
// The "Create Client Portal" modal offers 11 business categories; the catalogue
// engine knows 5 industries and the template gallery ~20 "vibes". Every create
// decision (classification, snapshot, sell mode, hours, copy, build-step
// labels) reads this one table, so the modal, the classifier, the snapshot
// picker and the catalogue generator can never disagree.

import type { IndustryId } from "./ai-products";
import { TEMPLATE_SEEDS } from "./templates";

export type CategoryId =
  | "restaurant"
  | "retail"
  | "salon"
  | "fitness"
  | "agency"
  | "coaching"
  | "clinic"
  | "education"
  | "property"
  | "pest"
  | "home";

export interface CategoryDef {
  id: CategoryId;
  label: string;
  /** Catalogue-engine industry. New verticals use the nearest one for now (plan §4, phase 1). */
  industry: IndustryId;
  /** Template-gallery vibe → picks the default snapshot. */
  vibe: string;
  sellMode: "instant" | "inquiry";
  fulfillment: "delivery" | "pickup" | "digital";
  hoursProfile: "food" | "retail" | "service" | "clinic";
  /** Header · footer copy and the primary button, so the promise matches what is built. */
  promise: { header: string; footer: string; button: string };
  /** Build-step labels 3–6 (steps 1, 2 and the last are fixed). */
  steps: [string, string, string, string];
  /** Word-boundary keywords used by `classifyCategory`. */
  keywords: string[];
}

export const CATEGORIES: CategoryDef[] = [
  {
    id: "restaurant", label: "Restaurant & Food", industry: "restaurant", vibe: "restaurant", sellMode: "instant", fulfillment: "delivery", hoursProfile: "food",
    promise: { header: "online menu & ordering", footer: "menu with dishes, prices and photos", button: "Create Menu Store & Magic Link" },
    steps: ["Building your menu", "Adding dishes", "Applying theme & branding", "Setting up ordering"],
    keywords: ["restaurant", "food", "cafe", "café", "bistro", "kitchen", "biryani", "pizza", "burger", "bakery", "dhaba", "dine", "dining", "caterer", "catering", "tiffin", "sweets", "bar"],
  },
  {
    id: "retail", label: "Online Store & Shop", industry: "retail", vibe: "retail", sellMode: "instant", fulfillment: "delivery", hoursProfile: "retail",
    promise: { header: "online store", footer: "store stocked with products, prices and photos", button: "Create Store & Magic Link" },
    steps: ["Building your storefront", "Stocking your products", "Applying theme & branding", "Setting up checkout"],
    keywords: ["boutique", "shop", "store", "retail", "saree", "sarees", "kurta", "kurtas", "grocery", "ecommerce", "e-commerce", "fashion", "jewellery", "jewelry", "garments", "clothing", "supermarket", "electronics"],
  },
  {
    id: "salon", label: "Salon & Beauty", industry: "salon", vibe: "beauty", sellMode: "inquiry", fulfillment: "pickup", hoursProfile: "service",
    promise: { header: "booking page", footer: "service menu with prices and a booking form", button: "Create Booking Page & Magic Link" },
    steps: ["Building your booking page", "Adding your services", "Applying theme & branding", "Setting up bookings"],
    keywords: ["salon", "spa", "hair", "makeup", "beauty", "parlour", "parlor", "skincare", "barber", "nails", "grooming"],
  },
  {
    id: "fitness", label: "Fitness & Gym", industry: "fitness", vibe: "fitness", sellMode: "instant", fulfillment: "pickup", hoursProfile: "service",
    promise: { header: "membership page", footer: "plans, classes and trial booking", button: "Create Membership Page & Magic Link" },
    steps: ["Building your page", "Adding plans & classes", "Applying theme & branding", "Setting up enquiries"],
    keywords: ["gym", "fitness", "yoga", "trainer", "crossfit", "workout", "zumba", "pilates", "martial arts"],
  },
  {
    id: "agency", label: "Digital / SaaS Agency", industry: "agency", vibe: "marketing", sellMode: "inquiry", fulfillment: "digital", hoursProfile: "service",
    promise: { header: "services page", footer: "services, retainers and an enquiry form", button: "Create Services Page & Magic Link" },
    steps: ["Building your services page", "Adding your services", "Applying theme & branding", "Setting up enquiries"],
    keywords: ["agency", "marketing", "digital", "seo", "software", "saas", "web development", "web design", "audit", "retainer", "advertising", "branding agency"],
  },
  {
    id: "coaching", label: "Coach & Consultant", industry: "agency", vibe: "coaching", sellMode: "inquiry", fulfillment: "digital", hoursProfile: "service",
    promise: { header: "booking page", footer: "packages and a discovery-call form", button: "Create Booking Page & Magic Link" },
    steps: ["Building your booking page", "Adding your packages", "Applying theme & branding", "Setting up enquiries"],
    keywords: ["coach", "coaching", "consultant", "consulting", "mentor", "mentoring", "advisor", "adviser", "counsellor", "counselor"],
  },
  {
    id: "clinic", label: "Healthcare & Clinic", industry: "agency", vibe: "health", sellMode: "inquiry", fulfillment: "pickup", hoursProfile: "clinic",
    promise: { header: "appointment page", footer: "treatments, doctors and an appointment form", button: "Create Appointment Page & Magic Link" },
    steps: ["Building your appointment page", "Adding your treatments", "Applying theme & branding", "Setting up appointments"],
    keywords: ["clinic", "dental", "dentist", "doctor", "hospital", "physio", "physiotherapy", "pharmacy", "healthcare", "diagnostic", "pathology", "dermatology", "optician", "medical"],
  },
  {
    id: "education", label: "Course & Education", industry: "agency", vibe: "education", sellMode: "instant", fulfillment: "digital", hoursProfile: "service",
    promise: { header: "course page", footer: "courses, batches and enrolment", button: "Create Course Page & Magic Link" },
    steps: ["Building your course page", "Adding courses & batches", "Applying theme & branding", "Setting up enrolment"],
    keywords: ["course", "courses", "tuition", "academy", "school", "institute", "education", "training", "classes", "bootcamp", "tutor"],
  },
  {
    id: "property", label: "Real Estate & Property", industry: "agency", vibe: "property", sellMode: "inquiry", fulfillment: "pickup", hoursProfile: "service",
    promise: { header: "listings page", footer: "listings and a site-visit form", button: "Create Listings Page & Magic Link" },
    steps: ["Building your listings page", "Adding your listings", "Applying theme & branding", "Setting up site visits"],
    keywords: ["real estate", "property", "properties", "realtor", "broker", "builder", "builders", "rental", "rentals", "apartment", "realty"],
  },
  {
    id: "pest", label: "Pest Control", industry: "agency", vibe: "home", sellMode: "inquiry", fulfillment: "pickup", hoursProfile: "service",
    promise: { header: "service page", footer: "treatments and inspection booking", button: "Create Service Page & Magic Link" },
    steps: ["Building your service page", "Adding your treatments", "Applying theme & branding", "Setting up inspections"],
    keywords: ["pest", "termite", "fumigation", "rodent", "cockroach", "mosquito"],
  },
  {
    id: "home", label: "Home & Local Services", industry: "agency", vibe: "home", sellMode: "inquiry", fulfillment: "pickup", hoursProfile: "service",
    promise: { header: "service page", footer: "services and a call-back form", button: "Create Service Page & Magic Link" },
    steps: ["Building your service page", "Adding your services", "Applying theme & branding", "Setting up call-backs"],
    keywords: ["plumber", "plumbing", "electrician", "cleaning", "repair", "carpenter", "painter", "locksmith", "home service", "hvac", "roofing", "landscaping", "movers", "packers", "ac service"],
  },
];

const BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]));

export function categoryById(id: string | null | undefined): CategoryDef | null {
  return id ? (BY_ID.get(id as CategoryId) ?? null) : null;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Picks the category whose keywords match the owner's words best (whole words
 * only). Ties go to the earlier entry; returns null when nothing matches — the
 * caller then asks the agency to pick one (never a silent guess).
 */
export function classifyCategory(...texts: string[]): CategoryId | null {
  const hay = texts.join(" ").toLowerCase();
  let best: { id: CategoryId; score: number } | null = null;
  for (const c of CATEGORIES) {
    let score = 0;
    for (const k of c.keywords) {
      if (new RegExp(`(^|[^a-z0-9])${escapeRe(k)}([^a-z0-9]|$)`, "i").test(hay)) score += k.includes(" ") ? 2 : 1;
    }
    if (score > 0 && (!best || score > best.score)) best = { id: c.id, score };
  }
  return best?.id ?? null;
}

/**
 * Which business category a snapshot template belongs to. The gallery chip decides the family;
 * the template's own name picks within it (Pest Control inside "Home Services", Boutique inside
 * "Beauty & Fashion"). Returns null for families the create flow has no category for (Legal,
 * Finance, Automotive…) — the wizard then asks for the business type instead of guessing.
 */
const CHIP_FAMILIES: Record<string, CategoryId[]> = {
  "Restaurant & Bar": ["restaurant"],
  "Marketing Agency": ["agency"],
  Creative: ["agency"],
  "Real Estate": ["property"],
  "Home Services": ["home", "pest"],
  Medical: ["clinic"],
  "Business Coaching & Consulting": ["coaching", "education"],
  "Health & Wellness": ["fitness", "coaching", "salon"],
  "Beauty & Fashion": ["salon", "retail"],
};

export function categoryForTemplate(name: string, chip: string): CategoryId | null {
  const byName = classifyCategory(name);
  const family = CHIP_FAMILIES[chip];
  if (!family) return chip === "Other" || chip === "" ? byName : null;
  return byName && family.includes(byName) ? byName : family[0];
}

/** Suggested categories (best first) for the "pick one" fallback. */
export function suggestCategories(...texts: string[]): CategoryId[] {
  return CATEGORIES.map((c) => c.id);
}

/** The default system snapshot for a category: first gallery template of its vibe. */
export function snapshotIdForCategory(id: CategoryId): string {
  const def = categoryById(id);
  const idx = def ? TEMPLATE_SEEDS.findIndex((s) => s.vibe === def.vibe) : -1;
  return `snap_tpl_${String((idx >= 0 ? idx : 0) + 1).padStart(3, "0")}`;
}

/** Hours by profile (Mon–Sun). Clinics are closed on Sundays. */
export function hoursFor(profile: CategoryDef["hoursProfile"]): Record<string, { open: string; close: string; closed: boolean }> {
  const days = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
  const spec: Record<CategoryDef["hoursProfile"], { open: string; close: string; sat?: [string, string]; sun?: [string, string] | "closed" }> = {
    food: { open: "09:00", close: "22:00", sat: ["09:00", "23:00"], sun: ["09:00", "23:00"] },
    retail: { open: "10:00", close: "21:00" , sun: ["11:00", "20:00"] },
    service: { open: "10:00", close: "19:00", sun: "closed" },
    clinic: { open: "09:00", close: "20:00", sat: ["09:00", "14:00"], sun: "closed" },
  };
  const s = spec[profile];
  const out: Record<string, { open: string; close: string; closed: boolean }> = {};
  for (const d of days) {
    if (d === "sun" && s.sun === "closed") out[d] = { open: "10:00", close: "19:00", closed: true };
    else if (d === "sun" && Array.isArray(s.sun)) out[d] = { open: s.sun[0], close: s.sun[1], closed: false };
    else if (d === "sat" && s.sat) out[d] = { open: s.sat[0], close: s.sat[1], closed: false };
    else out[d] = { open: s.open, close: s.close, closed: false };
  }
  return out;
}

/** Wording shared by the calculator, the create modal and the emails (B-4 / D-7). */
export const ACCOUNT_LOCK_TERM = "locked";
export const DUE_LOCK_THRESHOLD = -50_000;
export const DUE_GRACE_DAYS = 30;

/**
 * The one sentence about what happens at the due limit — the calculator, the create
 * modal and the emails all say the account is "locked" (never "pauses"). "Pause" is
 * reserved for the manual Pause lifecycle action on a portal.
 */
export function accountLockSentence(term: string = ACCOUNT_LOCK_TERM, threshold: number = DUE_LOCK_THRESHOLD): string {
  return `If your due balance reaches −${Math.abs(threshold).toLocaleString("en-IN")}, your account will be ${term} and every client portal goes offline until you pay.`;
}
