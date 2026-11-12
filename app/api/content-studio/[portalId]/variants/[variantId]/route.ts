// Content Studio — post variant actions (plan §13 PATCH /post-variants/:id,
// POST /post-variants/:id/approve|reject). Also: schedule, pause, duplicate, regenerate
// and rollback of a published post.

import { connection } from "next/server";
import { NextResponse, after, type NextRequest } from "next/server";
import { startCreatives } from "@/lib/content-studio/creative-gen";
import { jsonError, jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { getCsDb, mutateCsDb, findVariant, findItem, listItemVariants, findBrandProfile, defaultBrandProfile, findSettings, defaultSettings, uid } from "@/lib/content-studio/store";
import { pushAudit } from "@/lib/content-studio/audit";
import { runPolicyGuard } from "@/lib/content-studio/policy";
import { regenerateVariant } from "@/lib/content-studio/generation";
import { scheduleItem, rollbackPublished, canTransition } from "@/lib/content-studio/scheduler";
import { guardCs } from "@/lib/content-studio/guard";
import type { ItemStatus, PostVariant } from "@/lib/content-studio/types";

interface VariantPatch {
  caption?: unknown;
  hashtags?: unknown;
  cta?: unknown;
  format?: unknown;
  mediaIds?: unknown;
  connectionId?: unknown;
  scheduledAt?: unknown;
  extra?: unknown;
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string; variantId: string }> },
): Promise<Response> {
  await connection();
  const { portalId, variantId } = await routeParams(params);
  const guard = guardCs(request, portalId, "variants.edit");
  if (!guard.ok) return guard.response;
  const bodyRes = await readJsonBody<VariantPatch>(request);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  const now = Date.now();

  const updated = mutateCsDb((db): PostVariant | null => {
    const variant = findVariant(db, variantId, portalId);
    if (!variant) return null;
    const before = { caption: variant.caption, hashtags: variant.hashtags, cta: variant.cta, format: variant.format };
    if (typeof body.caption === "string") variant.caption = body.caption.slice(0, 8000);
    if (Array.isArray(body.hashtags)) variant.hashtags = body.hashtags.filter((h): h is string => typeof h === "string").slice(0, 30);
    if (typeof body.cta === "string") variant.cta = body.cta.slice(0, 200);
    if (typeof body.format === "string") variant.format = body.format as PostVariant["format"];
    if (Array.isArray(body.mediaIds)) variant.mediaIds = body.mediaIds.filter((m): m is string => typeof m === "string").slice(0, 10);
    if (typeof body.connectionId === "string" || body.connectionId === null) variant.connectionId = (body.connectionId as string | null) ?? null;
    if (body.extra && typeof body.extra === "object") variant.extra = { ...variant.extra, ...(body.extra as Record<string, unknown>) };

    // Policy Guard re-runs on every edit (plan §8).
    const brand = findBrandProfile(db, portalId) ?? defaultBrandProfile(portalId);
    const guardResult = runPolicyGuard({ variant, brand });
    variant.policyStatus = guardResult.status;
    variant.policyReasons = guardResult.reasons;
    variant.updatedAt = now;

    // Editing a scheduled variant with a changed time reschedules the item.
    if (typeof body.scheduledAt === "number") {
      const item = findItem(db, variant.calendarItemId, portalId);
      if (item && item.scheduledAt !== body.scheduledAt) {
        item.scheduledAt = body.scheduledAt;
        item.updatedAt = now;
      }
    }

    pushAudit(db, {
      portalId,
      actor: "user:owner",
      actorType: "user",
      action: "variant.updated",
      entity: variant.id,
      before,
      after: { caption: variant.caption.slice(0, 120), policy: variant.policyStatus },
      now,
    });
    return variant;
  });

  if (!updated) return jsonError("Variant not found.", "not_found", 404);
  return jsonOk({ variant: updated });
}

interface ActionBody {
  action?: unknown;
  scheduledAt?: unknown;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string; variantId: string }> },
): Promise<Response> {
  await connection();
  const { portalId, variantId } = await routeParams(params);
  const guard = guardCs(request, portalId, "variants.approve");
  if (!guard.ok) return guard.response;
  const bodyRes = await readJsonBody<ActionBody>(request);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  const action = typeof body.action === "string" ? body.action : "";
  const now = Date.now();

  const variant = findVariant(getCsDb(), variantId, portalId);
  if (!variant) return jsonError("Variant not found.", "not_found", 404);

  if (action === "regenerate") {
    const next = await regenerateVariant(portalId, variantId, now);
    if (!next) return jsonError("Could not regenerate this post.", "regenerate_failed", 422);
    // New copy deserves a fresh flyer / reel on the same topic — render them in the background.
    after(() => startCreatives(portalId, next.calendarItemId));
    return jsonOk({ variant: next });
  }

  if (action === "rollback") {
    const result = await rollbackPublished(portalId, variantId, now);
    if (!result.ok) return jsonError(result.error ?? "Rollback failed.", "rollback_failed", 422);
    return jsonOk({ variant: findVariant(getCsDb(), variantId, portalId) });
  }

  if (action === "duplicate") {
    const copy = mutateCsDb((db): PostVariant | null => {
      const src = findVariant(db, variantId, portalId);
      if (!src) return null;
      const row: PostVariant = {
        ...src,
        id: uid("pv"),
        status: "drafted",
        externalPostId: null,
        permalink: null,
        error: "",
        publishedAt: null,
        updatedAt: now,
      };
      db.variants.push(row);
      pushAudit(db, { portalId, actor: "user:owner", actorType: "user", action: "variant.updated", entity: row.id, after: { duplicatedFrom: src.id }, now });
      return row;
    });
    return jsonOk({ variant: copy });
  }

  // approve / reject / pause / resume / schedule
  const STATUS_BY_ACTION: Record<string, ItemStatus> = {
    approve: "approved",
    reject: "rejected",
    pause: "paused",
    resume: "approved",
    schedule: "scheduled",
  };
  const nextStatus = STATUS_BY_ACTION[action];
  if (!nextStatus) return jsonError(`Unknown action "${action}".`, "bad_request", 400);

  if (action === "approve") {
    const settings = findSettings(getCsDb(), portalId) ?? defaultSettings(portalId);
    const brand = findBrandProfile(getCsDb(), portalId) ?? defaultBrandProfile(portalId);
    const guardResult = runPolicyGuard({ variant, brand });
    if (guardResult.status === "failed") {
      return jsonError(`Policy Guard failed — cannot approve: ${guardResult.reasons.join(" | ")}`, "policy_failed", 422);
    }
    if (settings.killSwitch) {
      // Approval is allowed under kill switch (it is not publishing) — informational only.
    }
  }

  if (action === "schedule") {
    const item = findItem(getCsDb(), variant.calendarItemId, portalId);
    if (!item) return jsonError("Calendar item not found.", "not_found", 404);
    const scheduledAt = typeof body.scheduledAt === "number" ? body.scheduledAt : item.scheduledAt;
    const first = mutateCsDb((db): boolean => {
      const v = findVariant(db, variantId, portalId);
      if (!v) return false;
      v.status = "approved";
      v.updatedAt = now;
      return true;
    });
    if (!first) return jsonError("Variant not found.", "not_found", 404);
    const result = scheduleItem(portalId, variant.calendarItemId, scheduledAt, now);
    if (!result.ok) return jsonError(result.error ?? "Scheduling failed.", "schedule_failed", 422);
    return jsonOk({ jobs: result.jobs, variant: findVariant(getCsDb(), variantId, portalId) });
  }

  const updated = mutateCsDb((db): PostVariant | null => {
    const v = findVariant(db, variantId, portalId);
    if (!v) return null;
    if (!canTransition(v.status, nextStatus) && action !== "resume") return null;
    v.status = nextStatus;
    v.updatedAt = now;
    const item = findItem(db, v.calendarItemId, portalId);
    if (item) {
      const siblings = listItemVariants(db, item.id, portalId);
      item.status = siblings.some((s) => s.status === "pending_approval")
        ? "pending_approval"
        : siblings.every((s) => s.status === "approved")
          ? "approved"
          : siblings.some((s) => s.status === "paused")
            ? "paused"
            : item.status === "published"
              ? "published"
              : "drafted";
      item.updatedAt = now;
    }
    pushAudit(db, {
      portalId,
      actor: "user:owner",
      actorType: "user",
      action: action === "approve" ? "variant.approved" : action === "reject" ? "variant.rejected" : "variant.updated",
      entity: v.id,
      after: { status: nextStatus },
      now,
    });
    return v;
  });

  if (!updated) return jsonError("Invalid status transition.", "invalid_transition", 422);
  return jsonOk({ variant: updated });
}
