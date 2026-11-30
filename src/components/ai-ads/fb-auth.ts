// AI Ads Portal — Facebook connection (client side). Opens a centered 600x700 popup to our
// /api/auth/facebook/start endpoint, which redirects to FACEBOOK's own OAuth dialog
// (facebook.com/…/dialog/oauth — the "Continue as …" screen when logged in, or Facebook's
// own login form inside the popup when not). We never collect, render or imitate a
// Facebook password or consent screen.

export interface FacebookStatus {
  status: "disconnected" | "token_expired" | "needs_reauth" | "ready";
  reason?: string;
  adAccountIds: string[];
  missingPermissions: string[];
  reauthWindowMinutes: number;
  /** False when FB_APP_ID / FB_APP_SECRET are not configured — no real dialog can open. */
  configured: boolean;
}

export interface FbAdAccount {
  id: string;
  name: string;
  accountId: string;
  currency: string;
  timezoneName: string;
}

export type FbAuthOutcome =
  | { ok: true; adAccounts: FbAdAccount[]; fbUser?: { id: string; name: string } }
  | {
      ok: false;
      code: "popup_blocked" | "popup_closed" | "auth_error" | "network" | "not_configured";
      reason: string;
      /** e.g. "permission_denied" — lets the UI show which permission and why. */
      fbCode?: string;
      requestedScopes?: string[];
    };

export const NOT_CONFIGURED_MESSAGE =
  "Facebook is not configured — add FB_APP_ID, FB_APP_SECRET and FB_REDIRECT_URI to .env.local (see README “Facebook Login popup”).";

/** Why each scope is needed — shown when a permission is missing or denied. */
export const PERMISSION_WHY: Record<string, string> = {
  public_profile: "required to show your name and profile picture on the connect screen",
  email: "required to contact you about your ads account",
  ads_management: "required to create, pause and edit campaigns",
  ads_read: "required to read performance insights",
  business_management: "required to see your Business Manager ad accounts",
  pages_show_list: "required to pick the Page that runs your ads",
};

export async function fetchFacebookStatus(): Promise<FacebookStatus> {
  try {
    const res = await fetch("/api/facebook/status", { cache: "no-store" });
    if (!res.ok) throw new Error(`status ${res.status}`);
    return (await res.json()) as FacebookStatus;
  } catch {
    return {
      status: "disconnected",
      reason: "Could not reach the Facebook status endpoint.",
      adAccountIds: [],
      missingPermissions: [],
      reauthWindowMinutes: 15,
      configured: false,
    };
  }
}

export async function disconnectFacebook(): Promise<{ ok: boolean; warning?: string }> {
  try {
    const res = await fetch("/api/facebook/disconnect", { method: "POST" });
    return (await res.json()) as { ok: boolean; warning?: string };
  } catch {
    return { ok: false, warning: "Disconnect request failed." };
  }
}

/**
 * Open the Facebook Login popup (600x700, centered) and wait for the postMessage result.
 * Points at the OAuth start route → Facebook's own dialog: the standard "Continue as …"
 * Login screen when logged in, Facebook's own login form in the popup when not. No
 * auth_type=reauthenticate — the normal dialog is always used. Owner-portal flows pass
 * `/api/auth/facebook/start?portal=<slug>` so the grant is filed under the portal.
 * Handles: popup blocker (window.open returns null), user closing the popup early
 * (polled via popup.closed), and strict-origin message verification.
 */
export function openFacebookAuthPopup(startUrl: string = "/api/auth/facebook/start"): Promise<FbAuthOutcome> {
  return new Promise((resolve) => {
    const width = 600;
    const height = 700;
    const left = Math.max(0, window.screenX + (window.outerWidth - width) / 2);
    const top = Math.max(0, window.screenY + (window.outerHeight - height) / 2);
    const features = `popup=yes,width=${width},height=${height},left=${Math.round(left)},top=${Math.round(top)}`;

    // No "noopener": the popup must reach window.opener for the postMessage handoff.
    const popup = window.open(startUrl, "cluvex-fb-auth", features);
    if (!popup) {
      resolve({
        ok: false,
        code: "popup_blocked",
        reason: "The browser blocked the Facebook popup. Allow popups for this site and retry.",
      });
      return;
    }

    let settled = false;
    const cleanup = () => {
      settled = true;
      window.removeEventListener("message", onMessage);
      window.clearInterval(closedPoll);
    };
    const finish = (outcome: FbAuthOutcome) => {
      if (settled) return;
      cleanup();
      try {
        if (!popup.closed) popup.close();
      } catch {
        /* ignore */
      }
      resolve(outcome);
    };

    const onMessage = (event: MessageEvent) => {
      // Strict origin check — only messages from our own origin are accepted.
      if (event.origin !== window.location.origin) return;
      const data = event.data as
        | {
            type?: string;
            adAccounts?: FbAdAccount[];
            reason?: string;
            code?: string;
            requestedScopes?: string[];
            fbUser?: { id: string; name: string };
          }
        | null;
      if (!data || typeof data !== "object") return;
      if (data.type === "fb-auth-success") {
        finish({ ok: true, adAccounts: data.adAccounts ?? [], fbUser: data.fbUser });
      } else if (data.type === "fb-auth-error") {
        finish({
          ok: false,
          code: data.code === "not_configured" ? "not_configured" : "auth_error",
          reason: data.reason ?? "Facebook sign-in did not complete.",
          fbCode: data.code,
          requestedScopes: data.requestedScopes,
        });
      }
    };
    window.addEventListener("message", onMessage);

    // User closed the popup without finishing → reset the button state.
    const closedPoll = window.setInterval(() => {
      if (popup.closed) {
        finish({
          ok: false,
          code: "popup_closed",
          reason: "The Facebook window was closed before sign-in finished.",
        });
      }
    }, 500);
  });
}

export interface FbAuthSession {
  adAccounts: FbAdAccount[];
  fbUser?: { id: string; name: string };
}

export type FbAuthenticateResult = { ok: true; session: FbAuthSession } | { ok: false; reason: string };

/**
 * Authenticate with Facebook (real Login dialog) and return the session. The caller opens
 * the connect setup panel (fb-connect-panel.tsx) which picks the Meta ad account, the
 * campaigns to sync and the Facebook Page — only then is the connection committed. Nothing
 * is connected implicitly.
 */
export async function authenticateFacebook(): Promise<FbAuthenticateResult> {
  const status = await fetchFacebookStatus();
  if (!status.configured) return { ok: false, reason: NOT_CONFIGURED_MESSAGE };
  const outcome = await openFacebookAuthPopup();
  if (!outcome.ok) return { ok: false, reason: outcome.reason };
  if (!outcome.adAccounts.length) {
    return {
      ok: false,
      reason: "Facebook connected, but no ad account was found — create one in Meta Business Manager.",
    };
  }
  return { ok: true, session: { adAccounts: outcome.adAccounts, fbUser: outcome.fbUser } };
}

/** Live Graph data for the setup panel: profile, Pages (/me/accounts) and ad accounts. */
export interface FbPageInfo {
  id: string;
  name: string;
  category: string;
  pictureUrl: string;
  tasks: string[];
}

export interface FbSyncCampaign {
  id: string;
  name: string;
  status: string;
  effectiveStatus: string;
  objective: string;
  dailyBudget: number | null;
  /** Meta created_time / updated_time, epoch ms (null when absent). */
  createdAt: number | null;
  updatedAt: number | null;
}

export interface FbConnectData {
  profile: { id: string; name: string; pictureUrl: string };
  pages: FbPageInfo[];
  adAccounts: FbAdAccount[];
  /** Existing campaigns per ad account (Graph id → campaigns). */
  campaigns: Record<string, FbSyncCampaign[]>;
}

export async function fetchConnectData(): Promise<
  { ok: true; data: FbConnectData } | { ok: false; reason: string; code?: string }
> {
  try {
    const res = await fetch("/api/facebook/connect-data", { cache: "no-store" });
    const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string } & Partial<FbConnectData>;
    if (!res.ok) return { ok: false, reason: body.error ?? `Could not load Facebook data (status ${res.status}).`, code: body.code };
    return {
      ok: true,
      data: {
        profile: body.profile ?? { id: "", name: "", pictureUrl: "" },
        pages: body.pages ?? [],
        adAccounts: body.adAccounts ?? [],
        campaigns: body.campaigns ?? {},
      },
    };
  } catch {
    return { ok: false, reason: "Could not reach the Facebook connect-data endpoint." };
  }
}

/** Campaigns of one ad account for the "which campaigns to sync" picker. */
export async function fetchAccountCampaigns(
  accountId: string,
): Promise<{ ok: true; campaigns: FbSyncCampaign[] } | { ok: false; reason: string; code?: string }> {
  try {
    const res = await fetch(`/api/facebook/campaigns?account=${encodeURIComponent(accountId)}`, { cache: "no-store" });
    const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string; campaigns?: FbSyncCampaign[] };
    if (!res.ok) return { ok: false, reason: body.error ?? `Could not load campaigns (status ${res.status}).`, code: body.code };
    return { ok: true, campaigns: body.campaigns ?? [] };
  } catch {
    return { ok: false, reason: "Could not reach the Facebook campaigns endpoint." };
  }
}
