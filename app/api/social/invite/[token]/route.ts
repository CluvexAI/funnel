// The public side of a social connect invite link (no sign-in: the client has no Cluvex account).
// GET - is the link valid, for which brand, and the platforms that can be connected with where each sign-in popup starts. A wrong, used, revoked and expired link all get the same answer,
// and the calls are limited per address. Connecting happens in /grant and /bluesky below; the link is used up by the first successful connection.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { clientIp, done, failure } from "@/lib/auth/http";
import { smInviteKey } from "@/lib/social/oauth-guard";
import { platformSetups, startPath } from "@/lib/social/platform-config";
import { PLATFORMS } from "@/lib/social/shared";
import { hasInvite, resolveInvite } from "@/lib/social/store-content";
import { tooMany } from "@/lib/social/throttle";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ token: string }> };

const probe = async (_request: NextRequest, ctx: Ctx) => { const { token } = await ctx.params; return () => hasInvite(token); };
const NOT_VALID = "This link is not valid. Ask for a new one.";

export const GET = publicRoute(probe, async (request: NextRequest, ctx: Ctx) => {
  await connection();
  if (tooMany(`invite:${clientIp(request)}`, 30, 600_000)) return failure({ error: "Too many attempts. Try again in a few minutes.", code: "rate_limited", status: 429 });
  const r = resolveInvite((await ctx.params).token);
  if (!r.ok) return failure({ error: NOT_VALID, code: "not_found", status: 404 });
  const platforms = platformSetups().map((s) => {
    const info = PLATFORMS.find((p) => p.key === s.key)!;
    return {
      key: s.key, label: info.label, configured: s.configured, variants: s.variants, method: s.key === "bluesky" ? "form" : "popup",
      start: startPath(s.key, smInviteKey(r.inviteId, s.key === "youtube" ? "youtube" : "")),
      startDirect: s.key === "instagram" ? startPath("instagram", smInviteKey(r.inviteId), "direct") : null,
    };
  });
  return done({ ok: true, brandName: r.brandName, platforms });
});
