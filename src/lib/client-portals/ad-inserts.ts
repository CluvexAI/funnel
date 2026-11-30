// Paid Ads → Inserts: the business's default values (name, owner, website, phone, address, target area, custom
// inserts). The owner fills them in once; the ad builder and the AI use them every time an ad is made and launched:
// as {{variables}} in the copy, as verified facts the AI may mention, and as the ad's website / area / business.
// Pure and browser-safe — the same sanitiser runs in the browser and on the server (never trust the browser).

export interface CustomInsert {
  key: string;
  value: string;
}

export interface AdInserts {
  businessName: string;
  ownerName: string;
  website: string;
  privacyUrl: string;
  area: string;
  phone: string;
  address: string;
  custom: CustomInsert[];
}

export const EMPTY_INSERTS: AdInserts = { businessName: "", ownerName: "", website: "", privacyUrl: "", area: "", phone: "", address: "", custom: [] };

export const MAX_CUSTOM_INSERTS = 10;

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

/** A custom insert's name becomes a {{variable}}: letters, digits and spaces only. */
export const insertKey = (v: unknown): string => text(v, 30).replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim();

export function sanitizeInserts(raw: unknown): AdInserts {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const seen = new Set<string>();
  const custom: CustomInsert[] = [];
  for (const c of Array.isArray(o.custom) ? o.custom : []) {
    const key = insertKey((c as { key?: unknown })?.key);
    const value = text((c as { value?: unknown })?.value, 200);
    if (!key || !value || seen.has(key.toLowerCase())) continue;
    seen.add(key.toLowerCase());
    custom.push({ key, value });
    if (custom.length === MAX_CUSTOM_INSERTS) break;
  }
  return {
    businessName: text(o.businessName, 80),
    ownerName: text(o.ownerName, 80),
    website: text(o.website, 300),
    privacyUrl: text(o.privacyUrl, 300),
    area: text(o.area, 80),
    phone: text(o.phone, 30),
    address: text(o.address, 200),
    custom,
  };
}

/** Variables the copy can use, keyed lower-case: {{Business Name}}, {{Business Phone}}, {{My Offer}}, … Empty values are left out. */
export function insertVars(i: AdInserts): Record<string, string> {
  const vars: Record<string, string> = {
    "business name": i.businessName,
    "owner name": i.ownerName,
    "business website": i.website,
    "business phone": i.phone,
    "business address": i.address,
    "target area name": i.area,
  };
  for (const c of i.custom) vars[c.key.toLowerCase()] = c.value;
  return Object.fromEntries(Object.entries(vars).filter(([, v]) => v));
}

/** What the owner told us, as plain lines for the AI: they are verified by the owner, so the AI may use them. */
export function ownerFacts(i: AdInserts): string {
  const lines = [
    i.businessName && `Business name: ${i.businessName}`,
    i.ownerName && `Owner: ${i.ownerName}`,
    i.area && `Target area: ${i.area}`,
    i.phone && `Phone: ${i.phone}`,
    i.website && `Website: ${i.website}`,
    i.address && `Address: ${i.address}`,
    ...i.custom.map((c) => `${c.key}: ${c.value}`),
  ].filter(Boolean);
  return lines.length ? `OWNER-PROVIDED DETAILS (true — you may use them; use none that aren't listed):\n${lines.join("\n")}` : "";
}
