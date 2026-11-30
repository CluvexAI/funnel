// PUT /api/social/platform-keys { platform, id, secret } - an admin saves the developer-app keys of Instagram, TikTok, Pinterest or Threads, so the Socials dialog can open that platform's sign-in.
// DELETE ?platform=... - removes the saved keys. Admin only. The secret is encrypted on the server and never returned.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { recordAudit } from "@/lib/admin/audit";
import { clearKeys, isKeyedPlatform, keyView, saveKeys } from "@/lib/social/app-keys";

export const PUT = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const platform = typeof r.body.platform === "string" ? r.body.platform : "";
  if (!isKeyedPlatform(platform)) return failure({ error: "Unknown platform.", code: "invalid", status: 400 });
  const out = saveKeys(platform, { id: r.body.id, secret: r.body.secret });
  if (!out.ok) return failure({ error: out.error, code: "invalid", status: 400 });
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "social.platform_keys.save", targetType: "social-platform", targetId: platform, reason: "Saved the developer-app keys (secret not logged)." });
  return done({ ok: true, view: keyView(platform) });
});

export const DELETE = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const platform = request.nextUrl.searchParams.get("platform") ?? "";
  if (!isKeyedPlatform(platform)) return failure({ error: "Unknown platform.", code: "invalid", status: 400 });
  clearKeys(platform);
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "social.platform_keys.clear", targetType: "social-platform", targetId: platform, reason: "Removed the saved developer-app keys." });
  return done({ ok: true, view: keyView(platform) });
});
