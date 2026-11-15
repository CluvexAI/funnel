// Control Center — Offer quick actions (Admin only).
// POST: { action: "pause" | "resume" | "extend" | "end", hours?: number }

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { getOffer, saveOffer } from "@/lib/offers/store";
import { recordAudit } from "@/lib/admin/audit";

export const POST = adminRoute(async (request: NextRequest, actor: Actor, context?: { params: Promise<{ id: string }> }) => {
  await connection();
  const { id } = await context!.params;
  const offer = getOffer(id);
  if (!offer) return failure({ error: "Offer not found.", code: "not_found", status: 404 });

  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;

  const action = str(r.body.action);
  const now = Date.now();

  switch (action) {
    case "pause": {
      offer.manuallyPaused = true;
      offer.updatedAt = now;
      saveOffer(offer, actor);
      recordAudit({
        actorId: actor.id,
        actorEmail: actor.email,
        action: "reseller-offer.pause",
        targetType: "reseller-offer",
        targetId: offer.id,
        reason: `Manually paused offer ${offer.name} (${offer.slug})`,
      });
      return done({ ok: true, offer });
    }
    case "resume": {
      offer.manuallyPaused = false;
      offer.enabled = true;
      offer.updatedAt = now;
      saveOffer(offer, actor);
      recordAudit({
        actorId: actor.id,
        actorEmail: actor.email,
        action: "reseller-offer.resume",
        targetType: "reseller-offer",
        targetId: offer.id,
        reason: `Resumed offer ${offer.name} (${offer.slug})`,
      });
      return done({ ok: true, offer });
    }
    case "extend": {
      const hours = typeof r.body.hours === "number" && r.body.hours > 0 ? r.body.hours : 24;
      const baseTime = Math.max(now, offer.endsAt);
      offer.endsAt = baseTime + hours * 3_600_000;
      offer.manuallyPaused = false;
      offer.enabled = true;
      offer.updatedAt = now;
      saveOffer(offer, actor);
      recordAudit({
        actorId: actor.id,
        actorEmail: actor.email,
        action: "reseller-offer.extend",
        targetType: "reseller-offer",
        targetId: offer.id,
        reason: `Extended offer ${offer.name} by ${hours} hours until ${new Date(offer.endsAt).toISOString()}`,
      });
      return done({ ok: true, offer });
    }
    case "end": {
      offer.endsAt = now;
      offer.updatedAt = now;
      saveOffer(offer, actor);
      recordAudit({
        actorId: actor.id,
        actorEmail: actor.email,
        action: "reseller-offer.end",
        targetType: "reseller-offer",
        targetId: offer.id,
        reason: `Ended offer ${offer.name} immediately`,
      });
      return done({ ok: true, offer });
    }
    default:
      return failure({ error: "Unknown action.", code: "invalid_action", status: 400 });
  }
});
