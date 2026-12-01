// POST /api/control/offers/renewal { offerId } (admin only): marks the reseller offer whose price, term and credits the "Renew your reseller account" window uses.
// An empty offerId clears it (the membership price is used again).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { recordAudit } from "@/lib/admin/audit";
import { getOffer } from "@/lib/offers/store";
import { getRenewalOfferId, setRenewalOfferId } from "@/lib/payments/platform";

export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const id = str(r.body.offerId).trim();
  const offer = id ? getOffer(id) : null;
  if (id && !offer) return failure({ error: "That offer no longer exists.", code: "not_found", status: 404 });
  const before = getRenewalOfferId();
  setRenewalOfferId(id);
  recordAudit({
    actorId: actor.id, actorEmail: actor.email, action: "reseller-offer.renewal", targetType: "reseller-offer", targetId: id || before || "none",
    reason: id ? `"${offer!.name}" is now the renewal offer` : "Renewal offer cleared", details: { before, after: id },
  });
  return done({ renewalOfferId: id });
});
