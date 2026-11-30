// POST /api/content-studio/:portalId/connections/grant — finishes "Connect Facebook / Instagram / Google
// Business Profile". The sign-in popup left a short-lived grant (tokens stay server-side); the body names
// which of the listed accounts to connect: { grantId, picks: [{ kind, id }] }. Nothing secret is returned.

import { connection } from "next/server";
import { jsonError, jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { connectSocial, connectionViews } from "@/lib/content-studio/connections";
import { guardCs } from "@/lib/content-studio/guard";
import { dropGrant, getGrant } from "@/lib/content-studio/social-grants";
import { getCsDb } from "@/lib/content-studio/store";
import type { NextRequest } from "next/server";

const SCOPES = {
  facebook: "pages_manage_posts, pages_read_engagement",
  instagram: "instagram_business_basic, instagram_business_manage_comments, instagram_business_content_publish, instagram_business_manage_insights",
  gbp: "business.manage",
  linkedin: "openid, profile, email, w_member_social",
} as const;

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "connections.manage");
  if (!guard.ok) return guard.response;
  const body = await readJsonBody<{ grantId?: unknown; picks?: unknown }>(request);
  if (!body.ok) return body.response;
  const grantId = typeof body.body.grantId === "string" ? body.body.grantId : "";
  const picks = Array.isArray(body.body.picks) ? (body.body.picks as { kind?: unknown; id?: unknown }[]) : [];
  const grant = getGrant(grantId, portalId);
  if (!grant) return jsonError("This sign-in expired. Click Connect again.", "grant_expired", 410);
  if (picks.length === 0) return jsonError("Pick at least one account to connect.", "bad_request", 400);

  let connected = 0;
  for (const pick of picks) {
    const c = grant.candidates.find((x) => x.kind === pick.kind && x.id === pick.id);
    // The Content Studio posts to these four only; the other kinds belong to the Social Media app's own grants.
    if (!c || (c.kind !== "facebook" && c.kind !== "instagram" && c.kind !== "gbp" && c.kind !== "linkedin")) continue;
    connectSocial(portalId, {
      platform: c.kind,
      externalId: c.id,
      name: c.label,
      accessToken: c.token,
      scopes: SCOPES[c.kind],
      expiresAt: c.expiresAt,
      refreshToken: c.refreshToken,
      extra: c.extra,
    });
    connected++;
  }
  if (connected === 0) return jsonError("None of the picked accounts were in that sign-in.", "bad_request", 400);
  dropGrant(grantId);
  return jsonOk({ connected, connections: connectionViews(getCsDb(), portalId) });
}
