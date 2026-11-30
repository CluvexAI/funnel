// Social Media app: pulling in results, comments and follower counts from the platforms (stand-ins, no network).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "sm6-"));
process.env.SOCIAL_MEDIA_STORE_PATH = path.join(dir, "agency.json");
process.env.SOCIAL_MEDIA_STORE_PATH_RS_11 = path.join(dir, "rs11.json");

const store = await import("../store");
const connect = await import("../connect");
const sm = await import("../store-more");
const pub = await import("../publish");
const sync = await import("../sync");
const { runInWorkspace } = await import("@/lib/workspace-context");

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 22, 10, 0, 0);

afterEach(() => vi.unstubAllGlobals());

async function published(brandId: string, accountId: string, caption: string, externalId: string, platform: "bluesky" | "facebook") {
  const p = store.createPost(brandId, { caption, accountIds: [accountId], scheduledAt: NOW - DAY }, NOW - 2 * DAY);
  if (!p.ok) throw new Error(p.error);
  const r = await pub.publishPostNow(brandId, p.value.id, NOW - DAY, { [platform]: async () => ({ externalId, permalink: "" }) });
  if (!r.ok || r.value.status !== "published") throw new Error("not published");
  return r.value;
}

describe("sync", () => {
  it("pulls Bluesky likes, replies, new comments and the follower count, and never adds a comment twice", async () => {
    await runInWorkspace("rs-11", async () => {
      const b = store.listBrands(NOW)[0];
      const a = connect.saveConnection(b.id, { platform: "bluesky", externalId: "did:plc:one", name: "one.bsky.social", accessToken: "JWT", refreshToken: "RJWT", expiresAt: null, extra: { did: "did:plc:one", handle: "one.bsky.social" }, mode: "app-password" }, NOW);
      if (!a.ok) throw new Error("x");
      const post = await published(b.id, a.value.id, "Hello Bluesky", "at://did:plc:one/app.bsky.feed.post/1", "bluesky");
      const f = vi.fn(async (url: URL) => {
        const u = String(url);
        if (u.includes("getPosts")) return new Response(JSON.stringify({ posts: [{ uri: "at://did:plc:one/app.bsky.feed.post/1", likeCount: 12, replyCount: 3, repostCount: 2 }] }));
        if (u.includes("getPostThread")) return new Response(JSON.stringify({ thread: { replies: [{ post: { uri: "at://r/1", author: { displayName: "Maya" }, record: { text: "Great post!", createdAt: "2026-11-22T08:00:00Z" } } }] } }));
        if (u.includes("getProfile")) return new Response(JSON.stringify({ followersCount: 321 }));
        return new Response("{}", { status: 404 });
      });
      const r = await sync.syncBrand(b.id, NOW, true, { fetcher: f as unknown as typeof fetch });
      expect(r).toMatchObject({ accounts: 1, results: 1, comments: 1, followers: 1, errors: [] });
      expect(sm.listResults(b.id).find((x) => x.postId === post.id)).toMatchObject({ likes: 12, comments: 3, source: "sync" });
      expect(sm.listComments(b.id, {}).items[0]).toMatchObject({ author: "Maya", text: "Great post!", source: "sync", platform: "bluesky", postId: post.id });
      expect(sm.resultTotals(b.id, NOW - 7 * DAY, NOW, []).current.followers).toBe(321);
      const again = await sync.syncBrand(b.id, NOW + 1000, true, { fetcher: f as unknown as typeof fetch });
      expect(again.comments).toBe(0); // the same reply is not added again
      expect(sm.listComments(b.id, {}).total).toBe(1);
    });
  });
  it("waits 30 minutes between syncs of an account unless asked to force it", async () => {
    await runInWorkspace("rs-11", async () => {
      const b = store.listBrands(NOW)[0];
      const f = vi.fn(async () => new Response(JSON.stringify({ posts: [], thread: { replies: [] }, followersCount: 1 })));
      const first = await sync.syncBrand(b.id, NOW + 2 * DAY, false, { fetcher: f as unknown as typeof fetch });
      expect(first.accounts).toBe(1);
      expect((await sync.syncBrand(b.id, NOW + 2 * DAY + 60_000, false, { fetcher: f as unknown as typeof fetch })).accounts).toBe(0);
      expect((await sync.syncBrand(b.id, NOW + 2 * DAY + 31 * 60_000, false, { fetcher: f as unknown as typeof fetch })).accounts).toBe(1);
      expect((await sync.syncBrand(b.id, NOW + 2 * DAY + 32 * 60_000, true, { fetcher: f as unknown as typeof fetch })).accounts).toBe(1);
    });
  });
  it("reads Facebook insights through the studio reader, keeps hand-typed numbers, and marks a refused sign-in for reconnecting", async () => {
    await runInWorkspace("rs-11", async () => {
      const b = store.listBrands(NOW)[0];
      const a = connect.saveConnection(b.id, { platform: "facebook", externalId: "pg-sync", name: "Sync page", accessToken: "TOK", expiresAt: null, mode: "oauth" }, NOW);
      if (!a.ok) throw new Error("x");
      const typed = await published(b.id, a.value.id, "Typed by hand", "pg-sync_1", "facebook");
      const auto = await published(b.id, a.value.id, "Measured", "pg-sync_2", "facebook");
      sm.recordResult(b.id, typed.id, { likes: 99, comments: 9, impressions: 999 }, NOW);
      const f = vi.fn(async () => new Response(JSON.stringify({}), { status: 404 }));
      const metrics = { facebook: async () => ({ reach: 500, impressions: 640, engagement: 80, clicks: 0, videoViews: 0, shares: 0, saves: 0, calls: 0, directionRequests: 0 }) };
      await sync.syncBrand(b.id, NOW + 3 * DAY, true, { metrics, fetcher: f as unknown as typeof fetch });
      expect(sm.listResults(b.id).find((x) => x.postId === auto.id)).toMatchObject({ impressions: 640, engagement: 80, source: "sync" });
      expect(sm.listResults(b.id).find((x) => x.postId === typed.id)).toMatchObject({ likes: 99, impressions: 999, source: "manual" }); // not overwritten

      const { PublishError } = await import("@/lib/content-studio/publishers");
      const refused = { facebook: async () => { throw new PublishError("Token revoked", "needs_attention", 401); } };
      const r = await sync.syncBrand(b.id, NOW + 4 * DAY, true, { metrics: refused, fetcher: f as unknown as typeof fetch });
      expect(r.errors.join(" ")).toMatch(/Sync page: Token revoked/);
      expect(connect.getAccount(a.value.id)).toMatchObject({ status: "expired", healthReason: "Token revoked" });
      expect((await sync.syncBrand(b.id, NOW + 5 * DAY, true, { metrics, fetcher: f as unknown as typeof fetch })).accounts).toBe(1 - 1 + store.listAccounts(b.id).filter((x) => x.status === "connected" && x.mode !== "sandbox").length); // an expired account is skipped
    });
  });
  it("leaves test accounts out entirely", async () => {
    await runInWorkspace("rs-11", async () => {
      const b = store.listBrands(NOW)[0];
      store.connectSandbox(b.id, "instagram", "Only test", NOW);
      const f = vi.fn();
      const before = store.listAccounts(b.id).filter((a) => a.mode !== "sandbox" && a.status === "connected").length;
      const r = await sync.syncBrand(b.id, NOW + 6 * DAY, true, { fetcher: f as unknown as typeof fetch });
      expect(r.accounts).toBe(before);
    });
  });
});
