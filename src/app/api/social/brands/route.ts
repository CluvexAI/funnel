// GET /api/social/brands - the workspace's brands (the first visit creates "My brand"). POST - add a brand (a client, or the reseller's own company).
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { createBrand, listBrands } from "@/lib/social/store";
import { respond } from "@/lib/social/http";
import { ownerRoute } from "@/lib/workspace-guard";

export const GET = ownerRoute(async () => {
  await connection();
  return done({ ok: true, brands: listBrands() });
});

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  return respond(createBrand(r.body), "brand");
});
