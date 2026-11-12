// Cross-workspace reads and actions for the admin screens. Every function takes the workspace as an explicit parameter (or loops
// over all of them) and is only ever called from admin-only routes. Lists show names and counts, never the contents of a
// record (a student's answers, a lead's details, a key): opening contents is a separate action.

import { getAuthDb } from "@/lib/auth/store";
import * as audits from "@/lib/ai-audit/store";
import * as booking from "@/lib/booking/store";
import * as bio from "@/lib/link-in-bio/store";
import * as courses from "@/lib/courses/store";
import * as payments from "@/lib/payments/store";
import * as webinars from "@/lib/webinars/store";
import { getPortalsDb } from "@/lib/client-portals/store";
import { runLifecycleAction } from "@/lib/client-portals/lifecycle";
import { readCrm } from "@/lib/crm/store";
import { readSync } from "@/lib/sync/store";
import { LEGACY_AGENCY_ID } from "@/lib/auth/actor";
import { allWorkspaces, runInWorkspace } from "@/lib/workspace-context";
import type { WorkspaceId } from "@/lib/workspace";
import { heldKind } from "./access";
import { recordAudit } from "./audit";
import type { Actor } from "./workspaces";

export const COMPANY = "Company";

/** Display names of the workspaces: the Company, and each reseller by their login's name. */
export function ownerNames(): Map<string, string> {
  const m = new Map<string, string>([["", COMPANY]]);
  for (const u of getAuthDb().users) if (u.kind === "reseller" && u.resellerId) m.set(u.resellerId, u.name);
  return m;
}
const nameOf = (names: Map<string, string>, ws: WorkspaceId) => names.get(ws ?? "") ?? ws ?? COMPANY;

export interface OwnerTag { ws: string; owner: string; held: "paused" | "blocked" | null }
const tag = (names: Map<string, string>, ws: WorkspaceId): OwnerTag => ({ ws: ws ?? "", owner: nameOf(names, ws), held: heldKind(ws) });

// ─── Client portals ─────────────────────────────────────────────────────────

export function listAllPortals(resellerFilter?: string) {
  const names = ownerNames();
  const db = getPortalsDb();
  return db.portals
    .filter((p) => p.status !== "deleted")
    .map((p) => {
      const ws = p.agencyId === LEGACY_AGENCY_ID ? null : p.agencyId;
      return { id: p.id, name: p.businessName || `${p.firstName} ${p.lastName}`.trim(), slug: p.slug, status: p.status, createdAt: p.createdAt, ...tag(names, ws) };
    })
    .filter((p) => !resellerFilter || (resellerFilter === "company" ? p.ws === "" : p.ws === resellerFilter))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function portalAction(portalId: string, action: "pause" | "resume" | "archive" | "restore", actor: Actor, reason: string) {
  const portal = getPortalsDb().portals.find((p) => p.id === portalId);
  if (!portal) return { ok: false as const, status: 404, error: "Portal not found." };
  const r = runLifecycleAction(action, portalId, actor.id) as { ok: boolean; error?: string };
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: `portal.${action}`, targetType: "portal", targetId: portalId, reason: reason || action, details: { slug: portal.slug, agencyId: portal.agencyId } });
  return r.ok ? { ok: true as const } : { ok: false as const, status: 409, error: r.error ?? "That action isn't allowed in the portal's current state." };
}

// ─── Courses ────────────────────────────────────────────────────────────────

export function listAllCourses() {
  const names = ownerNames();
  return allWorkspaces().flatMap((ws) => runInWorkspace(ws, () =>
    courses.listAcademies().map((a) => ({
      id: a.id, name: a.name, slug: a.slug, status: a.status, courseCount: a.courseCount, enrollmentCount: a.enrollmentCount,
      studentCount: courses.listStudents(a.id).length, updatedAt: a.updatedAt, ...tag(names, ws),
    })),
  )).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function setAcademyStatus(ws: WorkspaceId, id: string, status: "draft" | "live", actor: Actor, reason: string) {
  const a = runInWorkspace(ws, () => courses.updateAcademy(id, { status }));
  if (!a) return { ok: false as const, status: 404, error: "Academy not found." };
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: status === "draft" ? "academy.unpublish" : "academy.publish", targetType: "academy", targetId: id, reason: reason || status, details: { ws } });
  return { ok: true as const };
}

// ─── Webinars ───────────────────────────────────────────────────────────────

export function listAllWebinars() {
  const names = ownerNames();
  return allWorkspaces().flatMap((ws) => runInWorkspace(ws, () =>
    webinars.listWebinars().map((w) => ({ id: w.id, title: w.title, slug: w.slug, status: w.status, registrations: w.stats.registrations, views: w.stats.views, updatedAt: w.updatedAt, ...tag(names, ws) })),
  )).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function setWebinarStatus(ws: WorkspaceId, id: string, status: "draft" | "live", actor: Actor, reason: string) {
  const w = runInWorkspace(ws, () => webinars.updateWebinar(id, { status }));
  if (!w) return { ok: false as const, status: 404, error: "Webinar not found." };
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: status === "draft" ? "webinar.pause" : "webinar.resume", targetType: "webinar", targetId: id, reason: reason || status, details: { ws } });
  return { ok: true as const };
}

// ─── Other tools ────────────────────────────────────────────────────────────

const count = (text: string | null): number => {
  try { const m = JSON.parse(text ?? "{}") as unknown; return m && typeof m === "object" ? Object.keys(m as object).length : 0; } catch { return 0; }
};

/** Records per owner for the remaining tools. Counts and names only. */
export function listAllTools() {
  const names = ownerNames();
  return allWorkspaces().map((ws) => runInWorkspace(ws, () => {
    const crm = readCrm(ws).doc as { leads?: unknown[]; pipelines?: unknown[] } | null;
    return {
      ...tag(names, ws),
      leadMagnetPages: count(readSync("funnels", null, ws).value),
      builderPages: count(readSync("builder-docs", null, ws).value),
      bioPages: bio.listPages().length,
      calendars: booking.listCalendars().length,
      bookings: booking.listBookings().length,
      audits: audits.countAudits(),
      payLinks: payments.listLinks().length,
      pipelines: Array.isArray(crm?.pipelines) ? crm!.pipelines!.length : 0,
      leads: Array.isArray(crm?.leads) ? crm!.leads!.length : 0,
    };
  }));
}

export function listBioPages(ws: WorkspaceId) {
  return runInWorkspace(ws, () => bio.listPages().map((p) => ({ id: p.id, name: p.name, slug: p.slug, published: p.published })));
}

export function bioAction(ws: WorkspaceId, id: string, action: "unpublish" | "remove", actor: Actor, reason: string) {
  const ok = runInWorkspace(ws, () => (action === "remove" ? bio.deletePage(id) : bio.updatePage(id, { published: false }).ok));
  if (!ok) return { ok: false as const, status: 404, error: "Page not found." };
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: `bio.${action}`, targetType: "bio-page", targetId: id, reason: reason || action, details: { ws } });
  return { ok: true as const };
}
