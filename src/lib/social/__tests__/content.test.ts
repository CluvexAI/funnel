// Social Media app, phase 2+: recurrence, CSV upload, approval, templates, audience profiles, statistics and invite links.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "sm2-"));
process.env.SOCIAL_MEDIA_STORE_PATH = path.join(dir, "agency.json");
process.env.SOCIAL_MEDIA_STORE_PATH_RS_3 = path.join(dir, "rs3.json");
process.env.SOCIAL_MEDIA_STORE_PATH_RS_4 = path.join(dir, "rs4.json");
process.env.AUTH_STORE_PATH = path.join(dir, "auth.json");

const content = await import("../content");
const store = await import("../store");
const sc = await import("../store-content");
const { runSocialTick } = await import("../tick");
const { runInWorkspace } = await import("@/lib/workspace-context");

// The invite lookup walks every workspace that has a login, so the two test resellers need one.
const { mutateAuthDb } = await import("@/lib/auth/store");
mutateAuthDb((db) => {
  const base = { passwordHash: "", mustChangePassword: false, status: "active" as const, portalId: null, totp: null, recoveryHashes: [], codeFailedAttempts: 0, codeLockedUntil: null, createdAt: 1, lastLoginAt: null };
  db.users = [
    { id: "u3", kind: "reseller", email: "c@x.in", name: "C", resellerId: "rs-3", ...base },
    { id: "u4", kind: "reseller", email: "d@x.in", name: "D", resellerId: "rs-4", ...base },
  ];
});

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 22, 10, 0, 0);

function setup() {
  const b = store.listBrands(NOW)[0];
  const fb = store.connectSandbox(b.id, "facebook", "Page", NOW);
  const ig = store.connectSandbox(b.id, "instagram", "Insta", NOW);
  if (!fb.ok || !ig.ok) throw new Error("x");
  return { b, fb: fb.value, ig: ig.value };
}

describe("recurrence", () => {
  const start = Date.UTC(2026, 0, 31, 9, 0, 0);
  it("goes out every day, or every seven days, from the first time", () => {
    expect(content.expandRecurrence({ frequency: "daily", startsAt: start, endsAt: null }, start, start + 3 * DAY)).toEqual([start, start + DAY, start + 2 * DAY, start + 3 * DAY]);
    expect(content.expandRecurrence({ frequency: "weekly", startsAt: start, endsAt: null }, start + 1, start + 15 * DAY)).toEqual([start + 7 * DAY, start + 14 * DAY]);
  });
  it("uses the last day of a shorter month, and stops at the end date", () => {
    const got = content.expandRecurrence({ frequency: "monthly", startsAt: start, endsAt: null }, start, Date.UTC(2026, 3, 30, 23));
    expect(got.map((t) => new Date(t).toISOString().slice(0, 10))).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
    expect(content.expandRecurrence({ frequency: "daily", startsAt: start, endsAt: start + DAY }, start, start + 9 * DAY)).toHaveLength(2);
  });
  it("is capped, so a rule cannot flood", () => {
    expect(content.expandRecurrence({ frequency: "daily", startsAt: 0, endsAt: null }, 0, 1000 * DAY, 400)).toHaveLength(400);
  });
});

describe("recurring posts in the store", () => {
  it("makes the next two weeks of posts, once, and tops them up on the cron pass without repeating", () => {
    runInWorkspace("rs-3", () => {
      const { b, fb } = setup();
      const r = sc.createRecurring(b.id, { caption: "Daily tip", accountIds: [fb.id], frequency: "daily", startsAt: NOW + DAY }, NOW);
      if (!r.ok) throw new Error(r.error);
      const first = store.listPosts(b.id, { q: "Daily tip" }, { page: 1, pageSize: 50 });
      expect(first.total).toBe(14); // day 1 to day 14 ahead
      expect(first.items.every((p) => p.source === "recurring" && p.status === "scheduled")).toBe(true);
      expect(sc.runRecurring(NOW).made).toBe(0); // nothing new the same minute
      expect(sc.runRecurring(NOW + 3 * DAY).made).toBe(3); // three more days are now inside the two weeks
      expect(store.listPosts(b.id, { q: "Daily tip" }, { page: 1, pageSize: 50 }).total).toBe(17);
    });
  });
  it("can be paused (no new posts), resumed without making past posts, and deleted with or without its waiting posts", () => {
    runInWorkspace("rs-3", () => {
      const b = store.listBrands(NOW)[0];
      const fb = store.listAccounts(b.id)[0];
      const r = sc.createRecurring(b.id, { caption: "Weekly note", accountIds: [fb.id], frequency: "weekly", startsAt: NOW + DAY }, NOW);
      if (!r.ok) throw new Error("x");
      const count = () => store.listPosts(b.id, { q: "Weekly note" }, { page: 1, pageSize: 50 }).total;
      const made = count();
      sc.setRecurringStatus(b.id, r.value.id, "paused", NOW);
      sc.runRecurring(NOW + 30 * DAY);
      expect(count()).toBe(made); // paused: nothing new, even a month later
      sc.setRecurringStatus(b.id, r.value.id, "active", NOW + 30 * DAY);
      const after = store.listPosts(b.id, { q: "Weekly note" }, { page: 1, pageSize: 50 }).items;
      expect(after.every((p) => (p.scheduledAt ?? 0) > NOW + 30 * DAY || p.scheduledAt! < NOW + 20 * DAY)).toBe(true);
      expect(sc.deleteRecurring(b.id, r.value.id, true)).toMatchObject({ ok: true });
      expect(store.listPosts(b.id, { q: "Weekly note" }, { page: 1, pageSize: 50 }).total).toBe(0);
    });
  });
  it("refuses a rule with no account, no date or a bad frequency", () => {
    runInWorkspace("rs-3", () => {
      const b = store.listBrands(NOW)[0];
      expect(sc.createRecurring(b.id, { caption: "x", accountIds: [], frequency: "daily", startsAt: NOW }, NOW)).toMatchObject({ ok: false });
      expect(sc.createRecurring(b.id, { caption: "x", accountIds: [store.listAccounts(b.id)[0].id], frequency: "hourly", startsAt: NOW }, NOW)).toMatchObject({ ok: false });
      expect(sc.createRecurring(b.id, { caption: "x", accountIds: [store.listAccounts(b.id)[0].id], frequency: "daily" }, NOW)).toMatchObject({ ok: false });
    });
  });
  it("runs from the platform tick too", async () => {
    runInWorkspace("rs-4", () => {
      const { b, fb } = setup();
      sc.createRecurring(b.id, { caption: "Tick rule", accountIds: [fb.id], frequency: "daily", startsAt: NOW + DAY }, NOW);
    });
    // the tick walks every workspace that has a login: the agency is always one of them
    expect(await runSocialTick(NOW)).toMatchObject({ published: expect.any(Number), failed: expect.any(Number), recurring: expect.any(Number) });
  });
});

describe("CSV bulk upload", () => {
  it("reads quoted cells, doubled quotes, commas and line breaks inside quotes, and a header row", () => {
    const rows = content.parseCsv('date,text,link,media\n2026-12-01 10:00,"Hello, ""world""",,\n2026-12-02,"Two\nlines",https://example.com,\n');
    expect(rows).toHaveLength(3);
    expect(rows[1][1]).toBe('Hello, "world"');
    expect(rows[2][1]).toBe("Two\nlines");
  });
  it("checks each row: a date in the past, a bad link and a missing caption are reported by line, good rows pass", () => {
    const { rows } = content.checkImport(
      ["date,text,link,media", "2026-12-01 10:00,Good post,,", "2020-01-01 10:00,Old post,,", "2026-12-03 10:00,Bad link,javascript:alert(1),", "not a date,Hello,,", "2026-12-04 10:00,,,"].join("\n"),
      [{ id: "a", platform: "facebook" } as import("../shared").SocialAccount], ["a"], NOW,
    );
    expect(rows.map((r) => [r.line, r.ok])).toEqual([[2, true], [3, false], [4, false], [5, false], [6, false]]);
    expect(rows[1].error).toMatch(/past/);
    expect(rows[2].error).toMatch(/link/);
  });
  it("refuses a file with too many rows or too big", () => {
    const many = Array.from({ length: 501 }, (_, i) => `2026-12-01 10:00,Post ${i},,`).join("\n");
    expect(content.checkImport(many, [], [], NOW).error).toMatch(/500/);
    expect(content.checkImport("x".repeat(content.LIMITS2.importBytes + 1), [], [], NOW).error).toMatch(/too large/);
  });
  it("schedules the good rows as one batch, skips the bad ones, and the batch can be undone", () => {
    runInWorkspace("rs-3", () => {
      const b = store.listBrands(NOW)[0];
      const fb = store.listAccounts(b.id)[0];
      const csv = "date,text,link,media\n2026-12-05 10:00,Imported one,,\n2020-01-01,Too old,,\n2026-12-06 10:00,Imported two,https://example.com,";
      const prev = sc.previewImport(b.id, csv, [fb.id], NOW);
      expect(prev).toMatchObject({ ok: true, value: { valid: 2, errors: 1 } });
      expect(store.listPosts(b.id, { q: "Imported" }, { page: 1, pageSize: 10 }).total).toBe(0); // a preview saves nothing
      const done = sc.commitImport(b.id, csv, [fb.id], NOW);
      if (!done.ok) throw new Error(done.error);
      expect(done.value).toMatchObject({ created: 2, skipped: 1 });
      expect(store.listPosts(b.id, { q: "Imported" }, { page: 1, pageSize: 10 }).items.every((p) => p.source === "csv" && p.status === "scheduled")).toBe(true);
      expect(sc.commitImport(b.id, "date,text\n2020-01-01,old", [fb.id], NOW)).toMatchObject({ ok: false });
      expect(sc.commitImport(b.id, csv, ["other"], NOW)).toMatchObject({ ok: false });
      expect(sc.undoImport(b.id, done.value.batchId)).toMatchObject({ ok: true, value: { removed: 2 } });
      expect(store.listPosts(b.id, { q: "Imported" }, { page: 1, pageSize: 10 }).total).toBe(0);
      expect(sc.undoImport(b.id, "nope")).toMatchObject({ ok: false, status: 404 });
    });
  });
});

describe("approval", () => {
  it("approves into the queue (or a draft when it is not complete), and rejects back to a draft with the reviewer's note", () => {
    runInWorkspace("rs-3", () => {
      const b = store.listBrands(NOW)[0];
      const fb = store.listAccounts(b.id)[0];
      const a = store.createPost(b.id, { caption: "Needs review", accountIds: [fb.id], scheduledAt: NOW + DAY, submit: true }, NOW);
      const c = store.createPost(b.id, { caption: "Needs review too", accountIds: [fb.id], submit: true }, NOW);
      if (!a.ok || !c.ok) throw new Error("x");
      expect(a.value.status).toBe("pending_approval");
      expect(sc.approvePost(b.id, a.value.id, NOW)).toMatchObject({ ok: true, value: { status: "scheduled" } });
      expect(sc.approvePost(b.id, c.value.id, NOW)).toMatchObject({ ok: true, value: { status: "draft" } }); // no date yet
      const d = store.createPost(b.id, { caption: "Not good", accountIds: [fb.id], submit: true }, NOW);
      if (!d.ok) throw new Error("x");
      expect(sc.rejectPost(b.id, d.value.id, "Add the offer price", NOW)).toMatchObject({ ok: true, value: { status: "draft", error: "Changes requested: Add the offer price" } });
      expect(sc.approvePost(b.id, a.value.id, NOW)).toMatchObject({ ok: false, status: 409 }); // not waiting any more
    });
  });
});

describe("templates and audience profiles", () => {
  it("saves and deletes a template, and refuses an empty one or a bad link", () => {
    runInWorkspace("rs-3", () => {
      const b = store.listBrands(NOW)[0];
      const t = sc.createTemplate(b.id, { name: "Weekly offer", caption: "This week: 20% off", type: "reel" }, NOW);
      expect(t).toMatchObject({ ok: true, value: { name: "Weekly offer", type: "reel" } });
      expect(sc.createTemplate(b.id, { name: "", caption: "x" })).toMatchObject({ ok: false });
      expect(sc.createTemplate(b.id, { name: "n", caption: "" })).toMatchObject({ ok: false });
      expect(sc.createTemplate(b.id, { name: "n", caption: "c", link: "ftp://x" })).toMatchObject({ ok: false });
      if (!t.ok) throw new Error("x");
      expect(sc.listTemplates(b.id)).toHaveLength(1);
      expect(sc.deleteTemplate(b.id, t.value.id)).toMatchObject({ ok: true });
      expect(sc.listTemplates(b.id)).toHaveLength(0);
    });
  });
  it("keeps the field limits of the audience profile form and the 20 profile cap", () => {
    runInWorkspace("rs-3", () => {
      const b = store.listBrands(NOW)[0];
      const r = sc.addIcps(b.id, [{ name: "n".repeat(300), industry: "i".repeat(300), painPoints: "p".repeat(900) }], "manual");
      if (!r.ok) throw new Error(r.error);
      expect([r.value[0].name.length, r.value[0].industry.length, r.value[0].painPoints.length]).toEqual([100, 200, 500]);
      expect(sc.addIcps(b.id, [{ name: "" }], "manual")).toMatchObject({ ok: false });
      expect(sc.addIcps(b.id, Array.from({ length: 25 }, (_, i) => ({ name: `P${i}` })), "ai")).toMatchObject({ ok: false, status: 409 });
      expect(sc.deleteIcp(b.id, r.value[0].id)).toMatchObject({ ok: true });
    });
  });
  it("remembers that the wizard was finished, and saves the business details", () => {
    runInWorkspace("rs-3", () => {
      const b = store.listBrands(NOW)[0];
      expect(b.setupDone).toBeUndefined();
      expect(sc.finishSetup(b.id, { industry: "Restaurants", location: "Pune" })).toMatchObject({ ok: true });
      expect(store.getBrand(b.id)).toMatchObject({ setupDone: true, industry: "Restaurants", location: "Pune" });
    });
  });
});

describe("statistics", () => {
  it("counts posts and statuses per period against the period before, per platform and per account", () => {
    const accounts = [{ id: "f", platform: "facebook" }, { id: "i", platform: "instagram" }] as import("../shared").SocialAccount[];
    const mk = (id: string, status: import("../shared").PostStatus, accountIds: string[], at: number) => ({ id, brandId: "b", caption: id, link: "", mediaUrls: [], type: "native", status, accountIds, scheduledAt: at, publishedAt: status === "published" ? at : null, source: "manual", error: "", createdAt: at, updatedAt: at }) as import("../shared").SocialPost;
    const posts = [mk("a", "published", ["f"], NOW - 2 * DAY), mk("b", "published", ["f", "i"], NOW - 3 * DAY), mk("c", "failed", ["i"], NOW - DAY), mk("d", "published", ["f"], NOW - 9 * DAY), mk("e", "scheduled", ["f"], NOW - 12 * DAY)];
    const s = content.computeStats(posts, accounts, NOW - 7 * DAY, NOW);
    expect(s.current).toMatchObject({ posts: 3, published: 2, failed: 1, byPlatform: { facebook: 2, instagram: 2 } });
    expect(s.previous).toMatchObject({ posts: 2, published: 1, scheduled: 1 });
    expect(content.computeStats(posts, accounts, NOW - 7 * DAY, NOW, ["i"]).current.posts).toBe(2);
    expect(s.fromPlatforms).toBe(false);
  });
});

describe("invite links", () => {
  it("is shown once, valid for a week, single use, and the same refusal for a wrong, used, revoked or expired link", () => {
    runInWorkspace("rs-3", () => {
      const b = store.listBrands(NOW)[0];
      const inv = sc.createInvite(b.id, NOW);
      if (!inv.ok) throw new Error("x");
      expect(inv.value.expiresAt).toBe(NOW + 7 * DAY);
      expect(JSON.stringify(sc.listInvites(b.id, NOW))).not.toContain(inv.value.token); // only its hash is kept
      expect(sc.listInvites(b.id, NOW)[0]).toMatchObject({ active: true });
    });
  });
  it("lets a client connect once, through the public lookup that finds the workspace, and then refuses it", () => {
    let token = "", brandName = "";
    runInWorkspace("rs-4", () => {
      const b = store.listBrands(NOW)[0];
      brandName = b.name;
      const inv = sc.createInvite(b.id, NOW);
      if (!inv.ok) throw new Error("x");
      token = inv.value.token;
    });
    expect(sc.lookupInvite(token, NOW + 1000)).toEqual({ ok: true, brandName });
    const r = sc.redeemInvite(token, "facebook", "Client Page", NOW + 2000);
    expect(r).toMatchObject({ ok: true, account: { name: "Client Page", platform: "facebook" } });
    runInWorkspace("rs-4", () => {
      expect(store.listAccounts(store.listBrands(NOW)[0].id).some((a) => a.name === "Client Page")).toBe(true);
    });
    const again = sc.redeemInvite(token, "instagram", "Second", NOW + 3000);
    const wrong = sc.lookupInvite("x".repeat(43), NOW);
    expect(again).toEqual({ ok: false, error: "This link is not valid. Ask for a new one." });
    expect(wrong).toEqual(again); // a wrong link gets the same words as a used one
    expect(sc.lookupInvite("short", NOW)).toEqual(again);
  });
  it("refuses an expired or revoked link, and one asked for a platform that does not exist", () => {
    let t1 = "", t2 = "";
    runInWorkspace("rs-4", () => {
      const b = store.listBrands(NOW)[0];
      const a = sc.createInvite(b.id, NOW);
      const c = sc.createInvite(b.id, NOW);
      if (!a.ok || !c.ok) throw new Error("x");
      t1 = a.value.token; t2 = c.value.token;
      sc.revokeInvite(b.id, c.value.id, NOW);
    });
    expect(sc.lookupInvite(t1, NOW + 8 * DAY)).toMatchObject({ ok: false }); // past 7 days
    expect(sc.lookupInvite(t2, NOW + 1000)).toMatchObject({ ok: false }); // revoked
    expect(sc.redeemInvite(t1, "myspace", "x", NOW + 1000)).toMatchObject({ ok: false });
  });
  it("never lets a link of one reseller connect an account in another's brand", () => {
    let token = "";
    runInWorkspace("rs-3", () => { const inv = sc.createInvite(store.listBrands(NOW)[0].id, NOW); if (!inv.ok) throw new Error("x"); token = inv.value.token; });
    const before = runInWorkspace("rs-4", () => store.listAccounts(store.listBrands(NOW)[0].id).length);
    expect(sc.redeemInvite(token, "bluesky", "From link", NOW + 5)).toMatchObject({ ok: true });
    expect(runInWorkspace("rs-4", () => store.listAccounts(store.listBrands(NOW)[0].id).length)).toBe(before);
    expect(runInWorkspace("rs-3", () => store.listAccounts(store.listBrands(NOW)[0].id).some((a) => a.name === "From link"))).toBe(true);
  });
});
