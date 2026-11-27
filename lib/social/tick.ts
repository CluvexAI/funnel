// Social Media app: the cron pass. Scheduled posts whose time has come are published, once per workspace (a held, paused or blocked, workspace is skipped).
import { heldKind } from "@/lib/admin/access";
import { allWorkspaces, runInWorkspace } from "@/lib/workspace-context";
import { runDuePostsAsync } from "./publish";
import { runRecurring } from "./store-content";
import { runFeeds, runRecycle, runReviews } from "./store-more";
import { runSync } from "./sync";
import { runWeekly } from "@/lib/social-ai/employee";

export async function runSocialTick(now: number = Date.now()): Promise<{ published: number; failed: number; recurring: number; feeds: number; reviews: number; recycled: number }> {
  let published = 0, failed = 0, recurring = 0, feeds = 0, reviews = 0, recycled = 0;
  for (const ws of allWorkspaces()) {
    if (heldKind(ws)) continue;
    // Recurring rules are topped up first, so a post that is due right now goes out in the same pass.
    recurring += runInWorkspace(ws, () => runRecurring(now)).made;
    // Feeds and reviews make posts to approve; evergreen categories queue their published posts again.
    feeds += (await runInWorkspace(ws, () => runFeeds(now))).created;
    reviews += runInWorkspace(ws, () => runReviews(now));
    const r = await runInWorkspace(ws, () => runDuePostsAsync(now));
    published += r.published; failed += r.failed;
    recycled += runInWorkspace(ws, () => runRecycle(now));
    await runInWorkspace(ws, () => runSync(now)); // results, comments and followers of real accounts (each at most every 30 minutes)
  }
  await runWeekly(now).catch(() => null); // the weekly suggestions of the AI employee: drafts for approval, never published
  return { published, failed, recurring, feeds, reviews, recycled };
}
