// Finds the reseller record behind an email, so an approved reseller can sign in by code without an admin
// creating a login by hand. The mailbox is proven by the code itself. Pending and suspended resellers get nothing.

import { readReselling } from "@/lib/reselling/store";
import { listApplications } from "@/lib/signups/store";
import { provisionResellerAccount } from "./service";
import { effectiveAccountState } from "./account-state";
import { mutateAuthDb, normalizeEmail, type AccountState, type AuthUser } from "./store";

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

/**
 * The Reselling page (Edit / Renew / trial days) changes the reseller's record, while the sign-in lives on the login account.
 * When the record grants more time than the login has (a longer trial, or an active plan) and an admin has not paused or
 * blocked the account, bring the login up to date, so an extended reseller can sign in instead of seeing "trial ended".
 */
export function syncLoginFromResellerRecord(user: AuthUser, now = Date.now()): AuthUser {
  if (user.kind !== "reseller" || !user.resellerId || user.status !== "active" || user.accountState === "suspended") return user;
  try {
    const rows = ((readReselling().doc?.resellers as ResellerRow[] | undefined) ?? []);
    const row = rows.find((r) => r && r.id === user.resellerId);
    if (!row) return user;
    const status = String(row.status);
    const patch: { accountState: AccountState; trialEndsAt: number | null; paidUntil: number | null } | null =
      status === "trial" && typeof row.trialEndsAt === "number" && row.trialEndsAt > now && row.trialEndsAt > (user.trialEndsAt ?? 0)
        ? { accountState: "trial", trialEndsAt: row.trialEndsAt, paidUntil: null }
        : status === "active" && (row.expiresAt == null || (typeof row.expiresAt === "number" && row.expiresAt > now)) && effectiveAccountState(user, now) === "expired"
          ? { accountState: "paid", trialEndsAt: null, paidUntil: typeof row.expiresAt === "number" ? row.expiresAt : null }
          : null;
    if (!patch) return user;
    return mutateAuthDb((db) => { const u = db.users.find((x) => x.id === user.id); if (!u) return user; Object.assign(u, patch); return u; });
  } catch { return user; }
}
