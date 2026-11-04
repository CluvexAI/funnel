// Client Portals — the OWNER's own Google Ads connection (client side).
// Data helpers for the "Connect Google Ads Account" dialog in the Owner Dashboard's
// Paid Ads → Ad Accounts tab. The OAuth round-trip is the SAME real popup used by
// the agency console (Google hosts the entire "Choose an account" dialog) but pointed
// at /api/auth/google/start?portal=<slug>, so the grant is stored under the PORTAL
// and never replaces the agency-level account.

import {
  type GoogleAuthOutcome,
  type GoogleCustomer,
  NOT_CONFIGURED_MESSAGE,
  openGoogleAuthPopup,
} from "@/components/ai-ads/google-auth";

export { NOT_CONFIGURED_MESSAGE };
export type { GoogleCustomer };

export interface OwnerGoogleProfile {
  /** OIDC sub. */
  id: string;
  name: string;
  email: string;
  pictureUrl: string;
}

export type OwnerGoogleStatus = "disconnected" | "connected" | "token_expired";

export interface OwnerGoogleState {
  ok: true;
  /** False when GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are not configured. */
  configured: boolean;
  status: OwnerGoogleStatus;
  profile: OwnerGoogleProfile | null;
  /** The Google Ads customers granted to this sign-in (live from Google Ads API). */
  customers: GoogleCustomer[];
  /** The customer ids the owner committed (may be a subset of the grant). */
  selectedCustomerIds: string[];
}

export async function fetchOwnerGoogleState(slug: string): Promise<OwnerGoogleState> {
  try {
    const res = await fetch(`/api/p/${encodeURIComponent(slug)}/google`, { cache: "no-store" });
    const body = (await res.json().catch(() => ({}))) as Partial<OwnerGoogleState> & {
      error?: string;
      record?: { customerIds?: string[] };
    };
    if (!res.ok || body.ok !== true) {
      return { ok: true, configured: false, status: "disconnected", profile: null, customers: [], selectedCustomerIds: [] };
    }
    return {
      ok: true,
      configured: body.configured ?? false,
      status: body.status ?? "disconnected",
      profile: body.profile ?? null,
      customers: body.customers ?? [],
      selectedCustomerIds: body.record?.customerIds ?? [],
    };
  } catch {
    return { ok: true, configured: false, status: "disconnected", profile: null, customers: [], selectedCustomerIds: [] };
  }
}

/**
 * Open Google's own "Choose an account" dialog (popup) against the owner flow and
 * return the discovered Google Ads customers. Nothing is connected yet — the dialog
 * lets the owner pick the account and then commits it via selectOwnerGoogleCustomers.
 */
export async function authenticateOwnerGoogle(slug: string): Promise<GoogleAuthOutcome> {
  return openGoogleAuthPopup(`/api/auth/google/start?portal=${encodeURIComponent(slug)}`);
}

/** Commit the chosen Google Ads account(s) of the owner's Google grant. */
export async function selectOwnerGoogleCustomers(
  slug: string,
  customerIds: string[],
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`/api/p/${encodeURIComponent(slug)}/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "select", customerIds }),
    });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    return { ok: res.ok && body.ok === true, error: body.error };
  } catch {
    return { ok: false, error: "Could not reach the connection endpoint." };
  }
}

/** Disconnect the owner's own Google Ads account (revokes the grant at Google too). */
export async function disconnectOwnerGoogle(slug: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`/api/p/${encodeURIComponent(slug)}/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "disconnect" }),
    });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    return { ok: res.ok && body.ok === true, error: body.error };
  } catch {
    return { ok: false, error: "Could not reach the connection endpoint." };
  }
}
