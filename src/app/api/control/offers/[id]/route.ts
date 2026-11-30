// Control Center — Single offer operations (Admin only).
// GET: Fetch offer with stats
// PATCH: Partial update
// DELETE: Delete offer

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { getOffer, getOfferBySlug, saveOffer, saveDraft, deleteOffer } from "@/lib/offers/store";
import { cleanOfferContent } from "@/lib/offers/content";
import { cleanOfferDesign } from "@/lib/offers/design";
import { windowProblem } from "@/lib/offers/dates";
import { recordAudit } from "@/lib/admin/audit";
import { computeOfferStatus } from "@/lib/offers/status";
import { countSeatsTaken, countResellerClaims } from "@/lib/offers/eligibility";
import type { ResellerOffer } from "@/lib/offers/types";

export const GET = adminRoute(async (request: NextRequest, actor: Actor, context?: { params: Promise<{ id: string }> }) => {
  await connection();
  const { id } = await context!.params;
  const offer = getOffer(id);
  if (!offer) return failure({ error: "Offer not found.", code: "not_found", status: 404 });

  const now = Date.now();
  const seatsTaken = countSeatsTaken(offer.id, now);
  const claimCount = countResellerClaims(offer.id);
  const status = computeOfferStatus(offer, now, seatsTaken);

  return done({
    offer: {
      ...offer,
      computedStatus: status,
      seatsTaken,
      claimCount,
    },
  }, { headers: { "Cache-Control": "no-store" } });
});

export const PATCH = adminRoute(async (request: NextRequest, actor: Actor, context?: { params: Promise<{ id: string }> }) => {
  await connection();
  const { id } = await context!.params;
  const existing = getOffer(id);
  if (!existing) return failure({ error: "Offer not found.", code: "not_found", status: 404 });

  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;

  const patch = r.body as Partial<ResellerOffer> & { draft?: { content?: unknown; design?: unknown } };

  // Edits in progress (the editor saves these as you type): kept as the draft; the public page does not change and the version does not go up.
  if (patch.draft && typeof patch.draft === "object") {
    const saved = saveDraft(id, { content: patch.draft.content ?? existing.draft?.content ?? existing.content, design: patch.draft.design ?? existing.draft?.design ?? existing.design });
    return done({ offer: saved });
  }

  const updated: ResellerOffer = {
    ...existing,
    ...patch,
    id: existing.id, // cannot change id
    slug: patch.slug ? patch.slug.toLowerCase().trim().replace(/[^a-z0-9-]/g, "-") : existing.slug,
    pricing: { ...existing.pricing, ...(patch.pricing ?? {}) },
    audience: {
      ...existing.audience, ...(patch.audience ?? {}),
      type: (["all", "all-expired", "tags", "ids"] as const).find((t) => t === patch.audience?.type) ?? existing.audience.type, // only the four kinds
    },
    limits: { ...existing.limits, ...(patch.limits ?? {}) },
    content: patch.content ? cleanOfferContent(patch.content) : existing.content,
    design: patch.design ? cleanOfferDesign(patch.design) : existing.design,
    draft: existing.draft,
    version: existing.version + 1,
    updatedAt: Date.now(),
  };

  const bad = windowProblem(updated.startsAt, updated.endsAt);
  if (bad) return failure({ error: bad, code: "invalid", status: 400 });
  const taken = getOfferBySlug(updated.slug);
  if (taken && taken.id !== updated.id) return failure({ error: `The address /offer/${updated.slug} is already used by "${taken.name}".`, code: "duplicate", status: 409 });
  const saved = saveOffer(updated, actor);
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "reseller-offer.update", targetType: "reseller-offer", targetId: saved.id, reason: `Updated offer ${saved.name} (/offer/${saved.slug})` });
  return done({ offer: saved });
});

export const DELETE = adminRoute(async (request: NextRequest, actor: Actor, context?: { params: Promise<{ id: string }> }) => {
  await connection();
  const { id } = await context!.params;
  const gone = getOffer(id);
  const ok = deleteOffer(id, actor);
  if (!ok) return failure({ error: "Offer not found.", code: "not_found", status: 404 });
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "reseller-offer.delete", targetType: "reseller-offer", targetId: id, reason: `Deleted offer ${gone?.name ?? id}` });
  return done({ ok: true, deleted: id });
});
