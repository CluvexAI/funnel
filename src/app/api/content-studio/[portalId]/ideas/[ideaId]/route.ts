// Content Studio — idea actions (plan §13 POST /ideas/:id/draft).
// draft → platform variants; schedule → draft + auto-schedule to smart slot; dismiss.

import { connection } from "next/server";
import { NextResponse, type NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { getCsDb, mutateCsDb, findIdea, claimIdempotency } from "@/lib/content-studio/store";
import { pushAudit } from "@/lib/content-studio/audit";
import { draftFromIdea } from "@/lib/content-studio/generation";
import { scheduleItem } from "@/lib/content-studio/scheduler";
import { nextSlots } from "@/lib/content-studio/slots";
import { preferredHours } from "@/lib/content-studio/analytics";
import { findSettings, defaultSettings } from "@/lib/content-studio/store";
import { guardCs } from "@/lib/content-studio/guard";
import type { Platform } from "@/lib/content-studio/types";

interface IdeaBody {
  action?: unknown;
  platforms?: unknown;
  scheduledAt?: unknown;
}

const PLATFORMS: Platform[] = ["facebook", "instagram", "gbp", "linkedin"];

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string; ideaId: string }> },
): Promise<Response> {
  await connection();
  const { portalId, ideaId } = await routeParams(params);
  const guard = guardCs(request, portalId, "ideas.draft");
  if (!guard.ok) return guard.response;
  const bodyRes = await readJsonBody<IdeaBody>(request);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  const action = typeof body.action === "string" ? body.action : "draft";

  const idea = findIdea(getCsDb(), ideaId, portalId);
  if (!idea) return jsonError("Idea not found.", "not_found", 404);

  if (action === "dismiss") {
    mutateCsDb((db) => {
      const row = findIdea(db, ideaId, portalId);
      if (row) row.status = "dismissed";
      pushAudit(db, { portalId, actor: "user:owner", actorType: "user", action: "idea.dismissed", entity: ideaId });
    });
    return jsonOk({ dismissed: true });
  }

  const platforms = Array.isArray(body.platforms)
    ? body.platforms.filter((p): p is Platform => PLATFORMS.includes(p as Platform))
    : undefined;

  let scheduledAt = typeof body.scheduledAt === "number" ? body.scheduledAt : undefined;
  if (action === "schedule" && scheduledAt == null) {
    // Smart slots: first suggested slot in the client's window (manual override always allowed).
    const settings = findSettings(getCsDb(), portalId) ?? defaultSettings(portalId);
    scheduledAt = nextSlots(
      Date.now(),
      { days: settings.postingDays, startHour: settings.postingWindowStartHour, endHour: settings.postingWindowEndHour },
      settings.timezone,
      1,
      preferredHours(portalId),
    )[0] ?? Date.now() + 24 * 3600 * 1000;
  }

  const draft = await draftFromIdea(portalId, ideaId, { platforms, scheduledAt });
  if (!draft.ok || !draft.item) return jsonError(draft.error ?? "Draft failed.", "draft_failed", 422);

  if (action === "schedule") {
    const scheduled = scheduleItem(portalId, draft.item.id, draft.item.scheduledAt);
    if (!scheduled.ok) return jsonError(scheduled.error ?? "Scheduling failed.", "schedule_failed", 422);
    return jsonOk({ item: draft.item, variants: draft.variants, jobs: scheduled.jobs });
  }

  return jsonOk({ item: draft.item, variants: draft.variants });
}
