// Flyer Studio: list a portal's flyers (with what the portal already knows) and start a new one.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { guardCs } from "@/lib/content-studio/guard";
import { getCsDb } from "@/lib/content-studio/store";
import { defaultCampaign, defaultDesign, portalProfile } from "@/lib/content-studio/flyer/portal";
import { createFlyer, listFlyers, listOffers } from "@/lib/content-studio/flyer/store";
import { clean, cleanCampaign, cleanDesign, cleanProfile } from "@/lib/content-studio/flyer/validate";

type Ctx = { params: Promise<{ portalId: string }> };

export async function GET(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.view");
  if (!guard.ok) return guard.response;
  const db = getCsDb();
  const known = portalProfile(portalId);
  return jsonOk({ flyers: listFlyers(db, portalId).map(({ variants, ...f }) => ({ ...f, variantCount: variants.length })), offers: listOffers(db, portalId), defaults: { profile: known.profile, catalogue: known.catalogue, campaign: defaultCampaign(), design: defaultDesign() } });
}

export async function POST(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.edit");
  if (!guard.ok) return guard.response;
  const b = await readJsonBody<Record<string, unknown>>(request);
  if (!b.ok) return b.response;
  const known = portalProfile(portalId);
  if (!known.found) return jsonError("That client was not found.", "not_found", 404);
  const profile = cleanProfile(b.body.profile, known.profile);
  const campaign = cleanCampaign(b.body.campaign, defaultCampaign());
  const design = cleanDesign(b.body.design, defaultDesign());
  const name = clean(b.body.name, 80) || campaign.title || `${profile.businessName} flyer`;
  const r = createFlyer(portalId, { name, profile, campaign, design });
  if (!r.ok) return jsonError("This client has reached the limit of 60 flyers. Delete one to start another.", "limit", 409);
  return jsonOk({ flyer: r.project });
}
