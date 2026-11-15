// Control Center — Single offer operations (Admin only).
// GET: Fetch offer with stats
// PATCH: Partial update
// DELETE: Delete offer

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { getOffer, saveOffer, deleteOffer } from "@/lib/offers/store";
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

  const patch = r.body as Partial<ResellerOffer>;
  const updated: ResellerOffer = {
    ...existing,
    ...patch,
    id: existing.id, // cannot change id
    slug: patch.slug ? patch.slug.toLowerCase().trim().replace(/[^a-z0-9-]/g, "-") : existing.slug,
    pricing: {
      ...existing.pricing,
      ...(patch.pricing ?? {}),
    },
    audience: {
      ...existing.audience,
      ...(patch.audience ?? {}),
    },
    limits: {
      ...existing.limits,
      ...(patch.limits ?? {}),
    },
    content: {
      ...existing.content,
      ...(patch.content ?? {}),
    },
    version: existing.version + 1,
    updatedAt: Date.now(),
  };

  const saved = saveOffer(updated, actor);
  return done({ offer: saved });
});

export const DELETE = adminRoute(async (request: NextRequest, actor: Actor, context?: { params: Promise<{ id: string }> }) => {
  await connection();
  const { id } = await context!.params;
  const ok = deleteOffer(id, actor);
  if (!ok) return failure({ error: "Offer not found.", code: "not_found", status: 404 });
  return done({ ok: true, deleted: id });
});
