// Connecting a LinkedIn account by pairing the extension, the connection requests the extension sends from the owner's own browser, and the
// campaign that targets an ideal customer profile. No password is ever handled. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-la-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json"); // every workspace a test uses needs its own temp file

const V = await import("../service");
const E = await import("../engine");
const X = await import("../extras");
const LI = await import("../linkedin");
const L = await import("../linkedin-db");
const S = await import("../search");
const I = await import("../icp");
const ST = await import("../store");
const icp = (name: string, persona: Record<string, unknown>) => { const r = I.saveIcp({ name, company: "Acme", product: "Acme Tool", description: "Acme sells a tool that helps founders save time.", productDescription: "The tool saves founders and marketers a lot of time every week.", persona }); if (!r.ok) throw new Error(r.error); return r.icp; };
const { runInWorkspace } = await import("@/lib/workspace-context");

const TUE_10AM_IST = Date.UTC(2026, 10, 17, 4, 30);
const cu = (r: unknown) => r as { ok: boolean; id?: string; status?: number; error?: string; code?: string; accountId?: string; name?: string; connected?: boolean; paused?: boolean; remaining?: number; tasks?: { id: string; url: string; name: string; note: string }[]; spec?: Record<string, unknown>; enrolled?: number; expiresAt?: number };

describe("pairing an account", () => {
  it("needs the one-time code and the same profile the owner added, and never exposes the code", () => {
    runInWorkspace("rs_1", () => {
      const id = cu(V.saveLiAccount({ name: "Sam", url: "https://www.linkedin.com/in/sam-rao" })).id as string;
      expect(V.snapshot().liAccounts[0]).toMatchObject({ connected: false, name: "Sam" });
      const start = cu(V.liPairStart(id, TUE_10AM_IST));
      expect(start.ok).toBe(true);
      expect(start.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      expect(start.expiresAt).toBe(TUE_10AM_IST + 15 * 60_000);
      expect(JSON.stringify(V.snapshot())).not.toContain(start.code!); // only a hash is kept
      expect(JSON.stringify(V.snapshot())).not.toContain("pairHash");

      expect(cu(V.completePairing("WRONG-CODE", "https://www.linkedin.com/in/sam-rao", TUE_10AM_IST)).status).toBe(404);
      expect(cu(V.completePairing(start.code, "https://www.linkedin.com/in/someone-else", TUE_10AM_IST)).status).toBe(409);
      expect(cu(V.completePairing(start.code, "https://evil.test/in/sam-rao", TUE_10AM_IST)).status).toBe(400);
      expect(cu(V.completePairing(start.code, "https://www.linkedin.com/in/sam-rao", TUE_10AM_IST + 16 * 60_000)).status).toBe(404); // expired
      expect(cu(V.completePairing(start.code!.toLowerCase(), "linkedin.com/in/Sam-Rao/", TUE_10AM_IST + 60_000))).toMatchObject({ ok: true, accountId: id, name: "Sam" });
      expect(V.snapshot().liAccounts[0].connected).toBe(true);
      expect(cu(V.completePairing(start.code, "https://www.linkedin.com/in/sam-rao", TUE_10AM_IST + 70_000)).status).toBe(404); // a code works once
      expect(cu(V.liPairStatus(id))).toMatchObject({ connected: true, paused: false });
      expect(cu(V.liPairStart("nope")).status).toBe(404);
    });
  });
});

describe("the connection requests the extension sends", () => {
  const world = (n: number, over: { connected?: boolean; paused?: boolean; done?: number } = {}) => {
    const db = E.emptyDb();
    db.lists.push({ id: "l", name: "L", createdAt: 0 });
    db.liAccounts.push({ id: "a1", name: "Sam", url: "https://www.linkedin.com/in/sam", paused: !!over.paused, createdAt: 0, connectedAt: over.connected === false ? undefined : 1 });
    for (let i = 0; i < n; i++) db.prospects.push({ id: `p${i}`, listId: "l", firstName: `A${i}`, lastName: "B", email: "", emailStatus: "unknown", emailNote: "", company: "C", domain: "c.test", title: "", phone: "", linkedin: `https://www.linkedin.com/in/a${i}`, icebreaker: "", tags: [], basis: "consent", source: "manual", addedAt: 0 });
    db.icps.push({ id: "i1", name: "ICP", website: "", company: "Acme", product: "Tool", description: "Acme sells a tool for founders.", persona: { titles: ["Founder"], levels: [], departments: [], industries: [], sizes: [], locations: [], skills: [], painPoints: "", goals: "" }, note: "Hi", searchId: "", createdAt: 0, updatedAt: 0 } as never); // connection requests are sent only for a campaign that has an ideal customer profile
    const c = { id: "c", icpId: "i1", name: "C", status: "running" as const, listIds: ["l"], senderIds: [], liAccountIds: ["a1"], steps: [{ id: "s1", type: "linkedin" as const, action: "connect" as const, note: "Hi {{first_name}}", next: "s2" }, { id: "s2", type: "condition" as const, condition: "connected" as const, waitDays: 5, yes: "s3", no: "s4" }, { id: "s3", type: "goal" as const, goal: "warm" as const }, { id: "s4", type: "goal" as const, goal: "cold" as const }], rules: { ...(M_RULES()), linkedinDaily: { connect: 50 } }, createdAt: 0 };
    db.campaigns.push(c);
    return { db, c };
  };
  const M_RULES = () => ({ skipStatuses: ["invalid", "risky"] as never[], skipDuplicates: true, stopOnReply: true, stopOnCompanyReply: true, trackOpens: false, trackClicks: false, windowStart: 9, windowEnd: 17, weekdaysOnly: true, timezoneOffsetMin: 330, dailyLimit: 40, newPerDay: 25, missing: "skip" as const, startAt: 0, endAt: 0, autoDeal: true, linkedinDaily: {} });
  const deps = (now: number) => ({ now, send: async () => ({ ok: true as const }), link: () => "" });
  const seed = async (n: number, over: Parameters<typeof world>[1] = {}) => {
    const w = world(n, over);
    await E.runCampaign(w.db, w.c, deps(TUE_10AM_IST));
    return w;
  };
  // run the service functions against a workspace document seeded from the in-memory world
  const withWorld = async <T,>(n: number, over: Parameters<typeof world>[1], fn: () => Promise<T> | T): Promise<T> => runInWorkspace("rs_1", async () => {
    const { db } = await seed(n, over);
    const { mutate } = await import("../store");
    mutate((d) => { Object.assign(d, db); });
    return fn();
  });

  it("lists the open connect to-dos for a connected account, within the daily ceiling, with the person's name and note", async () => {
    await withWorld(3, {}, () => {
      const r = cu(V.extensionTasks("a1", TUE_10AM_IST));
      expect(r.ok).toBe(true);
      expect(r.remaining).toBe(V.AUTO_CONNECT_CEILING);
      expect(r.tasks).toHaveLength(3);
      expect(r.tasks![0]).toMatchObject({ name: "A0 B", note: "Hi A0", url: "https://www.linkedin.com/in/a0" });
    });
  });
  it("gives nothing to an account that isn't connected or is paused, and refuses an unknown one", async () => {
    await withWorld(2, { connected: false }, () => expect(cu(V.extensionTasks("a1")).status).toBe(409));
    await withWorld(2, { paused: true }, () => { const r = cu(V.extensionTasks("a1")); expect(r.ok).toBe(true); expect(r.tasks).toEqual([]); expect(r.remaining).toBe(0); });
    await withWorld(1, {}, () => expect(cu(V.extensionTasks("ghost")).status).toBe(404));
  });
  it("never offers more than the ceiling a day, counting what was already sent today", async () => {
    await withWorld(25, {}, () => {
      expect(cu(V.extensionTasks("a1", TUE_10AM_IST)).tasks).toHaveLength(V.AUTO_CONNECT_CEILING);
      const first = cu(V.extensionTasks("a1", TUE_10AM_IST)).tasks!.slice(0, 5);
      for (const t of first) V.extensionResult(t.id, "sent", TUE_10AM_IST);
      const r = cu(V.extensionTasks("a1", TUE_10AM_IST + 3600000));
      expect(r.remaining).toBe(V.AUTO_CONNECT_CEILING - 5);
      expect(r.tasks).toHaveLength(V.AUTO_CONNECT_CEILING - 5);
    });
  });
  it("sent and pending finish the to-do; already connected also records the connection; cannot skips it", async () => {
    await withWorld(4, {}, async () => {
      const ids = cu(V.extensionTasks("a1", TUE_10AM_IST)).tasks!.map((t) => t.id);
      expect(cu(V.extensionResult(ids[0], "sent", TUE_10AM_IST))).toMatchObject({ ok: true, paused: false });
      expect(cu(V.extensionResult(ids[1], "pending", TUE_10AM_IST)).ok).toBe(true);
      expect(cu(V.extensionResult(ids[2], "already", TUE_10AM_IST)).ok).toBe(true);
      expect(cu(V.extensionResult(ids[3], "cannot", TUE_10AM_IST)).ok).toBe(true);
      expect(V.snapshot().tasks).toHaveLength(0);
      expect(V.snapshot().liAccounts[0].stats.connectionRequests).toBe(3); // the skipped one isn't counted as done
      const { load } = await import("../store");
      expect(V.accountStats(load(), "a1", TUE_10AM_IST)).toMatchObject({ connectionRequests: 3, today: 3 });
      expect(V.accountStats(load(), "a1", TUE_10AM_IST + 86_400_000).today).toBe(0);
      expect(cu(V.extensionResult(ids[0], "sent")).status).toBe(404); // can't report twice
      expect(cu(V.extensionResult(ids[0], "bogus")).status).toBe(400);
    });
  });
  it("a LinkedIn limit or a security check pauses the account and leaves the to-do open", async () => {
    await withWorld(3, {}, () => {
      const ids = cu(V.extensionTasks("a1", TUE_10AM_IST)).tasks!.map((t) => t.id);
      expect(cu(V.extensionResult(ids[0], "checkpoint", TUE_10AM_IST))).toMatchObject({ ok: true, paused: true });
      const a = V.snapshot().liAccounts[0];
      expect(a.paused).toBe(true);
      expect(a.pauseReason).toMatch(/security check/);
      expect(V.snapshot().tasks).toHaveLength(3);
      expect(cu(V.extensionTasks("a1")).tasks).toEqual([]); // nothing more is offered until the owner resumes
      expect(cu(V.saveLiAccount({ paused: false }, "a1")).ok).toBe(true);
      expect(cu(V.extensionResult(ids[1], "limit", TUE_10AM_IST))).toMatchObject({ paused: true });
      expect(V.snapshot().liAccounts[0].pauseReason).toMatch(/weekly/);
    });
  });
});

describe("a campaign for the ideal customer profile", () => {
  it("is refused without a saved search, an account that can send, or with an over-long note", () => {
    runInWorkspace("rs_1", () => {
      ST.mutate((db) => { db.icps = []; }); // an earlier test in this file left one in this workspace
      const none = cu(V.connectCampaignSpec({}));
      expect(none.status).toBe(400);
      expect(String((none as { error?: string }).error)).toMatch(/Define your ideal customer profile/); // no ICP yet: nothing is sent
      const made = icp("ICP", { levels: ["Owner / Founder"] });
      const sid = made.searchId;
      expect(cu(V.connectCampaignSpec({ accountIds: [] })).status).toBe(400); // an ICP exists, but none was chosen
      expect(cu(V.connectCampaignSpec({ icpId: made.id, accountIds: [], note: "x" })).status).toBe(400);
      const acct = cu(V.saveLiAccount({ name: "Zed", url: "https://www.linkedin.com/in/zed" })).id as string;
      expect(cu(V.connectCampaignSpec({ icpId: made.id, accountIds: [acct], note: "n".repeat(281) })).status).toBe(400);
      expect((cu(V.connectCampaignSpec({ icpId: made.id, accountIds: [acct] })).spec as { steps: { note: string }[] }).steps[0].note).toBe(made.note); // the ICP's own note is the default
      const ok = cu(V.connectCampaignSpec({ icpId: made.id, accountIds: [acct], note: "Hi {{first_name}}", perDay: 999 }));
      expect(ok.ok).toBe(true);
      expect(ok.spec).toMatchObject({ name: "Connection requests: ICP", icpId: made.id, trigger: { kind: "search", searchId: sid }, liAccountIds: [acct], rules: { linkedinDaily: { connect: V.AUTO_CONNECT_CEILING } } });
      expect((ok.spec as { steps: { type: string; action?: string }[] }).steps.map((s) => `${s.type}${s.action ? `:${s.action}` : ""}`)).toEqual(["linkedin:connect", "condition", "goal", "goal"]);
    });
  });
  it("end to end: matching people are brought in, to-dos go to the account, and the extension feed lists them", async () => {
    await runInWorkspace("rs_1", async () => {
      X.saveCaptureSettings(undefined, "legitimate-interest");
      await LI.captureToDatabase([L.buildPerson({ kind: "person", name: "Ann Lee", headline: "Founder at Acme", location: "Pune", url: "https://www.linkedin.com/in/ann-lee" }, 1)!, L.buildPerson({ kind: "person", name: "Cy Doe", headline: "Intern at Acme", location: "Pune", url: "https://www.linkedin.com/in/cy-doe" }, 1)!]);
      const made = icp("Pune founders", { levels: ["Owner / Founder"] });
      const acct = V.snapshot().liAccounts.find((a) => a.name === "Zed")!.id;
      const spec = cu(V.connectCampaignSpec({ icpId: made.id, accountIds: [acct], note: "Hi {{first_name|there}}", perDay: 10 })).spec;
      const saved = cu(V.saveCampaign(spec));
      expect(saved.ok).toBe(true);
      expect((await LI.syncAudience(saved.id!))).toMatchObject({ ok: true, added: 1 });
      expect(cu(V.launchCampaign(saved.id!, TUE_10AM_IST)).enrolled).toBe(1);
      // the account isn't connected yet, so the owner would pair it; pair it now
      const code = cu(V.liPairStart(acct, TUE_10AM_IST)).code;
      expect(cu(V.completePairing(code, "https://www.linkedin.com/in/zed", TUE_10AM_IST)).ok).toBe(true);
      const report = await V.runOutreachTick(TUE_10AM_IST + 1000);
      expect(report.tasks).toBe(1);
      const feed = cu(V.extensionTasks(acct, TUE_10AM_IST + 2000));
      expect(feed.tasks).toEqual([{ id: expect.any(String), url: "https://www.linkedin.com/in/ann-lee", name: "Ann Lee", note: "Hi Ann" }]);
      expect(V.snapshot().campaigns.find((c) => c.id === saved.id)!.rules.linkedinDaily.connect).toBe(10);
    });
  });
});
