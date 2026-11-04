// POST /api/client-portals/billing-jobs — run the §8 jobs on demand:
// reminders (30/7/1 days), freeze after grace, auto-renew, unfreeze on payment.
// The same idempotent jobs also run lazily whenever portals are listed.

import { NextResponse, connection } from "next/server";
import { runBillingJobs } from "@/lib/client-portals/billing";
import { flushNotificationQueue } from "@/lib/client-portals/notifications";

export async function POST(): Promise<Response> {
  await connection();
  const summary = runBillingJobs(Date.now());
  flushNotificationQueue(Date.now());
  return NextResponse.json({ ok: true, ...summary });
}
