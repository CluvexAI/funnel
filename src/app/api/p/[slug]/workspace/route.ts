// GET/PATCH /api/p/:slug/workspace — the owner workspace API (CP-12, §10).
// Everything behind the code gate: profile, catalog, orders, customers, settings and
// the owner's own access-code change. PATCH addresses one `section` per call.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { readJsonBody } from "@/lib/client-portals/api-helpers";
import { setInquiryStatus } from "@/lib/client-portals/inquiries";
import { changeCode, setExclusiveControl } from "@/lib/client-portals/lifecycle";
import {
  applyProfilePatch,
  applySettingsPatch,
  ownerWorkspaceData,
  publishDrafts,
  removeCatalogItem,
  transitionOrder,
  upsertCategory,
  upsertProduct,
  type ProductInput,
  type ProfilePatch,
} from "@/lib/client-portals/workspace";
import { mutatePortalsDb } from "@/lib/client-portals/store";
import { patchPortal } from "@/lib/client-portals/creation";
import type { InquiryStatus, OrderStatus, PortalSettings } from "@/lib/client-portals/types";
import { guardOwner } from "@/lib/client-portals/guard";
import { pwywError } from "@/lib/client-portals/pwyw";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;
  return NextResponse.json({
    ok: true,
    workspace: ownerWorkspaceData(guard.db, guard.portal),
  });
}

interface PatchBody {
  section?: string;
  profile?: ProfilePatch;
  settings?: Partial<PortalSettings>;
  product?: ProductInput;
  productId?: string;
  category?: { id?: string; name: string; position?: number };
  categoryId?: string;
  order?: { id: string; to: OrderStatus };
  inquiry?: { id: string; to: InquiryStatus };
  newCode?: string;
  exclusive?: boolean;
  slug?: string;
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;

  const body = await readJsonBody<PatchBody>(request);
  if (!body.ok) return body.response;
  const { section } = body.body;

  let message = "Saved.";
  let code: string | undefined;
  let failed = false;

  mutatePortalsDb((db) => {
    const portal = db.portals.find((p) => p.id === guard.portal.id);
    if (!portal) return;

    switch (section) {
      case "profile": {
        applyProfilePatch(portal, body.ok ? (body.body.profile ?? {}) : {});
        message = "Profile updated.";
        break;
      }
      case "settings": {
        const settings = db.settings.find((s) => s.portalId === portal.id);
        if (settings) applySettingsPatch(settings, body.ok ? (body.body.settings ?? {}) : {});
        message = "Settings updated.";
        break;
      }
      case "products": {
        const payload = body.ok ? body.body : {};
        if (payload.productId) {
          removeCatalogItem(db, portal.id, payload.productId, "product");
          message = "Item removed.";
        } else if (payload.product) {
          const bad = pwywError(payload.product.payWhatYouWant);
          if (bad) { failed = true; message = bad; break; }
          upsertProduct(db, portal.id, payload.product);
          message = "Item saved.";
        }
        break;
      }
      case "categories": {
        const payload = body.ok ? body.body : {};
        if (payload.categoryId) {
          removeCatalogItem(db, portal.id, payload.categoryId, "category");
          message = "Category removed.";
        } else if (payload.category) {
          upsertCategory(db, portal.id, payload.category);
          message = "Category saved.";
        }
        break;
      }
      case "orders": {
        const order = body.ok ? body.body.order : undefined;
        if (order) {
          const result = transitionOrder(db, order.id, order.to, Date.now());
          if (result.ok) message = `Order marked ${order.to}.`;
          else {
            message = result.error;
            failed = true;
          }
        }
        break;
      }
      case "inquiries": {
        const q = body.ok ? body.body.inquiry : undefined;
        if (q) {
          const result = setInquiryStatus(db, portal.id, q.id, q.to);
          if (result.ok) message = `Enquiry marked ${q.to}.`;
          else {
            message = result.error;
            failed = true;
          }
        }
        break;
      }
      case "code": {
        // First-login prompt: the owner sets their own code (CP-3 rules apply).
        const result = changeCode(db, {
          portalId: portal.id,
          newCode: body.ok ? body.body.newCode : undefined,
          actorType: "owner",
          actorId: `owner:${portal.id}`,
          now: Date.now(),
        });
        if (result.ok) {
          code = result.code;
          message = "Your access code was changed. All other sessions were signed out.";
        } else {
          message = result.error;
          failed = true;
        }
        break;
      }
      case "exclusive": {
        setExclusiveControl(db, {
          portalId: portal.id,
          exclusive: Boolean(body.ok ? body.body.exclusive : false),
          actorId: `owner:${portal.id}`,
          now: Date.now(),
        });
        message = "Access-control preference saved.";
        break;
      }
      case "publish": {
        // "Save & Publish" — drafts (AI items) go live for buyers.
        const published = publishDrafts(db, portal.id);
        message = published > 0 ? `${published} draft item(s) published.` : "Everything was already live.";
        break;
      }
      case "slug": {
        // Owner-side link rename (Store Studio → Your Slug). Renaming keeps the
        // old link redirecting to the new one for 90 days (CP-2), exactly like
        // the agency-side rename.
        const next = typeof body.body.slug === "string" ? body.body.slug.trim().toLowerCase() : "";
        const result = patchPortal(db, portal.id, { slug: next }, Date.now());
        if (result.ok) {
          message = "Link name updated. Your old link keeps redirecting for 90 days.";
        } else {
          message = result.errors[0] || "Could not update the link name.";
          failed = true;
        }
        break;
      }
      default:
        message = "Unknown section.";
        failed = true;
    }
  });

  const fresh = guardOwner(request, slug);
  return NextResponse.json({
    ok: !failed,
    error: failed ? message : undefined,
    message,
    code,
    workspace: fresh.ok ? ownerWorkspaceData(fresh.db, fresh.portal) : null,
  });
}
