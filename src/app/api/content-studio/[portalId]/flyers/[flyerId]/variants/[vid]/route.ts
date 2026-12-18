// One variation: save the editor's changes (PUT), star or un-star it (PATCH), duplicate it (POST), delete it (DELETE).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { guardCs } from "@/lib/content-studio/guard";
import { recheckFlyer } from "@/lib/content-studio/flyer/evaluate";
import { duplicateVariant, readFlyer, removeVariant, saveSpec, setFavourite, setQuality } from "@/lib/content-studio/flyer/store";
import { cleanSpec } from "@/lib/content-studio/flyer/validate";

type Ctx = { params: Promise<{ portalId: string; flyerId: string; vid: string }> };
export const maxDuration = 60;

const gone = () => jsonError("That flyer was not found.", "not_found", 404);
const missing = () => jsonError("That design was not found.", "not_found", 404);

export async function PUT(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { portalId, flyerId, vid } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.edit");
  if (!guard.ok) return guard.response;
  const b = await readJsonBody<Record<string, unknown>>(request);
  if (!b.ok) return b.response;
  const f = readFlyer(portalId, flyerId);
  const v = f?.variants.find((x) => x.id === vid);
  if (!f || !v) return gone();
  const rev = Number(b.body.baseRev);
  const r = saveSpec(portalId, flyerId, vid, cleanSpec(b.body.spec, v.spec), Number.isFinite(rev) ? rev : f.rev);
  if (!r.ok) return r.reason === "conflict" ? jsonError("This flyer was changed somewhere else. Reload to see the latest.", "conflict", 409) : r.reason === "variant" ? missing() : gone();
  // Score the edit straight away, so the report always matches what is on screen. A failure leaves the design saved and unscored.
  const saved = r.project.variants.find((x) => x.id === vid);
  if (saved) { try { const checked = await recheckFlyer(saved, r.project); if (checked.quality) setQuality(portalId, flyerId, vid, checked.quality); } catch { /* unscored */ } }
  return jsonOk({ flyer: readFlyer(portalId, flyerId) });
}

export async function PATCH(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { portalId, flyerId, vid } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.edit");
  if (!guard.ok) return guard.response;
  const b = await readJsonBody<Record<string, unknown>>(request);
  if (!b.ok) return b.response;
  const r = setFavourite(portalId, flyerId, vid, b.body.favourite === true);
  return r.ok ? jsonOk({ flyer: r.project }) : r.reason === "variant" ? missing() : gone();
}

export async function POST(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { portalId, flyerId, vid } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.edit");
  if (!guard.ok) return guard.response;
  const r = duplicateVariant(portalId, flyerId, vid);
  return r.ok ? jsonOk({ flyer: r.project }) : r.reason === "variant" ? missing() : gone();
}

export async function DELETE(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { portalId, flyerId, vid } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.edit");
  if (!guard.ok) return guard.response;
  const r = removeVariant(portalId, flyerId, vid);
  return r.ok ? jsonOk({ flyer: r.project }) : r.reason === "variant" ? missing() : gone();
}
