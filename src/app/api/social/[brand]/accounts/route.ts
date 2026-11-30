// GET /api/social/[brand]/accounts - the brand's connected accounts, with the days left on each connection.
// POST - connect a sandbox (test) account { platform, name? }: nothing is sent to the platform. Real connections come with each platform's publisher.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { connectSandbox, listAccounts } from "@/lib/social/store";
import { publicAccount, respond, unknownBrand } from "@/lib/social/http";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ brand: string }> };

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const brand = (await ctx.params).brand;
  return unknownBrand(brand) ?? done({ ok: true, accounts: listAccounts(brand).map((a) => publicAccount(a)) });
});

export const POST = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const out = connectSandbox((await ctx.params).brand, r.body.platform, r.body.name);
  return out.ok ? done({ ok: true, account: publicAccount(out.value) }) : respond(out, "account");
});
