// Who a reactivation reaches. Pure: give it the CRM's leads, consent records and suppression list, and it says who matches, on
// which channels each person may be contacted, and why the others are left out.

import type { ConsentRecord, CrmLead, SuppressionEntry } from "@/components/pipeline/types";
import { normalizeE164 } from "@/lib/twilio/validate";
import { fieldKind, type Audience, type Channel, type Condition } from "./types";

const DAY = 86_400_000;

export interface AudienceData { leads: CrmLead[]; consentRecords?: ConsentRecord[]; suppression?: SuppressionEntry[] }
export type SkipReason = "do_not_contact" | "opted_out" | "no_address" | "recently_contacted";
export interface Match { lead: CrmLead; channels: Channel[] }
export interface Matched { people: Match[]; skipped: Record<SkipReason, number> }

export const lastActivity = (l: CrmLead): number => Math.max(l.lastContactedAt ?? 0, l.updatedAt ?? 0, l.createdAt ?? 0);

const digits = (v: string): string => v.replace(/\D/g, "");
/** A number a text can be sent to: it needs its country code. */
export const usablePhone = (v: string | undefined): boolean => normalizeE164(v ?? "") !== null;
export const usableEmail = (v: string | undefined): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((v ?? "").trim());
/** The last ten digits, so "+91 98300 12345" and "098300 12345" are the same number. */
const phoneTail = (v: string): string => digits(v).slice(-10);

const textOf: Record<string, (l: CrmLead) => string> = {
  name: (l) => l.name, email: (l) => l.email, phone: (l) => l.phone, city: (l) => l.city ?? "", category: (l) => l.category ?? "", website: (l) => l.website ?? "",
  pipeline: (l) => l.pipelineId, stage: (l) => l.laneId, source: (l) => l.origin ?? "",
};

/** An unfinished or unknown condition is false, never true: a half-written filter must not widen the audience. */
export function holds(c: Condition, lead: CrmLead, now: number): boolean {
  const kind = fieldKind(c.field);
  const want = (c.value ?? "").trim().toLowerCase();
  if (kind === "date") {
    const days = Number(want);
    if (want === "" || !Number.isFinite(days) || days < 0) return false;
    const at = c.field === "created" ? lead.createdAt : lastActivity(lead);
    if (!at) return false;
    if (c.op === "older_than") return at < now - days * DAY;
    return c.op === "within" && at >= now - days * DAY;
  }
  if (kind === "tag") {
    if (!want) return false;
    const has = (lead.tagIds ?? []).some((t) => t.toLowerCase() === want);
    return c.op === "has" ? has : c.op === "not_has" && !has;
  }
  if (!kind) return false;
  const got = (textOf[c.field]?.(lead) ?? "").trim().toLowerCase();
  if (c.op === "empty") return got === "";
  if (c.op === "not_empty") return got !== "";
  if (!want) return false;
  if (c.op === "contains") return got.includes(want);
  if (c.op === "is") return got === want;
  return c.op === "is_not" && got !== want;
}

export const matchesAudience = (a: Audience, lead: CrmLead, now: number): boolean =>
  a.any.some((group) => group.length > 0 && group.every((c) => holds(c, lead, now)));

/** The newest consent record for this person and channel says "withdrawn". */
export function withdrawn(records: ConsentRecord[], leadId: string, channel: Channel): boolean {
  let latest: ConsentRecord | undefined;
  for (const r of records) if (r.leadId === leadId && r.channel === channel && (!latest || r.at >= latest.at)) latest = r;
  return latest?.status === "withdrawn";
}

export function suppressed(list: SuppressionEntry[], lead: CrmLead, channel: Channel): boolean {
  return list.some((s) => {
    if (s.channel !== channel) return false;
    if (s.leadId && s.leadId === lead.id) return true;
    return channel === "email" ? s.value.trim().toLowerCase() === lead.email.trim().toLowerCase() : phoneTail(s.value) === phoneTail(lead.phone);
  });
}

export function matchAudience(
  data: AudienceData,
  audience: Audience,
  channels: Channel[],
  now: number,
  recentlyContacted: ReadonlySet<string> = new Set(),
): Matched {
  const out: Matched = { people: [], skipped: { do_not_contact: 0, opted_out: 0, no_address: 0, recently_contacted: 0 } };
  for (const lead of data.leads) {
    if (!matchesAudience(audience, lead, now)) continue;
    if (lead.doNotContact) { out.skipped.do_not_contact++; continue; }
    if (recentlyContacted.has(lead.id)) { out.skipped.recently_contacted++; continue; }
    const addressed = channels.filter((c) => (c === "sms" ? usablePhone(lead.phone) : usableEmail(lead.email)));
    if (!addressed.length) { out.skipped.no_address++; continue; }
    const allowed = addressed.filter((c) => !suppressed(data.suppression ?? [], lead, c) && !withdrawn(data.consentRecords ?? [], lead.id, c));
    if (!allowed.length) { out.skipped.opted_out++; continue; }
    out.people.push({ lead, channels: allowed });
  }
  return out;
}
