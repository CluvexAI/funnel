// Content Studio — snapshot endpoint. Returns the full studio state for one client in a
// single call (brand profile, settings, connections + health, ideas, calendar items,
// variants, media, publish queue, alerts, research runs, audit tail, analytics
// scorecard) so the UI stays a thin renderer over the server store.

import { connection } from "next/server";
import { NextResponse, type NextRequest } from "next/server";
import { jsonError, jsonOk, routeParams } from "@/lib/client-portals/api-helpers";
import { getPortalsDb, findPortalBySlug } from "@/lib/client-portals/store";
import {
  findBrandProfile,
  defaultBrandProfile,
  findSettings,
  defaultSettings,
  getCsDb,
  listAlerts,
  listAudit,
  listIdeas,
  listItems,
  listJobs,
  listMedia,
  listMetrics,
  listVariants,
  mutateCsDb,
} from "@/lib/content-studio/store";
import { connectionViews, refreshHealth } from "@/lib/content-studio/connections";
import { queueView } from "@/lib/content-studio/scheduler";
import { scorecard } from "@/lib/content-studio/analytics";
import { configuredProviders } from "@/lib/content-studio/llm";
import { verifyChain, portalChain } from "@/lib/content-studio/audit";
import { guardCs } from "@/lib/content-studio/guard";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "studio.view");
  if (!guard.ok) return guard.response;

  refreshHealth(portalId);

  // Seed settings on first open with the client's timezone from the portal record
  // (plan §9: store UTC, display in the client's timezone).
  mutateCsDb((db) => {
    if (db.settings.some((s) => s.portalId === portalId)) return;
    const portals = getPortalsDb();
    const portal =
      portals.portals.find((p) => p.id === portalId) ??
      findPortalBySlug(portals, portalId);
    const tz = portal?.timezone || "UTC";
    db.settings.push({ ...defaultSettings(portalId, tz), ownerTimezone: tz });
    if (!db.brandProfiles.some((b) => b.portalId === portalId)) {
      db.brandProfiles.push({
        ...defaultBrandProfile(portalId),
        industry: portal?.niche || "",
      });
    }
  });

  const db = getCsDb();
  return NextResponse.json({
    ok: true,
    brandProfile: findBrandProfile(db, portalId) ?? defaultBrandProfile(portalId),
    settings: findSettings(db, portalId) ?? defaultSettings(portalId),
    connections: connectionViews(db, portalId),
    ideas: listIdeas(db, portalId),
    items: listItems(db, portalId),
    variants: listVariants(db, portalId),
    media: listMedia(db, portalId),
    jobs: queueView(db, portalId),
    metrics: listMetrics(db, portalId),
    alerts: listAlerts(db, portalId),
    researchRuns: db.researchRuns.filter((r) => r.portalId === portalId).sort((a, b) => b.createdAt - a.createdAt).slice(0, 10),
    audit: listAudit(db, portalId, 30),
    auditChain: verifyChain(portalChain(db, portalId)),
    scorecard: scorecard(portalId),
    llmProviders: configuredProviders(),
    publishMode: process.env.CS_PUBLISH_MODE || "sandbox",
  });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "items.edit");
  if (!guard.ok) return guard.response;
  return jsonError("Use the dedicated endpoints for updates.", "bad_request", 400);
}
