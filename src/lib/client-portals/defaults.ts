// Client Portals — complete default settings for a NEW portal.
//
// Before this existed a portal created from a snapshot got a partial settings
// record (no checkout / content / inquiry / storefront / appearance …) and the
// studio filled the rest in lazily. `buildDefaultSettings` returns every key
// the owner tools read, so a new portal is structurally identical to one that
// has been edited for weeks (plan §5.2). The studio and creation share these
// defaults — one source, no drift.

import { DEFAULT_APPEARANCE, sanitizeAppearance } from "./appearance";
import { categoryById, classifyCategory, hoursFor, type CategoryDef } from "./categories";
import { DEFAULT_CHECKOUT, DEFAULT_INQUIRY_FIELDS, DEFAULT_INQUIRY_TEXT } from "./defaults-shared";
import { STORE_TEMPLATES } from "./store-templates";
import type { ClientPortal, PortalSettings, SnapshotConfig } from "./types";
import { sanitizeCheckout } from "./workspace";

export { DEFAULT_CHECKOUT, DEFAULT_INQUIRY_FIELDS, DEFAULT_INQUIRY_TEXT };

const HERO: Record<CategoryDef["id"], { heading: string; sub: string; story: string }> = {
  restaurant: { heading: "Our Menu", sub: "Fresh, flavourful dishes — order online in a few taps.", story: "serves freshly prepared dishes made with quality ingredients and served with care." },
  retail: { heading: "Shop Our Products", sub: "Handpicked products at honest prices — order online.", story: "brings you carefully chosen products at honest prices, delivered to your door." },
  salon: { heading: "Our Services", sub: "Look and feel your best — book your slot in seconds.", story: "offers professional beauty and grooming services by experienced stylists." },
  fitness: { heading: "Plans & Classes", sub: "Find a plan that fits your goals and book a free trial.", story: "helps you reach your fitness goals with expert trainers and flexible plans." },
  agency: { heading: "Our Services", sub: "Services and retainers built to grow your business.", story: "builds practical digital services and growth programs for ambitious businesses." },
  coaching: { heading: "Work With Us", sub: "Packages and a free discovery call to get you started.", story: "guides people and businesses toward clear goals with practical, personal coaching." },
  clinic: { heading: "Our Treatments", sub: "Book an appointment with our experienced doctors.", story: "provides caring, professional treatment with experienced doctors and modern facilities." },
  education: { heading: "Courses & Batches", sub: "Learn from experts — pick a course and enrol today.", story: "offers structured courses and batches taught by experienced instructors." },
  property: { heading: "Property Listings", sub: "Browse listings and book a site visit.", story: "helps families and investors find the right property with honest, local guidance." },
  pest: { heading: "Pest Control Services", sub: "Safe, effective treatments — book an inspection.", story: "protects homes and businesses with safe, effective pest-control treatments." },
  home: { heading: "Home Services", sub: "Trusted professionals at your doorstep — request a call-back.", story: "sends trusted, background-checked professionals for repairs and home services." },
};

function templateKeyFor(cat: CategoryDef): string {
  const want: Record<CategoryDef["id"], string> = {
    restaurant: "restaurant", retail: "boutique", salon: "salon", fitness: "services", agency: "services",
    coaching: "services", clinic: "services", education: "services", property: "services", pest: "services", home: "services",
  };
  return (STORE_TEMPLATES.find((t) => t.category === want[cat.id]) ?? STORE_TEMPLATES[0]).id;
}

/** The category for a portal, falling back to the nearest by niche text, then agency. */
export function categoryForPortal(portal: Pick<ClientPortal, "category" | "niche" | "businessName">): CategoryDef {
  return (
    categoryById(portal.category) ??
    categoryById(classifyCategory(portal.niche ?? "", portal.businessName ?? "")) ??
    categoryById("agency")!
  );
}

export function buildDefaultSettings(
  portal: ClientPortal,
  config: Pick<SnapshotConfig, "shop"> | null,
  now: number = Date.now(),
): PortalSettings {
  const cat = categoryForPortal(portal);
  const hero = HERO[cat.id];
  const instantDelivery = cat.sellMode === "instant" && cat.fulfillment === "delivery";
  const primary = config?.shop.theme.primary ?? "#EC4899";
  return {
    portalId: portal.id,
    hours: hoursFor(cat.hoursProfile),
    delivery: { enabled: cat.fulfillment === "delivery", fee: 40, radiusKm: 8, freeAbove: null, minOrder: instantDelivery ? 199 : 0 },
    payments: {
      cod: true,
      upi: true,
      upiId: "",
      links: true,
      card: false,
      // Never inherit a gateway: keys are entered by the owner, "none" until then.
      gateway: "none",
      razorpayKeyId: "",
      razorpayKeySecret: "",
      stripePublishableKey: "",
      stripeSecretKey: "",
    },
    notifications: { email: true, whatsapp: true, newOrderAlerts: true },
    ordering: { mode: cat.sellMode, whatsappOneTap: true },
    inquiry: { ...DEFAULT_INQUIRY_TEXT, fields: DEFAULT_INQUIRY_FIELDS.map((f) => ({ ...f })) },
    content: {
      tagline: hero.sub,
      story: `${portal.businessName} ${hero.story}`,
      highlights: [],
      coverImageUrl: "",
      videoUrl: "",
      engine: "builtin",
      generatedAt: now,
    },
    checkout: sanitizeCheckout({ ...DEFAULT_CHECKOUT, fulfillment: cat.fulfillment }),
    storefront: {
      heroHeading: hero.heading,
      heroSubheading: hero.sub,
      catalogueImages: [],
      openForOrders: true,
      whatsapp: portal.phone,
      policies: { refund: "", terms: "", privacy: "" },
    },
    appearance: sanitizeAppearance(DEFAULT_APPEARANCE),
    branding: {
      primary,
      logoUrl: null,
      tagline: `${portal.businessName} · powered by Cluvex`,
      background: "template",
      templateKey: templateKeyFor(cat),
    },
    exclusiveOwnerControl: false,
  };
}
