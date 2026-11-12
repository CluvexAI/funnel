// Content Studio — scheduling & publishing pipeline (plan §10). When an item reaches
// `scheduled`, each variant gets a `publish_job` with a deterministic idempotency key
// (variant id + scheduled time). A tick-based worker executes due jobs with full
// pre-checks, exponential backoff with jitter, and classified errors; a reconciler catches
// missed or stuck jobs. Kill switch and "pause all" hold everything instantly.

import {
  findConnection,
  findItem,
  findJob,
  findVariant,
  getCsDb,
  listJobs,
  listItemVariants,
  mutateCsDb,
  uid,
} from "./store";
import { pushAudit } from "./audit";
import { renewGoogleToken, renewInstagramToken } from "./connections";
import { runPolicyGuard, policyAllowsPublish } from "./policy";
import { getPublisher, igQuotaExceeded, PublishError, type ErrorClass } from "./publishers";
import { zonedParts } from "./slots";
import type {
  BrandProfile,
  CalendarItem,
  CsDb,
  CsSettings,
  ItemStatus,
  JobState,
  MediaAsset,
  Platform,
  PostVariant,
  PublishJob,
  SocialConnection,
} from "./types";

const MAX_ATTEMPTS = 5;
const BASE_BACKOFF_MS = 60_000; // 1 min → 2 → 4 → 8 → 16 (capped)
const MAX_BACKOFF_MS = 30 * 60_000;
const STUCK_RUNNING_MS = 10 * 60_000;

// ─── Status flow (plan §6) ──────────────────────────────────────────────────

const TRANSITIONS: Record<ItemStatus, ItemStatus[]> = {
  idea: ["drafted", "pending_approval", "approved", "scheduled", "rejected"],
  drafted: ["pending_approval", "approved", "scheduled", "drafted", "rejected", "paused"],
  pending_approval: ["approved", "rejected", "drafted", "paused"],
  approved: ["scheduled", "drafted", "pending_approval", "paused", "rejected"],
  scheduled: ["publishing", "paused", "approved", "rejected"],
  publishing: ["published", "failed", "scheduled"],
  published: ["failed", "rolled_back"],
  failed: ["scheduled", "publishing", "drafted", "approved", "rejected"],
  paused: ["approved", "scheduled", "drafted", "rejected"],
  rejected: ["drafted", "pending_approval"],
  rolled_back: ["drafted", "approved"],
};

export function canTransition(from: ItemStatus, to: ItemStatus): boolean {
  return from === to || (TRANSITIONS[from] ?? []).includes(to);
}

// ─── Alerts (plan §10 failure handling) ─────────────────────────────────────

export function pushAlert(db: CsDb, portalId: string, kind: string, message: string, entity = ""): void {
  db.alerts.push({
    id: uid("alr"),
    portalId,
    kind,
    message,
    entity,
    createdAt: Date.now(),
    readAt: null,
  });
}

// ─── Scheduling ─────────────────────────────────────────────────────────────

export function jobIdempotencyKey(variantId: string, scheduledAt: number): string {
  return `pub:${variantId}:${scheduledAt}`;
}

/** Move an item to `scheduled` and enqueue one job per approved variant (plan §10). */
export function scheduleItem(portalId: string, itemId: string, scheduledAt: number, now = Date.now()): { ok: boolean; jobs: PublishJob[]; error?: string } {
  const jobs: PublishJob[] = [];
  let error: string | undefined;
  mutateCsDb((db) => {
    const item = findItem(db, itemId, portalId);
    if (!item) {
      error = "Calendar item not found.";
      return;
    }
    const variants = listItemVariants(db, itemId, portalId);
    if (variants.length === 0) {
      error = "No platform variants to schedule.";
      return;
    }
    const bad = variants.filter((v) => v.status === "rejected" || v.status === "rolled_back");
    const publishable = variants.filter((v) => v.status === "approved" || v.status === "scheduled" || v.status === "failed" || v.status === "drafted");
    const blockers = publishable.filter((v) => v.status === "drafted" && item.autonomyLevel !== "autonomous");
    if (blockers.length > 0) {
      error = "All variants must be approved before scheduling (or set autonomy to Autonomous).";
      return;
    }
    if (publishable.length === 0 && bad.length > 0) {
      error = "Nothing to schedule — variants are rejected.";
      return;
    }
    for (const variant of publishable) {
      const key = jobIdempotencyKey(variant.id, scheduledAt);
      const existing = db.jobs.find((j) => j.idempotencyKey === key);
      if (existing && existing.state !== "cancelled") {
        if (!jobs.includes(existing)) jobs.push(existing);
        continue;
      }
      const job: PublishJob = {
        id: uid("job"),
        portalId,
        postVariantId: variant.id,
        calendarItemId: item.id,
        idempotencyKey: key,
        state: "scheduled",
        attempts: 0,
        maxAttempts: MAX_ATTEMPTS,
        nextAttemptAt: scheduledAt,
        externalPostId: null,
        permalink: null,
        error: "",
        errorClass: "",
        createdAt: now,
        updatedAt: now,
        publishedAt: null,
      };
      db.jobs.push(job);
      jobs.push(job);
      variant.status = "scheduled";
      variant.updatedAt = now;
    }
    if (!canTransition(item.status, "scheduled")) {
      // Drafted/paused items with autonomous drafts still move on explicit schedule.
    }
    item.status = "scheduled";
    item.scheduledAt = scheduledAt;
    item.updatedAt = now;
    pushAudit(db, {
      portalId,
      actor: "user:owner",
      actorType: "user",
      action: "variant.scheduled",
      entity: item.id,
      after: { scheduledAt, jobs: jobs.map((j) => j.id) },
      now,
    });
  });
  return { ok: jobs.length > 0 || !error, jobs, error };
}

// ─── Backoff ────────────────────────────────────────────────────────────────

/** Exponential backoff with jitter (plan §10). Pure — `rand` injectable for tests. */
export function backoffMs(attempts: number, rand: () => number = Math.random): number {
  const base = Math.min(BASE_BACKOFF_MS * Math.pow(2, attempts), MAX_BACKOFF_MS);
  return Math.round(base * (0.85 + rand() * 0.3)); // ±15% jitter
}

// ─── Daily caps (plan §10 Controls) ─────────────────────────────────────────

export function publishedInLocalDay(db: CsDb, portalId: string, platform: Platform, now: number, timezone: string): number {
  const { dateKey } = zonedParts(now, timezone);
  return db.variants.filter(
    (v) => v.portalId === portalId && v.platform === platform && v.publishedAt != null && zonedParts(v.publishedAt, timezone).dateKey === dateKey,
  ).length;
}

export function platformCapOf(settings: CsSettings, platform: Platform): number {
  return settings.perPlatformCaps[platform] ?? settings.postsPerDay;
}

// ─── Pre-checks + single job execution (plan §10 publisher worker) ──────────

export type JobOutcome =
  | { ok: true; externalId: string; permalink: string }
  | { ok: false; errorClass: ErrorClass; error: string };

interface JobContext {
  variant: PostVariant;
  item: CalendarItem;
  connection: SocialConnection | null;
  brand: BrandProfile;
  settings: CsSettings;
  media: MediaAsset[];
}

function loadContext(db: CsDb, job: PublishJob): JobContext | null {
  const variant = findVariant(db, job.postVariantId, job.portalId);
  const item = findItem(db, job.calendarItemId, job.portalId);
  if (!variant || !item) return null;
  const connection = variant.connectionId ? findConnection(db, variant.connectionId, job.portalId) : db.connections.find((c) => c.portalId === job.portalId && c.platform === variant.platform) ?? null;
  const brand = db.brandProfiles.find((b) => b.portalId === job.portalId) ?? {
    portalId: job.portalId,
    industry: "",
    audience: "",
    voice: "",
    bannedTopics: [],
    bannedClaims: [],
    hashtags: [],
    ctaDefaults: [],
    languages: ["en"],
    learnings: [],
    updatedAt: 0,
  };
  const settings = db.settings.find((s) => s.portalId === job.portalId) ?? {
    portalId: job.portalId,
    autonomyLevel: "approve_then_publish",
    perPlatformAutonomy: {},
    researchCadenceDays: 7,
    postsPerDay: 1,
    perPlatformCaps: {},
    postingWindowStartHour: 9,
    postingWindowEndHour: 20,
    postingDays: [0, 1, 2, 3, 4, 5, 6],
    timezone: "UTC",
    ownerTimezone: "UTC",
    killSwitch: false,
    pausedAll: false,
    alertChannel: "email",
    perplexityModel: "sonar",
    researchBudgetUsd: 20,
    researchSpendUsd: 0,
    researchSpendMonth: "",
    updatedAt: 0,
  };
  const media = db.media.filter((m) => m.portalId === job.portalId && variant.mediaIds.includes(m.id));
  return { variant, item, connection, brand, settings, media };
}

function publicBaseUrl(): string {
  return process.env.CS_PUBLIC_BASE_URL || process.env.PUBLIC_BASE_URL || "http://localhost:3000";
}

/** Execute one job end-to-end with the plan §10 pre-check sequence. */
export async function executeJob(db: CsDb, job: PublishJob, now = Date.now()): Promise<JobOutcome> {
  const ctx = loadContext(db, job);
  if (!ctx) return { ok: false, errorClass: "fatal", error: "Variant or item vanished." };
  const { variant, item, connection, brand, settings, media } = ctx;

  // 1. Re-check: kill switch, pause-all, item still approved, connection healthy.
  if (settings.killSwitch) return { ok: false, errorClass: "retryable", error: "Kill switch is on — publishing paused." };
  if (settings.pausedAll) return { ok: false, errorClass: "retryable", error: "All scheduled posts are paused." };
  if (item.status === "paused" || item.status === "rejected") {
    return { ok: false, errorClass: "fatal", error: `Item is ${item.status}.` };
  }
  if (!connection || connection.status !== "connected") {
    return { ok: false, errorClass: "needs_attention", error: `Connection ${connection?.status ?? "missing"} — reconnect needed.` };
  }
  // Google (Business Profile) tokens are short-lived: renew from the stored refresh token before checking expiry.
  if (connection.platform === "gbp") await renewGoogleToken(connection, now);
  if (connection.platform === "instagram") await renewInstagramToken(connection, now);
  if (connection.expiresAt != null && connection.expiresAt < now) {
    return { ok: false, errorClass: "needs_attention", error: "Connection token expired — reconnect needed." };
  }

  // Policy Guard again at publish time (plan §8).
  const guard = runPolicyGuard({ variant, brand });
  if (!policyAllowsPublish(guard)) {
    return { ok: false, errorClass: "fatal", error: `Policy Guard failed: ${guard.reasons.join(" | ")}` };
  }

  // 2. Platform quota (Instagram daily cap, per-day caps).
  if (variant.platform === "instagram") {
    const published24h = db.variants.filter(
      (v) => v.portalId === job.portalId && v.platform === "instagram" && v.publishedAt != null && now - v.publishedAt < 24 * 3600 * 1000,
    ).length;
    if (igQuotaExceeded(published24h)) {
      return { ok: false, errorClass: "retryable", error: "Instagram 24h publishing quota reached — will retry." };
    }
  }
  const cap = platformCapOf(settings, variant.platform);
  if (publishedInLocalDay(db, job.portalId, variant.platform, now, settings.timezone) >= cap) {
    return { ok: false, errorClass: "retryable", error: `Daily ${variant.platform} cap (${cap}) reached — deferring.` };
  }

  // 3. Publish via the platform API (sandbox unless CS_PUBLISH_MODE=live).
  const publisher = getPublisher(variant.platform, connection);
  try {
    const result = await publisher.publish({
      variant,
      connection,
      media,
      publicBaseUrl: publicBaseUrl(),
      now,
    });
    return { ok: true, externalId: result.externalId, permalink: result.permalink };
  } catch (e) {
    if (e instanceof PublishError) return { ok: false, errorClass: e.errorClass, error: e.message };
    return { ok: false, errorClass: "retryable", error: e instanceof Error ? e.message : "Publish failed." };
  }
}

// ─── Worker tick ────────────────────────────────────────────────────────────

export interface TickResult {
  attempted: number;
  published: number;
  retried: number;
  failed: number;
  held: number;
  reconciled: number;
}

export async function runDueJobs(now = Date.now(), onlyJobId?: string): Promise<TickResult> {
  const result: TickResult = { attempted: 0, published: 0, retried: 0, failed: 0, held: 0, reconciled: 0 };

  // Snapshot due jobs first (state mutated per job).
  const due = getCsDb().jobs.filter((j) => j.state === "scheduled" && j.nextAttemptAt <= now && (!onlyJobId || j.id === onlyJobId));

  for (const job of due) {
    // Idempotency: a job that already produced a post must never double-post.
    const current = getCsDb().jobs.find((j) => j.id === job.id);
    if (!current || current.state !== "scheduled") continue;
    if (current.externalPostId) {
      mutateCsDb((db) => {
        const j = findJob(db, current.id, current.portalId);
        if (j) {
          j.state = "published";
          j.publishedAt = j.publishedAt ?? now;
          j.updatedAt = now;
        }
      });
      continue;
    }

    result.attempted++;
    mutateCsDb((db) => {
      const j = findJob(db, current.id, current.portalId);
      if (j) {
        j.state = "running";
        j.attempts += 1;
        j.updatedAt = now;
      }
    });

    const outcome = await executeJob(getCsDb(), current, now);

    mutateCsDb((db) => {
      const j = findJob(db, current.id, current.portalId);
      const variant = findVariant(db, current.postVariantId, current.portalId);
      const item = findItem(db, current.calendarItemId, current.portalId);
      if (!j || !variant) return;

      if (outcome.ok) {
        j.state = "published";
        j.externalPostId = outcome.externalId;
        j.permalink = outcome.permalink;
        j.error = "";
        j.errorClass = "";
        j.publishedAt = now;
        j.updatedAt = now;
        variant.status = "published";
        variant.externalPostId = outcome.externalId;
        variant.permalink = outcome.permalink;
        variant.publishedAt = now;
        variant.updatedAt = now;
        if (item) {
          const siblings = listItemVariants(db, item.id, current.portalId);
          if (siblings.every((s) => s.status === "published" || s.status === "rolled_back" || s.status === "rejected")) {
            item.status = "published";
          } else {
            item.status = "publishing";
          }
          item.updatedAt = now;
        }
        pushAudit(db, {
          portalId: current.portalId,
          actor: "system:publisher",
          actorType: "system",
          action: "variant.published",
          entity: variant.id,
          after: { externalId: outcome.externalId, permalink: outcome.permalink, attempts: j.attempts },
          now,
        });
        result.published++;
        return;
      }

      // Failure handling (plan §10).
      j.error = outcome.error;
      j.errorClass = outcome.errorClass;
      j.updatedAt = now;
      variant.error = outcome.error;

      if (outcome.errorClass === "retryable" && j.attempts < j.maxAttempts) {
        j.state = "scheduled";
        j.nextAttemptAt = now + backoffMs(j.attempts - 1);
        variant.status = "failed";
        result.retried++;
        pushAlert(db, current.portalId, "publish_retry", `Retry #${j.attempts} queued: ${outcome.error}`, variant.id);
        return;
      }

      j.state = "failed";
      variant.status = "failed";
      if (item) {
        item.status = "failed";
        item.updatedAt = now;
      }
      result.failed++;
      pushAlert(db, current.portalId, `publish_failed:${outcome.errorClass}`, `Publish failed (${outcome.errorClass}): ${outcome.error}`, variant.id);
      pushAudit(db, {
        portalId: current.portalId,
        actor: "system:publisher",
        actorType: "system",
        action: "job.failed",
        entity: j.id,
        after: { error: outcome.error, errorClass: outcome.errorClass, attempts: j.attempts },
        now,
      });
    });
  }

  return result;
}

// ─── Reconciler (plan §10 "runs every minute") ──────────────────────────────

export function reconcile(now = Date.now()): number {
  let fixed = 0;
  mutateCsDb((db) => {
    // 1. Stuck `running` jobs → back to scheduled (retryable crash recovery).
    for (const job of db.jobs) {
      if (job.state === "running" && now - job.updatedAt > STUCK_RUNNING_MS) {
        job.state = "scheduled";
        job.nextAttemptAt = now;
        job.error = "Recovered by reconciler (stuck job).";
        job.updatedAt = now;
        fixed++;
      }
    }
    // 2. Scheduled items whose approved variants have no job → create missing jobs.
    for (const item of db.calendarItems) {
      if (item.status !== "scheduled") continue;
      for (const variant of db.variants.filter((v) => v.calendarItemId === item.id)) {
        if (variant.status !== "scheduled" && variant.status !== "approved") continue;
        const key = jobIdempotencyKey(variant.id, item.scheduledAt);
        const hasJob = db.jobs.some((j) => j.idempotencyKey === key && j.state !== "cancelled");
        if (!hasJob) {
          db.jobs.push({
            id: uid("job"),
            portalId: item.portalId,
            postVariantId: variant.id,
            calendarItemId: item.id,
            idempotencyKey: key,
            state: "scheduled",
            attempts: 0,
            maxAttempts: MAX_ATTEMPTS,
            nextAttemptAt: item.scheduledAt <= now ? now : item.scheduledAt,
            externalPostId: null,
            permalink: null,
            error: "",
            errorClass: "",
            createdAt: now,
            updatedAt: now,
            publishedAt: null,
          });
          variant.status = "scheduled";
          fixed++;
        }
      }
    }
    // 3. Jobs targeting paused/rejected items → cancelled.
    for (const job of db.jobs) {
      if (job.state !== "scheduled") continue;
      const item = db.calendarItems.find((i) => i.id === job.calendarItemId);
      const variant = db.variants.find((v) => v.id === job.postVariantId);
      if ((item && (item.status === "paused" || item.status === "rejected")) || (variant && (variant.status === "paused" || variant.status === "rejected" || variant.status === "rolled_back"))) {
        job.state = "cancelled";
        job.updatedAt = now;
        fixed++;
      }
    }
    // 4. Paused items with jobs in flight are already covered; pausedAll stops the
    //    worker via pre-checks (jobs stay scheduled and simply hold).
  });
  return fixed;
}

// ─── Manual controls (plan §10) ─────────────────────────────────────────────

export function retryJob(portalId: string, jobId: string, now = Date.now()): { ok: boolean; error?: string } {
  let error: string | undefined;
  mutateCsDb((db) => {
    const job = findJob(db, jobId, portalId);
    if (!job) {
      error = "Job not found.";
      return;
    }
    if (job.state === "published") {
      error = "Already published — refusing to double-post.";
      return;
    }
    if (job.externalPostId) {
      error = "Job already produced a post on the platform.";
      return;
    }
    job.state = "scheduled";
    job.nextAttemptAt = now;
    job.attempts = 0;
    job.error = "";
    job.errorClass = "";
    job.updatedAt = now;
    const variant = findVariant(db, job.postVariantId, portalId);
    if (variant && variant.status === "failed") {
      variant.status = "scheduled";
      variant.updatedAt = now;
    }
    pushAudit(db, {
      portalId,
      actor: "user:owner",
      actorType: "user",
      action: "job.retry",
      entity: job.id,
      after: { attempts: 0 },
      now,
    });
  });
  return { ok: !error, error };
}

export function cancelJob(portalId: string, jobId: string, now = Date.now()): { ok: boolean; error?: string } {
  let error: string | undefined;
  mutateCsDb((db) => {
    const job = findJob(db, jobId, portalId);
    if (!job) {
      error = "Job not found.";
      return;
    }
    if (job.state === "published") {
      error = "Already published — use rollback instead.";
      return;
    }
    job.state = "cancelled";
    job.updatedAt = now;
    pushAudit(db, {
      portalId,
      actor: "user:owner",
      actorType: "user",
      action: "job.cancelled",
      entity: job.id,
      now,
    });
  });
  return { ok: !error, error };
}

/** Rollback: delete/hide the published post where the API permits (plan §10). */
export async function rollbackPublished(portalId: string, variantId: string, now = Date.now()): Promise<{ ok: boolean; error?: string }> {
  let error: string | undefined;
  let connection: SocialConnection | null = null;
  let externalId = "";
  mutateCsDb((db) => {
    const variant = findVariant(db, variantId, portalId);
    if (!variant || !variant.externalPostId) {
      error = "Nothing published to roll back.";
      return;
    }
    connection = variant.connectionId ? findConnection(db, variant.connectionId, portalId) : db.connections.find((c) => c.portalId === portalId && c.platform === variant.platform) ?? null;
    externalId = variant.externalPostId;
  });
  if (error) return { ok: false, error };
  const variant = findVariantInDb(portalId, variantId);
  if (!variant) return { ok: false, error: "Variant vanished." };
  try {
    const publisher = getPublisher(variant.platform, connection);
    await publisher.deletePost(connection!, externalId);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Platform delete failed." };
  }
  mutateCsDb((db) => {
    const row = findVariant(db, variantId, portalId);
    if (!row) return;
    row.status = "rolled_back";
    row.updatedAt = now;
    pushAudit(db, {
      portalId,
      actor: "user:owner",
      actorType: "user",
      action: "variant.rollback",
      entity: row.id,
      before: { externalPostId: row.externalPostId, permalink: row.permalink },
      after: { rolledBack: true },
      now,
    });
  });
  return { ok: true };
}

function findVariantInDb(portalId: string, variantId: string): PostVariant | null {
  let out: PostVariant | null = null;
  mutateCsDb((db) => {
    out = findVariant(db, variantId, portalId);
  });
  return out;
}

/** Global/per-client kill switch + "pause all scheduled" (plan §10). */
export function setKillSwitch(portalId: string, on: boolean, now = Date.now()): void {
  mutateCsDb((db) => {
    const s = db.settings.find((x) => x.portalId === portalId);
    if (s) {
      s.killSwitch = on;
      s.updatedAt = now;
    }
    pushAudit(db, {
      portalId,
      actor: "user:owner",
      actorType: "user",
      action: on ? "kill_switch.on" : "kill_switch.off",
      entity: portalId,
      now,
    });
  });
}

export function setPauseAll(portalId: string, on: boolean, now = Date.now()): void {
  mutateCsDb((db) => {
    const s = db.settings.find((x) => x.portalId === portalId);
    if (s) {
      s.pausedAll = on;
      s.updatedAt = now;
    }
    pushAudit(db, {
      portalId,
      actor: "user:owner",
      actorType: "user",
      action: on ? "pause_all.on" : "pause_all.off",
      entity: portalId,
      now,
    });
  });
}

/** Jobs pending for the Publishing Queue view. */
export function queueView(db: CsDb, portalId: string): (PublishJob & { title: string; platform: Platform })[] {
  return listJobs(db, portalId).map((job) => {
    const variant = db.variants.find((v) => v.id === job.postVariantId);
    const item = db.calendarItems.find((i) => i.id === job.calendarItemId);
    return { ...job, title: item?.title ?? "(untitled)", platform: variant?.platform ?? "facebook" };
  });
}


// ─── One-click "Post now" ───────────────────────────────────────────────────

export interface PostNowResult {
  ok: boolean;
  state: "published" | "failed" | "retrying" | "blocked";
  permalink?: string;
  error?: string;
}

/**
 * Publishes ONE platform variant immediately: clicking "Post now" is the approval, then the same publisher
 * pipeline as a scheduled post runs at once (kill switch, connection health, Policy Guard, caps, retries).
 * Policy-failed drafts are never posted.
 */
export async function publishVariantNow(portalId: string, variantId: string, now = Date.now()): Promise<PostNowResult> {
  let jobId = "";
  let blocked = "";
  mutateCsDb((db) => {
    const variant = findVariant(db, variantId, portalId);
    if (!variant) {
      blocked = "Draft not found.";
      return;
    }
    if (variant.status === "published") {
      blocked = "Already published.";
      return;
    }
    if (variant.status === "rejected" || variant.status === "rolled_back") {
      blocked = `This draft is ${variant.status}.`;
      return;
    }
    if (variant.policyStatus === "failed") {
      blocked = `Policy Guard blocked this draft: ${variant.policyReasons.join(" | ") || "fix the flagged issues first."}`;
      return;
    }
    const item = findItem(db, variant.calendarItemId, portalId);
    if (!item) {
      blocked = "Calendar item not found.";
      return;
    }
    // A job already waiting for this variant is reused (double clicks never double-post).
    const key = jobIdempotencyKey(variant.id, now);
    const open = db.jobs.find((j) => j.postVariantId === variant.id && (j.state === "scheduled" || j.state === "running"));
    if (open && open.state === "running") {
      blocked = "This post is already being published.";
      return;
    }
    const job: PublishJob =
      open ?? {
        id: uid("job"),
        portalId,
        postVariantId: variant.id,
        calendarItemId: item.id,
        idempotencyKey: key,
        state: "scheduled",
        attempts: 0,
        maxAttempts: MAX_ATTEMPTS,
        nextAttemptAt: now,
        externalPostId: null,
        permalink: null,
        error: "",
        errorClass: "",
        createdAt: now,
        updatedAt: now,
        publishedAt: null,
      };
    job.nextAttemptAt = now;
    if (!open) db.jobs.push(job);
    variant.status = "scheduled";
    variant.error = "";
    variant.updatedAt = now;
    if (item.status !== "published") item.status = "scheduled";
    item.scheduledAt = now;
    item.updatedAt = now;
    jobId = job.id;
    pushAudit(db, { portalId, actor: "user:owner", actorType: "user", action: "variant.approved", entity: variant.id, after: { postNow: true, job: job.id }, now });
  });
  if (blocked) return { ok: false, state: "blocked", error: blocked };

  await runDueJobs(now, jobId);

  let out: PostNowResult = { ok: false, state: "failed", error: "Unknown result." };
  mutateCsDb((db) => {
    const job = findJob(db, jobId, portalId);
    const variant = job ? findVariant(db, job.postVariantId, portalId) : null;
    if (!job || !variant) return;
    if (job.state === "published") out = { ok: true, state: "published", permalink: job.permalink ?? variant.permalink ?? undefined };
    else if (job.state === "scheduled") out = { ok: false, state: "retrying", error: job.error || "Will retry shortly." };
    else out = { ok: false, state: "failed", error: job.error || variant.error || "Publishing failed." };
  });
  return out;
}
