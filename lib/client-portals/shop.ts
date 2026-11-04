// Client Portals — the PUBLIC shop surface (CP-7). Catalog + display config only:
// never orders, customers, owner PII, access codes or admin config. The isolation is
// locked by lib/client-portals/__tests__/shop-isolation.test.ts.

import { findPortalByPreviousSlug, findPortalBySlug, findSettings, getPortalsDb } from "./store";
import { resolveStoreBackground } from "./backgrounds";
import { shopInstallInfo, type ShopInstallInfo } from "./mobile-app";
import { writeReviewUrl } from "./google-reviews";

export interface ShopItem {
  id: string;
  categoryId: string | null;
  name: string;
  description: string;
  price: number;
  compareAtPrice?: number | null;
  type?: "menu_item" | "service" | "digital" | "physical";
  badges?: string[];
  currency: string;
  imageUrl: string;
  tags: string[];
  isAvailable: boolean;
}

export interface ShopCatalog {
  slug: string;
  businessName: string;
  niche: string;
  tagline: string;
  theme: { primary: string; background: string; mode: "dark" | "light" };
  contact: { phone: string; website: string; address: string; city: string };
  hours: Record<string, { open: string; close: string; closed: boolean }>;
  delivery: { enabled: boolean; fee: number; radiusKm: number; freeAbove: number | null };
  /** Public payment handles/flags only — gateway keys stay server-side. */
  payments: {
    cod: boolean;
    upi: boolean;
    upiId: string;
    links: boolean;
    card: boolean;
    gateway: "none" | "razorpay" | "stripe";
  };
  /** Store ordering mode (Sell / Inquiry): "instant" = add + checkout with a payment link. */
  ordering: { mode: "instant" | "inquiry"; whatsappOneTap: boolean };
  /** AI Content Agent story & media (Store Studio → AI Content Agent). */
  about: {
    story: string;
    highlights: string[];
    coverImageUrl: string;
    videoUrl: string;
  };
  categories: { id: string; name: string }[];
  items: ShopItem[];
  open: boolean;
  availability: "open" | "temporarily_closed" | "unavailable";
  /** How the shop's "Install App" button behaves (plan §4). */
  install: ShopInstallInfo;
  /**
   * Google's own "write a review" dialog for the connected Google Business
   * Profile (Place IDs are public). `null` until the owner connects a listing.
   */
  googleReviewUrl: string | null;
}

export function shopAvailability(
  status: string,
  billingState: string,
): { open: boolean; availability: ShopCatalog["availability"] } {
  if (status === "deleted" || status === "archived") return { open: false, availability: "unavailable" };
  if (billingState === "frozen") return { open: false, availability: "unavailable" };
  if (status === "paused") return { open: false, availability: "temporarily_closed" };
  return { open: true, availability: "open" };
}

export function buildShopCatalog(slug: string): ShopCatalog | null {
  const db = getPortalsDb();
  const portal = findPortalBySlug(db, slug);
  if (!portal) return null;
  return shopCatalogFor(db, portal.id, portal.slug);
}

export function shopCatalogFor(
  db: ReturnType<typeof getPortalsDb>,
  portalId: string,
  slug: string,
): ShopCatalog | null {
  const portal = db.portals.find((p) => p.id === portalId);
  if (!portal) return null;
  const settings = findSettings(db, portal.id);
  const billing = db.billing.find((b) => b.portalId === portal.id);
  const availability = (() => {
    const base = shopAvailability(portal.status, billing?.state ?? "paid");
    // Owner's "Open for orders" switch (Store Studio → Store status) pauses
    // ordering without touching the portal lifecycle.
    if (base.open && settings?.storefront && settings.storefront.openForOrders === false) {
      return { open: false, availability: "temporarily_closed" as const };
    }
    return base;
  })();
  // Buyers only see published items — drafts stay in the studio until Save & Publish.
  const products = db.products
    .filter((p) => p.portalId === portal.id && (p.status ?? "live") === "live")
    .sort((a, b) => a.position - b.position);
  const liveCategoryIds = new Set(products.map((p) => p.categoryId).filter(Boolean));

  return {
    slug,
    businessName: portal.businessName,
    niche: portal.niche,
    tagline: settings?.branding.tagline ?? "",
    theme: (() => {
      // Owner's Appearance → BACKGROUND choice (preset, custom color, or template default)
      const bg = resolveStoreBackground(settings?.branding.background);
      return { primary: settings?.branding.primary ?? "#EC4899", background: bg.css, mode: bg.mode };
    })(),
    contact: {
      phone: portal.phone,
      website: portal.website,
      address: portal.address,
      city: portal.city,
    },
    hours: settings?.hours ?? {},
    delivery: settings?.delivery ?? { enabled: true, fee: 40, radiusKm: 8, freeAbove: null },
    payments: {
      cod: settings?.payments.cod ?? true,
      upi: settings?.payments.upi ?? true,
      upiId: settings?.payments.upiId ?? "",
      links: settings?.payments.links ?? true,
      card: settings?.payments.card ?? false,
      gateway: settings?.payments.gateway ?? "none",
    },
    ordering: {
      mode: settings?.ordering?.mode ?? "instant",
      whatsappOneTap: settings?.ordering?.whatsappOneTap ?? true,
    },
    about: {
      story: settings?.content?.story ?? "",
      highlights: settings?.content?.highlights ?? [],
      coverImageUrl: settings?.content?.coverImageUrl ?? "",
      videoUrl: settings?.content?.videoUrl ?? "",
    },
    categories: db.categories
      .filter((c) => c.portalId === portal.id)
      .filter((c) => liveCategoryIds.has(c.id))
      .sort((a, b) => a.position - b.position)
      .map((c) => ({ id: c.id, name: c.name })),
    items: products.map((p) => ({
      id: p.id,
      categoryId: p.categoryId,
      name: p.name,
      description: p.description,
      price: p.price,
      compareAtPrice: p.compareAtPrice ?? null,
      type: p.type ?? "menu_item",
      badges: p.badges ?? [],
      currency: p.currency,
      imageUrl: p.imageUrl,
      tags: p.tags,
      isAvailable: p.isAvailable,
    })),
    install: shopInstallInfo(db, portal),
    googleReviewUrl: settings?.googleBusiness?.placeId
      ? writeReviewUrl(settings.googleBusiness.placeId)
      : null,
    ...availability,
  };
}

/** Old-slug lookup on the public edge (90-day redirect, CP-2). */
export function movedShop(slug: string, now: number): string | null {
  const db = getPortalsDb();
  const moved = findPortalByPreviousSlug(db, slug, now);
  return moved?.slug ?? null;
}
