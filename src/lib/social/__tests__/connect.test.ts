// Social Media app: real connections (encrypted tokens, grants, Bluesky, TikTok / Pinterest / Threads sign-in) and the publishing pipeline. Every platform is a stand-in: no network.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "sm4-"));
process.env.SOCIAL_MEDIA_STORE_PATH = path.join(dir, "agency.json");
process.env.SOCIAL_MEDIA_STORE_PATH_RS_7 = path.join(dir, "rs7.json");
process.env.SOCIAL_MEDIA_STORE_PATH_RS_8 = path.join(dir, "rs8.json");

const store = await import("../store");
const connect = await import("../connect");
const bsky = await import("../bluesky");
const more = await import("../oauth-more");
const pub = await import("../publish");
const shared = await import("../shared");
const http = await import("../http");
const guardMod = await import("../oauth-guard");
const config = await import("../platform-config");
const { createGrant } = await import("@/lib/content-studio/social-grants");
const { runInWorkspace } = await import("@/lib/workspace-context");

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 22, 10, 0, 0);
const brandOf = () => store.listBrands(NOW)[0];

const real = (brandId: string, platform: import("../shared").PlatformKey, name: string, externalId: string, extra: Record<string, unknown> = {}) => {
  const r = connect.saveConnection(brandId, { platform, externalId, name, accessToken: `SECRET-TOKEN-${platform}`, refreshToken: `SECRET-REFRESH-${platform}`, expiresAt: NOW + 60 * DAY, extra, mode: "oauth" }, NOW);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

afterEach(() => { vi.unstubAllGlobals(); delete process.env.SOCIAL_PUBLISH_MODE; });

describe("tokens are kept encrypted and never sent to the browser", () => {
  it("stores only the encrypted token, reads it back on the server, and keeps the same account once", () => {
    runInWorkspace("rs-7", () => {
      const b = brandOf();
      const a = real(b.id, "facebook", "Cluvex Digital Solutions", "page-1", { pageNote: "x" });
      expect(a.encryptedToken).toBeTruthy();
      expect(a.encryptedToken).not.toContain("SECRET-TOKEN");
      expect(connect.accountToken(a)).toBe("SECRET-TOKEN-facebook");
      expect(connect.accountRefreshToken(a)).toBe("SECRET-REFRESH-facebook");
      expect(JSON.stringify(a.extra)).not.toContain("SECRET-REFRESH");
      const again = real(b.id, "facebook", "Renamed page", "page-1");
      expect(again.id).toBe(a.id); // connecting the same Page again renews it
      expect(store.listAccounts(b.id).filter((x) => x.externalId === "page-1")).toHaveLength(1);
      expect(connect.saveConnection(b.id, { platform: "facebook", externalId: "", name: "x", accessToken: "t", expiresAt: null, mode: "oauth" })).toMatchObject({ ok: false });
    });
  });
  it("gives the browser a whitelist: no token, no refresh token, nothing from extra", () => {
    runInWorkspace("rs-7", () => {
      const b = brandOf();
      const a = real(b.id, "instagram", "cluvexmarketplace", "ig-1", { pageId: "p9", login: "instagram" });
      const pub = http.publicAccount(a, NOW);
      const text = JSON.stringify(pub);
      for (const secret of ["SECRET-TOKEN", "SECRET-REFRESH", "encryptedToken", "refresh", "pageId", "scopes"]) expect(text, secret).not.toContain(secret);
      expect(pub).toMatchObject({ platform: "instagram", mode: "oauth", status: "connected", validityDays: 60 });
    });
  });
  it("shows an account whose token has run out as expired, and a refused one with the reason", () => {
    runInWorkspace("rs-7", () => {
      const b = brandOf();
      const a = real(b.id, "threads", "Tanmoy", "li-1");
      connect.markUnhealthy(a.id, "Threads refused the token");
      expect(http.publicAccount(connect.getAccount(a.id)!, NOW)).toMatchObject({ status: "expired", healthReason: "Threads refused the token" });
      real(b.id, "threads", "Tanmoy", "li-1"); // reconnecting heals it
      expect(http.publicAccount(connect.getAccount(a.id)!, NOW)).toMatchObject({ status: "connected", healthReason: "" });
    });
  });
});

describe("the sign-in grant (what the popup leaves on the server)", () => {
  const cand = (kind: "facebook" | "instagram" | "youtube", id: string, label: string) => ({ kind, id, label, sub: "x", token: `T-${id}`, expiresAt: null, refreshToken: kind === "youtube" ? "RT" : undefined });

  it("connects exactly what was picked, with its tokens, and the grant is used up", () => {
    runInWorkspace("rs-7", () => {
      const b = brandOf();
      const { grantId } = createGrant(guardMod.smGrantKey("rs-7", b.id), "facebook", [cand("facebook", "pg-A", "Page A"), cand("instagram", "ig-A", "@insta"), cand("facebook", "pg-B", "Page B")]);
      const out = connect.confirmGrant(b.id, grantId, [{ kind: "facebook", id: "pg-A" }, { kind: "instagram", id: "ig-A" }, { kind: "facebook", id: "nope" }], NOW);
      if (!out.ok) throw new Error(out.error);
      expect(out.value.accounts.map((a) => a.name)).toEqual(["Page A", "@insta"]);
      expect(connect.accountToken(out.value.accounts[0])).toBe("T-pg-A");
      expect(store.listAccounts(b.id).some((a) => a.name === "Page B")).toBe(false); // not picked
      expect(connect.confirmGrant(b.id, grantId, [{ kind: "facebook", id: "pg-B" }])).toMatchObject({ ok: false, status: 404 });
    });
  });
  it("is found for a YouTube sign-in too, and refuses an empty pick", () => {
    runInWorkspace("rs-7", () => {
      const b = brandOf();
      const { grantId } = createGrant(guardMod.smGrantKey("rs-7", b.id, "youtube"), "google", [cand("youtube", "UC1", "My channel")]);
      expect(connect.confirmGrant(b.id, grantId, [])).toMatchObject({ ok: false });
      const out = connect.confirmGrant(b.id, grantId, [{ kind: "youtube", id: "UC1" }], NOW);
      expect(out).toMatchObject({ ok: true, value: { accounts: [{ platform: "youtube", type: "Channel" }] } });
      expect(connect.accountRefreshToken(out.ok ? out.value.accounts[0] : { extra: {} })).toBe("RT");
    });
  });
  it("never lets another reseller (or another brand) use it", () => {
    let grantId = "", brandA = "";
    runInWorkspace("rs-7", () => {
      brandA = brandOf().id;
      grantId = createGrant(guardMod.smGrantKey("rs-7", brandA), "facebook", [cand("facebook", "pg-X", "Page X")]).grantId;
    });
    runInWorkspace("rs-8", () => {
      const mine = brandOf();
      expect(connect.confirmGrant(brandA, grantId, [{ kind: "facebook", id: "pg-X" }])).toMatchObject({ ok: false }); // not their brand
      expect(connect.confirmGrant(mine.id, grantId, [{ kind: "facebook", id: "pg-X" }])).toMatchObject({ ok: false, status: 404 }); // not their grant
    });
    runInWorkspace("rs-7", () => {
      expect(connect.confirmGrant(brandOf().id, grantId, [{ kind: "facebook", id: "pg-X" }], NOW)).toMatchObject({ ok: true }); // the owner still can
    });
  });
});

describe("Bluesky", () => {
  it("reads handles and app passwords", () => {
    expect(bsky.cleanHandle("  @Alice.Bsky.Social ")).toBe("alice.bsky.social");
    for (const bad of ["alice", "", "al ice.bsky.social", "-a.b", "a..b"]) expect(bsky.cleanHandle(bad), bad).toBe("");
    expect(bsky.looksLikeAppPassword("abcd-efgh-ijkl-mnop")).toBe(true);
    for (const bad of ["my main password", "abcd-efgh-ijkl", "abcdefghijklmnop"]) expect(bsky.looksLikeAppPassword(bad), bad).toBe(false);
  });
  it("connects with an app password: only encrypted tokens are kept, never the password", async () => {
    await runInWorkspace("rs-7", async () => {
      const b = brandOf();
      const open = vi.fn(async () => ({ did: "did:plc:abc", handle: "alice.bsky.social", accessJwt: "ACCESS-JWT", refreshJwt: "REFRESH-JWT" }));
      const r = await connect.connectBluesky(b.id, "@Alice.bsky.social", "abcd-efgh-ijkl-mnop", NOW, open);
      if (!r.ok) throw new Error(r.error);
      expect(open).toHaveBeenCalledWith("alice.bsky.social", "abcd-efgh-ijkl-mnop");
      expect(r.value).toMatchObject({ platform: "bluesky", mode: "app-password", externalId: "did:plc:abc", handle: "@alice.bsky.social", type: "Profile" });
      const stored = JSON.stringify(store.readDb());
      for (const secret of ["abcd-efgh-ijkl-mnop", "ACCESS-JWT", "REFRESH-JWT"]) expect(stored, secret).not.toContain(secret);
      expect(connect.accountToken(r.value)).toBe("ACCESS-JWT");
      expect(connect.accountRefreshToken(r.value)).toBe("REFRESH-JWT");
    });
  });
  it("refuses a main password or a bad handle before calling Bluesky, and passes on Bluesky's own refusal", async () => {
    await runInWorkspace("rs-7", async () => {
      const b = brandOf();
      const open = vi.fn();
      expect(await connect.connectBluesky(b.id, "alice.bsky.social", "my real password", NOW, open)).toMatchObject({ ok: false, error: expect.stringMatching(/App Password/) });
      expect(await connect.connectBluesky(b.id, "alice", "abcd-efgh-ijkl-mnop", NOW, open)).toMatchObject({ ok: false });
      expect(open).not.toHaveBeenCalled();
      const denied = vi.fn(async () => { throw new bsky.BlueskyError("Bluesky did not accept this handle and app password.", 401); });
      expect(await connect.connectBluesky(b.id, "alice.bsky.social", "abcd-efgh-ijkl-mnop", NOW, denied)).toMatchObject({ ok: false, error: "Bluesky did not accept this handle and app password." });
    });
  });
  it("posts text with the link made clickable at the right byte offsets, and respects the 300 characters", async () => {
    const calls: { url: string; body: Record<string, unknown>; auth: string | null }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: URL, init: RequestInit) => {
      calls.push({ url: String(url), body: JSON.parse(String(init.body)), auth: new Headers(init.headers).get("authorization") });
      return new Response(JSON.stringify({ uri: "at://did:plc:abc/app.bsky.feed.post/3kxyz", cid: "c" }));
    }));
    const r = await bsky.publishPost({ did: "did:plc:abc", handle: "alice.bsky.social", accessJwt: "JWT" }, "Héllo 🎉 world", "https://example.com/a");
    expect(r).toEqual({ externalId: "at://did:plc:abc/app.bsky.feed.post/3kxyz", permalink: "https://bsky.app/profile/alice.bsky.social/post/3kxyz", cid: "c" });
    expect(calls[0].url).toBe("https://bsky.social/xrpc/com.atproto.repo.createRecord");
    expect(calls[0].auth).toBe("Bearer JWT");
    const rec = (calls[0].body.record as { text: string; facets: { index: { byteStart: number; byteEnd: number } }[] });
    expect(rec.text).toBe("Héllo 🎉 world\n\nhttps://example.com/a");
    const bytes = new TextEncoder().encode(rec.text);
    expect(new TextDecoder().decode(bytes.slice(rec.facets[0].index.byteStart, rec.facets[0].index.byteEnd))).toBe("https://example.com/a"); // multi-byte characters before it
    expect(bsky.postText("x".repeat(400), "").length).toBe(300);
  });
  it("says what went wrong in plain words", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "AuthenticationRequired", message: "Invalid identifier or password" }), { status: 401 })));
    await expect(bsky.createSession("a.bsky.social", "abcd-efgh-ijkl-mnop")).rejects.toMatchObject({ status: 401, message: "Bluesky did not accept this handle and app password." });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    await expect(bsky.createSession("a.bsky.social", "abcd-efgh-ijkl-mnop")).rejects.toMatchObject({ message: expect.stringMatching(/Could not reach Bluesky/) });
  });
  it("reads counts and replies", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: URL) => {
      if (String(url).includes("getPosts")) return new Response(JSON.stringify({ posts: [{ uri: "at://x/1", likeCount: 4, replyCount: 2, repostCount: 1 }] }));
      return new Response(JSON.stringify({ thread: { replies: [{ post: { uri: "at://r/1", author: { handle: "bob.bsky.social", displayName: "Bob" }, record: { text: "Nice!", createdAt: "2026-11-22T10:00:00Z" } } }] } }));
    }));
    expect((await bsky.postCounts("JWT", ["at://x/1"])).get("at://x/1")).toEqual({ likes: 4, replies: 2, reposts: 1 });
    expect(await bsky.postReplies("JWT", "at://x/1")).toMatchObject([{ author: "Bob", text: "Nice!" }]);
  });
});

describe("TikTok, Pinterest and Threads sign-in", () => {
  const env = { TIKTOK_CLIENT_KEY: "tk", TIKTOK_CLIENT_SECRET: "tks", PINTEREST_APP_ID: "pn", PINTEREST_APP_SECRET: "pns", THREADS_APP_ID: "th", THREADS_APP_SECRET: "ths", APP_ORIGIN: "https://app.example.com" };
  const setEnv = () => { for (const [k, v] of Object.entries(env)) process.env[k] = v; };
  const clearEnv = () => { for (const k of Object.keys(env)) delete process.env[k]; };

  it("is available only when the admin's app credentials are set, and says which are missing", () => {
    clearEnv();
    expect(more.providerConfigured("tiktok")).toBe(false);
    expect(config.platformSetups().find((s) => s.key === "tiktok")).toMatchObject({ configured: false, missing: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"] });
    expect(config.platformSetups().find((s) => s.key === "bluesky")).toMatchObject({ configured: true, missing: [] });
    setEnv();
    expect(config.platformSetups().find((s) => s.key === "pinterest")).toMatchObject({ configured: true, missing: [] });
    expect(() => { clearEnv(); more.buildAuthUrl("tiktok", "s"); }).toThrow();
  });
  it("opens each platform's own consent screen with the state, the scopes and our redirect address", () => {
    setEnv();
    const tk = new URL(more.buildAuthUrl("tiktok", "STATE"));
    expect(tk.origin + tk.pathname).toBe("https://www.tiktok.com/v2/auth/authorize/");
    expect(tk.searchParams.get("client_key")).toBe("tk");
    expect(tk.searchParams.get("redirect_uri")).toBe("https://app.example.com/api/social/oauth/tiktok/callback");
    expect(tk.searchParams.get("state")).toBe("STATE");
    expect(tk.searchParams.get("scope")).toContain("video.publish");
    const pn = new URL(more.buildAuthUrl("pinterest", "S"));
    expect(pn.searchParams.get("client_id")).toBe("pn");
    expect(pn.searchParams.get("scope")).toContain("pins:write");
    const th = new URL(more.buildAuthUrl("threads", "S"));
    expect(th.origin + th.pathname).toBe("https://threads.net/oauth/authorize");
    expect(th.searchParams.get("scope")).toContain("threads_content_publish");
    clearEnv();
  });
  it("trades the code for tokens on the server and lists what can be connected", async () => {
    setEnv();
    const seen: string[] = [];
    const respond = (url: string): unknown => {
      seen.push(url);
      if (url.includes("open.tiktokapis.com/v2/oauth/token")) return { access_token: "TK-ACC", refresh_token: "TK-REF", expires_in: 86400, open_id: "OPEN1" };
      if (url.includes("v2/user/info")) return { data: { user: { open_id: "OPEN1", display_name: "Tanmoy" } } };
      if (url.includes("api.pinterest.com/v5/oauth/token")) return { access_token: "PN-ACC", refresh_token: "PN-REF", expires_in: 2592000 };
      if (url.includes("v5/user_account")) return { username: "cluvex" };
      if (url.includes("v5/boards")) return { items: [{ id: "b1", name: "Recipes" }, { id: "b2", name: "Offers" }] };
      if (url.includes("threads.net/oauth/access_token")) return { access_token: "SHORT", user_id: 777 };
      if (url.includes("th_exchange_token")) return { access_token: "LONG", expires_in: 5184000 };
      if (url.includes("v1.0/me")) return { id: "777", username: "cluvex" };
      return {};
    };
    const f = (async (url: string | URL) => new Response(JSON.stringify(respond(String(url))))) as unknown as typeof fetch;
    const tk = await more.exchange("tiktok", "CODE", NOW, f);
    expect(tk).toEqual({ accessToken: "TK-ACC", refreshToken: "TK-REF", expiresAt: NOW + 86_400_000, userId: "OPEN1" });
    expect(await more.candidates("tiktok", tk, f)).toMatchObject([{ kind: "tiktok", id: "OPEN1", label: "Tanmoy" }]);
    const pn = await more.exchange("pinterest", "CODE", NOW, f);
    expect((await more.candidates("pinterest", pn, f)).map((c) => [c.kind, c.id, c.label, c.extra?.boardId])).toEqual([["pinterest", "b1", "Recipes", "b1"], ["pinterest", "b2", "Offers", "b2"]]);
    const th = await more.exchange("threads", "CODE", NOW, f);
    expect(th).toMatchObject({ accessToken: "LONG", userId: "777", expiresAt: NOW + 5_184_000_000 });
    expect(await more.candidates("threads", th, f)).toMatchObject([{ kind: "threads", id: "777", label: "@cluvex" }]);
    expect(seen.some((u) => u.includes("client_secret=ths"))).toBe(true);
    clearEnv();
  });
  it("reports a platform's refusal instead of failing silently", async () => {
    setEnv();
    const f = (async () => new Response(JSON.stringify({ error_description: "Invalid code" }), { status: 400 })) as unknown as typeof fetch;
    await expect(more.exchange("tiktok", "BAD", NOW, f)).rejects.toThrow(/TikTok answered HTTP 400: Invalid code/);
    clearEnv();
  });
});

describe("the publishing pipeline", () => {
  const post = (brandId: string, input: Record<string, unknown>) => { const r = store.createPost(brandId, input as never, NOW); if (!r.ok) throw new Error(r.error); return r.value; };

  it("sends a post to a real account, saves the id and link on the platform, and marks it published", async () => {
    await runInWorkspace("rs-7", async () => {
      const b = brandOf();
      const fb = real(b.id, "facebook", "Page", "pg-pub");
      const p = post(b.id, { caption: "Real post", accountIds: [fb.id], scheduledAt: NOW + DAY });
      const sent: string[] = [];
      const adapters = { facebook: async (a: import("../shared").SocialAccount, x: import("../shared").SocialPost) => { sent.push(`${a.externalId}:${x.caption}`); return { externalId: "pg-pub_123", permalink: "https://facebook.com/pg-pub/posts/123" }; } };
      const r = await pub.publishPostNow(b.id, p.id, NOW + 2 * DAY, adapters);
      expect(r).toMatchObject({ ok: true, value: { status: "published", publishedAt: NOW + 2 * DAY, deliveries: [{ accountId: fb.id, ok: true, externalId: "pg-pub_123", permalink: "https://facebook.com/pg-pub/posts/123" }] } });
      expect(sent).toEqual(["pg-pub:Real post"]);
      expect(await pub.publishPostNow(b.id, p.id, NOW + 2 * DAY, adapters)).toMatchObject({ ok: false, status: 409 }); // never sent twice
      expect(sent).toHaveLength(1);
    });
  });
  it("keeps what succeeded, fails with each reason, and a retry sends only to the account that failed", async () => {
    await runInWorkspace("rs-7", async () => {
      const b = brandOf();
      const fb = real(b.id, "facebook", "Page two", "pg-two");
      const bs = real(b.id, "bluesky", "alice.bsky.social", "did:plc:two");
      const p = post(b.id, { caption: "Both", accountIds: [fb.id, bs.id], scheduledAt: NOW + DAY });
      let blueskyUp = false;
      const calls: string[] = [];
      const adapters = {
        facebook: async () => { calls.push("facebook"); return { externalId: "f1", permalink: "https://fb/1" }; },
        bluesky: async () => { calls.push("bluesky"); if (!blueskyUp) throw new Error("Bluesky is busy"); return { externalId: "at://b1", permalink: "https://bsky.app/b1" }; },
      };
      const first = await pub.publishPostNow(b.id, p.id, NOW + 2 * DAY, adapters);
      expect(first).toMatchObject({ ok: true, value: { status: "failed" } });
      expect(first.ok && first.value.error).toMatch(/Posted to 1 of 2 accounts/);
      expect(first.ok && first.value.error).toMatch(/Bluesky is busy/);
      blueskyUp = true;
      const retry = await pub.publishPostNow(b.id, p.id, NOW + 3 * DAY, adapters);
      expect(retry).toMatchObject({ ok: true, value: { status: "published" } });
      expect(calls).toEqual(["facebook", "bluesky", "bluesky"]); // Facebook was not sent a second time
    });
  });
  it("marks an account whose sign-in the platform refused as needing to be reconnected", async () => {
    await runInWorkspace("rs-7", async () => {
      const b = brandOf();
      const li = real(b.id, "threads", "Tanmoy LI", "li-refused");
      const p = post(b.id, { caption: "Refused", accountIds: [li.id], scheduledAt: NOW + DAY });
      const { PublishError } = await import("@/lib/content-studio/publishers");
      const r = await pub.publishPostNow(b.id, p.id, NOW + 2 * DAY, { threads: async () => { throw new PublishError("Token expired", "needs_attention", 401); } });
      expect(r).toMatchObject({ ok: true, value: { status: "failed" } });
      expect(http.publicAccount(connect.getAccount(li.id)!, NOW + 2 * DAY)).toMatchObject({ status: "expired", healthReason: expect.stringMatching(/Token expired/) });
    });
  });
  it("refuses at scheduling time what a platform can never take: no media for Instagram or YouTube, TikTok not yet", async () => {
    await runInWorkspace("rs-7", async () => {
      const b = brandOf();
      const ig = real(b.id, "instagram", "IG", "ig-media");
      const tk = real(b.id, "tiktok", "TT", "tt-1");
      const yt = real(b.id, "youtube", "YT", "yt-1");
      expect(store.createPost(b.id, { caption: "no image", accountIds: [ig.id], scheduledAt: NOW + DAY }, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/needs an image or a video/) });
      expect(store.createPost(b.id, { caption: "x", accountIds: [tk.id], scheduledAt: NOW + DAY }, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/not available yet/) });
      expect(store.createPost(b.id, { caption: "x", accountIds: [yt.id], scheduledAt: NOW + DAY }, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/YouTube needs an image or a video/) });
      expect(store.createPost(b.id, { caption: "ok", mediaUrls: ["https://example.com/a.jpg"], accountIds: [ig.id], scheduledAt: NOW + DAY }, NOW)).toMatchObject({ ok: true });
      expect(store.createPost(b.id, { caption: "a draft is fine" , accountIds: [tk.id] }, NOW)).toMatchObject({ ok: true }); // nothing is sent for a draft
      expect(shared.cannotPost({ platform: "pinterest", name: "P", mode: "oauth" }, { mediaUrls: ["https://x/video.mp4"] })).toMatch(/needs an image/);
      expect(shared.cannotPost({ platform: "tiktok", name: "T", mode: "sandbox" }, { mediaUrls: [] })).toBe(""); // a test account takes anything
    });
  });
  it("is a dry run when SOCIAL_PUBLISH_MODE=sandbox: nothing leaves Cluvex", async () => {
    await runInWorkspace("rs-7", async () => {
      process.env.SOCIAL_PUBLISH_MODE = "sandbox";
      const b = brandOf();
      const fb = real(b.id, "facebook", "Dry page", "pg-dry");
      const p = post(b.id, { caption: "Dry", accountIds: [fb.id], scheduledAt: NOW + DAY });
      const boom = vi.fn(async () => { throw new Error("must not be called"); });
      const r = await pub.publishPostNow(b.id, p.id, NOW + 2 * DAY, { facebook: boom });
      expect(r).toMatchObject({ ok: true, value: { status: "published" } });
      expect(boom).not.toHaveBeenCalled();
    });
  });
  it("is sent by the cron pass when due (test and real accounts), and the plain store never marks a real account's post published", async () => {
    await runInWorkspace("rs-8", async () => {
      const b = brandOf();
      const sandbox = store.connectSandbox(b.id, "facebook", "Test", NOW);
      if (!sandbox.ok) throw new Error("x");
      const rl = real(b.id, "bluesky", "real.bsky.social", "did:plc:real");
      const t = post(b.id, { caption: "Test only", accountIds: [sandbox.value.id], scheduledAt: NOW + 1000 });
      const r1 = post(b.id, { caption: "Real one", accountIds: [rl.id], scheduledAt: NOW + 1000 });
      expect(store.publishNow(b.id, r1.id, NOW + 5000)).toMatchObject({ ok: false, status: 409 }); // the sync path refuses real accounts
      expect(store.runDuePosts(NOW + 5000).published).toBe(1); // only the test-account post
      expect(store.getPost(b.id, r1.id)?.status).toBe("scheduled");
      const sent: string[] = [];
      const done = await pub.runDuePostsAsync(NOW + 6000, { bluesky: async (_a, x) => { sent.push(x.caption); return { externalId: "at://1", permalink: "" }; } });
      expect(done.published).toBe(1);
      expect(sent).toEqual(["Real one"]);
      expect(store.getPost(b.id, r1.id)?.status).toBe("published");
      expect(store.getPost(b.id, t.id)?.status).toBe("published");
    });
  });
});

describe("who may start a sign-in", () => {
  it("builds one key per brand, product and workspace", () => {
    expect(guardMod.smGrantKey(null, "br_1")).toBe("sm|agency|br_1");
    expect(guardMod.smGrantKey("rs-7", "br_1", "youtube")).toBe("sm|rs-7|br_1|youtube");
    expect(guardMod.smKeyProduct("sm|rs-7|br_1|youtube")).toBe("youtube");
    expect(guardMod.smKeyProduct("sm|rs-7|br_1")).toBe("");
    expect(guardMod.isSmKey("sm|agency|b")).toBe(true);
    expect(guardMod.isSmKey("portal_123")).toBe(false); // a Content Studio portal id is never taken for one of ours
  });
});

describe("customize for each channel and the follow up comment", () => {
  const mk = (brandId: string, input: Record<string, unknown>) => { const r = store.createPost(brandId, input as never, NOW); if (!r.ok) throw new Error(r.error); return r.value; };

  it("keeps a caption per platform (within that platform's limit) and the main caption for the rest", () => {
    runInWorkspace("rs-7", () => {
      const b = brandOf();
      const fb = real(b.id, "facebook", "Variant page", "pg-var");
      const bs = real(b.id, "bluesky", "var.bsky.social", "did:plc:var");
      const long = "x".repeat(400); // fits Facebook, not Bluesky (300)
      expect(store.createPost(b.id, { caption: long, accountIds: [fb.id, bs.id] }, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/too long for the selected accounts/) });
      const ok = store.createPost(b.id, { caption: long, accountIds: [fb.id, bs.id], variants: { bluesky: "Short Bluesky version" } }, NOW); // Bluesky has its own
      expect(ok).toMatchObject({ ok: true, value: { variants: { bluesky: "Short Bluesky version" } } });
      expect(store.createPost(b.id, { caption: "ok", accountIds: [bs.id], variants: { bluesky: "y".repeat(301) } }, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/Bluesky caption is too long/) });
      expect(shared.captionFor(ok.ok ? ok.value : { caption: "", variants: {} }, "bluesky")).toBe("Short Bluesky version");
      expect(shared.captionFor(ok.ok ? ok.value : { caption: "", variants: {} }, "facebook")).toBe(long);
      // editing keeps them unless replaced
      const edited = store.updatePost(b.id, ok.ok ? ok.value.id : "", { caption: long + "!" }, NOW);
      expect(edited).toMatchObject({ ok: true, value: { variants: { bluesky: "Short Bluesky version" } } });
    });
  });

  it("sends each platform its own caption", async () => {
    await runInWorkspace("rs-7", async () => {
      const b = brandOf();
      const fb = real(b.id, "facebook", "Cap page", "pg-cap");
      const bs = real(b.id, "bluesky", "cap.bsky.social", "did:plc:cap");
      const p = mk(b.id, { caption: "Long caption for Facebook", accountIds: [fb.id, bs.id], variants: { bluesky: "Short for Bluesky" }, scheduledAt: NOW + DAY });
      const seen: Record<string, string> = {};
      const grab = (k: string) => async (_a: import("../shared").SocialAccount, x: import("../shared").SocialPost) => { seen[k] = x.caption; return { externalId: k, permalink: "" }; };
      await pub.publishPostNow(b.id, p.id, NOW + 2 * DAY, { facebook: grab("facebook"), bluesky: grab("bluesky") }, async () => {});
      expect(seen).toEqual({ facebook: "Long caption for Facebook", bluesky: "Short for Bluesky" });
    });
  });

  it("adds the first comment after posting on Facebook, Instagram and Bluesky only, and a refused comment never fails the post", async () => {
    await runInWorkspace("rs-7", async () => {
      const b = brandOf();
      const fb = real(b.id, "facebook", "Comment page", "pg-comment");
      const li = real(b.id, "threads", "Comment LI", "li-comment");
      const p = mk(b.id, { caption: "With a comment", accountIds: [fb.id, li.id], firstComment: "Link in bio!", scheduledAt: NOW + DAY });
      const comments: string[] = [];
      const adapters = { facebook: async () => ({ externalId: "pg-comment_9", permalink: "" }), threads: async () => ({ externalId: "urn:li:1", permalink: "" }) };
      const r = await pub.publishPostNow(b.id, p.id, NOW + 2 * DAY, adapters, async (a, out, text) => { comments.push(`${a.platform}:${out.externalId}:${text}`); });
      expect(r).toMatchObject({ ok: true, value: { status: "published" } });
      expect(comments).toEqual(["facebook:pg-comment_9:Link in bio!"]); // Threads has no follow up comment here

      const p2 = mk(b.id, { caption: "Comment refused", accountIds: [fb.id], firstComment: "Hi", scheduledAt: NOW + DAY });
      const r2 = await pub.publishPostNow(b.id, p2.id, NOW + 3 * DAY, adapters, async () => { throw new Error("comments are off for this Page"); });
      expect(r2).toMatchObject({ ok: true, value: { status: "published" } }); // the post is out
      expect(r2.ok && r2.value.deliveries?.[0]).toMatchObject({ ok: true, note: expect.stringMatching(/first comment could not be added: comments are off/) });
    });
  });

  it("replies under a Bluesky post with the right references", async () => {
    const sent: { record: { reply?: { root: { uri: string; cid: string } } } }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: URL, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ uri: "at://x/2", cid: "c2" })); }));
    await bsky.replyTo({ did: "did:plc:abc", accessJwt: "JWT" }, { uri: "at://did:plc:abc/app.bsky.feed.post/1", cid: "cid1" }, "First comment");
    expect(sent[0].record.reply?.root).toEqual({ uri: "at://did:plc:abc/app.bsky.feed.post/1", cid: "cid1" });
  });
});
