import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { recordAudit } from "@/lib/admin/audit";
import { ownerRoute } from "@/lib/workspace-guard";
import { getBrand, saveBrand } from "@/lib/white-label/service";
import { wlContext } from "@/lib/white-label/route-ctx";

export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  const c = wlContext(request);
  if (!c.ok) return c.response;
  return done({ brand: getBrand(c.ctx.ws, c.ctx.name) });
}, ["admin", "reseller"]);

export const PUT = ownerRoute(async (request: NextRequest) => {
  await connection();
  const c = wlContext(request);
  if (!c.ok) return c.response;
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const out = saveBrand(c.ctx.ws, c.ctx.name, r.body);
  if (!out.ok) return failure(out);
  recordAudit({ actorId: c.ctx.ws, actorEmail: c.ctx.email, action: "wl.brand.update", targetType: "wl-brand", targetId: c.ctx.ws, reason: "Brand updated", details: { slug: out.brand.slug } });
  return done({ brand: out.brand });
}, ["admin", "reseller"]);
