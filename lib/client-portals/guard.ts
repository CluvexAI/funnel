// Client Portals — owner-route guard. Resolves the portal by slug (including 90-day
// old-slug redirects) and verifies the code-gate session before any workspace data is
// returned (CP-5, CP-7).

import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { jsonError } from "./api-helpers";
import { findPortalByPreviousSlug, findPortalBySlug, getPortalsDb } from "./store";
import { verifyOwnerSession } from "./sessions";
import { LEGACY_AGENCY_ID } from "@/lib/auth/actor";
import { workspaceGuard } from "@/lib/workspace-guard";
import type { ClientPortal, PortalsDb, PortalSession } from "./types";

export type OwnerGuard =
  | { ok: true; db: PortalsDb; portal: ClientPortal; session: PortalSession; viaRedirectFrom: string | null }
  | { ok: false; response: Response };

/** The agency the signed-in account works for (a reseller's own, the platform's for an admin), or null when nobody is signed in. */
function agencyOfRequest(request: NextRequest): string | null {
  const a = workspaceGuard(request);
  if (!a.ok) return null;
  if (!a.user) return LEGACY_AGENCY_ID; // before the first admin exists (development only)
  return a.user.kind === "reseller" ? a.user.resellerId : LEGACY_AGENCY_ID;
}

/**
 * An Online Store is owned by the account that made it, so that account opens it without an access code. Only stores (`storeOnly`)
 * and only by the agency that owns them: an ordinary Client Portal stays behind its code gate, and nobody else gets in.
 */
function agencySession(portal: ClientPortal, now: number): PortalSession {
  return { id: "agency-owner", portalId: portal.id, deviceHash: "agency-owner", ip: "", userAgent: "", remember: false, createdAt: now, expiresAt: now + 3_600_000, revokedAt: null };
}

export function guardOwner(request: NextRequest, slug: string, now: number = Date.now()): OwnerGuard {
  const db = getPortalsDb();
  const portal = findPortalBySlug(db, slug);
  if (portal) {
    const session = verifyOwnerSession(db, request, portal);
    if (!session.ok) {
      if (portal.storeOnly === true && agencyOfRequest(request) === portal.agencyId) return { ok: true, db, portal, session: agencySession(portal, now), viaRedirectFrom: null };
      return { ok: false, response: jsonError(session.error, "owner_session_required", 401) };
    }
    return { ok: true, db, portal, session: session.session, viaRedirectFrom: null };
  }

  // Old slug inside its redirect window (CP-2) — the client re-routes to the new slug.
  const moved = findPortalByPreviousSlug(db, slug, now);
  if (moved) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "This link has moved.", code: "moved_permanently", redirectTo: moved.slug },
        { status: 404 },
      ),
    };
  }
  return { ok: false, response: jsonError("Portal not found.", "not_found", 404) };
}
