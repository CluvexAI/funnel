// POST /api/social/invite/[token]/bluesky { handle, appPassword } - the client connects Bluesky through the invite link. The App Password is used once and never stored.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { clientIp, done, failure, readJson } from "@/lib/auth/http";
import { connectInviteBluesky } from "@/lib/social/connect";
import { hasInvite } from "@/lib/social/store-content";
import { tooMany } from "@/lib/social/throttle";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ token: string }> };
const probe = async (_request: NextRequest, ctx: Ctx) => { const { token } = await ctx.params; return () => hasInvite(token); };

export const POST = publicRoute(probe, async (request: NextRequest, ctx: Ctx) => {
  await connection();
  // A password is being tried: a brake of 10 attempts in 10 minutes per address.
  if (tooMany(`invite-bsky:${clientIp(request)}`, 10, 600_000)) return failure({ error: "Too many attempts. Try again in a few minutes.", code: "rate_limited", status: 429 });
  const b = await readJson(request);
  if ("blocked" in b) return b.blocked;
  const out = await connectInviteBluesky((await ctx.params).token, b.body.handle, b.body.appPassword);
  return out.ok ? done({ ok: true, connected: out.value.connected }) : failure({ error: out.error, code: out.status === 404 ? "not_found" : "invalid", status: out.status === 404 ? 404 : 400 });
});
