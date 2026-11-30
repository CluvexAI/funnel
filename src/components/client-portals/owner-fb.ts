// Client Portals — the OWNER's own Facebook ad-account connection (client side).
// Data helpers for the "Connect Facebook Account" dialog in the Owner Dashboard's
// Paid Ads → Ad Accounts tab. The OAuth round-trip is the SAME real popup used by
// the agency console (Facebook hosts the entire dialog) but pointed at
// /api/auth/facebook/start?portal=<slug>, so the grant is stored under the PORTAL
// and never replaces the agency-level account.

import {
  type FbAdAccount,
  type FbAuthOutcome,
  PERMISSION_WHY,
  NOT_CONFIGURED_MESSAGE,
  openFacebookAuthPopup,
} from "@/components/ai-ads/fb-auth";

export { PERMISSION_WHY, NOT_CONFIGURED_MESSAGE };
export type { FbAdAccount };

export interface OwnerFacebookProfile {
  id: string;
  name: string;
  pictureUrl: string;
}

export type OwnerFacebookStatus = "disconnected" | "connected" | "token_expired";

export interface OwnerFacebookState {
  ok: true;
  /** False when FB_APP_ID / FB_APP_SECRET are not configured — no real dialog can open. */
  configured: boolean;
  status: OwnerFacebookStatus;
  profile: OwnerFacebookProfile | null;
  /** The ad accounts granted to this Facebook sign-in (already filtered server-side). */
  adAccounts: FbAdAccount[];
  /** The ad account ids the owner committed (may be a subset of the grant). */
  selectedAdAccountIds: string[];
  /** Epoch ms — when the owner last connected (null when disconnected). */
  connectedAt: number | null;
}

export async function fetchOwnerFacebookState(slug: string): Promise<OwnerFacebookState> {
  try {
    const res = await fetch(`/api/p/${encodeURIComponent(slug)}/facebook`, { cache: "no-store" });
    const body = (await res.json().catch(() => ({}))) as Partial<OwnerFacebookState> & {
      error?: string;
      record?: { adAccountIds?: string[]; reauthenticatedAt?: number };
    };
    if (!res.ok || body.ok !== true) {
      return {
        ok: true,
        configured: false,
        status: "disconnected",
        profile: null,
        adAccounts: [],
        selectedAdAccountIds: [],
        connectedAt: null,
      };
    }
    return {
      ok: true,
      configured: body.configured ?? false,
      status: body.status ?? "disconnected",
      profile: body.profile ?? null,
      adAccounts: body.adAccounts ?? [],
      selectedAdAccountIds: body.record?.adAccountIds ?? [],
      connectedAt: body.record?.reauthenticatedAt ?? null,
    };
  } catch {
    return {
      ok: true,
      configured: false,
      status: "disconnected",
      profile: null,
      adAccounts: [],
      selectedAdAccountIds: [],
      connectedAt: null,
    };
  }
}

/**
 * Open Facebook's own Login dialog (popup) against the owner flow and return the
 * granted ad accounts. Nothing is connected yet — the dialog lets the owner pick
 * the account and then commits it via selectOwnerFacebookAccounts.
 */
export async function authenticateOwnerFacebook(slug: string): Promise<FbAuthOutcome> {
  return openFacebookAuthPopup(`/api/auth/facebook/start?portal=${encodeURIComponent(slug)}`);
}

/** Commit the chosen ad account(s) of the owner's Facebook grant. */
export async function selectOwnerFacebookAccounts(
  slug: string,
  adAccountIds: string[],
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`/api/p/${encodeURIComponent(slug)}/facebook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "select", adAccountIds }),
    });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    return { ok: res.ok && body.ok === true, error: body.error };
  } catch {
    return { ok: false, error: "Could not reach the connection endpoint." };
  }
}

/** Disconnect the owner's own Facebook account (revokes the grant at Facebook too). */
export async function disconnectOwnerFacebook(slug: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`/api/p/${encodeURIComponent(slug)}/facebook`, {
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
