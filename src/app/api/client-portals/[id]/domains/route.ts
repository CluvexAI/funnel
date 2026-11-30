// POST /api/client-portals/:id/domains — custom domains (§14, later phase).
// Adds a domain and simulates the DNS verification + SSL issuance so the flow is
// complete; real verification (DNS lookup + ACME) replaces the simulated check later.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { pushAudit } from "@/lib/client-portals/audit";
import { randomToken } from "@/lib/client-portals/crypto";
import { getPortalsDb, mutatePortalsDb, uid } from "@/lib/client-portals/store";
import type { PortalDomain } from "@/lib/client-portals/types";
import { currentUserId } from "@/lib/client-portals/user";

const HOSTNAME_RE = /^[a-z0-9.-]+\.[a-z]{2,}$/i;

interface DomainBody {
  hostname?: string;
  type?: string;
  action?: string;
  domainId?: string;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const actorUserId = await currentUserId();
  await connection();
  const { id } = await params;
  const body = await readJsonBody<DomainBody>(request);
  if (!body.ok) return body.response;

  // Every branch runs inside one mutation so changes actually persist.
  let outcome!: { response: Response };
  mutatePortalsDb((db) => {
    const portal = db.portals.find((p) => p.id === id);
    if (!portal) {
      outcome = { response: jsonError("Portal not found.", "not_found", 404) };
      return;
    }

    if (body.ok && body.body.action === "verify") {
      const domain = db.domains.find((d) => d.id === body.body.domainId && d.portalId === id);
      if (!domain) {
        outcome = { response: jsonError("Domain not found.", "not_found", 404) };
        return;
      }
      // Simulated DNS check — replaced by a real lookup + ACME in phase 12.
      domain.status = "verified";
      domain.sslStatus = "issuing";
      domain.verifiedAt = Date.now();
      pushAudit(db, {
        portalId: id,
        agencyId: portal.agencyId,
        actorType: "agency",
        actorId: actorUserId,
        action: "domain.verified",
        details: { hostname: domain.hostname },
        now: Date.now(),
      });
      outcome = { response: NextResponse.json({ ok: true, domain, ssl: "issuing" }) };
      return;
    }

    const hostname = String(body.body.hostname ?? "").trim().toLowerCase();
    if (!HOSTNAME_RE.test(hostname)) {
      outcome = { response: jsonError("Enter a valid hostname.", "bad_request", 400) };
      return;
    }
    if (db.domains.some((d) => d.hostname === hostname)) {
      outcome = { response: jsonError("That domain is already attached.", "conflict", 409) };
      return;
    }

    const domain: PortalDomain = {
      id: uid("dom"),
      portalId: id,
      hostname,
      type: body.body.type === "owner" ? "owner" : "shop",
      verificationToken: `cluvex-verify=${randomToken(12)}`,
      status: "pending",
      sslStatus: "none",
      verifiedAt: null,
      createdAt: Date.now(),
    };
    db.domains.push(domain);
    pushAudit(db, {
      portalId: id,
      agencyId: portal.agencyId,
      actorType: "agency",
      actorId: actorUserId,
      action: "domain.added",
      details: { hostname },
      now: Date.now(),
    });
    outcome = {
      response: NextResponse.json({
        ok: true,
        domain,
        dns: {
          cnameTarget: "shops.cluvex.in",
          txtName: "_cluvex-verify",
          txtValue: domain.verificationToken,
        },
      }),
    };
  });
  return outcome.response;
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  await connection();
  const { id } = await params;
  const db = getPortalsDb();
  return NextResponse.json({ ok: true, domains: db.domains.filter((d) => d.portalId === id) });
}
