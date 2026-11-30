// POST /api/client-portals/magic — prompt-based portal creation ("describe the
// business → magic link").
//
// Answers 202 { jobId } straight away and keeps building in the background
// (Next.js `after()`), so the UI polls GET /api/client-portals/create-jobs/:id
// and sees the real stages — `catalogue: running` while the AI works, then done.
// Pass ?wait=1 to block until the build finishes (scripts, tests).
//
// 409 needs_category when the category can't be told (nothing is built or
// charged); 402 when the plan's portal limit is reached. The same idempotency
// key returns the same job: never a second AI call or a second charge.

import { NextResponse, after, connection } from "next/server";
import type { NextRequest } from "next/server";
import { clientIp, jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { CATEGORIES } from "@/lib/client-portals/categories";
import { executeMagicJob, startMagicCreate, type MagicInput } from "@/lib/client-portals/magic";
import { flushNotificationQueue } from "@/lib/client-portals/notifications";
import { findJob } from "@/lib/client-portals/magic";
import { getPortalsDb, toPortalCard } from "@/lib/client-portals/store";
import { currentAgencyId, currentUserId } from "@/lib/client-portals/user";

interface Body {
  prompt?: string;
  category?: string;
  idempotencyKey?: string;
  email?: string;
  firstName?: string;
}

export async function POST(request: NextRequest): Promise<Response> {
  await connection();
  const parsed = await readJsonBody<Body>(request);
  if (!parsed.ok) return parsed.response;
  const b = parsed.body;
  if (typeof b.idempotencyKey !== "string" || !b.idempotencyKey) {
    return jsonError("An Idempotency-Key is required.", "idempotency_key_required", 400);
  }
  if (typeof b.prompt !== "string" || b.prompt.trim().length < 3) {
    return jsonError("Describe the business first.", "bad_request", 400);
  }

  const input: MagicInput = {
    prompt: b.prompt,
    category: typeof b.category === "string" ? b.category : undefined,
    idempotencyKey: b.idempotencyKey,
    email: typeof b.email === "string" ? b.email : undefined,
    firstName: typeof b.firstName === "string" ? b.firstName : undefined,
    agencyId: (await currentAgencyId()),
    actorId: (await currentUserId()),
    ip: clientIp(request),
  };

  const started = startMagicCreate(input);
  if (!started.ok) {
    const status = started.code === "needs_category" ? 409 : started.code === "plan_limit" ? 402 : 400;
    return NextResponse.json(
      {
        ok: false,
        code: started.code,
        error: started.error,
        jobId: started.job?.id ?? null,
        missing: started.missing,
        // The modal's "pick one" grid — the same 11 categories the pipeline understands.
        categories: started.code === "needs_category" ? CATEGORIES.map((c) => ({ id: c.id, label: c.label })) : undefined,
      },
      { status },
    );
  }

  const origin = request.nextUrl.origin;
  const run = async () => {
    const result = await executeMagicJob(started.job.id, input, { origin });
    if (result.ok && result.job.status === "done") flushNotificationQueue(Date.now());
  };

  if (!started.replay) {
    if (request.nextUrl.searchParams.get("wait") === "1") await run();
    else after(run);
  }

  const db = getPortalsDb();
  const job = findJob(db, started.job.id) ?? started.job;
  const portal = job.portalId ? db.portals.find((p) => p.id === job.portalId) : null;
  return NextResponse.json(
    { ok: true, jobId: job.id, status: job.status, replay: started.replay, job, portal: portal ? toPortalCard(db, portal, Date.now()) : null },
    { status: job.status === "running" ? 202 : 201 },
  );
}
