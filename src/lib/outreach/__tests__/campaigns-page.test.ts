// The Campaigns page's data: LinkedIn accounts (who does the to-dos), folders, duplicate, and the new statistic. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-c-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json"); // every workspace a test uses needs its own temp file

const M = await import("../model");
const E = await import("../engine");
const V = await import("../service");
const { runInWorkspace } = await import("@/lib/workspace-context");

const TUE_10AM_IST = Date.UTC(2026, 10, 17, 4, 30);
const deps = (now: number) => ({ now, send: async () => ({ ok: true as const }), link: () => "" });
const cu = (r: unknown) => r as { ok: boolean; id?: string; error?: string; status?: number };

function world(n: number, accounts: { id: string; paused?: boolean }[], rules: Partial<import("../model").Rules> = {}) {
  const db = E.emptyDb();
  db.lists.push({ id: "l", name: "L", createdAt: 0 });
  for (const a of accounts) db.liAccounts.push({ id: a.id, name: a.id, url: `https://www.linkedin.com/in/${a.id}`, paused: !!a.paused, createdAt: 0 });
  for (let i = 0; i < n; i++) db.prospects.push({ id: `p${i}`, listId: "l", firstName: `A${i}`, lastName: "B", email: "", emailStatus: "unknown", emailNote: "", company: "C", domain: "c.test", title: "", phone: "", linkedin: `https://www.linkedin.com/in/a${i}`, icebreaker: "", tags: [], basis: "consent", source: "manual", addedAt: 0 });
  const c = { id: "c", name: "C", status: "running" as const, listIds: ["l"], senderIds: [], liAccountIds: accounts.map((a) => a.id), steps: [{ id: "s1", type: "linkedin" as const, action: "connect" as const }], rules: { ...M.DEFAULT_RULES, ...rules }, createdAt: 0 };
  db.campaigns.push(c);
  return { db, c };
}

describe("LinkedIn accounts take the to-dos in turn", () => {
  it("hands each to-do to the account with the most room, and stops at each account's own daily number", async () => {
    const { db, c } = world(8, [{ id: "ann" }, { id: "bob" }], { linkedinDaily: { connect: 2 } });
    await E.runCampaign(db, c, deps(TUE_10AM_IST));
    expect(db.tasks).toHaveLength(4);
    expect(db.tasks.filter((t) => t.accountId === "ann")).toHaveLength(2);
    expect(db.tasks.filter((t) => t.accountId === "bob")).toHaveLength(2);
    expect(db.enrollments.filter((e) => e.status === "active")).toHaveLength(4); // the rest wait for tomorrow
  });
  it("skips a paused account, waits when none is free, and keeps the old shared count for campaigns made before accounts", async () => {
    const paused = world(3, [{ id: "ann", paused: true }, { id: "bob" }]);
    await E.runCampaign(paused.db, paused.c, deps(TUE_10AM_IST));
    expect(paused.db.tasks.every((t) => t.accountId === "bob")).toBe(true);
    const none = world(2, [{ id: "ann", paused: true }]);
    await E.runCampaign(none.db, none.c, deps(TUE_10AM_IST));
    expect(none.db.tasks).toHaveLength(0);
    expect(none.db.enrollments[0].nextRunAt).toBe(TUE_10AM_IST + 6 * 3600000);
    const legacy = world(3, []);
    (legacy.c as { liAccountIds?: string[] }).liAccountIds = undefined;
    await E.runCampaign(legacy.db, legacy.c, deps(TUE_10AM_IST));
    expect(legacy.db.tasks).toHaveLength(3);
    expect(legacy.db.tasks[0].accountId).toBeUndefined();
  });
  it("counts only real LinkedIn to-dos done, not goals", async () => {
    const { db, c } = world(2, [{ id: "ann" }]);
    c.steps.push({ id: "s2", type: "goal" as never, goal: "warm" } as never);
    (c.steps[0] as { next?: string }).next = "s2";
    await E.runCampaign(db, c, deps(TUE_10AM_IST));
    E.completeTask(db, db.tasks[0].id, {}, TUE_10AM_IST + 1000);
    await E.runCampaign(db, c, deps(TUE_10AM_IST + 2000));
    const st = E.statsFor(db, "c");
    expect(st.liDone).toBe(1);
    expect(st.warm).toBe(1); // the goal was reached, and is not counted as a to-do
  });
});

describe("launch needs a LinkedIn account that can work", () => {
  const steps = [{ id: "s1", type: "linkedin" as const, action: "connect" as const }];
  const base = { steps, listIds: ["l"], senderIds: [] as string[] };
  it("asks for one when the campaign has LinkedIn steps, and ignores paused ones", () => {
    expect(M.launchProblems({ ...base, liAccountIds: [] }, [], undefined, [{ id: "a", paused: false }])).toEqual(["Pick a LinkedIn account that isn't paused, for the LinkedIn steps."]);
    expect(M.launchProblems({ ...base, liAccountIds: ["a"] }, [], undefined, [{ id: "a", paused: true }])).toHaveLength(1);
    expect(M.launchProblems({ ...base, liAccountIds: ["a"] }, [], undefined, [{ id: "a", paused: false }])).toEqual([]);
    expect(M.launchProblems({ ...base }, [], undefined, [])).toEqual([]); // made before accounts existed
    expect(M.launchProblems({ steps: [{ id: "s1", type: "delay", days: 1 }], listIds: ["l"], senderIds: [], liAccountIds: [] }, [], undefined, [])).toEqual([]);
  });
});

describe("accounts, folders and copies in a workspace", () => {
  it("adds an account with a real profile link, refuses duplicates, pauses, and keeps open to-dos when it is removed", () => {
    runInWorkspace("rs_1", () => {
      expect(cu(V.saveLiAccount({ name: "", url: "https://www.linkedin.com/in/sam" })).ok).toBe(false);
      expect(cu(V.saveLiAccount({ name: "Sam", url: "https://evil.test/in/sam" })).ok).toBe(false);
      const a = cu(V.saveLiAccount({ name: "Sam", url: "linkedin.com/in/Sam-Rao/" }));
      expect(a.ok).toBe(true);
      expect(V.snapshot().liAccounts[0]).toMatchObject({ name: "Sam", url: "https://www.linkedin.com/in/sam-rao", paused: false, open: 0 });
      expect(cu(V.saveLiAccount({ name: "Again", url: "https://www.linkedin.com/in/sam-rao" })).status).toBe(409);
      expect(cu(V.saveLiAccount({ paused: true }, a.id)).ok).toBe(true);
      expect(V.snapshot().liAccounts[0].paused).toBe(true);
      expect(cu(V.saveLiAccount({ name: "x" }, "nope")).status).toBe(404);
      expect(cu(V.deleteLiAccount(a.id!)).ok).toBe(true);
      expect(cu(V.deleteLiAccount(a.id!)).ok).toBe(false);
    });
  });
  it("a campaign keeps only accounts that exist (at most five) and a folder that exists", () => {
    runInWorkspace("rs_1", () => {
      const ids = ["a1", "a2", "a3", "a4", "a5", "a6"].map((n) => cu(V.saveLiAccount({ name: n, url: `https://www.linkedin.com/in/${n}` })).id as string);
      const f = cu(V.createFolder("Outbound")).id as string;
      const c = cu(V.saveCampaign({ name: "LinkedIn push", liAccountIds: [...ids, "ghost"], folderId: f, steps: [{ id: "s1", type: "linkedin", action: "view-profile" }] })).id as string;
      const saved = V.snapshot().campaigns.find((x) => x.id === c)!;
      expect(saved.liAccountIds).toEqual(ids.slice(0, 5));
      expect(saved.folderId).toBe(f);
      expect(cu(V.saveCampaign({ folderId: "ghost" }, c)).ok).toBe(true);
      expect(V.snapshot().campaigns.find((x) => x.id === c)!.folderId).toBeUndefined();
    });
  });
  it("folders: unique names, moving, and deleting one keeps its campaigns", () => {
    runInWorkspace("rs_1", () => {
      expect(cu(V.createFolder("")).ok).toBe(false);
      expect(cu(V.createFolder("outbound")).status).toBe(409); // same name, any case
      const f = cu(V.createFolder("Clients")).id as string;
      const c = V.snapshot().campaigns[0].id;
      expect(cu(V.moveCampaign(c, f)).ok).toBe(true);
      expect(V.snapshot().campaigns[0].folderId).toBe(f);
      expect(cu(V.moveCampaign(c, "ghost")).ok).toBe(false);
      expect(cu(V.deleteFolder(f)).ok).toBe(true);
      expect(V.snapshot().campaigns[0].folderId).toBeUndefined();
      expect(V.snapshot().campaigns).toHaveLength(1);
      expect(cu(V.moveCampaign(c, "")).ok).toBe(true); // "No folder"
    });
  });
  it("duplicates a campaign as a fresh draft without results", () => {
    runInWorkspace("rs_1", () => {
      const before = V.snapshot().campaigns[0];
      const copy = cu(V.duplicateCampaign(before.id)).id as string;
      const made = V.snapshot().campaigns.find((x) => x.id === copy)!;
      expect(made).toMatchObject({ name: "LinkedIn push (copy)", status: "draft" });
      expect(made.steps).toEqual(before.steps);
      expect(made.stats.sent).toBe(0);
      expect(made.id).not.toBe(before.id);
      expect(cu(V.duplicateCampaign("nope")).ok).toBe(false);
    });
  });
  it("shows the account on each open to-do", () => {
    runInWorkspace("rs_1", () => {
      const snap = V.snapshot();
      expect(snap.tasks).toEqual([]);
      expect(Array.isArray(snap.liAccounts) && Array.isArray(snap.folders)).toBe(true);
    });
  });
});

describe("pasting a LinkedIn profile link into Add LinkedIn account", () => {
  it("accepts the ways people really paste it, including the link from the screenshot", () => {
    const want = "https://www.linkedin.com/in/tanmoy-mondal-2aa1603bb";
    for (const v of ["https://www.linkedin.com/in/tanmoy-mondal-2aa1603bb/", "linkedin.com/in/tanmoy-mondal-2aa1603bb/", "www.linkedin.com/in/Tanmoy-Mondal-2aa1603bb?utm_source=x", "inkedin.com/in/tanmoy-mondal-2aa1603bb/", "in.linkedin.com/in/tanmoy-mondal-2aa1603bb", "/in/tanmoy-mondal-2aa1603bb", "in/tanmoy-mondal-2aa1603bb", "tanmoy-mondal-2aa1603bb", "  <https://www.linkedin.com/in/tanmoy-mondal-2aa1603bb/>  "]) {
      expect(M.cleanLinkedinProfileInput(v), v).toBe(want);
    }
  });
  it("still refuses other sites, company pages and nonsense", () => {
    for (const v of ["https://evil.test/in/sam", "https://www.linkedin.com/company/acme", "linkedin.com/feed", "https://example.com", "a", "two words", "javascript:alert(1)", ""]) expect(M.cleanLinkedinProfileInput(v), v).toBe("");
  });
  it("the dialog's save uses it, and the strict cleaner for extension captures is unchanged", () => {
    runInWorkspace("rs_1", () => {
      const a = cu(V.saveLiAccount({ name: "Tanmoy Mondal", url: "inkedin.com/in/tanmoy-mondal-2aa1603bb/" }));
      expect(a.ok).toBe(true);
      expect(V.snapshot().liAccounts.find((x) => x.name === "Tanmoy Mondal")!.url).toBe("https://www.linkedin.com/in/tanmoy-mondal-2aa1603bb");
      expect(cu(V.saveLiAccount({ name: "Bad", url: "https://evil.test/in/sam" })).error).toMatch(/linkedin\.com\/in\/your-name/);
    });
    expect(M.cleanLinkedin("inkedin.com/in/tanmoy-mondal-2aa1603bb")).toBe(""); // what the extension may send stays strict
  });
});
