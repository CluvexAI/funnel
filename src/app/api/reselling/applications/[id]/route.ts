// POST {status: "new"|"contacted"|"approved"|"rejected", resellerId?} updates an application; DELETE removes it.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson, str } from "@/lib/auth/http";
import { provisionApprovedApplicant, type ProvisionOutcome } from "@/lib/reselling/provision";
import { guard } from "@/lib/auth/session";
import { deleteApplication, setApplicationStatus, type ApplicationStatus } from "@/lib/signups/store";

const STATUSES = new Set<string>(["new", "contacted", "approved", "rejected"]);

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const status = str(r.body.status);
  if (!STATUSES.has(status)) return failure({ error: "Unknown status.", code: "invalid", status: 400 });
  const resellerId = typeof r.body.resellerId === "string" ? r.body.resellerId.slice(0, 80) : undefined;
  const app = setApplicationStatus((await ctx.params).id, status as ApplicationStatus, resellerId);
  if (!app) return failure({ error: "Application not found.", code: "missing", status: 404 });
  // Approval also creates the applicant's sign-in (email + code) and emails them.
  let login: ProvisionOutcome | null = null;
  if (status === "approved" && resellerId) {
    const trialEndsAt = typeof r.body.trialEndsAt === "number" && Number.isFinite(r.body.trialEndsAt) ? r.body.trialEndsAt : null;
    const sponsorId = typeof r.body.sponsorId === "string" ? r.body.sponsorId.slice(0, 80) : null;
    login = await provisionApprovedApplicant(app, resellerId, { trialEndsAt, sponsorId });
  }
  return NextResponse.json({ ok: true, login });
}

export async function DELETE(request: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  await connection();
  const g = guard(request, ["admin"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  return deleteApplication((await ctx.params).id) ? NextResponse.json({ ok: true }) : failure({ error: "Application not found.", code: "missing", status: 404 });
}
