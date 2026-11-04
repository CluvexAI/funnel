// Content Studio — scheduler & publishing pipeline (plan §10, §16): status transitions,
// idempotent job creation, kill switch, retry without duplicates, backoff, reconciler.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encrypt } from "@/lib/client-portals/crypto";
import {
  backoffMs,
  canTransition,
  cancelJob,
  jobIdempotencyKey,
  reconcile,
  retryJob,
  runDueJobs,
  scheduleItem,
  setKillSwitch,
  setPauseAll,
} from "@/lib/content-studio/scheduler";
import { mutateCsDb, getCsDb, findVariant, findJob, defaultSettings, defaultBrandProfile, uid } from "@/lib/content-studio/store";
import type { CalendarItem, PostVariant, PublishJob, SocialConnection } from "@/lib/content-studio/types";

let dir: string;
let previous: string | undefined;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "cs-scheduler-"));
  previous = process.env.CONTENT_STUDIO_STORE_PATH;
  process.env.CONTENT_STUDIO_STORE_PATH = path.join(dir, "store.json");
});

afterEach(() => {
  if (previous === undefined) delete process.env.CONTENT_STUDIO_STORE_PATH;
  else process.env.CONTENT_STUDIO_STORE_PATH = previous;
  rmSync(dir, { recursive: true, force: true });
});

function seed(opts: { caption?: string; variantStatus?: PostVariant["status"]; jobState?: PublishJob["state"]; killSwitch?: boolean; withJob?: boolean; externalPostId?: string } = {}) {
  const portalId = "portal_1";
  const now = Date.now();
  return mutateCsDb((db) => {
    const settings = { ...defaultSettings(portalId), killSwitch: opts.killSwitch ?? false };
    db.settings.push(settings);
    db.brandProfiles.push(defaultBrandProfile(portalId));
    const connection: SocialConnection = {
      id: uid("conn"),
      portalId,
      platform: "facebook",
      externalId: "page_123",
      name: "Test Page",
      encryptedToken: encrypt("token-abc"),
      scopes: "pages_manage_posts",
      status: "connected",
      expiresAt: null,
      connectedAt: now,
      lastHealthAt: null,
      healthReason: "",
      extra: {},
    };
    db.connections.push(connection);
    const item: CalendarItem = {
      id: uid("cal"),
      portalId,
      ideaId: null,
      title: "Test post",
      scheduledAt: now - 5000,
      status: "scheduled",
      autonomyLevel: "approve_then_publish",
      campaign: "",
      notes: "",
      createdBy: "owner",
      createdAt: now,
      updatedAt: now,
    };
    db.calendarItems.push(item);
    const variant: PostVariant = {
      id: uid("pv"),
      calendarItemId: item.id,
      portalId,
      platform: "facebook",
      connectionId: connection.id,
      format: "text",
      caption: opts.caption ?? "A perfectly normal caption.",
      hashtags: [],
      cta: "Learn more",
      mediaIds: [],
      policyStatus: "pass",
      policyReasons: [],
      status: opts.variantStatus ?? "scheduled",
      externalPostId: opts.externalPostId ?? null,
      permalink: null,
      error: "",
      publishedAt: null,
      extra: {},
      updatedAt: now,
    };
    db.variants.push(variant);
    if (opts.withJob !== false) {
      db.jobs.push({
        id: uid("job"),
        portalId,
        postVariantId: variant.id,
        calendarItemId: item.id,
        idempotencyKey: jobIdempotencyKey(variant.id, item.scheduledAt),
        state: opts.jobState ?? "scheduled",
        attempts: 0,
        maxAttempts: 5,
        nextAttemptAt: now - 1000,
        externalPostId: opts.externalPostId ?? null,
        permalink: null,
        error: "",
        errorClass: "",
        createdAt: now,
        updatedAt: now,
        publishedAt: null,
      });
    }
    return { portalId, itemId: item.id, variantId: variant.id, now };
  });
}

describe("status transitions", () => {
  it("follows the plan §6 flow and rejects invalid jumps", () => {
    expect(canTransition("idea", "drafted")).toBe(true);
    expect(canTransition("drafted", "pending_approval")).toBe(true);
    expect(canTransition("pending_approval", "approved")).toBe(true);
    expect(canTransition("approved", "scheduled")).toBe(true);
    expect(canTransition("scheduled", "publishing")).toBe(true);
    expect(canTransition("publishing", "published")).toBe(true);
    expect(canTransition("idea", "published")).toBe(false);
    expect(canTransition("published", "scheduled")).toBe(false);
    expect(canTransition("published", "rolled_back")).toBe(true);
    expect(canTransition("failed", "scheduled")).toBe(true);
  });
});

describe("backoff", () => {
  it("grows exponentially with jitter and is capped", () => {
    const deterministic = () => 0.5; // middle of the jitter band
    const b0 = backoffMs(0, deterministic);
    const b1 = backoffMs(1, deterministic);
    const b5 = backoffMs(5, deterministic);
    expect(b1).toBeGreaterThan(b0);
    expect(b5).toBeLessThanOrEqual(30 * 60_000);
    // ±15% jitter
    expect(backoffMs(0, () => 0)).toBeGreaterThanOrEqual(Math.round(60_000 * 0.85) - 1);
    expect(backoffMs(0, () => 1)).toBeLessThanOrEqual(Math.round(60_000 * 1.15) + 1);
  });
});

describe("scheduleItem idempotency", () => {
  it("creates one job per variant and never duplicates on repeat", () => {
    const { portalId, itemId, now } = seed({ withJob: false, variantStatus: "approved" });
    const first = scheduleItem(portalId, itemId, now + 60_000, now);
    expect(first.ok).toBe(true);
    expect(first.jobs).toHaveLength(1);
    const second = scheduleItem(portalId, itemId, now + 60_000, now);
    expect(second.jobs).toHaveLength(1);
    expect(second.jobs[0].id).toBe(first.jobs[0].id);
    const jobs = getCsDb().jobs.filter((j) => j.calendarItemId === itemId);
    expect(jobs).toHaveLength(1);
  });

  it("blocks scheduling when drafts are unapproved (approve_then_publish)", () => {
    const { portalId, itemId, now } = seed({ withJob: false, variantStatus: "drafted" });
    const result = scheduleItem(portalId, itemId, now + 60_000, now);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("approved");
  });
});

describe("runDueJobs", () => {
  it("publishes a due job in sandbox and marks variant + item published", async () => {
    const { portalId, variantId, now } = seed();
    const result = await runDueJobs(now + 1000);
    expect(result.published).toBe(1);
    const variant = findVariant(getCsDb(), variantId, portalId);
    expect(variant?.status).toBe("published");
    expect(variant?.externalPostId).toMatch(/^sandbox_facebook_/);
    expect(variant?.permalink).toBeTruthy();
  });

  it("holds everything when the kill switch is on (retryable)", async () => {
    const { now, variantId, portalId } = seed({ killSwitch: true });
    const result = await runDueJobs(now + 1000);
    expect(result.published).toBe(0);
    expect(result.retried).toBe(1);
    const variant = findVariant(getCsDb(), variantId, portalId);
    expect(variant?.status).toBe("failed");
    const job = getCsDb().jobs.find((j) => j.postVariantId === variantId);
    expect(job?.state).toBe("scheduled");
    expect(job?.error).toContain("Kill switch");
  });

  it("pause-all also holds jobs", async () => {
    const { now, portalId } = seed();
    setPauseAll(portalId, true);
    const result = await runDueJobs(now + 1000);
    expect(result.published).toBe(0);
  });

  it("simulated 429 retries with backoff; simulated policy violation fails fatally", async () => {
    const rate = seed({ caption: "hello [SIMULATE-429]" });
    await runDueJobs(rate.now + 1000);
    const job1 = getCsDb().jobs[0];
    expect(job1.state).toBe("scheduled");
    expect(job1.errorClass).toBe("retryable");
    expect(job1.nextAttemptAt).toBeGreaterThan(rate.now + 1000);

    // Fresh store for the fatal case.
    mutateCsDb((db) => {
      db.jobs = [];
      db.variants = [];
      db.calendarItems = [];
    });
    const fatal = seed({ caption: "bad [SIMULATE-POLICY]" });
    const result = await runDueJobs(fatal.now + 1000);
    expect(result.failed).toBe(1);
    const job2 = getCsDb().jobs[0];
    expect(job2.state).toBe("failed");
    expect(job2.errorClass).toBe("fatal");
  });

  it("never double-posts: a job with an externalPostId is not re-executed", async () => {
    const { now, variantId, portalId } = seed({ externalPostId: "sandbox_facebook_prior" });
    const result = await runDueJobs(now + 1000);
    expect(result.published).toBe(0); // normalised without publishing
    expect(result.attempted).toBe(0);
    const variant = findVariant(getCsDb(), variantId, portalId);
    expect(variant?.externalPostId).toBe("sandbox_facebook_prior");
    const published = getCsDb().variants.filter((v) => v.publishedAt != null);
    expect(published).toHaveLength(0);
  });

  it("needs_attention failures (expired token) fail immediately without endless retries", async () => {
    const { now } = seed({ caption: "x [SIMULATE-TOKEN]" });
    const result = await runDueJobs(now + 1000);
    expect(result.failed).toBe(1);
    const job = getCsDb().jobs[0];
    expect(job.state).toBe("failed");
    expect(job.errorClass).toBe("needs_attention");
  });
});

describe("manual controls", () => {
  it("retryJob refuses published jobs (idempotency guard)", async () => {
    const { portalId, now, variantId } = seed();
    await runDueJobs(now + 1000);
    const job = getCsDb().jobs.find((j) => j.postVariantId === variantId)!;
    const result = retryJob(portalId, job.id);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("double-post");
  });

  it("retryJob re-queues a failed job and resets attempts", async () => {
    const { portalId, now, variantId } = seed({ caption: "x [SIMULATE-POLICY]" });
    await runDueJobs(now + 1000);
    const job = getCsDb().jobs.find((j) => j.postVariantId === variantId)!;
    const result = retryJob(portalId, job.id);
    expect(result.ok).toBe(true);
    const after = findJob(getCsDb(), job.id, portalId);
    expect(after?.state).toBe("scheduled");
    expect(after?.attempts).toBe(0);
  });

  it("cancelJob stops a scheduled job", () => {
    const { portalId } = seed();
    const job = getCsDb().jobs[0];
    expect(cancelJob(portalId, job.id).ok).toBe(true);
    expect(findJob(getCsDb(), job.id, portalId)?.state).toBe("cancelled");
  });
});

describe("reconciler", () => {
  it("recovers stuck running jobs and creates missing jobs for scheduled items", () => {
    const { portalId, now, variantId } = seed({ jobState: "running", withJob: true });
    mutateCsDb((db) => {
      const job = db.jobs[0];
      job.updatedAt = now - 30 * 60_000; // stuck for 30 min
    });
    const fixed = reconcile(now);
    expect(fixed).toBeGreaterThanOrEqual(1);
    const job = getCsDb().jobs[0];
    expect(job.state).toBe("scheduled");
    expect(job.error).toContain("reconciler");

    // Remove the job entirely — the reconciler recreates it for the scheduled item.
    mutateCsDb((db) => {
      db.jobs = [];
      const variant = db.variants.find((v) => v.id === variantId);
      if (variant) variant.status = "approved";
      const item = db.calendarItems.find((i) => i.portalId === portalId);
      if (item) item.status = "scheduled";
    });
    reconcile(now);
    expect(getCsDb().jobs).toHaveLength(1);
    expect(getCsDb().jobs[0].postVariantId).toBe(variantId);
    expect(getCsDb().jobs[0].idempotencyKey).toBe(jobIdempotencyKey(variantId, getCsDb().calendarItems[0].scheduledAt));
  });

  it("cancels jobs whose items were paused or rejected", () => {
    seed();
    mutateCsDb((db) => {
      const item = db.calendarItems[0];
      item.status = "paused";
    });
    reconcile(Date.now());
    expect(getCsDb().jobs[0].state).toBe("cancelled");
  });

  it("kill switch flips audit and blocks nothing structurally", () => {
    const { portalId } = seed();
    setKillSwitch(portalId, true);
    expect(getCsDb().settings[0].killSwitch).toBe(true);
    setKillSwitch(portalId, false);
    expect(getCsDb().settings[0].killSwitch).toBe(false);
  });
});
