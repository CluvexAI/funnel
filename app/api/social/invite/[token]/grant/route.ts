// POST /api/social/invite/[token]/grant { grantId, picks } - the client finished a platform sign-in through the invite link: connect what they picked to the brand. The link is then used up.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { clientIp, done, failure, readJson } from "@/lib/auth/http";
import { confirmInviteGrant } from "@/lib/social/connect";
import { hasInvite } from "@/lib/social/store-content";
import { tooMany } from "@/lib/social/throttle";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ token: string }> };
const probe = async (_request: NextRequest, ctx: Ctx) => { const { token } = await ctx.params; return () => hasInvite(token); };

export const POST = publicRoute(probe, async (request: NextRequest, ctx: Ctx) => {
  await connection();
  if (tooMany(`invite:${clientIp(request)}`, 30, 600_000)) return failure({ error: "Too many attempts. Try again in a few minutes.", code: "rate_limited", status: 429 });
  const b = await readJson(request);
  if ("blocked" in b) return b.blocked;
  const picks = Array.isArray(b.body.picks) ? (b.body.picks as { kind?: unknown; id?: unknown }[]).slice(0, 50) : [];
  const out = confirmInviteGrant((await ctx.params).token, String(b.body.grantId ?? ""), picks);
  // The accounts are not echoed back: the client only needs to know it worked.
  return out.ok ? done({ ok: true, connected: out.value.connected }) : failure({ error: out.error, code: out.status === 404 ? "not_found" : "invalid", status: out.status === 404 ? 404 : 400 });
});
