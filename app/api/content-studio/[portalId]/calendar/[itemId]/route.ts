// Content Studio — calendar item edit/reschedule/delete (plan §13 PATCH
// /clients/:id/calendar-items). DELETE removes an item and its not-yet-published
// variants; published history is kept.

import { connection } from "next/server";
import { type NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { getCsDb, mutateCsDb, findItem, listItemVariants } from "@/lib/content-studio/store";
import { pushAudit } from "@/lib/content-studio/audit";
import { guardCs } from "@/lib/content-studio/guard";
import type { CalendarItem, ItemStatus } from "@/lib/content-studio/types";

interface PatchBody {
  title?: unknown;
  scheduledAt?: unknown;
  campaign?: unknown;
  notes?: unknown;
  status?: unknown;
}

const PATCHABLE: ItemStatus[] = ["idea", "drafted", "pending_approval", "approved", "scheduled", "paused", "rejected"];

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string; itemId: string }> },
): Promise<Response> {
  await connection();
  const { portalId, itemId } = await routeParams(params);
  const guard = guardCs(request, portalId, "items.edit");
  if (!guard.ok) return guard.response;
  const bodyRes = await readJsonBody<PatchBody>(request);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  const now = Date.now();

  const updated = mutateCsDb((db): CalendarItem | null => {
    const item = findItem(db, itemId, portalId);
    if (!item) return null;
    const before = { ...item };
    if (typeof body.title === "string" && body.title.trim()) item.title = body.title.trim().slice(0, 200);
    if (typeof body.scheduledAt === "number") {
      item.scheduledAt = body.scheduledAt;
      pushAudit(db, {
        portalId,
        actor: "user:owner",
        actorType: "user",
        action: "item.rescheduled",
        entity: item.id,
        before: { scheduledAt: before.scheduledAt },
        after: { scheduledAt: item.scheduledAt },
        now,
      });
    }
    if (typeof body.campaign === "string") item.campaign = body.campaign.slice(0, 100);
    if (typeof body.notes === "string") item.notes = body.notes.slice(0, 1000);
    if (typeof body.status === "string" && PATCHABLE.includes(body.status as ItemStatus)) {
      const next = body.status as ItemStatus;
      if (next !== item.status) {
        item.status = next;
        pushAudit(db, {
          portalId,
          actor: "user:owner",
          actorType: "user",
          action: next === "paused" ? "item.paused" : next === "approved" ? "variant.approved" : "item.updated",
          entity: item.id,
          before: { status: before.status },
          after: { status: next },
          now,
        });
      }
    }
    item.updatedAt = now;
    return item;
  });

  if (!updated) return jsonError("Calendar item not found.", "not_found", 404);
  return jsonOk({ item: updated, variants: listItemVariants(getCsDb(), itemId, portalId) });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string; itemId: string }> },
): Promise<Response> {
  await connection();
  const { portalId, itemId } = await routeParams(params);
  const guard = guardCs(request, portalId, "items.edit");
  if (!guard.ok) return guard.response;

  const removed = mutateCsDb((db): boolean => {
    const item = findItem(db, itemId, portalId);
    if (!item) return false;
    const variants = listItemVariants(db, itemId, portalId);
    if (variants.some((v) => v.status === "published")) return false; // keep published history
    db.calendarItems = db.calendarItems.filter((i) => i.id !== itemId);
    db.variants = db.variants.filter((v) => v.calendarItemId !== itemId);
    db.jobs = db.jobs.filter((j) => j.calendarItemId !== itemId);
    pushAudit(db, {
      portalId,
      actor: "user:owner",
      actorType: "user",
      action: "item.deleted",
      entity: itemId,
      before: { title: item.title },
    });
    return true;
  });

  if (!removed) return jsonError("Item not found or already published.", "bad_request", 400);
  return jsonOk({ deleted: itemId });
}
