// Who a draft would reach, from the caller's saved CRM. Only counts and a few names leave the server.

import type { CrmDb } from "@/components/pipeline/types";
import { readCrm } from "@/lib/crm/store";
import { load as loadOutreach } from "@/lib/outreach/store";
import { currentWorkspace } from "@/lib/workspace-context";
import { matchAudience, type SkipReason } from "./audience";
import { takenLeads } from "./engine";
import { cleanDraft, read } from "./store";
import type { Channel } from "./types";

export interface Preview {
  total: number;
  sms: number;
  email: number;
  skipped: Record<SkipReason, number>;
  sample: { name: string; channels: Channel[] }[];
  /** No sender chosen yet, so both channels were counted. */
  assumedBoth: boolean;
}

/** Addresses on the Outreach do-not-contact list are left out of email here too. */
export const outreachBlocked = () => loadOutreach().suppressions.filter((s) => s.kind === "email").map((s, i) => ({ id: `o${i}`, channel: "email" as const, value: s.value, identifierType: "email" as const, reason: "dnc" as const, at: s.at }));

export function previewAudience(raw: unknown, now = Date.now()): Preview {
  const draft = cleanDraft(raw);
  const chosen: Channel[] = [...(draft.smsFrom ? ["sms" as const] : []), ...(draft.emailSenderId ? ["email" as const] : [])];
  const crm = (readCrm(currentWorkspace()).doc ?? {}) as Partial<CrmDb>;
  const db = read();
  const id = (raw as { id?: unknown } | null)?.id;
  // People who unsubscribed from an earlier reactivation are opted out, and those already being contacted are not counted again.
  const own = db.suppressions.map((s, i) => ({ id: `r${i}`, channel: s.channel, value: s.value, identifierType: s.channel === "email" ? ("email" as const) : ("phone" as const), reason: "opt_out" as const, at: s.at }));
  const { people, skipped } = matchAudience(
    { leads: crm.leads ?? [], consentRecords: crm.consentRecords, suppression: [...(crm.suppression ?? []), ...outreachBlocked(), ...own] },
    draft.audience, chosen.length ? chosen : ["sms", "email"], now, takenLeads(db, typeof id === "string" ? id : "", now),
  );
  return {
    total: people.length,
    sms: people.filter((p) => p.channels.includes("sms")).length,
    email: people.filter((p) => p.channels.includes("email")).length,
    skipped,
    sample: people.slice(0, 5).map((p) => ({ name: p.lead.name || "No name", channels: p.channels })),
    assumedBoth: chosen.length === 0,
  };
}
