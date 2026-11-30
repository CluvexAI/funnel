"use client";

// Brand name and public-page slug from Settings → Branding, stored in InsForge (sync doc "agency-brand").
import { useEffect, useState } from "react";
import { remoteKey } from "./remote-key";
import { DEFAULT_BRAND_COLOUR, DEFAULT_DASHBOARD_COLOUR, isDashboardColour, safeHex, type DashboardColourKey } from "../dashboard-colour";

/** `contactPerson`, `phone` and `whatsapp` are printed at the end of every AI Audit (see lib/ai-audit/contact.ts); empty until filled in Settings. */
export interface Brand { name: string; slug: string; contactPerson: string; phone: string; whatsapp: string; /** The reseller's own website, printed at the end of reports. */ website: string; /** Settings -> Branding -> Dashboard colour: a preset, or "brand" for the brand colour below. */ dashboardColour: DashboardColourKey; /** "My brand colour", #RRGGBB. */ brandColour: string }
export const DEFAULT_BRAND: Brand = { name: "Cluvex Digital Solutions", slug: "cluvexdigital", contactPerson: "", phone: "", whatsapp: "", website: "", dashboardColour: DEFAULT_DASHBOARD_COLOUR, brandColour: DEFAULT_BRAND_COLOUR };

const field = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

export const brandKey = remoteKey("agency-brand", null);

export function readBrand(): Brand {
  try {
    const p = JSON.parse(brandKey.get() ?? "null") as Partial<Brand> | null;
    return { name: p?.name?.trim() || DEFAULT_BRAND.name, slug: p?.slug?.trim() || DEFAULT_BRAND.slug, contactPerson: field(p?.contactPerson, 60), phone: field(p?.phone, 24), whatsapp: field(p?.whatsapp, 24), website: field(p?.website, 120), dashboardColour: isDashboardColour(p?.dashboardColour) ? p!.dashboardColour! : DEFAULT_BRAND.dashboardColour, brandColour: safeHex(p?.brandColour) || DEFAULT_BRAND.brandColour };
  } catch { return DEFAULT_BRAND; }
}

export function saveBrand(b: Brand): void { brandKey.set(JSON.stringify(b)); }

/** Current brand; updates when it is saved here, on another tab, or arrives from the server. */
export function useBrand(): Brand {
  const [brand, setBrand] = useState<Brand>(DEFAULT_BRAND);
  useEffect(() => {
    const sync = () => setBrand(readBrand());
    sync();
    return brandKey.subscribe(sync);
  }, []);
  return brand;
}
