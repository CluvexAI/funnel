// Short Video Reels: "Schedule & Post". A reel is not posted by a second system: it becomes a post in the Social Media app (the same planner, approval and publishers, and the accounts connected under Socials),
// so everything there applies: connected accounts, the scheduler, retries, and the post list showing what happened. Instagram Reels is supported. YouTube Shorts is not: Social Media cannot post to YouTube yet,
// so for YouTube the reel is downloaded and uploaded in YouTube Studio, and the result says so.

import { createPost, getBrand, listAccounts } from "@/lib/social/store";
import { getProject, getReel, listReels, patchReel } from "./store";
import type { ActionResult } from "./pipeline";
import { PLATFORM_LABEL, type ReelPlatform } from "./shared";

export interface ScheduleInput { brandId: string; platforms: ReelPlatform[]; publishAt: number; title?: string; description?: string; hashtags?: string[]; firstComment?: string }

const bad = (error: string, status: 400 | 404 | 409 = 400): { ok: false; error: string; status: 400 | 404 | 409 } => ({ ok: false, error, status });
const origin = (env: NodeJS.ProcessEnv = process.env) => (env.APP_ORIGIN || "http://localhost:3000").replace(/\/$/, "");

export function scheduleReel(reelId: string, input: ScheduleInput, now = Date.now()): ActionResult<{ postId: string | null; scheduledAt: number; skipped: string[] }> {
  const reel = getReel(reelId);
  if (!reel) return bad("Reel not found.", 404);
  if (!reel.file) return bad("This reel has no video yet.", 409);
  if (reel.status !== "approved") return bad(reel.status === "scheduled" ? "This reel is already scheduled." : "Approve the reel before scheduling it.", 409);
  const project = getProject(reel.projectId);
  if (!project) return bad("Project not found.", 404);
  if (!Number.isFinite(input.publishAt) || input.publishAt < now + 60_000) return bad("Choose a date and time at least a minute from now.");
  if (!getBrand(input.brandId)) return bad("Choose which brand to post for.");
  const wanted = input.platforms.filter((p) => project.platforms.includes(p));
  if (!wanted.length) return bad("Choose a platform.");
  const skipped: string[] = [];

  const targetAccountIds: string[] = [];

  if (wanted.includes("ig")) {
    const igAccounts = listAccounts(input.brandId).filter((a) => a.platform === "instagram" && a.status === "connected");
    if (!igAccounts.length) {
      return bad("No Instagram account is connected for this brand. Click 'Login Instagram' to connect your account first.", 409);
    }
    targetAccountIds.push(...igAccounts.map((a) => a.id));
  }

  if (wanted.includes("yt")) {
    const ytAccounts = listAccounts(input.brandId).filter((a) => a.platform === "youtube" && a.status === "connected");
    if (!ytAccounts.length) {
      return bad("No YouTube account is connected for this brand. Click 'Login YouTube' to connect your account first.", 409);
    }
    targetAccountIds.push(...ytAccounts.map((a) => a.id));
  }

  if (!targetAccountIds.length) {
    return bad("No connected accounts found for the selected platforms. Connect your accounts first.", 409);
  }

  const tags = (input.hashtags ?? reel.copy.hashtags).filter(Boolean).join(" ");
  const caption = [(input.description ?? reel.copy.postDescription).trim(), tags].filter(Boolean).join("\n\n").slice(0, 2200);
  const made = createPost(input.brandId, {
    caption,
    mediaUrls: [`${origin()}/api/uploads/${reel.file}`],
    type: "reel",
    accountIds: targetAccountIds,
    scheduledAt: input.publishAt,
    firstComment: input.firstComment ?? reel.copy.firstComment,
  }, now);
  if (!made.ok) return bad(made.error, made.status === 404 ? 404 : made.status === 409 ? 409 : 400);
  patchReel(reelId, { status: "scheduled", postId: made.value.id });
  return { ok: true, value: { postId: made.value.id, scheduledAt: input.publishAt, skipped } };
}

/** How many reels of a project are waiting, approved or scheduled (for the studio's counters). */
export const reelCounts = (projectId: string) => {
  const r = listReels(projectId);
  return { total: r.length, review: r.filter((x) => x.status === "review").length, approved: r.filter((x) => x.status === "approved").length, scheduled: r.filter((x) => x.status === "scheduled").length, failed: r.filter((x) => x.status === "failed").length };
};
