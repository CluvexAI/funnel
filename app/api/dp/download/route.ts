// GET /api/dp/download?token=…&file=… — hands over one file of a paid order.
// Checks the token, the order's state and expiry and the per-file download limit, then streams the bytes (or redirects to a
// one-minute signed storage URL). The stored object name is never shown to the browser.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { makeLimiter } from "@/lib/client-portals/rate-limit";
import { openDeliverable } from "@/lib/digital-products/files";
import { DELIVERABLE_MIME } from "@/lib/digital-products/shared";
import { checkAccess, getOrder, orderIdOfToken, useDownload } from "@/lib/digital-products/store";
import { publicRoute } from "@/lib/workspace-guard";

const limit = makeLimiter(30, 10 * 60_000);
const plain = (error: string, status: number) => new Response(error, { status, headers: { "Cache-Control": "no-store" } });

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
  if (!limit(ip).ok) return plain("Too many downloads. Please wait a few minutes.", 429);
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const a = checkAccess(token);
  if (!a.ok) return plain(a.reason === "refunded" ? "This order was refunded." : a.reason === "expired" ? "This download link has expired." : "This download link isn't valid.", a.reason === "invalid" ? 404 : 403);
  const file = a.product.files.find((f) => f.id === request.nextUrl.searchParams.get("file"));
  if (!file) return plain("File not found.", 404);
  const delivery = await openDeliverable(file.storedName);
  if (!delivery) return plain("This file isn't available right now. Please contact the seller.", 503);
  if (!useDownload(a.order.id, file.id, a.product.delivery.maxDownloads)) return plain("You've reached the download limit for this file.", 403);
  if (delivery.kind === "redirect") return NextResponse.redirect(delivery.url, { status: 302, headers: { "Cache-Control": "no-store" } });
  const name = file.name.replace(/["\r\n]/g, "");
  return new Response(new Uint8Array(delivery.bytes), {
    headers: {
      "Content-Type": DELIVERABLE_MIME[file.ext] ?? "application/octet-stream",
      "Content-Disposition": `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Content-Length": String(delivery.bytes.byteLength),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

const owning = async (request: NextRequest) => { const id = orderIdOfToken(request.nextUrl.searchParams.get("token")); return () => (id ? getOrder(id) : null); };
export const GET = publicRoute(owning, GET_);
