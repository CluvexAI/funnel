// One platform-cron pass over everything that is time-based. Each step is isolated: a failure in one is
// reported but never stops the others. All steps are idempotent, so overlapping or repeated ticks are safe.

import { flushBookingOutbox, processReminders } from "@/lib/booking/store";
import { allWorkspaces, runInWorkspace } from "@/lib/workspace-context";
import { runBillingJobs } from "@/lib/client-portals/billing";
import { flushEmailNotifications, flushNotificationQueue } from "@/lib/client-portals/notifications";
import { runContentStudioTick } from "@/lib/content-studio/tick";
import { runDueAgentSchedules } from "@/lib/agents/schedule";
import { runBioDomainTick } from "@/lib/link-in-bio/domain";
import { runSiteDomainTick } from "@/lib/websites/domain";
import { purgeExpired } from "@/lib/files/private-store";
import { eraseExpiredKyc } from "@/lib/kyc/store";
import { cleanupVisitorState } from "@/lib/visitor/store";

export type StepResult = { ok: true; result: unknown } | { ok: false; error: string };

async function step(fn: () => unknown | Promise<unknown>): Promise<StepResult> {
  try {
    return { ok: true, result: await fn() };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export interface TickReport {
  at: number;
  contentStudio: StepResult;
  billing: StepResult;
  bookingReminders: StepResult;
  bookingEmails: StepResult;
  portalMessages: StepResult;
  visitorCleanup: StepResult;
  retention: StepResult;
  agentSchedules: StepResult;
  bioDomains: StepResult;
  siteDomains: StepResult;
}

export async function runPlatformTick(now: number = Date.now()): Promise<TickReport> {
  const contentStudio = await step(() => runContentStudioTick(now));
  // Billing first: it queues renewal reminders / freeze notices that the flush below then delivers.
  const billing = await step(() => runBillingJobs(now));
  // Booking data is per workspace: reminders and the email outbox run once for the agency and once for every reseller.
  const bookingReminders = await step(() => ({ queued: allWorkspaces().reduce((n, ws) => n + runInWorkspace(ws, () => processReminders(now)), 0) }));
  const bookingEmails = await step(async () => {
    let sent = 0, failed = 0;
    for (const ws of allWorkspaces()) { const r = await runInWorkspace(ws, () => flushBookingOutbox()); sent += r.sent; failed += r.failed; }
    return { sent, failed };
  });
  const portalMessages = await step(async () => ({
    simulated: flushNotificationQueue(now), // WhatsApp / in-app (and email when email isn't configured)
    email: await flushEmailNotifications(undefined, now),
  }));
  // Anonymous per-browser state nobody has touched for a year is deleted.
  const visitorCleanup = await step(async () => ({ deleted: await cleanupVisitorState(now) }));
  // Sensitive documents and KYC details are deleted when their retention period ends (storage limitation).
  const retention = await step(async () => ({ files: await purgeExpired(now), kyc: await eraseExpiredKyc(now) }));
  // Admin → AI agents: scheduled agent tasks (test runs, learning from data) that are due this minute.
  const agentSchedules = await step(() => runDueAgentSchedules(now));
  // Link in Bio custom domains: daily DNS re-checks, HTTPS polling and retries (the heavy part runs about every 15 minutes).
  const bioDomains = await step(() => runBioDomainTick(now));
  // Website Builder custom domains: the same upkeep.
  const siteDomains = await step(() => runSiteDomainTick(now));
  return { at: now, contentStudio, billing, bookingReminders, bookingEmails, portalMessages, visitorCleanup, retention, agentSchedules, bioDomains, siteDomains };
}
