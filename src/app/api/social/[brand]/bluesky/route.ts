// POST /api/social/[brand]/bluesky { handle, appPassword } - connect a Bluesky account. The App Password is used once to get tokens and is never stored; only the (encrypted) tokens are kept.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { clientIp, done, failure, readJson } from "@/lib/auth/http";
import { connectBluesky } from "@/lib/social/connect";
import { publicAccount, unknownBrand } from "@/lib/social/http";
import { tooMany } from "@/lib/social/throttle";
import { ownerRoute } from "@/lib/workspace-guard";

export const POST = ownerRoute(async (request: NextRequest, ctx: { params: Promise<{ brand: string }> }) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const brand = (await ctx.params).brand;
  const missing = unknownBrand(brand);
  if (missing) return missing;
  // A password is being tried: a brake of 10 attempts in 10 minutes per address.
  if (tooMany(`bsky:${clientIp(request)}`, 10, 600_000)) return failure({ error: "Too many attempts. Try again in a few minutes.", code: "rate_limited", status: 429 });
  const out = await connectBluesky(brand, r.body.handle, r.body.appPassword);
  return out.ok ? done({ ok: true, account: publicAccount(out.value) }) : failure({ error: out.error, code: "invalid", status: out.status });
});
