// Platform cron entry for Content Studio: publishes due posts, reconciles stuck jobs and runs each portal's
// weekly loop. Called every minute by an InsForge schedule (see deploy/cron.md); requires CRON_SECRET.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { runContentStudioTick } from "@/lib/content-studio/tick";
import { checkCronAuth } from "@/lib/security/cron";

async function handle(request: NextRequest): Promise<Response> {
  await connection();
  const auth = checkCronAuth(request.headers.get("authorization"));
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  const result = await runContentStudioTick(Date.now());
  return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
}

export const POST = handle;
export const GET = handle;
