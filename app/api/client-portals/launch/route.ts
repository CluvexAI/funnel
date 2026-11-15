// POST /api/client-portals/launch — the Create Client Portal wizard's launch.
//
// Same real build job as the prompt-based /magic route (research → catalogue → portal → verify), but
// driven by the wizard's own form fields. Answers 202 { jobId } at once and builds in the background;
// the UI polls GET /api/client-portals/create-jobs/:jobId and shows each REAL stage as it finishes.
// The same idempotency key returns the same job: never a second AI call or a second charge.

import { NextResponse, after, connection } from "next/server";
import type { NextRequest } from "next/server";
import { currentActor } from "@/lib/auth/actor";
import { clientIp, jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { categoryById, classifyCategory } from "@/lib/client-portals/categories";
import { executeMagicJob, findJob, startMagicCreate, type MagicInput, type WizardForm } from "@/lib/client-portals/magic";
import { flushNotificationQueue } from "@/lib/client-portals/notifications";
import { getPortalsDb, toPortalCard } from "@/lib/client-portals/store";
import { currentAgencyId, currentUserId } from "@/lib/client-portals/user";
import { checkTotalCount, quotaMessage } from "@/lib/workspace-quota";

type Body = Partial<WizardForm> & { email?: string; category?: string; idempotencyKey?: string; templateName?: string };

const s = (v: unknown, max = 200): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function POST(request: NextRequest): Promise<Response> {
  await connection();
  const parsed = await readJsonBody<Body>(request);
  if (!parsed.ok) return parsed.response;
  const b = parsed.body;
  if (!b.idempotencyKey || typeof b.idempotencyKey !== "string") {
    return jsonError("An Idempotency-Key is required.", "idempotency_key_required", 400);
  }
  const businessName = s(b.businessName, 160);
  if (!businessName) return jsonError("Business name is required.", "bad_request", 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s(b.email))) return jsonError("A valid client email is required.", "bad_request", 400);

  const agencyId = await currentAgencyId();
  const actor = await currentActor();
  {
    const owned = getPortalsDb().portals.filter((p) => p.agencyId === agencyId && p.status !== "deleted" && !p.storeOnly).length; // Online Stores have their own limit
    const q = checkTotalCount(actor.kind === "reseller" ? agencyId : null, "client-portals", owned);
    if (!q.ok) return jsonError(quotaMessage(q), "quota", 429);
  }

  const niche = s(b.niche, 80);
  const known = categoryById(b.category) ?? categoryById(classifyCategory(niche, businessName));
  const form: WizardForm = {
    snapshotId: s(b.snapshotId),
    firstName: s(b.firstName, 80),
    lastName: s(b.lastName, 80),
    businessName,
    niche,
    phone: s(b.phone, 30),
    website: s(b.website, 200),
    timezone: s(b.timezone, 60) || "Asia/Kolkata",
    address: s(b.address, 240),
    city: s(b.city, 80),
    state: s(b.state, 80),
    country: s(b.country, 80),
    zip: s(b.zip, 20),
    includeSampleData: Boolean(b.includeSampleData),
    accountType: s(b.accountType, 30) || "business",
    slug: s(b.slug, 60) || undefined,
    codeDigits: typeof b.codeDigits === "number" ? b.codeDigits : undefined,
    dueOnly: actor.kind === "reseller",
  };

  const input: MagicInput = {
    prompt: [niche || known?.label, businessName, form.city].filter(Boolean).join(" · "),
    // A custom business type has no table row: build on the services profile.
    category: known?.id ?? "agency",
    idempotencyKey: b.idempotencyKey,
    email: s(b.email),
    firstName: form.firstName,
    form,
    agencyId,
    actorId: await currentUserId(),
    ip: clientIp(request),
  };

  const started = startMagicCreate(input);
  if (!started.ok) {
    const status = started.code === "plan_limit" ? 402 : 400;
    return NextResponse.json({ ok: false, code: started.code, error: started.error, jobId: started.job?.id ?? null }, { status });
  }

  const origin = request.nextUrl.origin;
  if (!started.replay) {
    after(async () => {
      const result = await executeMagicJob(started.job.id, input, { origin });
      if (result.ok && result.job.status === "done") flushNotificationQueue(Date.now());
    });
  }

  const db = getPortalsDb();
  const job = findJob(db, started.job.id) ?? started.job;
  const portal = job.portalId ? db.portals.find((p) => p.id === job.portalId) : null;
  return NextResponse.json(
    { ok: true, jobId: job.id, status: job.status, replay: started.replay, portal: portal ? toPortalCard(db, portal, Date.now()) : null },
    { status: job.status === "running" ? 202 : 201 },
  );
}
