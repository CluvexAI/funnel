// POST /api/p/:slug/whatsapp — WhatsApp store operations behind the code gate
// (CP-13): connect/disconnect a number, sync the catalog, capture a simulated
// conversation order.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { guardOwner } from "@/lib/client-portals/guard";
import { captureWhatsappOrder, connectWhatsapp, disconnectWhatsapp, syncWhatsappCatalog } from "@/lib/client-portals/whatsapp";
import { ownerWorkspaceData } from "@/lib/client-portals/workspace";
import { mutatePortalsDb } from "@/lib/client-portals/store";

interface WhatsappBody {
  action?: string;
  waNumber?: string;
  wabaId?: string;
  customerName?: string;
  customerPhone?: string;
  items?: { productId: string; qty: number }[];
  fulfillmentType?: "delivery" | "pickup" | "dine_in";
  paymentMethod?: "cod" | "upi" | "link";
  address?: { line1?: string; city?: string; zip?: string };
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;

  const body = await readJsonBody<WhatsappBody>(request);
  if (!body.ok) return body.response;
  const payload = body.body;
  const action = payload.action ?? "";
  const now = Date.now();
  const portalId = guard.portal.id;

  // Every action runs inside one store mutation so results persist.
  let outcome!: { response: Response };
  mutatePortalsDb((db) => {
    switch (action) {
      case "connect": {
        const result = connectWhatsapp(db, {
          portalId,
          waNumber: String(payload.waNumber ?? ""),
          wabaId: payload.wabaId,
          agencyId: guard.portal.agencyId,
          actorId: `owner:${portalId}`,
          now,
        });
        if (!result.ok) {
          outcome = { response: jsonError(result.error, "connect_failed", 400) };
          return;
        }
        outcome = {
          response: NextResponse.json({
            ok: true,
            message: "WhatsApp number connected (Cloud API adapter — simulated credentials).",
            workspace: ownerWorkspaceData(db, db.portals.find((p) => p.id === portalId)!),
          }),
        };
        return;
      }
      case "disconnect": {
        disconnectWhatsapp(db, {
          portalId,
          agencyId: guard.portal.agencyId,
          actorId: `owner:${portalId}`,
          now,
        });
        outcome = {
          response: NextResponse.json({
            ok: true,
            message: "WhatsApp number disconnected.",
            workspace: ownerWorkspaceData(db, db.portals.find((p) => p.id === portalId)!),
          }),
        };
        return;
      }
      case "sync": {
        const result = syncWhatsappCatalog(db, {
          portalId,
          agencyId: guard.portal.agencyId,
          actorId: `owner:${portalId}`,
          now,
        });
        if (!result.ok) {
          outcome = { response: jsonError(result.error, "sync_failed", 400) };
          return;
        }
        outcome = {
          response: NextResponse.json({
            ok: true,
            message: "Catalog synced.",
            results: result.results,
            workspace: ownerWorkspaceData(db, db.portals.find((p) => p.id === portalId)!),
          }),
        };
        return;
      }
      case "order": {
        // End of the WhatsApp conversation flow → order lands in the portal (CP-13).
        const result = captureWhatsappOrder(db, {
          portalId,
          customerName: String(payload.customerName ?? "WhatsApp customer"),
          customerPhone: String(payload.customerPhone ?? ""),
          items: payload.items ?? [],
          fulfillmentType: payload.fulfillmentType ?? "delivery",
          paymentMethod: payload.paymentMethod ?? "cod",
          address: payload.address,
          agencyId: guard.portal.agencyId,
          now,
        });
        if (!result.ok) {
          outcome = { response: jsonError(result.error, "order_failed", 400) };
          return;
        }
        outcome = {
          response: NextResponse.json({
            ok: true,
            message: `Order captured — ₹${result.order.total}`,
            orderId: result.order.id,
            workspace: ownerWorkspaceData(db, db.portals.find((p) => p.id === portalId)!),
          }),
        };
        return;
      }
      default:
        outcome = { response: jsonError("Unknown WhatsApp action.", "bad_request", 400) };
    }
  });
  return outcome.response;
}
