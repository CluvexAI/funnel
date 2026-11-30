// Content Studio — calendar items (plan §13 GET/POST /clients/:id/calendar-items).
// POST creates an item; PATCH/DELETE live in ./[itemId]/route.ts.

import { connection } from "next/server";
import { NextResponse, type NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import {
  getCsDb,
  mutateCsDb,
  listItemVariants,
  listItems,
  findSettings,
  defaultSettings,
  uid,
} from "@/lib/content-studio/store";
import { pushAudit } from "@/lib/content-studio/audit";
import { guardCs } from "@/lib/content-studio/guard";
import type { CalendarItem } from "@/lib/content-studio/types";

interface CreateBody {
  title?: unknown;
  ideaId?: unknown;
  scheduledAt?: unknown;
  campaign?: unknown;
  notes?: unknown;
  platforms?: unknown;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "studio.view");
  if (!guard.ok) return guard.response;
  const db = getCsDb();
  return jsonOk({
    items: listItems(db, portalId).map((item) => ({
      ...item,
      variants: listItemVariants(db, item.id, portalId),
    })),
  });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "items.edit");
  if (!guard.ok) return guard.response;
  const bodyRes = await readJsonBody<CreateBody>(request);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) return jsonError("title is required.", "bad_request", 400);
  const now = Date.now();
  const scheduledAt = typeof body.scheduledAt === "number" && body.scheduledAt > now - 24 * 3600 * 1000 ? body.scheduledAt : now + 24 * 3600 * 1000;

  const item = mutateCsDb((db): CalendarItem => {
    const settings = findSettings(db, portalId) ?? defaultSettings(portalId);
    const row: CalendarItem = {
      id: uid("cal"),
      portalId,
      ideaId: typeof body.ideaId === "string" ? body.ideaId : null,
      title: title.slice(0, 200),
      scheduledAt,
      status: "idea",
      autonomyLevel: settings.autonomyLevel,
      campaign: typeof body.campaign === "string" ? body.campaign.slice(0, 100) : "",
      notes: typeof body.notes === "string" ? body.notes.slice(0, 1000) : "",
      createdBy: "owner",
      createdAt: now,
      updatedAt: now,
    };
    db.calendarItems.push(row);
    pushAudit(db, {
      portalId,
      actor: "user:owner",
      actorType: "user",
      action: "item.created",
      entity: row.id,
      after: { title: row.title, scheduledAt: row.scheduledAt },
      now,
    });
    return row;
  });

  return jsonOk({ item, variants: [] });
}
