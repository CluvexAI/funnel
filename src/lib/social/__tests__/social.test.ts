// Social Media app: the rules (validation, statuses, filters, paging, token validity) and the per-workspace store (brands, accounts, groups, posts, sandbox publishing).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "sm-"));
process.env.SOCIAL_MEDIA_STORE_PATH = path.join(dir, "agency.json");
process.env.SOCIAL_MEDIA_STORE_PATH_RS_1 = path.join(dir, "rs1.json");
process.env.SOCIAL_MEDIA_STORE_PATH_RS_2 = path.join(dir, "rs2.json");

const shared = await import("../shared");
const store = await import("../store");
const http = await import("../http");
const { runInWorkspace } = await import("@/lib/workspace-context");

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 22, 10, 0, 0);

function brandWithAccounts() {
  const b = store.listBrands(NOW)[0];
  const fb = store.connectSandbox(b.id, "facebook", "Cluvex Digital Solutions", NOW);
  const ig = store.connectSandbox(b.id, "instagram", "cluvexmarketplace", NOW);
  if (!fb.ok || !ig.ok) throw new Error("connect failed");
  return { b, fb: fb.value, ig: ig.value };
}

describe("platforms", () => {
  it("lists the nine channels of the plan, with what each can do once connected", () => {
    expect(shared.PLATFORMS.map((p) => p.key)).toEqual(["facebook", "instagram", "gbp", "tiktok", "youtube", "pinterest", "threads", "bluesky"]);
    expect(shared.PLATFORMS.filter((p) => p.publish).map((p) => p.key)).toEqual(["facebook", "instagram", "gbp", "youtube", "pinterest", "threads", "bluesky"]);
    expect(shared.PLATFORMS.filter((p) => !p.publish).map((p) => p.key)).toEqual(["tiktok"]); // connect only for now
    expect(shared.isPlatform("facebook")).toBe(true);
    expect(shared.isPlatform("myspace")).toBe(false);
  });
});

describe("a post the person typed", () => {
  const acc = (id: string, platform: "facebook" | "bluesky"): import("../shared").SocialAccount => ({ id, brandId: "b", platform, name: id, handle: "@" + id, type: "Page", status: "connected", mode: "sandbox", connectedAt: 0, expiresAt: null, syncPosts: false });
  const accounts = [acc("a1", "facebook"), acc("a2", "bluesky")];

  it("needs a caption or media", () => {
    expect(shared.cleanPost({}, accounts)).toMatchObject({ ok: false });
    expect(shared.cleanPost({ caption: "Hello" }, accounts)).toMatchObject({ ok: true });
    expect(shared.cleanPost({ mediaUrls: ["https://example.com/a.png"] }, accounts)).toMatchObject({ ok: true });
  });
  it("refuses accounts that are not the brand's, and links that are not web addresses", () => {
    expect(shared.cleanPost({ caption: "x", accountIds: ["other"] }, accounts)).toMatchObject({ ok: false });
    expect(shared.cleanPost({ caption: "x", link: "javascript:alert(1)" }, accounts)).toMatchObject({ ok: false });
    expect(shared.cleanPost({ caption: "x", link: "https://user:pw@example.com" }, accounts)).toMatchObject({ ok: false });
  });
  it("holds the caption to the strictest limit of the selected accounts", () => {
    const long = "x".repeat(400);
    expect(shared.cleanPost({ caption: long, accountIds: ["a1"] }, accounts)).toMatchObject({ ok: true });
    const r = shared.cleanPost({ caption: long, accountIds: ["a1", "a2"] }, accounts);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/400 of 300/);
  });
  it("reads a date, and refuses one that is not", () => {
    expect(shared.cleanPost({ caption: "x", scheduledAt: "2026-12-01T10:00:00Z" }, accounts)).toMatchObject({ ok: true, value: { scheduledAt: Date.UTC(2026, 11, 1, 10) } });
    expect(shared.cleanPost({ caption: "x", scheduledAt: "soon" }, accounts)).toMatchObject({ ok: false });
  });
});

describe("what a post in each status may do", () => {
  it("lets a published post be neither edited nor cancelled, and a publishing one not be deleted", () => {
    expect(shared.canEdit("published")).toBe(false);
    expect(shared.canCancel("published")).toBe(false);
    expect(shared.canDelete("publishing")).toBe(false);
    expect(shared.canEdit("scheduled") && shared.canCancel("scheduled") && shared.canPublishNow("scheduled")).toBe(true);
    expect(shared.canSchedule("failed")).toBe(true);
  });
});

describe("the validity of a connection", () => {
  it("counts the days left, and calls a connection past its date expired", () => {
    expect(shared.validityDays({ expiresAt: NOW + 59 * DAY - 1000 }, NOW)).toBe(59);
    expect(shared.validityDays({ expiresAt: null }, NOW)).toBeNull();
    expect(shared.effectiveStatus({ status: "connected", expiresAt: NOW - 1 }, NOW)).toBe("expired");
    expect(shared.effectiveStatus({ status: "connected", expiresAt: NOW + DAY }, NOW)).toBe("connected");
    expect(shared.effectiveStatus({ status: "error", expiresAt: null }, NOW)).toBe("error");
  });
});

describe("filters and paging", () => {
  const accounts = [
    { id: "f", platform: "facebook" }, { id: "i", platform: "instagram" },
  ] as import("../shared").SocialAccount[];
  const mk = (n: number, over: Partial<import("../shared").SocialPost> = {}): import("../shared").SocialPost => ({
    id: `p${n}`, brandId: "b", caption: `Post number ${n}`, link: "", mediaUrls: [], type: "native", status: "published", accountIds: ["f"], scheduledAt: NOW - n * DAY,
    publishedAt: null, source: "manual", error: "", createdAt: NOW - n * DAY, updatedAt: NOW, ...over,
  });
  const posts = [mk(1), mk(2, { status: "scheduled", accountIds: ["i"] }), mk(3, { caption: "AEO and SEO tips", type: "reel" }), mk(4, { scheduledAt: null, status: "draft", createdAt: NOW - 400 * DAY })];

  it("filters by date, status, platform, type, account and a caption search of three or more characters", () => {
    expect(shared.filterPosts(posts, accounts, { from: NOW - 5 * DAY }).map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    expect(shared.filterPosts(posts, accounts, { status: ["scheduled"] }).map((p) => p.id)).toEqual(["p2"]);
    expect(shared.filterPosts(posts, accounts, { platform: ["instagram"] }).map((p) => p.id)).toEqual(["p2"]);
    expect(shared.filterPosts(posts, accounts, { type: ["reel"] }).map((p) => p.id)).toEqual(["p3"]);
    expect(shared.filterPosts(posts, accounts, { accountIds: ["i"] }).map((p) => p.id)).toEqual(["p2"]);
    expect(shared.filterPosts(posts, accounts, { q: "aeo" }).map((p) => p.id)).toEqual(["p3"]);
    expect(shared.filterPosts(posts, accounts, { q: "ae" })).toHaveLength(4); // under three characters: no search
  });
  it("sorts newest first and pages, with a page size from the allowed list", () => {
    const many = Array.from({ length: 23 }, (_, i) => mk(i + 1));
    const p1 = shared.pagePosts(many, { page: 1, pageSize: 10 });
    expect(p1).toMatchObject({ total: 23, pages: 3, page: 1, pageSize: 10 });
    expect(p1.items[0].id).toBe("p1");
    expect(shared.pagePosts(many, { page: 3, pageSize: 10 }).items).toHaveLength(3);
    expect(shared.pagePosts(many, { page: 99, pageSize: 10 }).page).toBe(3);
    expect(shared.pagePosts(many, { page: 1, pageSize: 7 }).pageSize).toBe(10);
  });
});

describe("the query string of the planner", () => {
  it("drops values it does not know", () => {
    const { filters, page } = http.filtersFromQuery(new URLSearchParams("status=scheduled,bogus&platform=facebook,nope&type=reel&accounts=a1,a2&q=hello&page=2&pageSize=25&from=2026-01-01"));
    expect(filters).toMatchObject({ status: ["scheduled"], platform: ["facebook"], type: ["reel"], accountIds: ["a1", "a2"], q: "hello" });
    expect(filters.from).toBe(Date.parse("2026-01-01"));
    expect(page).toEqual({ page: 2, pageSize: 25 });
  });
});

describe("brands", () => {
  it("makes My brand on the first visit, and keeps one brand at least", () => {
    runInWorkspace("rs-2", () => {
      const first = store.listBrands(NOW);
      expect(first).toHaveLength(1);
      expect(first[0].name).toBe("My brand");
      expect(store.deleteBrand(first[0].id)).toMatchObject({ ok: false, status: 409 });
      const second = store.createBrand({ name: "Client A", website: "https://client-a.example.com", timezone: "Asia/Kolkata" }, NOW);
      expect(second).toMatchObject({ ok: true });
      expect(store.createBrand({ name: "" })).toMatchObject({ ok: false });
      expect(store.createBrand({ name: "X", timezone: "Mars/Base" })).toMatchObject({ ok: false });
    });
  });
  it("deleting a brand removes its accounts, groups and posts", () => {
    runInWorkspace("rs-2", () => {
      const keep = store.listBrands(NOW)[0];
      const c = store.createBrand({ name: "Temp" }, NOW);
      if (!c.ok) throw new Error("x");
      const a = store.connectSandbox(c.value.id, "facebook", "T", NOW);
      if (!a.ok) throw new Error("x");
      store.createGroup(c.value.id, "G", [a.value.id]);
      store.createPost(c.value.id, { caption: "bye", accountIds: [a.value.id] }, NOW);
      expect(store.deleteBrand(c.value.id)).toMatchObject({ ok: true });
      expect(store.listAccounts(c.value.id)).toEqual([]);
      expect(store.listGroups(c.value.id)).toEqual([]);
      expect(store.listPosts(c.value.id, {}, { page: 1, pageSize: 10 }).total).toBe(0);
      expect(store.getBrand(keep.id)).not.toBeNull();
    });
  });
});

describe("accounts and groups", () => {
  it("connects a test account with a name and a type, and takes it off groups and posts when disconnected", () => {
    runInWorkspace("rs-1", () => {
      const { b, fb, ig } = brandWithAccounts();
      expect(fb).toMatchObject({ platform: "facebook", type: "Page", mode: "sandbox", status: "connected", syncPosts: false });
      expect(ig.type).toBe("Professional");
      expect(store.connectSandbox(b.id, "myspace", "x")).toMatchObject({ ok: false });
      expect(store.connectSandbox("nope", "facebook", "x")).toMatchObject({ ok: false, status: 404 });

      const g = store.createGroup(b.id, "Everything", [fb.id, ig.id]);
      expect(g).toMatchObject({ ok: true });
      expect(store.createGroup(b.id, "Bad", ["other"])).toMatchObject({ ok: false });
      const scheduled = store.createPost(b.id, { caption: "only on IG", accountIds: [ig.id], scheduledAt: NOW + DAY }, NOW);
      if (!scheduled.ok) throw new Error("x");
      expect(scheduled.value.status).toBe("scheduled");

      expect(store.setSyncPosts(b.id, fb.id, true)).toMatchObject({ ok: true, value: { syncPosts: true } });
      expect(store.removeAccount(b.id, ig.id, NOW)).toMatchObject({ ok: true });
      expect(store.listGroups(b.id)[0].accountIds).toEqual([fb.id]);
      expect(store.getPost(b.id, scheduled.value.id)).toMatchObject({ status: "draft", accountIds: [] }); // left with no account
    });
  });
});

describe("posts", () => {
  it("is a draft without accounts or a date, scheduled with both, and waiting for approval when submitted", () => {
    runInWorkspace("rs-1", () => {
      const { b, fb } = brandWithAccounts();
      const draft = store.createPost(b.id, { caption: "idea" }, NOW);
      const sched = store.createPost(b.id, { caption: "plan", accountIds: [fb.id], scheduledAt: NOW + DAY }, NOW);
      const review = store.createPost(b.id, { caption: "check", accountIds: [fb.id], submit: true }, NOW);
      expect([draft, sched, review].map((r) => r.ok && r.value.status)).toEqual(["draft", "scheduled", "pending_approval"]);
      expect(store.createPost(b.id, { caption: "x", submit: true }, NOW)).toMatchObject({ ok: false });
    });
  });

  it("is published by the cron pass when its time has come, and not before", () => {
    runInWorkspace("rs-1", () => {
      const { b, fb } = brandWithAccounts();
      const later = store.createPost(b.id, { caption: "later", accountIds: [fb.id], scheduledAt: NOW + 2 * DAY }, NOW);
      const due = store.createPost(b.id, { caption: "due", accountIds: [fb.id], scheduledAt: NOW + 1000 }, NOW);
      if (!later.ok || !due.ok) throw new Error("x");
      const before = store.runDuePosts(NOW);
      expect(before.published).toBe(0);
      const at = store.runDuePosts(NOW + 5000);
      expect(at.published).toBeGreaterThanOrEqual(1);
      expect(store.getPost(b.id, due.value.id)).toMatchObject({ status: "published", publishedAt: NOW + 5000 });
      expect(store.getPost(b.id, later.value.id)?.status).toBe("scheduled");
      expect(store.runDuePosts(NOW + 5000).published).toBe(0); // a published post is never published twice
    });
  });

  it("fails with a reason, shown in the planner, when an account was disconnected before it went out", () => {
    runInWorkspace("rs-1", () => {
      const { b, fb } = brandWithAccounts();
      const p = store.createPost(b.id, { caption: "needs fb", accountIds: [fb.id], scheduledAt: NOW + 1000 }, NOW);
      if (!p.ok) throw new Error("x");
      store.removeAccount(b.id, fb.id, NOW);
      const out = store.publishNow(b.id, p.value.id, NOW + 2000);
      expect(out).toMatchObject({ ok: true, value: { status: "failed" } });
      expect(out.ok && out.value.error).toMatch(/No account|disconnected/);
    });
  });

  it("can be edited until it is published, then only duplicated", () => {
    runInWorkspace("rs-1", () => {
      const { b, fb } = brandWithAccounts();
      const p = store.createPost(b.id, { caption: "v1", accountIds: [fb.id], scheduledAt: NOW + DAY }, NOW);
      if (!p.ok) throw new Error("x");
      expect(store.updatePost(b.id, p.value.id, { caption: "v2" }, NOW)).toMatchObject({ ok: true, value: { caption: "v2", status: "scheduled" } });
      expect(store.cancelPost(b.id, p.value.id, NOW)).toMatchObject({ ok: true, value: { status: "cancelled" } });
      expect(store.schedulePost(b.id, p.value.id, NOW + DAY, NOW)).toMatchObject({ ok: true, value: { status: "scheduled" } });
      store.publishNow(b.id, p.value.id, NOW);
      expect(store.updatePost(b.id, p.value.id, { caption: "v3" }, NOW)).toMatchObject({ ok: false, status: 409 });
      expect(store.cancelPost(b.id, p.value.id, NOW)).toMatchObject({ ok: false, status: 409 });
      const dup = store.duplicatePost(b.id, p.value.id, NOW);
      expect(dup).toMatchObject({ ok: true, value: { status: "draft", caption: "v2", publishedAt: null, scheduledAt: null } });
      expect(store.deletePost(b.id, p.value.id)).toMatchObject({ ok: true });
      expect(store.getPost(b.id, p.value.id)).toBeNull();
    });
  });

  it("is listed with the planner's filters, on the brand it belongs to only", () => {
    runInWorkspace("rs-1", () => {
      const { b, fb, ig } = brandWithAccounts();
      store.createPost(b.id, { caption: "AEO tips for restaurants", accountIds: [fb.id], scheduledAt: NOW + DAY }, NOW);
      store.createPost(b.id, { caption: "Reel about SEO", type: "reel", accountIds: [ig.id], scheduledAt: NOW + 2 * DAY }, NOW);
      const all = store.listPosts(b.id, {}, { page: 1, pageSize: 10 });
      expect(all.total).toBeGreaterThanOrEqual(2);
      expect(store.listPosts(b.id, { q: "restaurants" }, { page: 1, pageSize: 10 }).items.map((p) => p.caption)).toEqual(["AEO tips for restaurants"]);
      expect(store.listPosts(b.id, { platform: ["instagram"], type: ["reel"] }, { page: 1, pageSize: 10 }).total).toBeGreaterThanOrEqual(1);
      expect(store.listPosts("other-brand", {}, { page: 1, pageSize: 10 }).total).toBe(0);
    });
  });
});

describe("workspaces", () => {
  it("keep their brands, accounts and posts apart: one reseller never reads or changes another's", () => {
    let aBrand = "", aPost = "";
    runInWorkspace("rs-1", () => {
      const b = store.listBrands(NOW)[0];
      aBrand = b.id;
      const fb = store.connectSandbox(b.id, "facebook", "Mine", NOW);
      if (!fb.ok) throw new Error("x");
      const p = store.createPost(b.id, { caption: "private to reseller 1", accountIds: [fb.value.id] }, NOW);
      if (!p.ok) throw new Error("x");
      aPost = p.value.id;
    });
    runInWorkspace("rs-2", () => {
      expect(store.getBrand(aBrand)).toBeNull();
      expect(store.listBrands(NOW).map((x) => x.id)).not.toContain(aBrand);
      expect(store.getPost(aBrand, aPost)).toBeNull();
      expect(store.listAccounts(aBrand)).toEqual([]);
      expect(store.deletePost(aBrand, aPost)).toMatchObject({ ok: false, status: 404 });
      expect(store.connectSandbox(aBrand, "facebook", "Intruder", NOW)).toMatchObject({ ok: false, status: 404 });
      expect(store.runDuePosts(NOW + 10 * DAY).published).toBe(0);
    });
    runInWorkspace("rs-1", () => {
      expect(store.getPost(aBrand, aPost)).not.toBeNull();
    });
  });
});
