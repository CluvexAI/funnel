// Admin Dashboard: server-side lead tracking. GET = overview (destinations, health, match quality, attribution, recent events).
// POST {action}: save-destination | delete-destination | test-destination | resend. Every change is audited. Admin accounts only.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { recordAudit } from "@/lib/admin/audit";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { resend, sendTest } from "@/lib/tracking/dispatch";
import { trackingOverview } from "@/lib/tracking/report";
import { getDestination, removeDestination, saveDestination, toPublic } from "@/lib/tracking/store";

export const GET = adminRoute(async () => {
  await connection();
  return done({ ...trackingOverview() });
});

export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const audit = (action: string, targetId: string, details?: Record<string, unknown>) =>
    recordAudit({ actorId: actor.id, actorEmail: actor.email, action, targetType: "tracking", targetId, reason: str(r.body.reason) || action, details });
  switch (str(r.body.action)) {
    case "save-destination": {
      const out = saveDestination((r.body.destination ?? {}) as Record<string, unknown>);
      if (!out.ok) return failure({ error: out.error, code: "invalid", status: 400 });
      audit("tracking.destination.save", out.destination.id, { platform: out.destination.platform, enabled: out.destination.enabled });
      return done({ destination: toPublic(out.destination) });
    }
    case "delete-destination": {
      const id = str(r.body.id);
      if (!removeDestination(id)) return failure({ error: "Destination not found.", code: "missing", status: 404 });
      audit("tracking.destination.delete", id);
      return done({});
    }
    case "test-destination": {
      const id = str(r.body.id);
      if (!getDestination(id)) return failure({ error: "Destination not found.", code: "missing", status: 404 });
      const out = await sendTest(id);
      audit("tracking.destination.test", id, { ok: out.ok });
      return out.ok ? done({ skipped: out.skipped, response: out.response }) : failure({ error: out.error ?? "The test failed.", code: "test", status: 502 });
    }
    case "resend": {
      const out = await resend(str(r.body.eventId), str(r.body.destinationId) || undefined);
      if (!out.ok) return failure({ error: out.error ?? "Could not resend.", code: "resend", status: 400 });
      audit("tracking.event.resend", str(r.body.eventId));
      return done({});
    }
    default: return failure({ error: "Unknown action.", code: "action", status: 400 });
  }
});
