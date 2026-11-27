// Control Center — Offer quick actions (Admin only).
// POST: { action: "pause" | "resume" | "extend" | "end", hours?: number }

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { getOffer, saveOffer, publishDraft, discardDraft } from "@/lib/offers/store";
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
    case "publish-draft": {
      const out = publishDraft(offer.id, actor, now);
      if (!out) return failure({ error: "There are no draft changes to publish.", code: "no_draft", status: 409 });
      const changed = (a: Record<string, unknown>, b: Record<string, unknown>) => Object.keys(b).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
      const sections = changed(out.before.content as unknown as Record<string, unknown>, out.after.content as unknown as Record<string, unknown>);
      const looks = changed(out.before.design as unknown as Record<string, unknown>, out.after.design as unknown as Record<string, unknown>);
      recordAudit({
        actorId: actor.id, actorEmail: actor.email, action: "reseller-offer.publish", targetType: "reseller-offer", targetId: offer.id,
        reason: `Updated live offer ${offer.name} (/offer/${offer.slug}) to version ${out.after.version}`,
        details: { writingChanged: sections, designChanged: looks, before: { content: Object.fromEntries(sections.map((k) => [k, (out.before.content as unknown as Record<string, unknown>)[k]])), design: Object.fromEntries(looks.map((k) => [k, (out.before.design as unknown as Record<string, unknown>)[k]])) }, after: { content: Object.fromEntries(sections.map((k) => [k, (out.after.content as unknown as Record<string, unknown>)[k]])), design: Object.fromEntries(looks.map((k) => [k, (out.after.design as unknown as Record<string, unknown>)[k]])) } },
      });
      return done({ ok: true, offer: out.after });
    }
    case "discard-draft": {
      const o = discardDraft(offer.id);
      return done({ ok: true, offer: o });
    }
    default:
      return failure({ error: "Unknown action.", code: "invalid_action", status: 400 });
  }
});
