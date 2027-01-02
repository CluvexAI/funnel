// A funnel's ad tracking settings: which Pixel and Google tag its pages load, and which events they report. Only IDs are stored, never
// scripts, so the public page can load the vendors' own code on any address. Pure: the editor, the server and the browser share it.

export const AD_EVENTS = ["view", "lead", "demo", "offer"] as const;
export type AdEvent = (typeof AD_EVENTS)[number];
export const CONVERSIONS = ["lead", "demo", "offer"] as const;
export type Conversion = (typeof CONVERSIONS)[number];

export interface AdSettings {
  /** "AW-123456789", or "". */
  googleTagId: string;
  /** Google Ads conversion labels. An event with no label is not reported to Google. */
  labels: Record<Conversion, string>;
  events: Record<AdEvent, boolean>;
  /** Ask the visitor before loading any tracking. */
  consent: boolean;
}
/** What the public page needs: the settings plus the Pixel ID, which is stored beside them. */
export interface PageAds extends AdSettings { pixelId: string }

export const defaultAds = (): AdSettings => ({ googleTagId: "", labels: { lead: "", demo: "", offer: "" }, events: { view: true, lead: true, demo: true, offer: true }, consent: false });

export const isGoogleTagId = (v: string): boolean => /^AW-\d{6,20}$/.test(v);
export const isLabel = (v: string): boolean => /^[A-Za-z0-9_-]{4,60}$/.test(v);

/** Settings from the browser, rebuilt from known fields. A string is the reason it can't be saved. */
export function cleanAds(raw: unknown): AdSettings | string {
  const r = (raw && typeof raw === "object" ? raw : {}) as { googleTagId?: unknown; labels?: Record<string, unknown>; events?: Record<string, unknown>; consent?: unknown };
  const out = defaultAds();
  out.googleTagId = typeof r.googleTagId === "string" ? r.googleTagId.trim().toUpperCase() : "";
  if (out.googleTagId && !isGoogleTagId(out.googleTagId)) return "A Google Ads tag ID looks like AW-123456789.";
  for (const k of CONVERSIONS) {
    const v = typeof r.labels?.[k] === "string" ? (r.labels[k] as string).trim() : "";
    if (v && !isLabel(v)) return "A conversion label is the part after the slash in Google's code: letters, numbers, - and _.";
    out.labels[k] = v;
  }
  for (const k of AD_EVENTS) out.events[k] = r.events?.[k] !== false;
  out.consent = r.consent === true;
  return out;
}

/** What to paste into each ad platform so the lead's source, campaign and ad are known here. */
export const AD_URL_SETTINGS = {
  meta: "utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}&utm_term={{adset.name}}&utm_content={{ad.name}}",
  google: "utm_source=google&utm_medium=cpc&utm_campaign={campaignid}&utm_content={creative}&utm_term={keyword}",
} as const;
