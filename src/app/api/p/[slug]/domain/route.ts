// GET/POST /api/p/:slug/domain — owner-side custom domain connection (Store
// Studio → Domain). Behind the owner code gate. POST actions:
//   connect  — register a hostname (+ contact name/phone) and return DNS records
//   verify   — real DNS lookup; marks the domain verified when records are live
//   remove   — detach the domain
// Replaces the agency-only simulated verification for owners: nothing is marked
// verified unless the DNS records actually resolve.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { pushAudit } from "@/lib/client-portals/audit";
import { randomToken } from "@/lib/client-portals/crypto";
import { guardOwner } from "@/lib/client-portals/guard";
import { mutatePortalsDb, uid } from "@/lib/client-portals/store";
import {
  HOSTNAME_RE,
  checkDns,
  cnameTarget,
  dnsRecordsFor,
  isReservedHostname,
  normalizeHostname,
} from "@/lib/client-portals/domains";
import type { PortalDomain } from "@/lib/client-portals/types";

interface Body {
  action?: "connect" | "verify" | "remove";
  hostname?: string;
  contactName?: string;
  contactPhone?: string;
}

function view(domain: PortalDomain | undefined) {
  if (!domain) return null;
  return {
    id: domain.id,
    hostname: domain.hostname,
    status: domain.status,
    sslStatus: domain.sslStatus,
    verifiedAt: domain.verifiedAt,
    contactName: domain.contactName ?? "",
    contactPhone: domain.contactPhone ?? "",
    records: dnsRecordsFor(domain.hostname, domain.verificationToken),
    cnameTarget: cnameTarget(),
  };
}

function shopDomain(domains: PortalDomain[], portalId: string): PortalDomain | undefined {
  return domains.find((d) => d.portalId === portalId && d.type === "shop");
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;
  return NextResponse.json({ ok: true, domain: view(shopDomain(guard.db.domains, guard.portal.id)) });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;
  const parsed = await readJsonBody<Body>(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const portal = guard.portal;
  const audit = (db: Parameters<Parameters<typeof mutatePortalsDb>[0]>[0], action: "domain.added" | "domain.verified" | "domain.removed", hostname: string) =>
    pushAudit(db, {
      portalId: portal.id,
      agencyId: portal.agencyId,
      actorType: "owner",
      actorId: guard.session.id,
      action,
      details: { hostname },
      now: Date.now(),
    });

  if (body.action === "connect") {
    const hostname = normalizeHostname(String(body.hostname ?? ""));
    if (!HOSTNAME_RE.test(hostname)) return jsonError("Enter a valid domain, e.g. example.com.", "bad_request", 400);
    if (isReservedHostname(hostname)) return jsonError("That domain can't be connected.", "bad_request", 400);
    const contactName = String(body.contactName ?? "").trim().slice(0, 80);
    const contactPhone = String(body.contactPhone ?? "").trim().slice(0, 30);

    return mutatePortalsDb((db) => {
      const taken = db.domains.find((d) => d.hostname === hostname && d.portalId !== portal.id);
      if (taken) return jsonError("That domain is already connected to another store.", "conflict", 409);

      let domain = shopDomain(db.domains, portal.id);
      if (domain && domain.hostname === hostname) {
        domain.contactName = contactName;
        domain.contactPhone = contactPhone;
      } else {
        // A new hostname replaces the old one and needs fresh proof.
        db.domains = db.domains.filter((d) => !(d.portalId === portal.id && d.type === "shop"));
        domain = {
          id: uid("dom"),
          portalId: portal.id,
          hostname,
          type: "shop",
          verificationToken: `cluvex-verify=${randomToken(12)}`,
          status: "pending",
          sslStatus: "none",
          verifiedAt: null,
          createdAt: Date.now(),
          contactName,
          contactPhone,
        };
        db.domains.push(domain);
        audit(db, "domain.added", hostname);
      }
      return NextResponse.json({ ok: true, message: "Domain saved — add the DNS records, then check them.", domain: view(domain) });
    });
  }

  if (body.action === "verify") {
    const current = shopDomain(guard.db.domains, portal.id);
    if (!current) return jsonError("Connect a domain first.", "bad_request", 400);
    const check = await checkDns(current.hostname, current.verificationToken);
    return mutatePortalsDb((db) => {
      const domain = shopDomain(db.domains, portal.id);
      if (!domain) return jsonError("Connect a domain first.", "bad_request", 400);
      if (check.ok) {
        if (domain.status !== "verified") {
          domain.status = "verified";
          domain.sslStatus = "issuing";
          domain.verifiedAt = Date.now();
          audit(db, "domain.verified", domain.hostname);
        }
      } else {
        domain.status = domain.status === "verified" ? "verified" : "pending";
      }
      return NextResponse.json({
        ok: true,
        verified: check.ok,
        problems: check.problems,
        message: check.ok
          ? "DNS verified. Your admin finishes the SSL setup — the domain goes live after that."
          : "DNS records not found yet. Changes can take a few minutes to hours to spread.",
        domain: view(domain),
      });
    });
  }

  if (body.action === "remove") {
    return mutatePortalsDb((db) => {
      const domain = shopDomain(db.domains, portal.id);
      if (domain) {
        db.domains = db.domains.filter((d) => d.id !== domain.id);
        audit(db, "domain.removed", domain.hostname);
      }
      return NextResponse.json({ ok: true, message: "Domain removed.", domain: null });
    });
  }

  return jsonError("Unknown action.", "bad_request", 400);
}
