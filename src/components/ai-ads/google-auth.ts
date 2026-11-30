// AI Ads Portal — Google connection (client side). Opens a centered 600x700 popup to our
// /api/auth/google/start endpoint, which redirects to GOOGLE's own sign-in
// (accounts.google.com — the "Choose an account" screen when signed in, or Google's own
// login form inside the popup when not). We never collect, render or imitate a Google
// password or consent screen.

export interface GoogleStatus {
  status: "disconnected" | "token_expired" | "ready";
  reason?: string;
  /** False when GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are not configured — no real dialog can open. */
  configured: boolean;
  /** The connected Gmail address (null when nothing is connected). */
  email: string | null;
  /** Google Ads customer ids discovered via ListAccessibleCustomers. */
  customerIds: string[];
  missingPermissions: string[];
  reauthWindowMinutes: number;
}

export interface GoogleUser {
  /** OIDC `sub`. */
  id: string;
  email: string;
  name: string;
  pictureUrl: string;
}

export interface GoogleCustomer {
  /** Raw customer id ("1234567890") — display with formatCustomerId(). */
  customerId: string;
  descriptiveName: string;
  currencyCode: string;
  timeZone: string;
}

export type GoogleAuthOutcome =
  | {
      ok: true;
      googleUser: GoogleUser;
      customers: GoogleCustomer[];
      /** Set when ListAccessibleCustomers failed (e.g. missing developer token). */
      customersError?: string;
    }
  | {
      ok: false;
      code: "popup_blocked" | "popup_closed" | "auth_error" | "network" | "not_configured";
      reason: string;
      /** e.g. "permission_denied" — lets the UI show which permission and why. */
      googleCode?: string;
      requestedScopes?: string[];
    };

export const NOT_CONFIGURED_MESSAGE =
  "Google is not configured — add GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI to .env.local (see README “Google sign-in”).";

/** Why each scope is needed — shown when a permission is missing or denied. */
export const SCOPE_WHY: Record<string, string> = {
  openid: "required to sign you in with your Google account",
  email: "required to show your Gmail address on the connect screen",
  profile: "required to show your name and profile picture on the connect screen",
  "https://www.googleapis.com/auth/drive":
    "required to attach and manage your Google Drive files (creatives, lead magnets, exports)",
  "https://www.googleapis.com/auth/contacts.readonly":
    "required to read and download your Google contacts for audience matching",
  "https://www.googleapis.com/auth/analytics.readonly":
    "required to read your Google Analytics data for campaign reporting",
  "https://www.googleapis.com/auth/analytics":
    "required to view and manage your Google Analytics data (properties, goals)",
  "https://www.googleapis.com/auth/gmail.send":
    "required to send campaign email on your behalf",
  "https://www.googleapis.com/auth/adwords":
    "required to read and manage your Google Ads accounts and data",
  "https://www.googleapis.com/auth/businesscommunications":
    "required to add, list, edit, verify and launch your Business Communications brands, agents, and locations",
  "https://www.googleapis.com/auth/business.manage":
    "required to manage your Google business listings",
};

export async function fetchGoogleStatus(): Promise<GoogleStatus> {
  try {
    const res = await fetch("/api/google/status", { cache: "no-store" });
    if (!res.ok) throw new Error(`status ${res.status}`);
    return (await res.json()) as GoogleStatus;
  } catch {
    return {
      status: "disconnected",
      reason: "Could not reach the Google status endpoint.",
      configured: false,
      email: null,
      customerIds: [],
      missingPermissions: [],
      reauthWindowMinutes: 15,
    };
  }
}

/** The Google Ads accounts behind the stored grant (cross-browser truth). */
export async function fetchGoogleAccounts(): Promise<GoogleCustomer[]> {
  try {
    const res = await fetch("/api/google/accounts", { cache: "no-store" });
    if (!res.ok) return [];
    const body = (await res.json()) as { customers?: GoogleCustomer[] };
    return Array.isArray(body.customers) ? body.customers : [];
  } catch {
    return [];
  }
}

export async function disconnectGoogle(): Promise<{ ok: boolean; warning?: string }> {
  try {
    const res = await fetch("/api/google/disconnect", { method: "POST" });
    return (await res.json()) as { ok: boolean; warning?: string };
  } catch {
    return { ok: false, warning: "Disconnect request failed." };
  }
}

/**
 * Open the Google sign-in popup (600x700, centered) and wait for the postMessage result.
 * Points at the OAuth start route → Google's own dialog: the standard "Choose an account"
 * screen when signed in, Google's own login form in the popup when not. Owner-portal
 * flows pass `/api/auth/google/start?portal=<slug>` so the grant is filed under the portal.
 * Handles: popup blocker (window.open returns null), user closing the popup early
 * (polled via popup.closed), and strict-origin message verification.
 */
export function openGoogleAuthPopup(startUrl: string = "/api/auth/google/start"): Promise<GoogleAuthOutcome> {
  return new Promise((resolve) => {
    const width = 600;
    const height = 700;
    const left = Math.max(0, window.screenX + (window.outerWidth - width) / 2);
    const top = Math.max(0, window.screenY + (window.outerHeight - height) / 2);
    const features = `popup=yes,width=${width},height=${height},left=${Math.round(left)},top=${Math.round(top)}`;

    // No "noopener": the popup must reach window.opener for the postMessage handoff.
    const popup = window.open(startUrl, "cluvex-google-auth", features);
    if (!popup) {
      resolve({
        ok: false,
        code: "popup_blocked",
        reason: "The browser blocked the Google popup. Allow popups for this site and retry.",
      });
      return;
    }

    let settled = false;
    const cleanup = () => {
      settled = true;
      window.removeEventListener("message", onMessage);
      window.clearInterval(closedPoll);
    };
    const finish = (outcome: GoogleAuthOutcome) => {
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
            googleUser?: GoogleUser;
            customers?: GoogleCustomer[];
            customersError?: string;
            reason?: string;
            code?: string;
            requestedScopes?: string[];
          }
        | null;
      if (!data || typeof data !== "object") return;
      if (data.type === "google-auth-success") {
        finish({
          ok: true,
          googleUser: data.googleUser ?? { id: "", email: "", name: "", pictureUrl: "" },
          customers: data.customers ?? [],
          customersError: data.customersError,
        });
      } else if (data.type === "google-auth-error") {
        finish({
          ok: false,
          code: data.code === "not_configured" ? "not_configured" : "auth_error",
          reason: data.reason ?? "Google sign-in did not complete.",
          googleCode: data.code,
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
          reason: "The Google window was closed before sign-in finished.",
        });
      }
    }, 500);
  });
}

export interface GoogleAuthSession {
  googleUser: GoogleUser;
  customers: GoogleCustomer[];
  /** Set when ListAccessibleCustomers failed (e.g. missing developer token). */
  customersError?: string;
}

export type GoogleAuthenticateResult = { ok: true; session: GoogleAuthSession } | { ok: false; reason: string };

/**
 * The account picker always follows a successful sign-in — that popup is where
 * the Google Ads account gets chosen and connected. An empty (or failed)
 * account discovery must NOT skip it: the picker then explains how to create or
 * grant access to an account instead.
 */
export function sessionFromOutcome(outcome: GoogleAuthOutcome): GoogleAuthenticateResult {
  if (!outcome.ok) return { ok: false, reason: outcome.reason };
  return {
    ok: true,
    session: {
      googleUser: outcome.googleUser,
      customers: outcome.customers,
      customersError: outcome.customersError,
    },
  };
}

/**
 * Authenticate with Google (real "Choose an account" dialog) and return the session. The
 * caller opens the connect setup panel (google-connect-panel.tsx) which picks the Google
 * Ads account(s) — only then is the connection committed. Nothing is connected implicitly.
 */
export async function authenticateGoogle(): Promise<GoogleAuthenticateResult> {
  const status = await fetchGoogleStatus();
  if (!status.configured) return { ok: false, reason: NOT_CONFIGURED_MESSAGE };
  const outcome = await openGoogleAuthPopup();
  return sessionFromOutcome(outcome);
}
