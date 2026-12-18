// The Offer Generator: three offer ideas for the campaign (POST), and the owner's saved offers (PUT saves one, DELETE ?id= removes one).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { guardCs } from "@/lib/content-studio/guard";
import { getCsDb } from "@/lib/content-studio/store";
import { OFFER_GOALS, generateOffers, type OfferGoal } from "@/lib/content-studio/flyer/offers";
import { defaultCampaign, portalProfile } from "@/lib/content-studio/flyer/portal";
import { deleteOffer, listOffers, saveOffer } from "@/lib/content-studio/flyer/store";
import { clean, cleanCampaign, cleanProfile } from "@/lib/content-studio/flyer/validate";

type Ctx = { params: Promise<{ portalId: string }> };
export const maxDuration = 60;

export async function GET(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.view");
  if (!guard.ok) return guard.response;
  return jsonOk({ offers: listOffers(getCsDb(), portalId) });
}

export async function POST(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.edit");
  if (!guard.ok) return guard.response;
  const b = await readJsonBody<Record<string, unknown>>(request);
  if (!b.ok) return b.response;
  const known = portalProfile(portalId);
  const goal = (OFFER_GOALS as readonly string[]).includes(String(b.body.goal)) ? (b.body.goal as OfferGoal) : "new-customers";
  const ideas = await generateOffers({ profile: cleanProfile(b.body.profile, known.profile), campaign: cleanCampaign(b.body.campaign, defaultCampaign()), goal, catalogue: known.catalogue });
  return jsonOk({ ideas });
}

export async function PUT(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.edit");
  if (!guard.ok) return guard.response;
  const b = await readJsonBody<Record<string, unknown>>(request);
  if (!b.ok) return b.response;
  const o = b.body;
  const headline = clean(o.headline, 80);
  if (!headline) return jsonError("An offer needs a headline.", "bad_request", 400);
  const days = Math.round(Number(o.validDays));
  return jsonOk({ offer: saveOffer(portalId, { headline, subheadline: clean(o.subheadline, 140), offerLine: clean(o.offerLine, 120), discount: clean(o.discount, 40), cta: clean(o.cta, 40), terms: clean(o.terms, 240), validDays: Number.isFinite(days) ? Math.max(1, Math.min(365, days)) : 14 }) });
}

export async function DELETE(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.edit");
  if (!guard.ok) return guard.response;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  return deleteOffer(portalId, id) ? jsonOk({}) : jsonError("That offer was not found.", "not_found", 404);
}
