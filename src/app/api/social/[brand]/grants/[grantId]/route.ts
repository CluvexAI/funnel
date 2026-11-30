// POST /api/social/[brand]/grants/[grantId] { picks: [{ kind, id }] } - after a platform sign-in popup: connect the Pages, profiles, locations, channels or boards the person picked.
// The tokens come from the server-side grant; nothing secret is sent by, or back to, the browser.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { confirmGrant } from "@/lib/social/connect";
import { publicAccount, unknownBrand } from "@/lib/social/http";
import { ownerRoute } from "@/lib/workspace-guard";

export const POST = ownerRoute(async (request: NextRequest, ctx: { params: Promise<{ brand: string; grantId: string }> }) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { brand, grantId } = await ctx.params;
  const missing = unknownBrand(brand);
  if (missing) return missing;
  const picks = Array.isArray(r.body.picks) ? (r.body.picks as { kind?: unknown; id?: unknown }[]).slice(0, 50) : [];
  const out = confirmGrant(brand, grantId, picks);
  if (!out.ok) return failure({ error: out.error, code: out.status === 404 ? "grant_expired" : out.status === 409 ? "conflict" : "invalid", status: out.status === 404 ? 410 : out.status });
  return done({ ok: true, accounts: out.value.accounts.map((a) => publicAccount(a)) });
});
