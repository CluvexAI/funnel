// One platform-cron pass over everything that is time-based. Each step is isolated: a failure in one is
// reported but never stops the others. All steps are idempotent, so overlapping or repeated ticks are safe.

import { flushBookingOutbox, processReminders } from "@/lib/booking/store";
import { allWorkspaces, runInWorkspace } from "@/lib/workspace-context";
import { runBillingJobs } from "@/lib/client-portals/billing";
import { flushEmailNotifications, flushNotificationQueue } from "@/lib/client-portals/notifications";
import { runContentStudioTick } from "@/lib/content-studio/tick";
import { runDueAgentSchedules } from "@/lib/agents/schedule";
import { runMemoryReviews } from "@/lib/agents/memory-review";
import { runMemoryIndexing } from "@/lib/agents/memory-index";
import { runLongTaskTick } from "@/lib/agents/long-tasks/worker";
import { runProactivityTick } from "@/lib/agents/proactivity/wake";
import { runConversationWorker } from "@/lib/agents/gateway/worker";
import { runBioDomainTick } from "@/lib/link-in-bio/domain";
import { runSiteDomainTick } from "@/lib/websites/domain";
import { runMonthlyRescans } from "@/lib/seo-geo/store";
import { runAutoChecks } from "@/lib/seo-geo/auto-checks";
import { runCrawlTick } from "@/lib/seo-geo/crawl";
import { runOutreachTick } from "@/lib/outreach/service";
import { runReactivationTick } from "@/lib/reactivation/run";
import { runSocialTick } from "@/lib/social/tick";
import { tickMeetings } from "@/lib/ai-meeting/store";
import { runVslTick } from "@/lib/vsl/deliver";
import { heldKind } from "@/lib/admin/access";
import { purgeExpired } from "@/lib/files/private-store";
import { eraseExpiredKyc } from "@/lib/kyc/store";
import { cleanupVisitorState } from "@/lib/visitor/store";
import { cleanupWatches } from "@/lib/websites/funnels/watch-store";
import { runResellerTransfers } from "@/lib/reselling/transfer";
import { retryDue } from "@/lib/tracking/dispatch";
import { pruneTracking } from "@/lib/tracking/store";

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
  videoWatchCleanup: StepResult;
  retention: StepResult;
  agentSchedules: StepResult;
  agentMemory: StepResult;
  agentLongTasks: StepResult;
  agentProactivity: StepResult;
  agentConversations: StepResult;
  bioDomains: StepResult;
  siteDomains: StepResult;
  seoRescans: StepResult;
  seoAutoChecks: StepResult;
  outreach: StepResult;
  reactivation: StepResult;
  socialMedia: StepResult;
  tracking: StepResult;
  resellerTransfers: StepResult;
  aiMeetings: StepResult;
  vslReminders: StepResult;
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
  const videoWatchCleanup = await step(async () => ({ deleted: await cleanupWatches(now) }));
  // Sensitive documents and KYC details are deleted when their retention period ends (storage limitation).
  const retention = await step(async () => ({ files: await purgeExpired(now), kyc: await eraseExpiredKyc(now) }));
  // Admin → AI agents: scheduled agent tasks (test runs, learning from data) that are due this minute.
  const agentSchedules = await step(() => runDueAgentSchedules(now));
  // Admin → AI agents: each agent reads its new daily memory files and keeps what is worth keeping (a few agents per tick, every few hours each),
  // and its memory lines are embedded so they can be found by meaning.
  const agentMemory = await step(async () => ({ ...(await runMemoryReviews(now)), embedded: (await runMemoryIndexing(now)).indexed }));
  // Admin → AI agents: long-running tasks. Tasks whose worker stopped are queued again; queued ones continue from their last saved checkpoint.
  // Heartbeats and application events wake agents first, so a job they queue is picked up by the long-task pass right after.
  const agentProactivity = await step(() => runProactivityTick(now));
  const agentLongTasks = await step(() => runLongTaskTick(now));
  // Admin → AI agents: the conversation worker puts finished work from conversations up for approval and makes any correction a person asked for.
  const agentConversations = await step(() => runConversationWorker({ now }));
  // Link in Bio custom domains: daily DNS re-checks, HTTPS polling and retries (the heavy part runs about every 15 minutes).
  const bioDomains = await step(() => runBioDomainTick(now));
  // Website Builder custom domains: the same upkeep.
  const siteDomains = await step(() => runSiteDomainTick(now));
  // SEO, AEO & GEO Optimizer: monthly re-scans for the scans whose owner turned that on. A held (paused or blocked) workspace is skipped.
  const seoRescans = await step(() => ({ started: allWorkspaces().reduce((n, ws) => n + (heldKind(ws) ? 0 : runInWorkspace(ws, () => runMonthlyRescans(now).started)), 0) }));
  // SEO, AEO & GEO Optimizer: the position, backlink and AI-answer checks a project owner switched on, and the next step of any full site crawl in progress. Each is charged like the manual button, counted against the
  // project's monthly credit cap, and pauses with a reason when the cap or the credits run out. A held workspace is skipped.
  const seoAutoChecks = await step(async () => {
    const t = { ran: 0, paused: 0, failed: 0, skipped: 0, crawled: 0 };
    for (const ws of allWorkspaces()) {
      if (heldKind(ws)) continue;
      const r = await runInWorkspace(ws, () => runAutoChecks(now)); t.ran += r.ran; t.paused += r.paused; t.failed += r.failed; t.skipped += r.skipped;
      // Full site crawls in progress carry on, so one finishes even when no one is watching the page.
      t.crawled += (await runInWorkspace(ws, () => runCrawlTick(now))).stepped;
    }
    return t;
  });
  // Outreach: due follow-ups and first emails for every running campaign, once per workspace (a held workspace is skipped).
  const outreach = await step(async () => {
    let sent = 0, tasks = 0, failed = 0;
    for (const ws of allWorkspaces()) { if (heldKind(ws)) continue; const r = await runInWorkspace(ws, () => runOutreachTick(now)); sent += r.sent; tasks += r.tasks; failed += r.failed; }
    return { sent, tasks, failed };
  });
  // Reactivation: due messages in every workspace (does nothing unless REACTIVATION_SENDING=1).
  const reactivation = await step(() => runReactivationTick(now));
  // Social Media: scheduled posts that are due, in every workspace.
  const socialMedia = await step(() => runSocialTick(now));
  // Ad-platform conversions (Admin > Lead tracking): retry what failed, then drop events past the retention window.
  const tracking = await step(async () => ({ ...(await retryDue(now)), pruned: pruneTracking(now) }));
  // A reseller whose trial / plan ended (or who was suspended or blocked): their leads and clients go to the host reseller.
  const resellerTransfers = await step(() => runResellerTransfers(now));
  // AI Meeting: join scheduled meetings that are due, charge the minutes in progress, leave when credits run out (a held workspace is skipped).
  const aiMeetings = await step(async () => {
    const t = { joined: 0, billed: 0, stopped: 0, refreshed: 0 };
    for (const ws of allWorkspaces()) { if (heldKind(ws)) continue; const r = await runInWorkspace(ws, () => tickMeetings(now)); t.joined += r.joined; t.billed += r.billed; t.stopped += r.stopped; t.refreshed += r.refreshed; }
    return t;
  });
  // Video Sales Letter: the one reminder, three days after sending, for videos nobody opened (a held workspace is skipped).
  const vslReminders = await step(async () => {
    const t = { sent: 0, skipped: 0 };
    for (const ws of allWorkspaces()) { if (heldKind(ws)) continue; const r = await runVslTick(ws); t.sent += r.sent; t.skipped += r.skipped; }
    return t;
  });
  return { at: now, contentStudio, billing, bookingReminders, bookingEmails, portalMessages, visitorCleanup, videoWatchCleanup, retention, agentSchedules, agentMemory, agentProactivity, agentLongTasks, agentConversations, bioDomains, siteDomains, seoRescans, seoAutoChecks, outreach, reactivation, socialMedia, tracking, resellerTransfers, aiMeetings, vslReminders };
}
