// GET /api/dp/access?token=… — what the buyer's download page shows: the product, the files and what is left of each file's limit.
// The token proves the purchase; a refunded, unpaid or expired order is refused here and at download time.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { checkAccess, getOrder, orderIdOfToken } from "@/lib/digital-products/store";
import { publicRoute } from "@/lib/workspace-guard";

const MESSAGE = { invalid: "This download link isn't valid.", refunded: "This order was refunded, so the download is no longer available.", expired: "This download link has expired. Ask the seller to send a new one.", unpaid: "This order hasn't been paid yet." } as const;

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const a = checkAccess(token);
  const headers = { "Cache-Control": "no-store" };
  if (!a.ok) return NextResponse.json({ ok: false, reason: a.reason, error: MESSAGE[a.reason] }, { status: a.reason === "invalid" ? 404 : 403, headers });
  const { order, product } = a;
  return NextResponse.json({
    ok: true,
    title: product.title, buyerName: order.buyerName, expiresAt: order.expiresAt, maxDownloads: product.delivery.maxDownloads,
    files: product.files.map((f) => ({ id: f.id, name: f.name, size: f.size, ext: f.ext, left: Math.max(0, product.delivery.maxDownloads - (order.downloads[f.id] ?? 0)) })),
  }, { headers });
}

const owning = async (request: NextRequest) => { const id = orderIdOfToken(request.nextUrl.searchParams.get("token")); return () => (id ? getOrder(id) : null); };
export const GET = publicRoute(owning, GET_);
