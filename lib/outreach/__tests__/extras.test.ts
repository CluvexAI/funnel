// Outreach extras: deliverability checks, warm-up, the writer (with a stubbed model), deals, LinkedIn capture and the canvas rules. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-x-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json");

const asked = { json: null as Record<string, unknown> | null, why: "No AI key is set up." };
vi.mock("@/lib/seo-geo/ai", async (orig) => ({ ...(await orig<typeof import("@/lib/seo-geo/ai")>()), askAgent: async () => ({ json: asked.json, engine: asked.json ? "claude" : "builtin", why: asked.why }) }));

const D = await import("../deliverability");
const W = await import("../warmup");
const Wr = await import("../writer");
const E = await import("../engine");
const M = await import("../model");
const X = await import("../extras");
const S = await import("../service");
const CM = await import("../../../components/outreach/canvas-model");
const { runInWorkspace } = await import("@/lib/workspace-context");

const txtMap = (m: Record<string, string[] | null>): import("../deliverability").TxtLookup => async (n) => (n in m ? m[n] : []);
const yes = async () => true as boolean | null;

describe("domain check", () => {
  it("passes a domain with one SPF, a DKIM key and an enforced DMARC", async () => {
    const r = await D.checkDomain("a@co.test", txtMap({ "co.test": ["v=spf1 include:_spf.google.com ~all"], "google._domainkey.co.test": ["v=DKIM1; k=rsa; p=abc"], "_dmarc.co.test": ["v=DMARC1; p=quarantine"] }), yes);
    expect(r.checks.map((c) => c.status)).toEqual(["pass", "pass", "pass", "pass"]);
    expect(r.score).toBe(100);
  });
  it("fails missing SPF and DMARC, and warns on a permissive SPF, p=none and an unknown DKIM selector", async () => {
    const bare = await D.checkDomain("co.test", txtMap({}), yes);
    expect(bare.checks.find((c) => c.id === "spf")!.status).toBe("fail");
    expect(bare.checks.find((c) => c.id === "dmarc")!.status).toBe("fail");
    expect(bare.checks.find((c) => c.id === "dkim")!.status).toBe("warn");
    const loose = await D.checkDomain("co.test", txtMap({ "co.test": ["v=spf1 +all"], "_dmarc.co.test": ["v=DMARC1; p=none"] }), yes);
    expect(loose.checks.find((c) => c.id === "spf")!.status).toBe("warn");
    expect(loose.checks.find((c) => c.id === "dmarc")!.status).toBe("warn");
    const two = await D.checkDomain("co.test", txtMap({ "co.test": ["v=spf1 ~all", "v=spf1 -all"] }), yes);
    expect(two.checks.find((c) => c.id === "spf")!.status).toBe("fail");
  });
  it("says 'unknown' (and doesn't count it) when DNS can't be reached", async () => {
    const r = await D.checkDomain("co.test", txtMap({ "co.test": null, "_dmarc.co.test": null }), async () => null);
    expect(r.checks.filter((c) => c.status === "unknown").length).toBeGreaterThanOrEqual(3);
  });
  it("flags a domain with no mail servers", async () => {
    expect((await D.checkDomain("gone.test", txtMap({}), async () => false)).checks[0].status).toBe("fail");
  });
});

describe("message check", () => {
  it("passes a short plain personal email and flags spam wording, capitals, shorteners and no opt-out", () => {
    const good = D.lintEmail("Quick question, {{first_name|there}}", "Hi {{first_name|there}}, I work with dental clinics on appointment reminders. Would a short call next week help? Thanks, Sam. {{unsubscribe}}");
    expect(good.checks.find((c) => c.id === "length")!.status).not.toBe("pass"); // under 25 words: flagged as short
    expect(good.checks.find((c) => c.id === "spam-words")!.status).toBe("pass");
    const bad = D.lintEmail("FREE!!! ACT NOW", "CLICK HERE to win a guaranteed prize at https://bit.ly/abc !!! Limited time!!!");
    expect(bad.checks.find((c) => c.id === "unsub")!.status).toBe("fail");
    expect(bad.checks.find((c) => c.id === "spam-words")!.status).not.toBe("pass");
    expect(bad.checks.find((c) => c.id === "caps")!.status).not.toBe("pass");
    expect(bad.checks.find((c) => c.id === "links")!.status).not.toBe("pass");
    expect(bad.score).toBeLessThan(good.score);
  });
});

describe("warm-up", () => {
  const day = 86_400_000;
  const s = (on: boolean, started: number, limit = 30) => ({ dailyLimit: limit, warmup: on ? { on, startedAt: started, sent: { day: "", n: 0 } } : undefined });
  it("ramps from 5 a day by 2 each day up to the mailbox's own limit, and not at all when off", () => {
    expect(W.allowedToday(s(false, 0), 99 * day)).toBe(30);
    expect(W.allowedToday(s(true, 0), 0)).toBe(5);
    expect(W.allowedToday(s(true, 0), 3 * day)).toBe(11);
    expect(W.allowedToday(s(true, 0), 40 * day)).toBe(30);
    expect(W.warmupDone(s(true, 0), 40 * day)).toBe(true);
    expect(W.warmupDone(s(true, 0), day)).toBe(false);
  });
  it("a warming mailbox is held to the ramp by the campaign engine", async () => {
    const db = E.emptyDb();
    db.lists.push({ id: "l", name: "L", createdAt: 0 });
    db.senders.push({ id: "a", label: "A", host: "h", port: 465, secure: true, user: "u", pass: "p", fromEmail: "a@x.test", fromName: "A", dailyLimit: 30, sentToday: { day: "", n: 0 }, paused: false, lastError: "", warmup: { on: true, startedAt: Date.UTC(2026, 10, 17, 4, 30), sent: { day: "", n: 0 } }, createdAt: 0 });
    for (let i = 0; i < 12; i++) db.prospects.push({ id: `p${i}`, listId: "l", firstName: "A", lastName: "B", email: `a${i}@c${i}.test`, emailStatus: "valid", emailNote: "", company: "C", domain: `c${i}.test`, title: "", phone: "", linkedin: "", icebreaker: "", tags: [], basis: "consent", source: "manual", addedAt: 0 });
    const c = { id: "c", name: "C", status: "running" as const, listIds: ["l"], senderIds: ["a"], steps: [{ id: "s1", type: "email" as const, subject: "x", body: "{{unsubscribe}}" }], rules: { ...M.DEFAULT_RULES, newPerDay: 50, dailyLimit: 50 }, createdAt: 0 };
    db.campaigns.push(c);
    let sent = 0;
    await E.runCampaign(db, c, { now: Date.UTC(2026, 10, 17, 4, 30), send: async () => { sent++; return { ok: true }; }, link: (k, id) => `https://x/${k}/${id}` });
    expect(sent).toBe(5); // day 0 of the ramp
  });
  it("warming mailboxes exchange a few messages with each other, only in daytime, never to outsiders, and stop at the day's target", async () => {
    const db = E.emptyDb();
    const mk = (id: string) => ({ id, label: id, host: "h", port: 465, secure: true, user: "u", pass: "p", fromEmail: `${id}@x.test`, fromName: id, dailyLimit: 30, sentToday: { day: "", n: 0 }, paused: false, lastError: "", warmup: { on: true, startedAt: Date.UTC(2026, 10, 17), sent: { day: "", n: 0 } }, createdAt: 0 });
    db.senders.push(mk("a"), mk("b"));
    const sent: { from: string; to: string }[] = [];
    const send = async (m: import("../engine").Mail) => { sent.push({ from: m.sender.id, to: m.to }); return { ok: true as const }; };
    const day = Date.UTC(2026, 10, 17, 5, 0); // 10:30 in India
    // One message per mailbox per pass (the platform tick runs every minute), so the day's target is spread out, not sent in a burst.
    expect(await E.runWarmup(db, day, send)).toBe(2);
    expect(await E.runWarmup(db, day + 60000, send)).toBe(2); // 2 each on day 0
    expect(sent.every((x) => x.to === `${x.from === "a" ? "b" : "a"}@x.test`)).toBe(true);
    expect(await E.runWarmup(db, day + 120000, send)).toBe(0); // target reached
    expect(await E.runWarmup(db, Date.UTC(2026, 10, 18, 22, 0), send)).toBe(0); // 03:30 the next morning: outside daytime
    const one = E.emptyDb(); one.senders.push(mk("solo"));
    expect(await E.runWarmup(one, day, send)).toBe(0); // needs a partner
  });
  it("peer messages are plain, varied and carry no links", () => {
    const set = new Set(Array.from({ length: 12 }, (_, i) => W.peerMessage(i, "Sam").subject));
    expect(set.size).toBeGreaterThan(3);
    expect(W.peerMessage(3, "Sam").text).not.toMatch(/https?:|@/);
  });
});

describe("the writer", () => {
  const input = { offer: "appointment reminder texts", audience: "dental clinics in Pune", goal: "a 15 minute call", tone: "friendly" as const, facts: ["Set up takes one afternoon"], senderName: "Sam", useAi: false };
  beforeEach(() => { asked.json = null; asked.why = "No AI key is set up."; });

  it("builds a plain draft from only the owner's words, with an opt-out and the variables", async () => {
    const d = await Wr.writeEmail(input);
    expect(d.engine).toBe("builtin");
    expect(d.body).toContain("{{unsubscribe}}");
    expect(d.body).toContain("{{first_name|there}}");
    expect(d.body).toContain("appointment reminder texts");
    expect(d.body).toContain("Set up takes one afternoon");
    expect(d.body).not.toMatch(/\d{2,}\s*(%|clients|years)/);
    expect(d.alternatives.length).toBeGreaterThan(0);
    expect(d.lint.checks.find((c) => c.id === "unsub")!.status).toBe("pass");
  });
  it("needs an offer", () => {
    expect(Wr.cleanInput({ offer: "  " })).toMatchObject({ error: expect.any(String) });
  });
  it("uses a model draft only when it is clean: no links, only known variables, an opt-out added, no new numbers or claims", async () => {
    asked.json = { subject: "A note for {{company_name|you}}", body: "Hi {{first_name|there}},\n\nI work with dental clinics on appointment reminder texts. Setup takes one afternoon, see https://evil.test and mail me at a@b.test {{bogus}}.\n\nWould a call help?", alternatives: ["One idea", "Reminder texts"] };
    const ok = await Wr.writeEmail({ ...input, useAi: true });
    expect(ok.engine).toBe("claude");
    expect(ok.body).not.toMatch(/evil\.test|a@b\.test|bogus/);
    expect(ok.body).toContain("{{unsubscribe}}");
    asked.json = { subject: "x", body: "Hi {{first_name|there}}, we helped 300 clinics grow 40% last year. {{unsubscribe}}" };
    const made = await Wr.writeEmail({ ...input, useAi: true });
    expect(made.engine).toBe("builtin");
    expect(made.why).toMatch(/number|claim/);
    asked.json = { subject: "x", body: "Hi {{first_name|there}}, we helped clinics like yours. {{unsubscribe}}" };
    expect((await Wr.writeEmail({ ...input, useAi: true })).engine).toBe("builtin");
    asked.json = null;
    const none = await Wr.writeEmail({ ...input, useAi: true });
    expect(none.engine).toBe("builtin");
    expect(none.why).toMatch(/AI key/);
  });
  it("openers say only what is known about the person, and are empty when nothing is", async () => {
    expect(Wr.builtinOpener({ id: "1", firstName: "A", title: "Owner", company: "Smile Dental", domain: "" })).toBe("I saw that you're the owner at Smile Dental.");
    expect(Wr.builtinOpener({ id: "1", firstName: "A", title: "", company: "", domain: "" })).toBe("");
    asked.json = { openers: [{ id: "1", line: "I saw that you run Smile Dental and won 3 awards." }, { id: "2", line: "Your clinic Smile Dental looks like a busy practice." }] };
    const r = await Wr.writeOpeners([{ id: "1", firstName: "A", title: "Owner", company: "Smile Dental", domain: "smile.test" }, { id: "2", firstName: "B", title: "", company: "Smile Dental", domain: "" }], [], true);
    expect(r.lines["1"]).not.toMatch(/awards/); // a number it was never given
  });
});

describe("deals", () => {
  const world = () => {
    const db = E.emptyDb();
    db.lists.push({ id: "l", name: "L", createdAt: 0 });
    db.prospects.push({ id: "p", listId: "l", firstName: "Ann", lastName: "Lee", email: "ann@co.test", emailStatus: "valid", emailNote: "", company: "Co", domain: "co.test", title: "", phone: "", linkedin: "https://www.linkedin.com/in/ann", icebreaker: "", tags: [], basis: "consent", source: "manual", addedAt: 0 });
    const c = { id: "c", name: "C", status: "running" as const, listIds: ["l"], senderIds: [], steps: [{ id: "s1", type: "goal" as const, goal: "hot" as const }], rules: { ...M.DEFAULT_RULES }, createdAt: 0 };
    db.campaigns.push(c);
    E.enroll(db, c, 0);
    return { db, c };
  };
  it("a reply creates one deal, never twice, never backwards, and leaves a won deal alone", () => {
    const { db } = world();
    E.markEvent(db, db.enrollments[0].id, "reply", 5);
    expect(db.deals).toHaveLength(1);
    expect(db.deals[0]).toMatchObject({ stage: "replied", source: "auto", title: "Ann Lee · Co" });
    E.ensureDeal(db, db.enrollments[0], "contacted", 6);
    expect(db.deals[0].stage).toBe("replied");
    db.deals[0].stage = "won";
    E.ensureDeal(db, db.enrollments[0], "meeting", 7);
    expect(db.deals[0].stage).toBe("won");
    expect(db.deals).toHaveLength(1);
  });
  it("a hot goal creates a deal, and the switch turns it off", async () => {
    const a = world();
    await E.runCampaign(a.db, a.c, { now: Date.UTC(2026, 10, 17, 5), send: async () => ({ ok: true }), link: () => "" });
    expect(a.db.deals).toHaveLength(1);
    const b = world();
    b.c.rules.autoDeal = false;
    await E.runCampaign(b.db, b.c, { now: Date.UTC(2026, 10, 17, 5), send: async () => ({ ok: true }), link: () => "" });
    expect(b.db.deals).toHaveLength(0);
  });
  it("can be added, moved, valued and deleted by hand", () => {
    runInWorkspace("rs_1", () => {
      const d = X.saveDeal({ title: "Acme retainer", value: 5000 }) as { ok: true; deal: { id: string } };
      expect(d.ok).toBe(true);
      expect(X.saveDeal({ title: "" }).ok).toBe(false);
      expect(X.saveDeal({ stage: "meeting", value: -5 }, d.deal.id)).toMatchObject({ ok: true, deal: { stage: "meeting", value: 0 } });
      expect(X.saveDeal({ stage: "bogus" }, d.deal.id)).toMatchObject({ ok: true, deal: { stage: "meeting" } });
      expect(S.snapshot().dealSummary.find((s) => s.stage === "meeting")!.count).toBe(1);
      expect(X.deleteDeal(d.deal.id).ok).toBe(true);
      expect(X.deleteDeal(d.deal.id).ok).toBe(false);
    });
  });
});

describe("LinkedIn capture", () => {
  it("makes a token that is shown once and checked by hash, revoked on demand", () => {
    runInWorkspace("rs_1", () => {
      const t = X.newCaptureToken().token;
      expect(t.startsWith("oc_")).toBe(true);
      expect(X.ownsCaptureToken(t)).toBe(true);
      expect(X.ownsCaptureToken(`${t}x`)).toBe(false);
      expect(JSON.stringify(S.snapshot())).not.toContain(t);
      const t2 = X.newCaptureToken().token;
      expect(X.ownsCaptureToken(t)).toBe(false);
      X.revokeCaptureToken();
      expect(X.ownsCaptureToken(t2)).toBe(false);
    });
    runInWorkspace(null, () => expect(X.ownsCaptureToken("anything")).toBe(false));
  });
  it("saves only real profile links, splits the headline, skips duplicates, and uses the chosen reason", () => {
    runInWorkspace("rs_1", () => {
      X.saveCaptureSettings(undefined, "legitimate-interest");
      const r = X.captureProfiles([
        { name: "Jane Doe, MBA", headline: "Head of Growth at Acme Ltd", url: "https://www.linkedin.com/in/jane-doe?x=1" },
        { name: "Jane Doe", headline: "again", url: "https://www.linkedin.com/in/jane-doe" },
        { name: "Evil", headline: "", url: "https://evil.test/in/evil" },
        { name: "", headline: "", url: "https://www.linkedin.com/in/noname" },
      ]) as { ok: true; added: number; duplicates: number; rejected: number };
      expect(r).toMatchObject({ ok: true, added: 1, duplicates: 1, rejected: 2 });
      const p = S.snapshot("").prospects.find((x) => x.linkedin.endsWith("jane-doe"))!;
      expect(p).toMatchObject({ firstName: "Jane", lastName: "Doe", company: "Acme Ltd", title: "Head of Growth", basis: "legitimate-interest", email: "" });
      expect(X.captureProfiles([]).ok).toBe(false);
    });
  });
});

describe("the sequence canvas rules", () => {
  const steps: import("../model").Step[] = [
    { id: "s1", type: "email", subject: "a", body: "b" },
    { id: "s2", type: "condition", condition: "opened", waitDays: 2 },
    { id: "s3", type: "goal", goal: "hot" },
    { id: "s4", type: "goal", goal: "cold" },
  ];
  it("makes the implicit next step explicit, for conditions too", () => {
    const n = CM.normalize(steps);
    expect(n[0].next).toBe("s2");
    expect(n[1]).toMatchObject({ yes: "s3", no: "s3" });
    expect(CM.normalize([{ id: "s1", type: "delay", days: 1 }])[0].next).toBe("end");
  });
  it("lays out by distance from the first step and never overlaps two steps", () => {
    const n = CM.normalize(steps).map((s) => (s.id === "s2" ? { ...s, yes: "s3", no: "s4" } : s));
    const lay = CM.autoLayout(n);
    expect(lay.s1.x).toBeLessThan(lay.s2.x);
    expect(lay.s2.x).toBeLessThan(lay.s3.x);
    expect(lay.s3.x).toBe(lay.s4.x);
    expect(lay.s3.y).not.toBe(lay.s4.y);
    const boxes = Object.values(lay);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(boxes[i].x === boxes[j].x && boxes[i].y === boxes[j].y).toBe(false);
  });
  it("puts a step nothing leads to in its own column instead of dropping it", () => {
    const lay = CM.autoLayout([{ id: "s1", type: "goal", goal: "hot" }, { id: "s2", type: "goal", goal: "cold" }]);
    expect(Object.keys(lay)).toEqual(["s1", "s2"]);
  });
  it("keeps positions and unknown targets through the cleaner", () => {
    const s = M.cleanStep({ id: "s1", type: "delay", days: 1, x: 120.4, y: 9999, next: "s2" }, 0)!;
    expect(s).toMatchObject({ x: 120, y: 5000, next: "s2" });
    expect(M.cleanStep({ id: "s1", type: "goal", goal: "hot", x: "abc" }, 0)!.x).toBeUndefined();
  });
});
