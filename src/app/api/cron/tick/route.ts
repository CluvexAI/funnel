// The single platform-cron entry (InsForge schedule, every minute): Content Studio publishing, billing jobs
// (renewal reminders, freeze, auto-renew), booking reminders and email delivery, portal message delivery.
// Requires `Authorization: Bearer $CRON_SECRET`; refuses to run when CRON_SECRET is not configured.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { runPlatformTick } from "@/lib/cron/tick";
import { checkCronAuth } from "@/lib/security/cron";

async function handle(request: NextRequest): Promise<Response> {
  await connection();
  const auth = checkCronAuth(request.headers.get("authorization"));
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  const report = await runPlatformTick(Date.now());
  const failed = Object.entries(report).filter(([, v]) => typeof v === "object" && v !== null && "ok" in v && v.ok === false).map(([k]) => k);
  return NextResponse.json({ ok: failed.length === 0, failed, ...report }, { status: failed.length ? 207 : 200, headers: { "Cache-Control": "no-store" } });
}

export const POST = handle;
export const GET = handle;
