// GET/POST /api/client-portals — list portals (portal cards) and create a new one.
// Listing lazily runs the billing jobs and flushes the notification queue so the demo
// behaves without a cron (the same idempotent jobs a scheduler would call).

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { runBillingJobs } from "@/lib/client-portals/billing";
import { createPortalStandalone, type CreatePortalInput } from "@/lib/client-portals/creation";
import { flushNotificationQueue } from "@/lib/client-portals/notifications";
import { clientIp, jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { getPortalsDb, toPortalCard } from "@/lib/client-portals/store";
import { currentAgencyId, currentUserId } from "@/lib/client-portals/user";

export async function GET(): Promise<Response> {
  await connection();
  runBillingJobs(Date.now());
  flushNotificationQueue(Date.now());
  const db = getPortalsDb();
  const now = Date.now();
  const portals = db.portals
    .filter((p) => p.agencyId === currentAgencyId())
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((p) => toPortalCard(db, p, now));
  return NextResponse.json({ ok: true, portals, creditBalance: db.creditBalance });
}

interface CreateBody extends Partial<CreatePortalInput> {
  idempotencyKey?: string;
}

export async function POST(request: NextRequest): Promise<Response> {
  await connection();
  const body = await readJsonBody<CreateBody>(request);
  if (!body.ok) return body.response;

  const raw = body.body;
  if (!raw.idempotencyKey || typeof raw.idempotencyKey !== "string") {
    return jsonError("An Idempotency-Key is required.", "idempotency_key_required", 400);
  }

  const input: CreatePortalInput = {
    snapshotId: String(raw.snapshotId ?? ""),
    firstName: String(raw.firstName ?? ""),
    lastName: String(raw.lastName ?? ""),
    email: String(raw.email ?? ""),
    businessName: String(raw.businessName ?? ""),
    niche: String(raw.niche ?? ""),
    phone: String(raw.phone ?? ""),
    website: String(raw.website ?? ""),
    timezone: String(raw.timezone ?? "Asia/Kolkata"),
    address: String(raw.address ?? ""),
    city: String(raw.city ?? ""),
    state: String(raw.state ?? ""),
    country: String(raw.country ?? ""),
    zip: String(raw.zip ?? ""),
    includeSampleData: Boolean(raw.includeSampleData),
    accountType: String(raw.accountType ?? "business"),
    slug: typeof raw.slug === "string" && raw.slug ? raw.slug : undefined,
    codeDigits: typeof raw.codeDigits === "number" ? raw.codeDigits : undefined,
    idempotencyKey: raw.idempotencyKey,
    agencyId: currentAgencyId(),
    actorId: currentUserId(),
    ip: clientIp(request),
    now: Date.now(),
  };

  const result = createPortalStandalone(input);
  if (!result.ok) return jsonError(result.errors.join(" "), "create_failed", 400);
  flushNotificationQueue(Date.now());

  return NextResponse.json(
    {
      ok: true,
      portal: result.card,
      replay: result.replay,
      charged: result.charged,
      billingState: result.billingState,
      notificationsPending: true,
    },
    { status: result.replay ? 200 : 201 },
  );
}
