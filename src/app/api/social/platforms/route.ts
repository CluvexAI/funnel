// GET /api/social/platforms?brand=<id> - for each platform: can an account be connected here (its app credentials are set), what it can do once connected, and where the sign-in popup starts.
// The names of missing settings are shown to admins only.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { currentWorkspace } from "@/lib/workspace-context";
import { smGrantKey } from "@/lib/social/oauth-guard";
import { platformSetups, startPath } from "@/lib/social/platform-config";
import { PLATFORMS } from "@/lib/social/shared";
import { callbackUrl, SIMPLE_PROVIDERS } from "@/lib/social/oauth-more";
import { instagramConfig } from "@/lib/content-studio/instagram-login";
import { KEYED_PLATFORMS, isKeyedPlatform, keyView } from "@/lib/social/app-keys";
import { ownerRoute } from "@/lib/workspace-guard";

export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  const admin = guard(request, ["admin"]).ok;
  const brand = (request.nextUrl.searchParams.get("brand") ?? "").slice(0, 100);
  const ws = currentWorkspace();
  const platforms = platformSetups().map((s) => {
    const info = PLATFORMS.find((p) => p.key === s.key)!;
    const key = smGrantKey(ws, brand, s.key === "youtube" ? "youtube" : "");
    return {
      key: s.key, label: info.label, configured: s.configured, variants: s.variants,
      publish: info.publish, comments: info.comments, insights: info.insights, method: s.key === "bluesky" ? "form" : "popup",
      start: brand ? startPath(s.key, key) : null,
      startDirect: s.key === "instagram" && brand ? startPath("instagram", key, "direct") : null,
      ...(admin ? {
        missing: s.missing,
        redirect: (SIMPLE_PROVIDERS as readonly string[]).includes(s.key) ? callbackUrl(s.key as (typeof SIMPLE_PROVIDERS)[number]) : s.key === "instagram" ? instagramConfig().redirectUri : undefined,
        keys: isKeyedPlatform(s.key) ? { ...KEYED_PLATFORMS[s.key], id: undefined, secret: undefined, ...keyView(s.key) } : undefined,
      } : {}),
    };
  });
  return done({ ok: true, platforms }, { headers: { "Cache-Control": "no-store" } });
});
