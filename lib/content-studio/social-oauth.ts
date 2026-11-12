// Content Studio — turns a Facebook / Google sign-in into the list of things the user can post to.
//   Facebook  /me/accounts → Pages (+ the Instagram Professional account linked to each Page)
//   Google    Business Profile accounts → locations
// Posting scopes are requested ONLY for this flow (the shared ads sign-in stays untouched).

import { graphGet } from "@/lib/facebook/graph";
import type { GrantCandidate } from "./social-grants";

/** Meta: publish to Pages, read their Instagram link, publish to Instagram. */
export const FB_SOCIAL_SCOPES = [
  "public_profile",
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
  "instagram_basic",
  "instagram_content_publish",
  "instagram_manage_comments",
  "instagram_manage_insights",
  "business_management",
];

/** Google: identity + Business Profile only (no Ads/Drive/Gmail for a posting grant). */
export const GOOGLE_SOCIAL_SCOPES = ["openid", "email", "profile", "https://www.googleapis.com/auth/business.manage"];

interface PageRow {
  id: string;
  name: string;
  access_token?: string;
  instagram_business_account?: { id: string; username?: string; name?: string };
}

export async function facebookCandidates(userToken: string): Promise<GrantCandidate[]> {
  const out: GrantCandidate[] = [];
  let after = "";
  for (let i = 0; i < 4; i++) {
    const body = (await graphGet("/me/accounts", {
      access_token: userToken,
      fields: "id,name,access_token,instagram_business_account{id,username,name}",
      limit: "100",
      ...(after ? { after } : {}),
    })) as { data?: PageRow[]; paging?: { cursors?: { after?: string }; next?: string } };
    for (const p of body.data ?? []) {
      if (!p.access_token) continue; // no posting rights on this Page
      out.push({ kind: "facebook", id: p.id, label: p.name, sub: "Facebook Page", token: p.access_token, expiresAt: null });
      const ig = p.instagram_business_account;
      if (ig?.id) {
        out.push({ kind: "instagram", id: ig.id, label: ig.username ? `@${ig.username}` : ig.name || ig.id, sub: `Instagram · linked to ${p.name}`, token: p.access_token, expiresAt: null, extra: { pageId: p.id } });
      }
    }
    after = body.paging?.next ? (body.paging.cursors?.after ?? "") : "";
    if (!after) break;
  }
  return out;
}

async function googleJson<T>(url: string, accessToken: string): Promise<T> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(20_000) });
  const body = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(body.error?.message || `Google returned HTTP ${res.status}`);
  return body;
}

export async function gbpCandidates(
  accessToken: string,
  refreshToken: string | null,
  expiresAt: number,
): Promise<{ candidates: GrantCandidate[]; error?: string }> {
  const candidates: GrantCandidate[] = [];
  try {
    const accounts = await googleJson<{ accounts?: { name: string; accountName?: string }[] }>("https://mybusinessaccountmanagement.googleapis.com/v1/accounts?pageSize=20", accessToken);
    for (const acc of (accounts.accounts ?? []).slice(0, 6)) {
      const locs = await googleJson<{ locations?: { name: string; title?: string; storefrontAddress?: { locality?: string; addressLines?: string[] } }[] }>(
        `https://mybusinessbusinessinformation.googleapis.com/v1/${acc.name}/locations?readMask=name,title,storefrontAddress&pageSize=100`,
        accessToken,
      );
      for (const l of locs.locations ?? []) {
        const where = [l.storefrontAddress?.addressLines?.[0], l.storefrontAddress?.locality].filter(Boolean).join(", ");
        candidates.push({
          kind: "gbp",
          id: l.name.startsWith("locations/") ? l.name : `locations/${l.name.split("/").pop()}`,
          label: l.title || l.name,
          sub: where ? `Google Business Profile · ${where}` : "Google Business Profile",
          token: accessToken,
          expiresAt,
          refreshToken: refreshToken ?? undefined,
          extra: { accountId: acc.name },
        });
      }
    }
    return { candidates };
  } catch (e) {
    return { candidates, error: e instanceof Error ? e.message : "Could not list Business Profile locations." };
  }
}

/** Posting scopes; FB_SOCIAL_SCOPES (comma list) lets you drop any your Meta app does not offer. */
export function fbSocialScopes(): string[] {
  const env = process.env.FB_SOCIAL_SCOPES?.split(",").map((x) => x.trim()).filter(Boolean);
  return env && env.length ? env : FB_SOCIAL_SCOPES;
}

/** Facebook Login for Business configuration holding the posting permissions (optional). */
export function fbSocialConfigId(): string | null {
  // Falls back to the app's own FB_CONFIG_ID: its dialog already lists the Page, Instagram and ads permissions.
  return process.env.FB_SOCIAL_CONFIG_ID?.trim() || process.env.FB_CONFIG_ID?.trim() || null;
}
