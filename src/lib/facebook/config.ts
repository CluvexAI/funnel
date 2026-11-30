// Facebook Login popup — server configuration. Read from .env.local:
//   FB_APP_ID       — your Facebook App ID (developers.facebook.com)
//   FB_APP_SECRET   — app secret, server-side only, never sent to the browser
//   FB_REDIRECT_URI — must exactly match a Valid OAuth Redirect URI of the app
//   FB_CONFIG_ID    — Facebook Login for Business configuration ID (optional;
//                     when set the dialog uses the business configuration and
//                     no scope parameter is sent)
//   FB_API_VERSION  — Graph/Ads API version used for every Facebook URL (default v26.0)
// The app secret never leaves the server. Nothing here is ever sent to the client.

export interface FacebookConfig {
  appId: string | null;
  appSecret: string | null;
  /** Facebook Login for Business configuration ID (optional). */
  configId: string | null;
  redirectUri: string;
  /** Exact app origin used as the postMessage target — never derived from user input. */
  appOrigin: string;
  /** Re-authentication is considered fresh within this window (minutes). */
  reauthWindowMinutes: number;
  /** Graph/Ads API version for every Facebook URL (FB_API_VERSION, default v26.0). */
  graphVersion: string;
  scopes: string[];
}

const DEFAULT_ORIGIN = "http://localhost:3000";

export function getConfig(): FacebookConfig {
  const appOrigin = (process.env.APP_ORIGIN || DEFAULT_ORIGIN).replace(/\/$/, "");
  return {
    appId: process.env.FB_APP_ID || null,
    appSecret: process.env.FB_APP_SECRET || null,
    configId: process.env.FB_CONFIG_ID || null,
    redirectUri: process.env.FB_REDIRECT_URI || `${appOrigin}/api/auth/facebook/callback`,
    appOrigin,
    reauthWindowMinutes: Number(process.env.FB_REAUTH_WINDOW_MINUTES || 15),
    graphVersion: process.env.FB_API_VERSION || "v26.0",
    scopes: ["public_profile", "email", "ads_management", "ads_read", "business_management", "pages_show_list"],
  };
}

/** Real OAuth is active only when both credentials are configured; otherwise the
 *  UI reports a configuration notice — never a simulated Facebook screen. */
export function isRealOAuth(): boolean {
  const cfg = getConfig();
  return !!(cfg.appId && cfg.appSecret);
}
