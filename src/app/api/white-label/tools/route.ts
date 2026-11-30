import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { resolveAccess } from "@/lib/admin/access";
import { done } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { CATEGORIES, WL_CATEGORIES, WL_TOOLS } from "@/lib/white-label/tools";
import { wlContext } from "@/lib/white-label/route-ctx";

// The catalogue with what this reseller may hand on: tools switched off for their own account show as locked.
export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  const c = wlContext(request);
  if (!c.ok) return c.response;
  const a = resolveAccess(c.ctx.ws).tools;
  const tools = WL_TOOLS.map((t) => ({ key: t.key, name: t.name, tagline: t.tagline, category: t.category, accent: t.accent, status: t.status, locked: !t.access.every((s) => a[s] !== false) }));
  return done({ categories: WL_CATEGORIES, tools, businessCategories: CATEGORIES });
}, ["admin", "reseller"]);
