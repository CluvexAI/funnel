// GET /api/digital-products — the digital products (type "digital") across all client stores, for the agency-wide view.
// A client store's other items (services, menu items, physical goods) belong to that store only: they are managed in its Store Studio under Client Portals and never listed here.
// The signed-in account's own stores only. Read-only: products are edited in each store's Store Studio (owner workspace).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { getPortalsDb } from "@/lib/client-portals/store";
import { currentAgencyId } from "@/lib/client-portals/user";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });

  const db = getPortalsDb();
  // Only this account's own client stores: the agency's, or the reseller's.
  const agencyId = await currentAgencyId();
  const live = new Map(db.portals.filter((p) => p.status !== "deleted" && p.agencyId === agencyId).map((p) => [p.id, p]));
  const products = db.products
    .filter((p) => live.has(p.portalId) && p.type === "digital")
    .map((p) => {
      const portal = live.get(p.portalId)!;
      return {
        id: p.id,
        name: p.name,
        description: p.description,
        price: p.price,
        compareAtPrice: p.compareAtPrice ?? null,
        currency: p.currency,
        type: "digital" as const,
        status: p.status ?? "live",
        source: p.source ?? "manual",
        isAvailable: p.isAvailable,
        stock: p.stock,
        imageUrl: p.imageUrl,
        portalId: portal.id,
        portalName: portal.businessName || `${portal.firstName} ${portal.lastName}`.trim(),
        portalSlug: portal.slug,
        portalStatus: portal.status,
      };
    });
  const portals = [...live.values()].map((p) => ({ id: p.id, name: p.businessName || p.slug, slug: p.slug, status: p.status, productCount: products.filter((x) => x.portalId === p.id).length }));
  return NextResponse.json({ ok: true, products, portals });
}

export const GET = ownerRoute(GET_);
