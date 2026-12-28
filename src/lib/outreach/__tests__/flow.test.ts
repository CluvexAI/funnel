// The Snov-style builder: the vertical layout, adding and removing steps without stranding anything, steps that are not set up yet,
// and LinkedIn to-dos that appear on the campaign's schedule within its own daily caps. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Step } from "../model";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-f-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json"); // every workspace a test uses needs its own temp file

const CM = await import("../../../components/outreach/canvas-model");
const M = await import("../model");
const E = await import("../engine");
const V = await import("../service");
const ST = await import("../store");
const { runInWorkspace } = await import("@/lib/workspace-context");

const TUE_10AM_IST = Date.UTC(2026, 10, 17, 4, 30);
const SAT = Date.UTC(2026, 10, 21, 4, 30);

// The sequence in the screenshot: LinkedIn, then a condition that splits into two emails.
const picture: Step[] = [
  { id: "s1", type: "linkedin", action: "connect", next: "s2" },
  { id: "s2", type: "condition", condition: "connected", waitDays: 3, no: "s3", yes: "s4" },
  { id: "s3", type: "email", subject: "a", body: "{{unsubscribe}}", next: "end" },
  { id: "s4", type: "email", subject: "b", body: "{{unsubscribe}}", next: "end" },
];

describe("the vertical layout", () => {
  it("puts Start's first step below it, a condition's No on the left and Yes on the right, each row lower than the last", () => {
    const L = CM.treeLayout(picture);
    expect(L.pos.s1.y).toBe(CM.FLOW.top);
    expect(L.pos.s2.y).toBe(CM.FLOW.top + CM.FLOW.rowH);
    expect(L.pos.s3.y).toBe(L.pos.s4.y);
    expect(L.pos.s3.x).toBeLessThan(L.pos.s4.x); // No left, Yes right
    expect(L.pos.s2.x).toBeCloseTo((L.pos.s3.x + L.pos.s4.x) / 2); // the condition sits above the middle of its branches
    expect(L.pos.s1.x).toBeCloseTo(L.pos.s2.x);
    expect(L.startX).toBe(L.pos.s1.x);
    expect(L.width).toBeGreaterThanOrEqual(L.pos.s4.x + CM.FLOW.cardW / 2);
    expect(L.height).toBeGreaterThan(L.pos.s3.y + CM.FLOW.cardH);
  });
  it("lists the paths that lead nowhere yet, so each gets a + button", () => {
    expect(CM.treeLayout(picture).openEnds).toEqual([{ from: "s3", kind: "next" }, { from: "s4", kind: "next" }]);
    expect(CM.treeLayout([{ id: "s1", type: "email", next: "s2" }, { id: "s2", type: "goal", goal: "hot" }]).openEnds).toEqual([]); // a goal ends the path
    expect(CM.treeLayout([{ id: "s1", type: "condition", yes: "end", no: "end" }]).openEnds).toEqual([{ from: "s1", kind: "yes" }, { from: "s1", kind: "no" }]);
    expect(CM.treeLayout([]).openEnds).toEqual([]);
  });
  it("draws two branches that meet again once, and keeps a step nothing leads to in a column of its own", () => {
    const merged: Step[] = [
      { id: "s1", type: "condition", condition: "opened", no: "s2", yes: "s3" },
      { id: "s2", type: "email", next: "s4" }, { id: "s3", type: "email", next: "s4" }, { id: "s4", type: "goal", goal: "warm" },
      { id: "s9", type: "goal", goal: "cold" },
    ];
    const L = CM.treeLayout(merged);
    expect(Object.keys(L.pos).sort()).toEqual(["s1", "s2", "s3", "s4", "s9"]);
    const boxes = Object.values(L.pos);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(boxes[i].x === boxes[j].x && boxes[i].y === boxes[j].y).toBe(false);
  });
  it("survives a loop without hanging", () => {
    const loop: Step[] = [{ id: "s1", type: "email", next: "s2" }, { id: "s2", type: "delay", days: 1, next: "s1" }];
    expect(Object.keys(CM.treeLayout(loop).pos)).toEqual(["s1", "s2"]);
  });
});

describe("adding and removing steps", () => {
  it("a new step goes to the chosen open end, else the first, and the first step when there are none", () => {
    const made: Step = { id: "s5", type: "delay", days: 2 };
    expect(CM.addStepAt([], null, made).map((s) => s.id)).toEqual(["s5"]);
    const chosen = CM.addStepAt(picture, { from: "s4", kind: "next" }, made);
    expect(chosen.find((s) => s.id === "s4")!.next).toBe("s5");
    expect(chosen.find((s) => s.id === "s3")!.next).toBe("end");
    expect(CM.addStepAt(picture, null, made).find((s) => s.id === "s3")!.next).toBe("s5");
    expect(CM.addStepAt(picture, { from: "s1", kind: "next" }, made).find((s) => s.id === "s1")!.next).toBe("s2"); // not an open end: ignored
    expect(CM.nextStepId(picture)).toBe("s5");
  });
  it("removing a step joins its neighbours, and removing the first step makes what followed it the first", () => {
    const chain: Step[] = [{ id: "s1", type: "email", next: "s2" }, { id: "s2", type: "delay", days: 1, next: "s3" }, { id: "s3", type: "email", next: "end" }];
    const mid = CM.removeStepKeepFlow(chain, "s2");
    expect(mid.map((s) => s.id)).toEqual(["s1", "s3"]);
    expect(mid[0].next).toBe("s3");
    const first = CM.removeStepKeepFlow(chain, "s1");
    expect(first.map((s) => s.id)).toEqual(["s2", "s3"]);
    const cond = CM.removeStepKeepFlow(picture, "s2");
    expect(cond.find((s) => s.id === "s1")!.next).toBe("s4"); // a condition passes its Yes branch on
    expect(CM.removeStepKeepFlow(chain, "nope")).toBe(chain);
  });
});

describe("steps that are not set up yet", () => {
  it("keeps an unset LinkedIn action and condition unset instead of choosing for the owner", () => {
    expect(M.cleanStep({ id: "s1", type: "linkedin" }, 0)!.action).toBeUndefined();
    expect(M.cleanStep({ id: "s1", type: "linkedin", action: "bogus" }, 0)!.action).toBeUndefined();
    expect(M.cleanStep({ id: "s1", type: "condition" }, 0)!.condition).toBeUndefined();
    expect(M.cleanStep({ id: "s1", type: "linkedin", action: "connect" }, 0)!.action).toBe("connect");
  });
  it("blocks a launch until they are, and says which step", () => {
    const base = { listIds: ["l"], senderIds: [] as string[] };
    const p = M.launchProblems({ ...base, steps: [{ id: "s1", type: "linkedin" }, { id: "s2", type: "condition" }] }, []);
    expect(p).toEqual(["Step s1: choose a LinkedIn action.", "Step s2: set the condition."]);
    expect(M.launchProblems({ ...base, steps: [{ id: "s1", type: "linkedin", action: "view-profile" }] }, [])).toEqual([]); // LinkedIn-only needs no mailbox
  });
});

describe("LinkedIn to-dos run on the campaign's schedule", () => {
  const world = (n: number, rules: Partial<import("../model").Rules>) => {
    const db = E.emptyDb();
    db.lists.push({ id: "l", name: "L", createdAt: 0 });
    for (let i = 0; i < n; i++) db.prospects.push({ id: `p${i}`, listId: "l", firstName: `A${i}`, lastName: "B", email: "", emailStatus: "unknown", emailNote: "", company: "C", domain: "c.test", title: "", phone: "", linkedin: `https://www.linkedin.com/in/a${i}`, icebreaker: "", tags: [], basis: "consent", source: "manual", addedAt: 0 });
    const c = { id: "c", name: "C", status: "running" as const, listIds: ["l"], senderIds: [], steps: [{ id: "s1", type: "linkedin" as const, action: "connect" as const, note: "Hi {{first_name}}" }], rules: { ...M.DEFAULT_RULES, ...rules }, createdAt: 0 };
    db.campaigns.push(c);
    return { db, c };
  };
  const deps = (now: number) => ({ now, send: async () => ({ ok: true as const }), link: () => "" });

  it("creates to-dos only inside the working window, then catches up when it opens", async () => {
    const { db, c } = world(2, {});
    await E.runCampaign(db, c, deps(SAT));
    expect(db.tasks).toHaveLength(0);
    expect(db.enrollments[0].nextRunAt).toBeGreaterThan(SAT);
    await E.runCampaign(db, c, deps(db.enrollments[0].nextRunAt));
    expect(db.tasks).toHaveLength(2);
  });
  it("honours the campaign's own daily number, never above the safe ceiling, and carries the rest to later", async () => {
    const { db, c } = world(8, { linkedinDaily: { connect: 3 } });
    await E.runCampaign(db, c, deps(TUE_10AM_IST));
    expect(db.tasks).toHaveLength(3);
    expect(db.enrollments.filter((e) => e.status === "active").length).toBe(5);
    expect(M.cleanRules({ linkedinDaily: { connect: 999, follow: 5, bogus: 3, message: -1 } }).linkedinDaily).toEqual({ connect: M.LINKEDIN_DAILY.connect, follow: 5 });
    expect(M.cleanRules({}).linkedinDaily).toEqual({});
  });
});

describe("the Start card's counts", () => {
  it("count who would be contacted and who would be skipped, for an email campaign and for a LinkedIn one", () => {
    runInWorkspace("rs_1", () => {
      const list = (V.createList("Counts") as { ok: true; id: string }).id;
      V.importProspects({ listId: list, csv: "email,first name,linkedin\nok@co.test,Ok,https://www.linkedin.com/in/ok\nbad@co.test,Bad,\nnoemail,NoEmail,https://www.linkedin.com/in/noemail\n", basis: "consent" });
      V.updateProspects([V.snapshot(list).prospects.find((p) => p.email === "bad@co.test")!.id], { basis: "unknown" }); // no reason for contact on record
      const l = V.snapshot().lists.find((x) => x.id === list)!;
      expect(l.count).toBe(3);
      expect(l.readyEmail).toBe(0); // nobody is verified yet, and only verified emails are sent to
      ST.mutate((db) => { db.prospects.find((p) => p.listId === list && p.email === "ok@co.test")!.emailStatus = "valid"; }); // Verify emails marked Ok as valid
      const verified = V.snapshot().lists.find((x) => x.id === list)!;
      expect(verified.readyEmail).toBe(1); // only Ok: Bad has no reason for contact, NoEmail has no address
      expect(verified.readyLinkedin).toBe(2); // Ok and NoEmail have a profile link; Bad has none
    });
  });
});

describe("only connection requests are run", () => {
  it("passes over any other LinkedIn action instead of leaving a to-do nobody can see, and goes on to the next step", async () => {
    const db = E.emptyDb();
    db.lists.push({ id: "l", name: "L", createdAt: 0 });
    db.prospects.push({ id: "p", listId: "l", firstName: "A", lastName: "B", email: "", emailStatus: "unknown", emailNote: "", company: "C", domain: "c.test", title: "", phone: "", linkedin: "https://www.linkedin.com/in/a", icebreaker: "", tags: [], basis: "consent", source: "manual", addedAt: 0 });
    const c = { id: "c", name: "C", status: "running" as const, listIds: ["l"], senderIds: [], steps: [{ id: "s1", type: "linkedin" as const, action: "like-post" as const, next: "s2" }, { id: "s2", type: "linkedin" as const, action: "connect" as const, note: "Hi" }], rules: { ...M.DEFAULT_RULES }, createdAt: 0 };
    db.campaigns.push(c);
    await E.runCampaign(db, c, { now: TUE_10AM_IST, send: async () => ({ ok: true as const }), link: () => "" });
    expect(db.tasks.map((t) => t.action)).toEqual(["connect"]); // the like was passed over, the connection request became the to-do
  });
  it("the starter sequences contain no other LinkedIn action", async () => {
    const { STARTERS } = await import("../templates");
    for (const s of STARTERS) for (const st of s.steps) if (st.type === "linkedin") expect(st.action, s.id).toBe("connect");
  });
});
