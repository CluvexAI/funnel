// Social Media app, phase 3: comments, results, category queues, RSS feeds, review rules and Social Intelligence.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "sm3-"));
process.env.SOCIAL_MEDIA_STORE_PATH = path.join(dir, "agency.json");
process.env.SOCIAL_MEDIA_STORE_PATH_RS_5 = path.join(dir, "rs5.json");
process.env.SOCIAL_MEDIA_STORE_PATH_RS_6 = path.join(dir, "rs6.json");

const more = await import("../more");
const store = await import("../store");
const sm = await import("../store-more");
const { runInWorkspace } = await import("@/lib/workspace-context");

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 22, 10, 0, 0); // a Sunday

function setup() {
  const b = store.listBrands(NOW)[0];
  const fb = store.connectSandbox(b.id, "facebook", "Page", NOW);
  const ig = store.connectSandbox(b.id, "instagram", "Insta", NOW);
  if (!fb.ok || !ig.ok) throw new Error("x");
  return { b, fb: fb.value, ig: ig.value };
}

describe("comments", () => {
  it("are added by hand on a test account, listed newest first with filters, marked read, replied to and deleted", () => {
    runInWorkspace("rs-5", () => {
      const { b, fb, ig } = setup();
      const a = sm.addComment(b.id, fb.id, { author: "Asha", text: "Love this offer!" }, undefined, NOW);
      const c = sm.addComment(b.id, ig.id, { author: "Ravi", text: "Do you deliver?" }, undefined, NOW + 1000);
      if (!a.ok || !c.ok) throw new Error("x");
      expect(a.value).toMatchObject({ source: "test", platform: "facebook", readAt: null });
      expect(sm.listComments(b.id, {}).items.map((x) => x.author)).toEqual(["Ravi", "Asha"]);
      expect(sm.listComments(b.id, { platform: "facebook" }).items.map((x) => x.author)).toEqual(["Asha"]);
      expect(sm.listComments(b.id, { q: "deliver" }).items).toHaveLength(1);
      expect(sm.listComments(b.id, { unread: true }).unread).toBe(2);
      expect(sm.markRead(b.id, [a.value.id], NOW + 5)).toMatchObject({ ok: true, value: { changed: 1 } });
      expect(sm.listComments(b.id, { unread: true }).items.map((x) => x.author)).toEqual(["Ravi"]);
      expect(sm.replyToComment(b.id, c.value.id, "Yes, within 5 km.", NOW + 9)).toMatchObject({ ok: true, value: { reply: "Yes, within 5 km.", repliedAt: NOW + 9, readAt: NOW + 9 } });
      expect(sm.listComments(b.id, { replied: false }).items.map((x) => x.author)).toEqual(["Asha"]);
      expect(sm.replyToComment(b.id, c.value.id, "  ")).toMatchObject({ ok: false });
      expect(sm.markRead(b.id, "all")).toMatchObject({ ok: true, value: { changed: 0 } }); // replying already marked it read
      expect(sm.deleteComment(b.id, a.value.id)).toMatchObject({ ok: true });
      expect(sm.listComments(b.id, {}).total).toBe(1);
    });
  });
  it("refuse an empty comment, an account of another brand, and are removed with their account", () => {
    runInWorkspace("rs-5", () => {
      const b = store.listBrands(NOW)[0];
      const [acc] = store.listAccounts(b.id);
      expect(sm.addComment(b.id, acc.id, { text: " " })).toMatchObject({ ok: false });
      expect(sm.addComment(b.id, "other", { text: "hi" })).toMatchObject({ ok: false, status: 404 });
      sm.addComment(b.id, acc.id, { text: "to be removed" });
      store.removeAccount(b.id, acc.id);
      expect(sm.listComments(b.id, { q: "removed" }).total).toBe(0);
    });
  });
});

describe("results and followers", () => {
  it("are entered for a published post only, as whole numbers, and summed per period against the period before", () => {
    runInWorkspace("rs-5", () => {
      const b = store.listBrands(NOW)[0];
      const fb = store.connectSandbox(b.id, "facebook", "Results page", NOW);
      if (!fb.ok) throw new Error("x");
      const draft = store.createPost(b.id, { caption: "not out yet" }, NOW);
      const out = store.createPost(b.id, { caption: "out", accountIds: [fb.value.id], scheduledAt: NOW - 2 * DAY }, NOW - 3 * DAY);
      const old = store.createPost(b.id, { caption: "older", accountIds: [fb.value.id], scheduledAt: NOW - 9 * DAY }, NOW - 10 * DAY);
      if (!draft.ok || !out.ok || !old.ok) throw new Error("x");
      store.publishNow(b.id, out.value.id, NOW - 2 * DAY);
      store.publishNow(b.id, old.value.id, NOW - 9 * DAY);
      expect(sm.recordResult(b.id, draft.value.id, { likes: 1 })).toMatchObject({ ok: false, status: 409 });
      expect(sm.recordResult(b.id, out.value.id, { likes: -1 })).toMatchObject({ ok: false });
      expect(sm.recordResult(b.id, out.value.id, { likes: 1.5 })).toMatchObject({ ok: false });
      sm.recordResult(b.id, out.value.id, { likes: 40, comments: 5, impressions: 900 }, NOW);
      sm.recordResult(b.id, old.value.id, { likes: 10, comments: 1, impressions: 200 }, NOW);
      sm.recordResult(b.id, out.value.id, { likes: 42, comments: 5, impressions: 950 }, NOW); // updating, not adding
      expect(sm.listResults(b.id).filter((r) => r.postId === out.value.id)).toHaveLength(1);
      expect(sm.recordFollowers(b.id, fb.value.id, 1200, NOW)).toMatchObject({ ok: true });
      expect(sm.recordFollowers(b.id, fb.value.id, -3, NOW)).toMatchObject({ ok: false });
      const t = sm.resultTotals(b.id, NOW - 7 * DAY, NOW, []);
      expect(t.current).toMatchObject({ posts: 1, likes: 42, comments: 5, impressions: 950, followers: 1200 });
      expect(t.previous).toMatchObject({ posts: 1, likes: 10, impressions: 200 });
      expect(sm.resultTotals(b.id, NOW - 7 * DAY, NOW, ["nobody"]).current.posts).toBe(0);
    });
  });
});

describe("category queue", () => {
  const cat = { slots: [{ day: 1, time: "09:00" }, { day: 3, time: "18:30" }] };
  it("finds the next free slot, skips taken ones, and never returns a time in the past", () => {
    const first = more.nextFreeSlot(cat, [], NOW); // after Sunday 10:00 -> Monday 09:00
    expect(new Date(first!).toISOString()).toBe("2026-11-23T09:00:00.000Z");
    const second = more.nextFreeSlot(cat, [first!], NOW);
    expect(new Date(second!).toISOString()).toBe("2026-11-25T18:30:00.000Z");
    const third = more.nextFreeSlot(cat, [first!, second!], NOW);
    expect(new Date(third!).toISOString()).toBe("2026-11-30T09:00:00.000Z");
    expect(more.nextFreeSlot({ slots: [] }, [], NOW)).toBeNull();
  });
  it("is made with valid slots only", () => {
    expect(more.cleanCategory({ name: "Tips", slots: [{ day: 1, time: "09:00" }] })).toMatchObject({ ok: true });
    for (const bad of [{ name: "", slots: [{ day: 1, time: "09:00" }] }, { name: "x", slots: [] }, { name: "x", slots: [{ day: 7, time: "09:00" }] }, { name: "x", slots: [{ day: 1, time: "25:00" }] }]) expect(more.cleanCategory(bad)).toMatchObject({ ok: false });
  });
  it("queues posts one after the other, requeues without clashing with itself, and recycles evergreen posts once", () => {
    runInWorkspace("rs-5", () => {
      const { b, fb } = setup();
      const c = sm.createCategory(b.id, { name: "Evergreen tips", slots: cat.slots, recycle: true }, NOW);
      if (!c.ok) throw new Error(c.error);
      const p1 = store.createPost(b.id, { caption: "Tip 1", accountIds: [fb.id] }, NOW);
      const p2 = store.createPost(b.id, { caption: "Tip 2", accountIds: [fb.id] }, NOW);
      const bare = store.createPost(b.id, { caption: "No account" }, NOW);
      if (!p1.ok || !p2.ok || !bare.ok) throw new Error("x");
      const q1 = sm.queuePost(b.id, p1.value.id, c.value.id, NOW);
      const q2 = sm.queuePost(b.id, p2.value.id, c.value.id, NOW);
      expect(q1).toMatchObject({ ok: true, value: { status: "scheduled", scheduledAt: Date.UTC(2026, 10, 23, 9) } });
      expect(q2).toMatchObject({ ok: true, value: { scheduledAt: Date.UTC(2026, 10, 25, 18, 30) } });
      expect(sm.queuePost(b.id, p1.value.id, c.value.id, NOW)).toMatchObject({ ok: true, value: { scheduledAt: Date.UTC(2026, 10, 23, 9) } }); // keeps its own slot
      expect(sm.queuePost(b.id, bare.value.id, c.value.id, NOW)).toMatchObject({ ok: false });
      expect(sm.queuePost(b.id, p1.value.id, "nope", NOW)).toMatchObject({ ok: false, status: 404 });

      store.runDuePosts(Date.UTC(2026, 10, 23, 9, 5)); // Tip 1 goes out
      expect(sm.runRecycle(Date.UTC(2026, 10, 23, 9, 6))).toBe(1);
      expect(sm.runRecycle(Date.UTC(2026, 10, 23, 9, 7))).toBe(0); // once per post
      const again = store.listPosts(b.id, { q: "Tip 1", status: ["scheduled"] }, { page: 1, pageSize: 10 }).items;
      expect(again).toHaveLength(1);
      expect(again[0].scheduledAt).toBeGreaterThan(Date.UTC(2026, 10, 23, 9, 6));
      expect(sm.deleteCategory(b.id, c.value.id)).toMatchObject({ ok: true });
      expect(store.getPost(b.id, p2.value.id)?.categoryId).toBeUndefined();
    });
  });
});

describe("RSS", () => {
  const rss = `<?xml version="1.0"?><rss><channel><title>Blog</title>
    <item><title>Five SEO tips</title><link>https://example.com/seo</link><guid>post-1</guid><description><![CDATA[<p>Short <b>summary</b> &amp; more</p>]]></description></item>
    <item><title>AEO guide</title><link>javascript:alert(1)</link><guid>post-2</guid><description>Plain text</description></item></channel></rss>`;
  const atom = `<feed><entry><title>Atom entry</title><link href="https://example.com/a"/><id>urn:1</id><summary>Atom summary</summary></entry></feed>`;

  it("reads RSS and Atom, strips tags, and keeps only web links", () => {
    const items = more.parseFeed(rss);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ guid: "post-1", title: "Five SEO tips", link: "https://example.com/seo", summary: "Short summary & more" });
    expect(items[1].link).toBe(""); // not a web address
    expect(more.parseFeed(atom)[0]).toMatchObject({ title: "Atom entry", link: "https://example.com/a", guid: "urn:1" });
    expect(more.parseFeed("<html>not a feed</html>")).toEqual([]);
  });
  it("remembers the first check, then makes posts to approve for new items only, never the same one twice", async () => {
    await runInWorkspace("rs-5", async () => {
      const { b, fb } = setup();
      const f = sm.createFeed(b.id, { url: "https://example.com/feed.xml", accountIds: [fb.id], frequency: "hourly" }, NOW);
      if (!f.ok) throw new Error(f.error);
      expect(sm.createFeed(b.id, { url: "ftp://x", accountIds: [fb.id] }, NOW)).toMatchObject({ ok: false });
      expect(sm.createFeed(b.id, { url: "https://example.com/f", accountIds: [] }, NOW)).toMatchObject({ ok: false });
      let body = rss;
      const fetcher = async () => body;
      expect(await sm.checkFeed(b.id, f.value.id, fetcher, NOW)).toMatchObject({ ok: true, value: { created: 0 } }); // first check: remember, do not flood
      body = rss.replace("</channel>", `<item><title>Brand new post</title><link>https://example.com/new</link><guid>post-3</guid><description>Fresh</description></item></channel>`);
      expect(await sm.checkFeed(b.id, f.value.id, fetcher, NOW + 1000)).toMatchObject({ ok: true, value: { created: 1 } });
      expect(await sm.checkFeed(b.id, f.value.id, fetcher, NOW + 2000)).toMatchObject({ ok: true, value: { created: 0 } });
      const made = store.listPosts(b.id, { q: "Brand new" }, { page: 1, pageSize: 10 }).items;
      expect(made).toHaveLength(1);
      expect(made[0]).toMatchObject({ status: "pending_approval", source: "rss", link: "https://example.com/new" });
    });
  });
  it("records an error instead of failing, and the cron pass checks only the feeds that are due", async () => {
    await runInWorkspace("rs-6", async () => {
      const { b, fb } = setup();
      const f = sm.createFeed(b.id, { url: "https://example.com/broken.xml", accountIds: [fb.id], frequency: "daily" }, NOW);
      if (!f.ok) throw new Error("x");
      const boom = async () => { throw new Error("connection refused"); };
      expect(await sm.runFeeds(NOW, boom)).toEqual({ checked: 1, created: 0 });
      expect(sm.listFeeds(b.id)[0].lastError).toMatch(/connection refused/);
      expect(await sm.runFeeds(NOW + 3_600_000, boom)).toEqual({ checked: 0, created: 0 }); // daily: not due again
      expect(await sm.runFeeds(NOW + DAY, boom)).toEqual({ checked: 1, created: 0 });
      sm.setFeedStatus(b.id, f.value.id, "paused");
      expect(await sm.runFeeds(NOW + 3 * DAY, boom)).toEqual({ checked: 0, created: 0 });
      expect(sm.deleteFeed(b.id, f.value.id)).toMatchObject({ ok: true });
    });
  });
});

describe("review rules", () => {
  it("turn reviews at or above the minimum rating into posts to approve, each review once, and never below it", () => {
    runInWorkspace("rs-5", () => {
      const { b, fb } = setup();
      expect(sm.createReviewRule(b.id, { accountIds: [fb.id], minRating: 6 }, NOW)).toMatchObject({ ok: false });
      expect(sm.createReviewRule(b.id, { accountIds: [fb.id], minRating: 4, template: "No placeholder" }, NOW)).toMatchObject({ ok: false });
      expect(sm.createReviewRule(b.id, { accountIds: [], minRating: 4 }, NOW)).toMatchObject({ ok: false });
      const low = sm.addReview(b.id, { author: "Sam", rating: 3, text: "It was fine" }, NOW);
      expect(low).toMatchObject({ ok: true });
      const rule = sm.createReviewRule(b.id, { accountIds: [fb.id], minRating: 4 }, NOW + 1);
      if (!rule.ok) throw new Error("x");
      sm.addReview(b.id, { author: "Maya", rating: 5, text: "Best pizza in town" }, NOW + 2);
      const made = store.listPosts(b.id, { q: "Best pizza" }, { page: 1, pageSize: 10 }).items;
      expect(made).toHaveLength(1);
      expect(made[0]).toMatchObject({ status: "pending_approval", source: "review" });
      expect(made[0].caption).toContain("5/5 from Maya");
      expect(made[0].caption).toContain("Best pizza in town");
      expect(store.listPosts(b.id, { q: "It was fine" }, { page: 1, pageSize: 10 }).total).toBe(0); // 3 stars: below the minimum
      expect(sm.runReviews(NOW + 10)).toBe(0); // each review is used once
      sm.setReviewRuleStatus(b.id, rule.value.id, "paused");
      sm.addReview(b.id, { author: "Lee", rating: 5, text: "Paused rule review" }, NOW + 20);
      expect(store.listPosts(b.id, { q: "Paused rule" }, { page: 1, pageSize: 10 }).total).toBe(0);
      sm.setReviewRuleStatus(b.id, rule.value.id, "active");
      expect(sm.runReviews(NOW + 30)).toBe(1); // the cron pass catches up
      expect(sm.addReview(b.id, { rating: 9, text: "x" })).toMatchObject({ ok: false });
      expect(sm.deleteReviewRule(b.id, rule.value.id)).toMatchObject({ ok: true });
    });
  });
});

describe("Social Intelligence", () => {
  it("says nothing with fewer than five published posts", () => {
    const i = more.computeIntelligence([], []);
    expect(i.sample).toBe(0);
    expect(i.insights).toEqual([]);
  });
  it("describes when, what and how the published posts were made, and which got most engagement once results exist", () => {
    const mk = (n: number, day: number, hour: number, caption: string, type: import("../shared").PostType = "native") => ({
      id: `p${n}`, brandId: "b", caption, link: "", mediaUrls: [], type, status: "published", accountIds: [], scheduledAt: null, publishedAt: Date.UTC(2026, 10, day, hour), source: "manual", error: "", createdAt: 0, updatedAt: 0,
    }) as import("../shared").SocialPost;
    const posts = [mk(1, 2, 9, "Tips #SEO #seo"), mk(2, 9, 9, "More #SEO"), mk(3, 3, 18, "Evening"), mk(4, 10, 9, "Mon again #AEO"), mk(5, 16, 9, "Monday")];
    const res = [{ postId: "p1", brandId: "b", likes: 50, comments: 10, impressions: 0, updatedAt: 0, source: "manual" }, { postId: "p2", brandId: "b", likes: 5, comments: 0, impressions: 0, updatedAt: 0, source: "manual" }, { postId: "p3", brandId: "b", likes: 9, comments: 1, impressions: 0, updatedAt: 0, source: "manual" }] as import("../more").PostResult[];
    const i = more.computeIntelligence(posts, res);
    expect(i.sample).toBe(5);
    expect(i.days.find((d) => d.day === "Monday")?.posts).toBe(3); // Nov 2, 9 and 16
    expect(i.hours.find((h) => h.hour === 9)?.posts).toBe(4);
    expect(i.types).toEqual([{ type: "native", posts: 5 }]);
    expect(i.hashtags[0]).toEqual({ tag: "#seo", posts: 2 }); // counted once per post, case-insensitive
    expect(i.topPosts[0]).toMatchObject({ id: "p1", engagement: 60 });
    const titles = i.insights.map((x) => x.title);
    expect(titles).toContain("Days with no posts");
    expect(titles).toContain("Your busiest day");
    expect(titles).toContain("One format only");
    expect(titles).toContain("What worked best");
    expect(more.computeIntelligence(posts, []).insights.map((x) => x.title)).toContain("Add results to learn more");
  });
});

describe("workspaces", () => {
  it("keep comments, feeds and rules apart", () => {
    let brandA = "";
    runInWorkspace("rs-5", () => { brandA = store.listBrands(NOW)[0].id; });
    runInWorkspace("rs-6", () => {
      expect(sm.listComments(brandA, {}).total).toBe(0);
      expect(sm.listFeeds(brandA)).toEqual([]);
      expect(sm.listReviewRules(brandA)).toEqual([]);
      expect(sm.createCategory(brandA, { name: "x", slots: [{ day: 1, time: "09:00" }] })).toMatchObject({ ok: false, status: 404 });
    });
  });
});
