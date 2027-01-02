// Events the SERVER puts in a workspace's CRM inbox for the console to file. Public forms can never create these: the public capture
// route builds its own items from a whitelist and has no way to set an event. Only trusted server code (the AI Audit routes) calls
// appendInternal() in lib/crm/store.ts, which cleans every field with sanitizeEvent() below.
//
//   audit_lead : "a reseller generated an audit report for this business": file it as a lead in the Sales Pipeline (New Leads)
//   lead_stage : "the report was sent": move the lead for that audit to a named stage, but only from the stages listed
//   lead_won   : "a client portal was created for this business": the lead converted, so it moves to Won
//
// Pure (no Node, no browser APIs): shared by the server store and the browser CRM store.

export const SALES_SYSTEM = "sales" as const;
export const NEW_LEADS = "New Leads";
export const REPORT_SENT = "Report Sent";

export interface AuditBusiness {
  name: string;
  phone: string;
  email: string;
  website: string;
  city: string;
  category: string;
  placeId: string;
  mapsUrl: string;
  rating: number | null;
  reviews: number | null;
}

export interface AuditLeadEvent {
  kind: "audit_lead";
  system: typeof SALES_SYSTEM;
  auditId: string;
  /** A lead the reseller already had for this business (Lead Finder "Add selected"): the audit attaches to it instead of making another. */
  leadId: string;
  /** Overall audit score, 0 to 100. */
  score: number | null;
  /** Set when the report had already been sent (the one-time backfill of older audits). */
  sentAt: number | null;
  business: AuditBusiness;
}

export interface LeadStageEvent {
  kind: "lead_stage";
  system: typeof SALES_SYSTEM;
  auditId: string;
  toStage: string;
  /** The move happens only when the lead is in one of these stages, so a card the reseller already moved is never pulled back. */
  onlyFrom: string[];
}

export const WON = "Won";

export interface LeadWonEvent {
  kind: "lead_won";
  system: typeof SALES_SYSTEM;
  portalId: string;
  /** What identifies the business, to find its lead: the portal's own details. */
  business: { name: string; phone: string; email: string; website: string; city: string; placeId: string };
}

/** What a reactivation learned about a lead: tags to add, details to fill in and a note. */
export interface LeadUpdateEvent {
  kind: "lead_update";
  system: typeof SALES_SYSTEM;
  id: string;
  leadId: string;
  tags: string[];
  /** Only fills a detail that is still empty: nothing the owner typed is ever replaced. */
  fields: { email?: string; city?: string; website?: string };
  note: string;
}

export type InternalEvent = AuditLeadEvent | LeadStageEvent | LeadWonEvent | LeadUpdateEvent;

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : "");
const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
const url = (v: unknown, max: number): string => { const t = text(v, max); return /^https?:\/\//i.test(t) ? t : ""; };

/** Whitelist and clamp an event. Returns null when it is not a usable event. */
export function sanitizeEvent(raw: unknown): InternalEvent | null {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!r || r.system !== SALES_SYSTEM) return null;
  if (r.kind === "lead_update") {
    const id = text(r.id, 80), leadId = text(r.leadId, 80);
    if (!id || !leadId) return null;
    const f = (r.fields && typeof r.fields === "object" ? r.fields : {}) as Record<string, unknown>;
    const email = text(f.email, 200), city = text(f.city, 80), website = text(f.website, 300);
    return {
      kind: "lead_update", system: SALES_SYSTEM, id, leadId,
      tags: (Array.isArray(r.tags) ? r.tags : []).map((t) => text(t, 40)).filter(Boolean).slice(0, 6),
      fields: { ...(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? { email } : {}), ...(city ? { city } : {}), ...(website ? { website } : {}) },
      note: typeof r.note === "string" ? r.note.trim().slice(0, 2000) : "",
    };
  }
  if (r.kind === "lead_won") {
    const portalId = text(r.portalId, 80);
    const b = (r.business && typeof r.business === "object" ? r.business : {}) as Record<string, unknown>;
    const name = text(b.name, 120);
    if (!portalId || !name) return null;
    return { kind: "lead_won", system: SALES_SYSTEM, portalId, business: { name, phone: text(b.phone, 40), email: text(b.email, 200), website: text(b.website, 300), city: text(b.city, 80), placeId: text(b.placeId, 200) } };
  }
  const auditId = text(r.auditId, 80);
  if (!auditId) return null;
  if (r.kind === "audit_lead") {
    const b = (r.business && typeof r.business === "object" ? r.business : {}) as Record<string, unknown>;
    const name = text(b.name, 120);
    if (!name) return null;
    const sent = num(r.sentAt, 1, 4_102_444_800_000);
    return {
      kind: "audit_lead", system: SALES_SYSTEM, auditId, leadId: text(r.leadId, 80), score: num(r.score, 0, 100), sentAt: sent,
      business: {
        name, phone: text(b.phone, 40), email: text(b.email, 200), website: url(b.website, 300) || text(b.website, 300), city: text(b.city, 80), category: text(b.category, 80),
        placeId: text(b.placeId, 200), mapsUrl: url(b.mapsUrl, 800), rating: num(b.rating, 0, 5), reviews: num(b.reviews, 0, 10_000_000),
      },
    };
  }
  if (r.kind === "lead_stage") {
    const toStage = text(r.toStage, 60);
    if (!toStage) return null;
    const onlyFrom = (Array.isArray(r.onlyFrom) ? r.onlyFrom : []).map((s) => text(s, 60)).filter(Boolean).slice(0, 6);
    return { kind: "lead_stage", system: SALES_SYSTEM, auditId, toStage, onlyFrom };
  }
  return null;
}

/** "https://www.example.com/path" → "example.com" ("" when there is no usable address). */
export function hostOf(website: string): string {
  const t = (website ?? "").trim().toLowerCase();
  if (!t) return "";
  try {
    return new URL(/^[a-z]+:\/\//.test(t) ? t : `https://${t}`).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** The last 10 digits of a phone number, or "" when it is too short to compare. */
export function phoneKey(phone: string): string {
  const d = (phone ?? "").replace(/\D/g, "");
  return d.length >= 8 ? d.slice(-10) : "";
}

/** Two events for the same thing: the server drops the second one while the first is still waiting. */
export function sameEvent(a: InternalEvent, b: InternalEvent): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "lead_update" || b.kind === "lead_update") return a.kind === "lead_update" && b.kind === "lead_update" && a.id === b.id;
  if (a.kind === "lead_won" && b.kind === "lead_won") return a.portalId === b.portalId;
  if (a.kind === "lead_won" || b.kind === "lead_won" || a.auditId !== b.auditId) return false;
  if (a.kind === "lead_stage" && b.kind === "lead_stage") return a.toStage === b.toStage;
  return true;
}
