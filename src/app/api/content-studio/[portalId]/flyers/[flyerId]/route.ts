// One flyer: read it (the page polls this while it is generating), change its brief, delete it.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { guardCs } from "@/lib/content-studio/guard";
import { getCsDb } from "@/lib/content-studio/store";
import { changeFlyer, deleteFlyer, findFlyer } from "@/lib/content-studio/flyer/store";
import { clean, cleanCampaign, cleanDesign, cleanProfile } from "@/lib/content-studio/flyer/validate";
import { STALE_JOB_MS } from "@/lib/content-studio/flyer/jobs";

type Ctx = { params: Promise<{ portalId: string; flyerId: string }> };

export async function GET(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { portalId, flyerId } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.view");
  if (!guard.ok) return guard.response;
  const f = findFlyer(getCsDb(), flyerId, portalId);
  if (!f) return jsonError("That flyer was not found.", "not_found", 404);
  // A run that never reported back (the server restarted) must not leave the page waiting for ever.
  const stuck = f.status === "generating" && f.job && Date.now() - f.job.at > STALE_JOB_MS;
  return jsonOk({ flyer: stuck ? { ...f, status: f.variants.length ? "ready" : "failed", error: "That run did not finish. Start it again." } : f });
}

export async function PATCH(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { portalId, flyerId } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.edit");
  if (!guard.ok) return guard.response;
  const b = await readJsonBody<Record<string, unknown>>(request);
  if (!b.ok) return b.response;
  const rev = Number(b.body.baseRev);
  const r = changeFlyer(portalId, flyerId, Number.isFinite(rev) ? rev : null, (p) => {
    if (typeof b.body.name === "string" && clean(b.body.name, 80)) p.name = clean(b.body.name, 80);
    if (b.body.profile) p.profile = cleanProfile(b.body.profile, p.profile);
    if (b.body.campaign) p.campaign = cleanCampaign(b.body.campaign, p.campaign);
    if (b.body.design) p.design = cleanDesign(b.body.design, p.design);
  }, { action: "flyer.updated", after: { fields: Object.keys(b.body).filter((k) => k !== "baseRev") } });
  if (r.ok) return jsonOk({ flyer: r.project });
  if (r.reason === "conflict") return jsonError("This flyer was changed somewhere else. Reload to see the latest.", "conflict", 409);
  return jsonError("That flyer was not found.", "not_found", 404);
}

export async function DELETE(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { portalId, flyerId } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.edit");
  if (!guard.ok) return guard.response;
  return deleteFlyer(portalId, flyerId) ? jsonOk({}) : jsonError("That flyer was not found.", "not_found", 404);
}
