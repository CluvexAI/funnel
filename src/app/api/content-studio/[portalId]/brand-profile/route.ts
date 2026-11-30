// Content Studio — brand profile (plan §13 PUT /clients/:id/brand-profile).
// Voice, audience, guardrails (banned topics/claims), hashtags and CTA defaults.

import { connection } from "next/server";
import { NextResponse, type NextRequest } from "next/server";
import { jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { mutateCsDb, findBrandProfile, defaultBrandProfile } from "@/lib/content-studio/store";
import { pushAudit } from "@/lib/content-studio/audit";
import { guardCs } from "@/lib/content-studio/guard";

interface BrandPatch {
  industry?: unknown;
  audience?: unknown;
  voice?: unknown;
  bannedTopics?: unknown;
  bannedClaims?: unknown;
  hashtags?: unknown;
  ctaDefaults?: unknown;
  languages?: unknown;
}

function strList(v: unknown, max = 30): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, max) : [];
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "studio.view");
  if (!guard.ok) return guard.response;
  const db = mutateCsDb((d) => d);
  return jsonOk({ brandProfile: findBrandProfile(db, portalId) ?? defaultBrandProfile(portalId) });
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "brand.edit");
  if (!guard.ok) return guard.response;
  const body = await readJsonBody<BrandPatch>(request);
  if (!body.ok) return body.response;
  const patch = body.body;

  const updated = mutateCsDb((db) => {
    const existing = db.brandProfiles.find((b) => b.portalId === portalId) ?? defaultBrandProfile(portalId);
    const before = { ...existing };
    if (typeof patch.industry === "string") existing.industry = patch.industry.slice(0, 200);
    if (typeof patch.audience === "string") existing.audience = patch.audience.slice(0, 400);
    if (typeof patch.voice === "string") existing.voice = patch.voice.slice(0, 400);
    if (patch.bannedTopics !== undefined) existing.bannedTopics = strList(patch.bannedTopics);
    if (patch.bannedClaims !== undefined) existing.bannedClaims = strList(patch.bannedClaims);
    if (patch.hashtags !== undefined) existing.hashtags = strList(patch.hashtags, 20);
    if (patch.ctaDefaults !== undefined) existing.ctaDefaults = strList(patch.ctaDefaults, 10);
    if (patch.languages !== undefined) existing.languages = strList(patch.languages, 5);
    existing.updatedAt = Date.now();
    if (!db.brandProfiles.includes(existing)) db.brandProfiles.push(existing);
    pushAudit(db, {
      portalId,
      actor: "user:owner",
      actorType: "user",
      action: "brand_profile.updated",
      entity: portalId,
      before,
      after: { industry: existing.industry, hashtags: existing.hashtags.length, banned: existing.bannedTopics.length + existing.bannedClaims.length },
    });
    return existing;
  });

  return jsonOk({ brandProfile: updated });
}
