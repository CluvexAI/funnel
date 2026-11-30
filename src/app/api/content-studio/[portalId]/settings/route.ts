// Content Studio — settings (plan §9 autonomy, frequency, time windows; plan §10 kill
// switch + pause-all). The kill switch is also available as its own route per plan §13.

import { connection } from "next/server";
import { NextResponse, type NextRequest } from "next/server";
import { jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { mutateCsDb, findSettings, defaultSettings } from "@/lib/content-studio/store";
import { pushAudit } from "@/lib/content-studio/audit";
import { guardCs } from "@/lib/content-studio/guard";
import type { AutonomyLevel, Platform } from "@/lib/content-studio/types";

interface SettingsPatch {
  autonomyLevel?: unknown;
  perPlatformAutonomy?: unknown;
  researchCadenceDays?: unknown;
  postsPerDay?: unknown;
  perPlatformCaps?: unknown;
  postingWindowStartHour?: unknown;
  postingWindowEndHour?: unknown;
  postingDays?: unknown;
  timezone?: unknown;
  ownerTimezone?: unknown;
  alertChannel?: unknown;
  perplexityModel?: unknown;
  researchBudgetUsd?: unknown;
}

const AUTONOMY: AutonomyLevel[] = ["draft_only", "approve_then_publish", "autonomous"];
const PLATFORMS: Platform[] = ["facebook", "instagram", "gbp", "linkedin"];

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "studio.view");
  if (!guard.ok) return guard.response;
  const db = mutateCsDb((d) => d);
  return jsonOk({ settings: findSettings(db, portalId) ?? defaultSettings(portalId) });
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "settings.edit");
  if (!guard.ok) return guard.response;
  const body = await readJsonBody<SettingsPatch>(request);
  if (!body.ok) return body.response;
  const patch = body.body;

  const updated = mutateCsDb((db) => {
    const existing = db.settings.find((s) => s.portalId === portalId) ?? defaultSettings(portalId);
    const before = { ...existing };
    if (typeof patch.autonomyLevel === "string" && AUTONOMY.includes(patch.autonomyLevel as AutonomyLevel)) {
      existing.autonomyLevel = patch.autonomyLevel as AutonomyLevel;
    }
    if (patch.perPlatformAutonomy && typeof patch.perPlatformAutonomy === "object") {
      const per: Partial<Record<Platform, AutonomyLevel>> = {};
      for (const p of PLATFORMS) {
        const v = (patch.perPlatformAutonomy as Record<string, unknown>)[p];
        if (typeof v === "string" && AUTONOMY.includes(v as AutonomyLevel)) per[p] = v as AutonomyLevel;
      }
      existing.perPlatformAutonomy = per;
    }
    if (typeof patch.researchCadenceDays === "number") existing.researchCadenceDays = Math.max(1, Math.min(30, Math.round(patch.researchCadenceDays)));
    if (typeof patch.postsPerDay === "number") existing.postsPerDay = Math.max(0, Math.min(10, Math.round(patch.postsPerDay)));
    if (patch.perPlatformCaps && typeof patch.perPlatformCaps === "object") {
      const caps: Partial<Record<Platform, number>> = {};
      for (const p of PLATFORMS) {
        const v = (patch.perPlatformCaps as Record<string, unknown>)[p];
        if (typeof v === "number") caps[p] = Math.max(0, Math.min(10, Math.round(v)));
      }
      existing.perPlatformCaps = caps;
    }
    if (typeof patch.postingWindowStartHour === "number") existing.postingWindowStartHour = Math.max(0, Math.min(23, Math.round(patch.postingWindowStartHour)));
    if (typeof patch.postingWindowEndHour === "number") existing.postingWindowEndHour = Math.max(1, Math.min(24, Math.round(patch.postingWindowEndHour)));
    if (Array.isArray(patch.postingDays)) {
      existing.postingDays = patch.postingDays.filter((d): d is number => typeof d === "number" && d >= 0 && d <= 6);
    }
    if (typeof patch.timezone === "string" && patch.timezone.trim()) existing.timezone = patch.timezone.trim().slice(0, 60);
    if (typeof patch.ownerTimezone === "string" && patch.ownerTimezone.trim()) existing.ownerTimezone = patch.ownerTimezone.trim().slice(0, 60);
    if (typeof patch.alertChannel === "string" && ["email", "slack", "whatsapp"].includes(patch.alertChannel)) {
      existing.alertChannel = patch.alertChannel as "email" | "slack" | "whatsapp";
    }
    if (typeof patch.perplexityModel === "string" && patch.perplexityModel.trim()) existing.perplexityModel = patch.perplexityModel.trim().slice(0, 60);
    if (typeof patch.researchBudgetUsd === "number") existing.researchBudgetUsd = Math.max(0, Math.min(1000, patch.researchBudgetUsd));
    existing.updatedAt = Date.now();
    if (!db.settings.includes(existing)) db.settings.push(existing);
    pushAudit(db, {
      portalId,
      actor: "user:owner",
      actorType: "user",
      action: "settings.updated",
      entity: portalId,
      before: { autonomyLevel: before.autonomyLevel, postsPerDay: before.postsPerDay },
      after: { autonomyLevel: existing.autonomyLevel, postsPerDay: existing.postsPerDay },
    });
    return existing;
  });

  return jsonOk({ settings: updated });
}
