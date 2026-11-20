// Who an audit comes from and how the business owner reaches them: company, contact person, WhatsApp and phone.
// Pure (no network, no storage) so the console, the public report and the server all share it. The values come from
// Settings → Branding (sync doc "agency-brand") and are copied onto each audit when it is made, so editing the brand later
// never changes a report that was already sent.

import { whatsappDigits } from "./local";

export interface AuditContact { company: string; person: string; whatsapp: string; phone: string; /** The reseller's website (optional: reports made before it existed have none). */ website?: string }

export const EMPTY_CONTACT: AuditContact = { company: "", person: "", whatsapp: "", phone: "", website: "" };

/** A website address as it can be shown and linked: http or https only, no spaces, no credentials. Anything else is dropped. */
export function cleanWebsite(v: unknown): string {
  const raw = text(v, 120).replace(/\s+/g, "");
  if (!raw) return "";
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password || !u.hostname.includes(".")) return "";
    return `${u.protocol}//${u.host}${u.pathname === "/" ? "" : u.pathname}`;
  } catch { return ""; }
}

/** The address to link to, or empty. */
export const websiteHref = (c: AuditContact | null | undefined): string => cleanWebsite(c?.website);
/** The address as people read it: without the scheme and the www. */
export const websiteLabel = (c: AuditContact | null | undefined): string => websiteHref(c).replace(/^https?:\/\/(www\.)?/, "");

const text = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");

/** Digits, a leading +, spaces, dashes and brackets only. */
export const cleanPhone = (v: unknown): string => text(v, 24).replace(/[^\d+()\-\s]/g, "").trim();

/** A plausible phone number: 8 to 15 digits (E.164 allows 15). */
export const validPhone = (v: string): boolean => { const n = v.replace(/\D/g, "").length; return n >= 8 && n <= 15; };

/** Trim and clamp every field; a number that is not plausible is dropped rather than shown. */
export function cleanContact(raw: unknown): AuditContact {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const whatsapp = cleanPhone(o.whatsapp), phone = cleanPhone(o.phone);
  return { company: text(o.company, 80), person: text(o.person, 60), whatsapp: validPhone(whatsapp) ? whatsapp : "", phone: validPhone(phone) ? phone : "", website: cleanWebsite(o.website) };
}

/** The stored branding text → contact. The contact person falls back to `fallbackPerson` (the signed-in user) when the brand has none. */
export function contactFromBrandText(brandJson: string | null | undefined, fallbackPerson = ""): AuditContact {
  let b: Record<string, unknown> = {};
  try { const p = JSON.parse(brandJson ?? "null"); if (p && typeof p === "object") b = p as Record<string, unknown>; } catch { /* no brand saved yet */ }
  const c = cleanContact({ company: b.name, person: b.contactPerson, whatsapp: b.whatsapp, phone: b.phone, website: b.website });
  return { ...c, person: c.person || text(fallbackPerson, 60) };
}

/** Enough for an owner to act on: a company name and at least one way to reach it. */
export const contactReady = (c: AuditContact | null | undefined): boolean => !!c && !!c.company && !!(c.whatsapp || c.phone);

/** Anything worth printing at the end of a report. */
export const hasContactDetails = (c: AuditContact | null | undefined): boolean => !!c && !!(c.company || c.person || c.whatsapp || c.phone || c.website);

const digitsOf = (n: string) => whatsappDigits(n);

/** wa.me link with a ready-to-send first message. Empty when there is no WhatsApp number. */
export function whatsappHref(c: AuditContact, business: string): string {
  const d = digitsOf(c.whatsapp);
  if (d.length < 10) return "";
  const hello = c.person ? `Hi ${c.person}` : "Hi";
  return `https://wa.me/${d}?text=${encodeURIComponent(`${hello}, I saw the digital audit you prepared for ${business}. I'd like to talk about the fixes.`)}`;
}

/** tel: link, or empty when there is no phone number. */
export function telHref(c: AuditContact): string {
  const d = digitsOf(c.phone);
  return d.length >= 10 ? `tel:+${d}` : "";
}
