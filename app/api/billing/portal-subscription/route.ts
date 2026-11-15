// POST /api/billing/portal-subscription — pay a client portal's subscription with money, to the platform account. The same steps as
// /api/billing/reseller-subscription, with {portalId}. The portal must belong to the caller's workspace (another workspace's portal is
// "not found"). Build Credits still work as before (POST /api/client-portals/:id/pay); this is the direct-payment alternative.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure, readJson, str } from "@/lib/auth/http";
import { handleSubscriptionCall } from "@/lib/payments/subscription-api";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const ws = currentWorkspace();
  if (!ws) return failure({ error: "The agency account doesn't pay for portal subscriptions.", code: "not_metered", status: 400 });
  const portalId = str(r.body.portalId);
  if (!portalId) return failure({ error: "Choose a portal.", code: "invalid", status: 400 });
  return handleSubscriptionCall({ purpose: "portal_subscription", subjectId: portalId, ws, origin: request.nextUrl.origin, body: r.body });
}

export const POST = ownerRoute(POST_);
