// The run page says why there is nothing to send, and a connection-request campaign makes its first to-dos right away. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-lh-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json"); // every workspace a test uses needs its own temp file

const V = await import("../service");
const E = await import("../engine");
const M = await import("../model");
const { mutate } = await import("../store");
const { runInWorkspace } = await import("@/lib/workspace-context");

const TUE_10AM_IST = Date.UTC(2026, 10, 17, 4, 30);
const SAT = Date.UTC(2026, 10, 21, 4, 30);
const cu = (r: unknown) => r as { ok: boolean; status?: number; remaining?: number; tasks?: { id: string }[]; hint?: string };

function seed(over: { paused?: boolean; campaigns?: "none" | "draft" | "running"; people?: number; doneToday?: number } = {}) {
  const db = E.emptyDb();
  db.lists.push({ id: "l", name: "L", createdAt: 0 });
  db.liAccounts.push({ id: "a1", name: "Sam", url: "https://www.linkedin.com/in/sam", paused: !!over.paused, createdAt: 0, connectedAt: 1, pauseReason: over.paused ? "LinkedIn asked for a security check." : undefined });
  for (let i = 0; i < (over.people ?? 0); i++) db.prospects.push({ id: `p${i}`, listId: "l", firstName: `A${i}`, lastName: "B", email: "", emailStatus: "unknown", emailNote: "", company: "C", domain: "c.test", title: "", phone: "", linkedin: `https://www.linkedin.com/in/a${i}`, icebreaker: "", tags: [], basis: "consent", source: "manual", addedAt: 0 });
  if (over.campaigns && over.campaigns !== "none") {
    db.icps.push({ id: "i1", name: "ICP", website: "", company: "Acme", product: "Tool", description: "Acme sells a tool for founders.", persona: { titles: ["Founder"], levels: [], departments: [], industries: [], sizes: [], locations: [], skills: [], painPoints: "", goals: "" }, note: "Hi", searchId: "", createdAt: 0, updatedAt: 0 } as never);
    const c = { id: "c", icpId: "i1", name: "Connect", status: over.campaigns === "running" ? "running" as const : "draft" as const, listIds: ["l"], senderIds: [], liAccountIds: ["a1"], steps: [{ id: "s1", type: "linkedin" as const, action: "connect" as const, note: "Hi" }], rules: { ...M.DEFAULT_RULES }, createdAt: 0 };
    db.campaigns.push(c);
    if (over.campaigns === "running") E.enroll(db, c, 0);
  }
  for (let i = 0; i < (over.doneToday ?? 0); i++) db.tasks.push({ id: `d${i}`, enrollmentId: "x", campaignId: "c", prospectId: "p", action: "connect", note: "", accountId: "a1", dueAt: TUE_10AM_IST, doneAt: TUE_10AM_IST });
  return db;
}
const withDb = async <T,>(db: import("../engine").Db, fn: () => Promise<T> | T): Promise<T> => runInWorkspace("rs_1", async () => { mutate((d) => { Object.assign(d, db); }); return fn(); });

describe("why there is nothing to send", () => {
  it("says so when a campaign has work and sends nothing about it", async () => {
    await withDb(seed({ campaigns: "running", people: 2 }), () => {
      const r = cu(V.extensionTasks("a1", TUE_10AM_IST));
      expect(r.tasks).toEqual([]);
      expect(r.hint).toMatch(/2 people are waiting/);
      expect(r.hint).toMatch(/working window \(9:00 to 18:00|working window \(9:00 to 17:00/);
      expect(r.hint).toMatch(/Run a pass now/);
    });
  });
  it("names each cause in plain words", async () => {
    await withDb(seed({ paused: true, campaigns: "running", people: 1 }), () => expect(cu(V.extensionTasks("a1", TUE_10AM_IST)).hint).toMatch(/paused in Outreach\. LinkedIn asked for a security check/));
    await withDb(seed({}), () => expect(cu(V.extensionTasks("a1", TUE_10AM_IST)).hint).toMatch(/Automate connection requests/));
    await withDb(seed({ campaigns: "draft", people: 1 }), () => expect(cu(V.extensionTasks("a1", TUE_10AM_IST)).hint).toMatch(/isn't running/));
    await withDb(seed({ campaigns: "running", people: 0 }), () => expect(cu(V.extensionTasks("a1", TUE_10AM_IST)).hint).toMatch(/Nobody is in the campaign yet/));
    await withDb(seed({ campaigns: "running", people: 1, doneToday: V.AUTO_CONNECT_CEILING }), () => { const r = cu(V.extensionTasks("a1", TUE_10AM_IST)); expect(r.remaining).toBe(0); expect(r.hint).toMatch(/used up/); });
  });
  it("has no hint when there is something to send", async () => {
    const db = seed({ campaigns: "running", people: 1 });
    const c = db.campaigns[0];
    await E.runCampaign(db, c, { now: TUE_10AM_IST, send: async () => ({ ok: true as const }), link: () => "" });
    await withDb(db, () => { const r = cu(V.extensionTasks("a1", TUE_10AM_IST)); expect(r.tasks).toHaveLength(1); expect(r.hint).toBe(""); });
  });
});

describe("a pass for one campaign", () => {
  it("only runs the chosen campaign", async () => {
    const db = seed({ campaigns: "running", people: 2 });
    const other = { ...db.campaigns[0], id: "c2", name: "Other", liAccountIds: ["a1"] };
    db.campaigns.push(other);
    E.enroll(db, other, 0);
    await withDb(db, async () => {
      const r = await V.runOutreachTick(TUE_10AM_IST, undefined, "c");
      expect(r.tasks).toBe(2);
      const snap = V.snapshot();
      expect(snap.tasks.every((t) => t.campaignId === "c")).toBe(true);
      expect(snap.campaigns.find((c) => c.id === "c2")!.stats.tasksOpen).toBe(0);
    });
  });
  it("does nothing outside the working window (the hint then explains it), and everything is picked up by the next pass", async () => {
    const db = seed({ campaigns: "running", people: 1 });
    await withDb(db, async () => {
      expect((await V.runOutreachTick(SAT, undefined, "c")).tasks).toBe(0);
      expect(cu(V.extensionTasks("a1", SAT)).hint).toMatch(/working window/);
      expect((await V.runOutreachTick(TUE_10AM_IST + 7 * 86_400_000, undefined, "c")).tasks).toBe(1);
    });
  });
});
