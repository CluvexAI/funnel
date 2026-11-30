// GET /api/shop/:slug — the PUBLIC shop surface (CP-7). Returns catalog + display
// config only: never orders, customers, owner PII, access codes or admin config.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { buildShopCatalog, movedShop, type ShopCatalog } from "@/lib/client-portals/shop";

export type { ShopCatalog };

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const catalog = buildShopCatalog(slug);
  if (catalog) return NextResponse.json({ ok: true, catalog });

  const redirectTo = movedShop(slug, Date.now());
  if (redirectTo) {
    return NextResponse.json(
      { ok: false, error: "This shop has moved.", code: "moved_permanently", redirectTo },
      { status: 404 },
    );
  }
  return jsonError("Shop not found.", "not_found", 404);
}
