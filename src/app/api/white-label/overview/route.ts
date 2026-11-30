import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { getBrand, loginLink, overview } from "@/lib/white-label/service";
import { wlContext } from "@/lib/white-label/route-ctx";

// Stats, the brand and the login link. Answers 200 {enabled:false} while the add-on is off, so the Apps page can show it locked.
export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  const c = wlContext(request, { allowLocked: true });
  if (!c.ok) return c.response;
  if (!c.enabled) return done({ enabled: false });
  const brand = getBrand(c.ctx.ws, c.ctx.name);
  return done({ enabled: true, overview: overview(c.ctx.ws), brand, loginPath: loginLink(brand.slug, "") });
}, ["admin", "reseller"]);
