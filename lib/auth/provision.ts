// Finds the reseller record behind an email, so an approved reseller can sign in by code without an admin
// creating a login by hand. The mailbox is proven by the code itself. Pending and suspended resellers get nothing.

import { readReselling } from "@/lib/reselling/store";
import { listApplications } from "@/lib/signups/store";
import { provisionResellerAccount } from "./service";
import { normalizeEmail, type AccountState, type AuthUser } from "./store";

interface ResellerRow { id?: unknown; name?: unknown; contact?: unknown; status?: unknown; trialEndsAt?: unknown; expiresAt?: unknown; sponsorId?: unknown }

/** The contact field is free text ("+91… · name@example.com"): every email address found in it. */
const emailsIn = (contact: unknown): string[] => (typeof contact === "string" ? contact.match(/[^\s@·,;<>]+@[^\s@·,;<>]+\.[^\s@·,;<>]{2,}/g) ?? [] : []).map(normalizeEmail);

const STATE: Record<string, AccountState | undefined> = { trial: "trial", active: "paid", trial_expired: "expired", expired: "expired" };

export function provisionFromResellerRecord(emailRaw: string, now = Date.now()): AuthUser | null {
  const email = normalizeEmail(emailRaw);
  try {
    const rows = ((readReselling().doc?.resellers as ResellerRow[] | undefined) ?? []).filter((r) => r && typeof r.id === "string");
    let row = rows.find((r) => emailsIn(r.contact).includes(email));
    if (!row) {
      const app = listApplications("approved").find((a) => a.email === email && a.resellerId);
      row = app ? rows.find((r) => r.id === app.resellerId) : undefined;
    }
    if (!row) return null;
    const accountState = STATE[String(row.status)];
    if (!accountState) return null; // pending or suspended
    return provisionResellerAccount({
      email, name: String(row.name ?? ""), resellerId: String(row.id), accountState,
      trialEndsAt: typeof row.trialEndsAt === "number" ? row.trialEndsAt : null,
      paidUntil: typeof row.expiresAt === "number" ? row.expiresAt : null,
      sponsorId: typeof row.sponsorId === "string" ? row.sponsorId : null,
    }, now);
  } catch { return null; }
}
