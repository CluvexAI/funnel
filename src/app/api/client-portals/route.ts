// GET/POST /api/client-portals — list portals (portal cards) and create a new one.
// Listing lazily runs the billing jobs and flushes the notification queue so the demo
// behaves without a cron (the same idempotent jobs a scheduler would call).

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { runBillingJobs } from "@/lib/client-portals/billing";
import { createPortalStandalone, type CreatePortalInput } from "@/lib/client-portals/creation";
import { categoryById, classifyCategory } from "@/lib/client-portals/categories";
import { prepareCatalogue } from "@/lib/client-portals/catalogue";
import { takeAnalysis } from "@/lib/client-portals/analysis-cache";
import { enrichCompanyDetails, researchBusiness } from "@/lib/client-portals/business-profile";
import { seedBrandProfile } from "@/lib/client-portals/content-seed";
import { purgeExpiredBin } from "@/lib/client-portals/lifecycle";
import { flushNotificationQueue } from "@/lib/client-portals/notifications";
import { clientIp, jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { findSnapshot } from "@/lib/client-portals/snapshots";
import { getPortalsDb, toPortalCard } from "@/lib/client-portals/store";
import { currentAgencyId, currentUserId } from "@/lib/client-portals/user";
import { currentActor } from "@/lib/auth/actor";
import { checkTotalCount, quotaMessage } from "@/lib/workspace-quota";

export async function GET(): Promise<Response> {
  const actorAgencyId = await currentAgencyId();
  await connection();
  runBillingJobs(Date.now());
  flushNotificationQueue(Date.now());
  purgeExpiredBin(Date.now());
  const db = getPortalsDb();
  const now = Date.now();
  const mine = db.portals.filter((p) => p.agencyId === actorAgencyId);
  // Deleted portals live in the Bin, never in the main list.
  const portals = mine
    .filter((p) => p.status !== "deleted")
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((p) => toPortalCard(db, p, now));
  const bin = mine
    .filter((p) => p.status === "deleted")
    .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
    .map((p) => toPortalCard(db, p, now));
  return NextResponse.json({ ok: true, portals, bin, creditBalance: db.creditBalance });
}

interface CreateBody extends Partial<CreatePortalInput> {
  /** Display name of the chosen template (used only to steer the sample-catalogue prompt). */
  templateName?: string;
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

  // The admin's limit on how many client portals this reseller may own in total.
  {
    const aid = await currentAgencyId();
    const owned = getPortalsDb().portals.filter((p) => p.agencyId === aid && p.status !== "deleted" && !p.storeOnly).length; // Online Stores have their own limit
    const q = checkTotalCount((await currentActor()).kind === "reseller" ? aid : null, "client-portals", owned);
    if (!q.ok) return jsonError(quotaMessage(q), "quota", 429);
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
    category: typeof raw.category === "string" && raw.category ? raw.category : undefined,
    slug: typeof raw.slug === "string" && raw.slug ? raw.slug : undefined,
    codeDigits: typeof raw.codeDigits === "number" ? raw.codeDigits : undefined,
    idempotencyKey: raw.idempotencyKey,
    agencyId: (await currentAgencyId()),
    dueOnly: (await currentActor()).kind === "reseller",
    actorId: (await currentUserId()),
    ip: clientIp(request),
    now: Date.now(),
  };

  // "Include sample data": the AI agent prepares the Products & Services for THIS business category
  // (a salon's services are not an agency's), whatever the template ships. If the AI is unavailable or
  // returns too little, the template's own sample catalogue is used instead. A replayed key never re-runs it.
  const db0 = getPortalsDb();
  if (input.includeSampleData && !db0.idempotency[input.idempotencyKey]) {
    const snap = findSnapshot(db0, input.snapshotId);
    const known = categoryById(input.category) ?? categoryById(classifyCategory(input.niche, input.businessName));
    // A custom business type ("Tax Accounting", "Towing") has no table row: build on the services profile, labelled with what they typed.
    const custom = input.niche.trim();
    const cat = known ? known : custom ? { ...categoryById("agency")!, label: custom.slice(0, 80) } : null;
    if (snap && cat) {
      const templateName = typeof raw.templateName === "string" ? raw.templateName.slice(0, 80) : "";
      const prompt = [input.niche, templateName && templateName !== input.niche ? `(template: ${templateName})` : ""].filter(Boolean).join(" ").trim();
      // 360° research FIRST (Google category + website + web): fills the company details and
      // grounds the catalogue, so the portal only lists what this business really offers.
      const profile = takeAnalysis(input.idempotencyKey) ?? await researchBusiness({ businessName: input.businessName, city: input.city, prompt, cat });
      Object.assign(input, enrichCompanyDetails(input, profile));
      const outcome = await prepareCatalogue({ prompt, businessName: input.businessName, cat, profile });
      input.preparedCatalogue = outcome.prepared;
      // Researched, but no grounded catalogue could be built: leave the store empty rather than
      // seeding the template's sample items (which may be services/dishes this business doesn't offer).
      if (!outcome.prepared && profile.confidence > 0 && profile.notOffered.length > 0) input.includeSampleData = false;
      if (!input.category && known) input.category = known.id;
    }
  }

  const result = createPortalStandalone(input);
  if (!result.ok) return jsonError(result.errors.join(" "), "create_failed", 400);
  try {
    seedBrandProfile(result.portal);
  } catch {
    // F-24 shows in the parity report; "Retry setup" repairs it
  }
  flushNotificationQueue(Date.now());

  return NextResponse.json(
    {
      ok: true,
      portal: result.card,
      replay: result.replay,
      charged: result.charged,
      billingState: result.billingState,
      parity: { passed: result.parity.passed, total: result.parity.total, failures: result.parity.failures },
      notificationsPending: result.parity.ready,
    },
    { status: result.replay ? 200 : 201 },
  );
}
