// Client Portals — enquiries from the shop's enquiry form (Store Studio → Sell / Inquiry).
// The public shop can CREATE an enquiry only; it never reads enquiries back (same rule as orders, CP-7).

import { DEFAULT_INQUIRY_FIELDS, DEFAULT_INQUIRY_TEXT } from "./defaults-shared";
import { pushNotification } from "./notifications";
import { findSettings, uid } from "./store";
import type { InquiryField, InquiryStatus, PortalCustomer, PortalInquiry, PortalsDb } from "./types";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The enquiry form as the buyer sees it: the owner's design, falling back to defaults. */
export function inquiryFormFor(db: PortalsDb, portalId: string) {
  const cfg = findSettings(db, portalId)?.inquiry;
  return {
    buttonLabel: cfg?.buttonLabel || DEFAULT_INQUIRY_TEXT.buttonLabel,
    formTitle: cfg?.formTitle || DEFAULT_INQUIRY_TEXT.formTitle,
    formSubtitle: cfg?.formSubtitle ?? DEFAULT_INQUIRY_TEXT.formSubtitle,
    submitLabel: cfg?.submitLabel || DEFAULT_INQUIRY_TEXT.submitLabel,
    successMessage: cfg?.successMessage || DEFAULT_INQUIRY_TEXT.successMessage,
    // Only fields the owner switched on, in their order. The product name is always included automatically.
    fields: (cfg?.fields ?? DEFAULT_INQUIRY_FIELDS).filter((f) => f.enabled),
  };
}

/** Phone numbers: digits with an optional leading +, 7–15 digits. */
export function cleanPhone(raw: string): string | null {
  const t = raw.trim();
  if (!/^[+(\d][\d\s\-().]*$/.test(t)) return null;
  const digits = t.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15 ? (t.startsWith("+") ? "+" : "") + digits : null;
}

function validDate(v: string): boolean {
  const m = DATE_RE.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** Validates one field's answer. Returns the cleaned value ("" = left empty) or an error. */
export function cleanAnswer(f: InquiryField, raw: unknown): { value: string } | { error: string } {
  const v = typeof raw === "string" ? raw.trim() : "";
  if (!v) return f.required ? { error: `${f.label} is required.` } : { value: "" };
  switch (f.type) {
    case "name": return v.length > 80 ? { error: `${f.label} is too long.` } : { value: v };
    case "phone": { const p = cleanPhone(v); return p ? { value: p } : { error: `Please enter a valid ${f.label.toLowerCase()} (7–15 digits).` }; }
    case "email": return EMAIL_RE.test(v) && v.length <= 200 ? { value: v } : { error: `Please enter a valid ${f.label.toLowerCase()}.` };
    case "date": return validDate(v) ? { value: v } : { error: `Please pick a valid ${f.label.toLowerCase()}.` };
    case "time": return TIME_RE.test(v) ? { value: v } : { error: `Please pick a valid ${f.label.toLowerCase()}.` };
    case "textarea": return { value: v.slice(0, 2000) };
    default: return { value: v.slice(0, 300) };
  }
}

export interface PlaceInquiryInput {
  portalId: string;
  productId: string;
  /** fieldId → what the buyer typed. */
  values: Record<string, unknown>;
  now?: number;
}

export type PlaceInquiryResult =
  | { ok: true; inquiry: PortalInquiry; message: string }
  | { ok: false; error: string };

export function placeInquiry(db: PortalsDb, input: PlaceInquiryInput): PlaceInquiryResult {
  const now = input.now ?? Date.now();
  const product = db.products.find((p) => p.id === input.productId && p.portalId === input.portalId && p.isAvailable && (p.status ?? "live") === "live");
  if (!product) return { ok: false, error: "That item is no longer available." };

  const form = inquiryFormFor(db, input.portalId);
  const answers: PortalInquiry["answers"] = [];
  let name = "", phone = "", email = "";
  for (const f of form.fields) {
    const r = cleanAnswer(f, input.values?.[f.id]);
    if ("error" in r) return { ok: false, error: r.error };
    if (!r.value) continue;
    answers.push({ fieldId: f.id, label: f.label, type: f.type, value: r.value });
    if (f.type === "name" && !name) name = r.value;
    else if (f.type === "phone" && !phone) phone = r.value;
    else if (f.type === "email" && !email) email = r.value;
  }
  // The owner may have switched fields off, but an enquiry nobody can answer is useless.
  if (!phone && !email) return { ok: false, error: "Please enter a phone number or email so we can get back to you." };

  const contactName = name || "Guest";
  // Customer upsert (same list orders feed): by phone, else by email.
  let customer: PortalCustomer | undefined = db.customers.find((c) => c.portalId === input.portalId && ((phone && c.phone === phone) || (!phone && email && c.email === email)));
  if (!customer) {
    customer = { id: uid("cus"), portalId: input.portalId, name: contactName, phone, whatsapp: "", email, channel: "web", optedIn: false, notes: "", createdAt: now };
    db.customers.push(customer);
  } else {
    if (name && customer.name !== name) customer.name = name;
    if (email && !customer.email) customer.email = email;
  }

  const inquiry: PortalInquiry = {
    id: uid("inq"), portalId: input.portalId, customerId: customer.id, productId: product.id, productName: product.name,
    name: contactName, phone, email, answers, status: "new", createdAt: now, updatedAt: now,
  };
  db.inquiries.push(inquiry);
  if (db.inquiries.length > 5000) db.inquiries.splice(0, db.inquiries.length - 5000);

  // Owner alert — same switch as new-order alerts.
  const settings = findSettings(db, input.portalId);
  const portal = db.portals.find((p) => p.id === input.portalId);
  if (settings?.notifications.newOrderAlerts !== false) {
    pushNotification(db, {
      portalId: input.portalId, agencyId: portal?.agencyId ?? "", channel: "inapp", template: "new_inquiry", recipient: "owner",
      subject: `New enquiry — ${product.name}`, body: `${contactName}${phone ? ` · ${phone}` : ""}${email ? ` · ${email}` : ""}`, now,
    });
    if (settings?.notifications.whatsapp && portal?.phone) {
      pushNotification(db, {
        portalId: input.portalId, agencyId: portal.agencyId, channel: "whatsapp", template: "new_inquiry_owner", recipient: portal.phone,
        subject: "New enquiry", body: `💬 New enquiry about ${product.name} from ${contactName}${phone ? ` (${phone})` : ""}. Open your dashboard to reply.`, now,
      });
    }
  }
  return { ok: true, inquiry, message: form.successMessage };
}

export function setInquiryStatus(db: PortalsDb, portalId: string, id: string, status: InquiryStatus, now = Date.now()): { ok: true } | { ok: false; error: string } {
  if (!["new", "contacted", "closed"].includes(status)) return { ok: false, error: "Unknown status." };
  const q = db.inquiries.find((x) => x.id === id && x.portalId === portalId);
  if (!q) return { ok: false, error: "Enquiry not found." };
  q.status = status;
  q.updatedAt = now;
  return { ok: true };
}
