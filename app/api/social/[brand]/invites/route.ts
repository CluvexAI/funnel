// GET /api/social/[brand]/invites - the invite links (never their secret part). POST - make a single-use link valid for 7 days; its address is in the answer once.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { createInvite, listInvites } from "@/lib/social/store-content";
import { unknownBrand } from "@/lib/social/http";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ brand: string }> };

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const brand = (await ctx.params).brand;
  return unknownBrand(brand) ?? done({ ok: true, invites: listInvites(brand) });
});

export const POST = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const out = createInvite((await ctx.params).brand);
  if (!out.ok) return failure({ error: out.error, code: out.status === 404 ? "not_found" : out.status === 409 ? "conflict" : "invalid", status: out.status });
  return done({ ok: true, id: out.value.id, expiresAt: out.value.expiresAt, url: `${request.nextUrl.origin}/social-connect/${out.value.token}` });
});
