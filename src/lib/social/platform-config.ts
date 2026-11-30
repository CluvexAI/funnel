// Social Media app: which platforms can be connected on THIS server (their app credentials are set) and what each can do once connected.
// The credentials belong to the platform apps the admin registered (Meta, Google, TikTok, Pinterest, Threads): they live in the server environment, never in the repo
// and never in the browser. Resellers only see whether a platform is available; the names of the missing settings are shown to admins only.

import { isRealOAuth } from "@/lib/facebook/config";
import { instagramConfigured } from "@/lib/content-studio/instagram-login";
import { fbSocialConfigId } from "@/lib/content-studio/social-oauth";
import { appKey, type AppKeyName } from "./app-keys";
import { PLATFORMS, type PlatformKey } from "./shared";

export interface PlatformSetup {
  key: PlatformKey;
  /** Can an account be connected here and now? */
  configured: boolean;
  /** Instagram has two ways in; the other platforms have one. */
  variants?: { facebook: boolean; direct: boolean };
  /** The settings still missing (for the admin). */
  missing: string[];
}

const has = (...names: string[]): string[] => names.filter((n) => !appKey(n as AppKeyName));

/** The setup of every platform on this server. */
export function platformSetups(): PlatformSetup[] {
  const fb = isRealOAuth() || !!fbSocialConfigId();
  const igDirect = instagramConfigured();
  const google = has("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REDIRECT_URI");
  const out: Record<PlatformKey, PlatformSetup> = {
    facebook: { key: "facebook", configured: fb, missing: fb ? [] : ["FB_APP_ID", "FB_APP_SECRET", "FB_REDIRECT_URI"] },
    instagram: { key: "instagram", configured: fb || igDirect, variants: { facebook: fb, direct: igDirect }, missing: fb || igDirect ? [] : ["FB_APP_ID, FB_APP_SECRET and FB_REDIRECT_URI (Instagram with Facebook)", "or the Instagram login keys (Direct Instagram)"] },
    gbp: { key: "gbp", configured: google.length === 0, missing: google },
    youtube: { key: "youtube", configured: google.length === 0, missing: google },
    tiktok: { key: "tiktok", configured: has("TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET").length === 0, missing: has("TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET") },
    pinterest: { key: "pinterest", configured: has("PINTEREST_APP_ID", "PINTEREST_APP_SECRET").length === 0, missing: has("PINTEREST_APP_ID", "PINTEREST_APP_SECRET") },
    threads: { key: "threads", configured: has("THREADS_APP_ID", "THREADS_APP_SECRET").length === 0, missing: has("THREADS_APP_ID", "THREADS_APP_SECRET") },
    bluesky: { key: "bluesky", configured: true, missing: [] }, // an app password: nothing to register
  };
  return PLATFORMS.map((p) => out[p.key]);
}

/** Where the sign-in popup starts, for the browser. */
export function startPath(platform: PlatformKey, key: string, variant?: "facebook" | "direct"): string | null {
  const q = `purpose=social&portalId=${encodeURIComponent(key)}`;
  switch (platform) {
    case "facebook": return `/api/auth/facebook/start?${q}`;
    case "instagram": return variant === "direct" ? `/api/auth/instagram/start?${q}` : `/api/auth/facebook/start?${q}`;
    case "gbp": case "youtube": return `/api/auth/google/start?${q}`;
    case "tiktok": case "pinterest": case "threads": return `/api/social/oauth/${platform}/start?${q}`;
    default: return null; // Bluesky has a form, not a popup
  }
}
