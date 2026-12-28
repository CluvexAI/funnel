// Google sign-in popup — server configuration. Read from .env.local:
//   GOOGLE_CLIENT_ID            — OAuth client ID (Google Cloud Console → APIs & Services → Credentials)
//   GOOGLE_CLIENT_SECRET        — client secret, server-side only, never sent to the browser
//   GOOGLE_REDIRECT_URI         — must exactly match an Authorized redirect URI of the OAuth client
//   GOOGLE_ADS_DEVELOPER_TOKEN  — optional Google Ads API developer token (sent as the
//                                 `developer-token` header when set; access levels now attach
//                                 to the Cloud project, so the header may be unnecessary)
//   GOOGLE_ADS_API_VERSION      — Google Ads API version for every Ads call (default v26)
// The client secret never leaves the server. Nothing here is ever sent to the client.

export interface GoogleConfig {
  clientId: string | null;
  clientSecret: string | null;
  redirectUri: string;
  /** Exact app origin used as the postMessage target — never derived from user input. */
  appOrigin: string;
  /** Re-authentication is considered fresh within this window (minutes). */
  reauthWindowMinutes: number;
  /** Google Ads API version for every Google Ads URL (GOOGLE_ADS_API_VERSION, default v26). */
  apiVersion: string;
  /** Sent as the `developer-token` header on Google Ads API calls when set. */
  developerToken: string | null;
  scopes: string[];
}

const DEFAULT_ORIGIN = "http://localhost:3000";

/**
 * Scopes requested on Google's consent screen, in consent-screen order: the
 * identity trio first, then every product area the portal works with (Drive,
 * Contacts, Analytics, Gmail, Google Ads, Business Communications, business
 * listings).
 */
export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  // "See, edit, create, and delete all of your Google Drive files."
  "https://www.googleapis.com/auth/drive",
  // "See and download your contacts."
  "https://www.googleapis.com/auth/contacts.readonly",
  // "See and download your Google Analytics data."
  "https://www.googleapis.com/auth/analytics.readonly",
  // "View and manage your Google Analytics data."
  "https://www.googleapis.com/auth/analytics",
  // "Send email on your behalf."
  "https://www.googleapis.com/auth/gmail.send",
  // "See, edit, create, and delete your Google Ads accounts and data."
  "https://www.googleapis.com/auth/adwords",
  // "Add, list, edit, verify, and launch your Business Communications brands, agents, and locations."
  "https://www.googleapis.com/auth/businesscommunications",
  // "See, edit, create, and delete your Google business listings."
  "https://www.googleapis.com/auth/business.manage",
  // "View Search Console data for your verified sites." Read only: the SEO, AEO & GEO tool reads clicks, impressions and positions, nothing else.
  "https://www.googleapis.com/auth/webmasters.readonly",
];

/** Scopes the portal actually needs — reported when one was denied or missing. */
// Search Console is asked for on the consent screen but is not required: a connection made before it existed keeps working, and only the Search Console features ask to reconnect.
export const REQUIRED_SCOPES = GOOGLE_SCOPES.filter((s) => s !== "openid" && s !== "profile" && s !== "https://www.googleapis.com/auth/webmasters.readonly");

export function getConfig(): GoogleConfig {
  const appOrigin = (process.env.APP_ORIGIN || DEFAULT_ORIGIN).replace(/\/$/, "");
  return {
    clientId: process.env.GOOGLE_CLIENT_ID || null,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || null,
    redirectUri: process.env.GOOGLE_REDIRECT_URI || `${appOrigin}/api/auth/google/callback`,
    appOrigin,
    reauthWindowMinutes: Number(process.env.GOOGLE_REAUTH_WINDOW_MINUTES || 15),
    apiVersion: process.env.GOOGLE_ADS_API_VERSION || "v26",
    developerToken: process.env.GOOGLE_ADS_DEVELOPER_TOKEN || null,
    scopes: [...GOOGLE_SCOPES],
  };
}

/** Real OAuth is active only when both credentials are configured; otherwise the
 *  UI reports a configuration notice — never a simulated Google screen. */
export function isRealOAuth(): boolean {
  const cfg = getConfig();
  return !!(cfg.clientId && cfg.clientSecret);
}
