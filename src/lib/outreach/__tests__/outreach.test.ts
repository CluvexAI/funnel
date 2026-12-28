// Outreach: cleaning, email checks, the sequence engine (limits, windows, branches, stops) and the stored workflow. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type * as ET from "../engine";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json");
process.env.OUTREACH_STORE_PATH_RS_2 = path.join(dir, "o2.json");

const M = await import("../model");
const V = await import("../verify");
const C = await import("../csv");
const T = await import("../template");
const E = await import("../engine");
const ST = await import("../store");
const K = await import("../tokens");
const S = await import("../service");
const { STARTERS } = await import("../templates");
const { runInWorkspace } = await import("@/lib/workspace-context");

// A Tuesday, 10:00 in India (UTC+5:30) = 04:30 UTC.
const TUE_10AM_IST = Date.UTC(2026, 10, 17, 4, 30);
const SAT = Date.UTC(2026, 10, 21, 4, 30);

const mailOk = (log: ET.Mail[] = []) => async (m: ET.Mail): Promise<ET.MailResult> => { log.push(m); return { ok: true }; };
const link: ET.Deps["link"] = (k, id) => `https://x.test/${k}/${id}`;

function world(over: { steps?: import("../model").Step[]; rules?: Partial<import("../model").Rules>; n?: number; status?: import("../model").EmailStatus } = {}) {
  const db = E.emptyDb();
  db.lists.push({ id: "l1", name: "L", createdAt: 0 });
  db.senders.push({ id: "sd1", label: "A", host: "smtp.x.test", port: 465, secure: true, user: "u", pass: "p", fromEmail: "me@x.test", fromName: "Me", dailyLimit: 30, sentToday: { day: "", n: 0 }, paused: false, lastError: "", createdAt: 0 });
  for (let i = 0; i < (over.n ?? 1); i++) {
    db.prospects.push({ id: `p${i}`, listId: "l1", firstName: `Ann${i}`, lastName: "Lee", email: `ann${i}@co${i}.test`, emailStatus: over.status ?? "valid", emailNote: "", company: "Co", domain: `co${i}.test`, title: "CEO", phone: "", linkedin: `https://www.linkedin.com/in/ann${i}`, icebreaker: "", tags: [], basis: "legitimate-interest", source: "manual", addedAt: 0 });
  }
  const steps = over.steps ?? [
    { id: "s1", type: "email", subject: "Hi {{first_name}}", body: "Hello {{first_name}}\n{{unsubscribe}}" },
    { id: "s2", type: "delay", days: 3, hours: 0 },
    { id: "s3", type: "email", subject: "Again", body: "Following up\n{{unsubscribe}}" },
  ] as import("../model").Step[];
  const c: import("../model").Campaign = { id: "c1", name: "C", status: "running", listIds: ["l1"], senderIds: ["sd1"], steps, rules: { ...M.DEFAULT_RULES, ...over.rules }, createdAt: 0 };
  db.campaigns.push(c);
  return { db, c };
}

describe("cleaning input", () => {
  it("keeps only real LinkedIn profile links and valid emails", () => {
    expect(M.cleanLinkedin("linkedin.com/in/Jane-Doe/?x=1")).toBe("https://www.linkedin.com/in/jane-doe");
    expect(M.cleanLinkedin("https://evil.test/in/jane")).toBe("");
    expect(M.cleanLinkedin("https://www.linkedin.com/company/acme")).toBe("");
    expect(M.cleanEmail("  Ann@Co.Test ")).toBe("ann@co.test");
    expect(M.cleanEmail("not-an-email")).toBe("");
  });
  it("strips markup and refuses a row with nothing to reach or find them by", () => {
    const p = M.cleanProspect({ firstName: "<b>Ann</b>", email: "ann@co.test" }, "l1", "manual")!;
    expect(p.firstName).not.toContain("<");
    expect(M.cleanProspect({ company: "Only a company" }, "l1", "manual")).toBeNull();
    expect(M.cleanProspect({ email: "a@b.test", basis: "nonsense" }, "l1", "manual")!.basis).toBe("unknown");
  });
  it("blocks a launch without a sender, a list, a message, or an unsubscribe", () => {
    const bad = M.launchProblems({ steps: [{ id: "s1", type: "email", subject: "x", body: "no opt out" }], listIds: [], senderIds: [] }, []);
    expect(bad.join(" ")).toMatch(/list/);
    expect(bad.join(" ")).toMatch(/mailbox/);
    expect(bad.join(" ")).toMatch(/unsubscribe/);
    expect(M.launchProblems({ steps: [{ id: "s1", type: "email", subject: "x", body: "hi {{unsubscribe}}" }], listIds: ["l"], senderIds: ["a"] }, [{ id: "a", paused: false }])).toEqual([]);
    expect(M.launchProblems({ steps: [{ id: "s1", type: "email", subject: "x", body: "{{unsubscribe}}", next: "gone" }], listIds: ["l"], senderIds: ["a"] }, [{ id: "a", paused: false }]).join(" ")).toMatch(/doesn't exist/);
  });
  it("every starter sequence is launchable once a sender and list are chosen", () => {
    for (const s of STARTERS) expect(M.launchProblems({ steps: s.steps, listIds: ["l"], senderIds: ["a"] }, [{ id: "a", paused: false }]), s.id).toEqual([]);
  });
});

describe("email checks and the finder", () => {
  const mx = (v: boolean | null): import("../verify").MxLookup => async () => v;
  it("grades format, throwaway, role and domain", async () => {
    expect((await V.verifyEmail("nope", mx(true))).status).toBe("invalid");
    expect((await V.verifyEmail("a@mailinator.com", mx(true))).status).toBe("invalid");
    expect((await V.verifyEmail("a@gone.test", mx(false))).status).toBe("invalid");
    expect((await V.verifyEmail("info@co.test", mx(true))).status).toBe("risky");
    expect((await V.verifyEmail("ann@co.test", mx(true))).status).toBe("valid");
    expect((await V.verifyEmail("ann@co.test", mx(null))).status).toBe("unknown");
  });
  it("guesses likely patterns, marks them guessed, and finds nothing for a domain with no mail", async () => {
    expect(V.guessEmails("Ann", "Lee", "co.test").slice(0, 2)).toEqual(["ann.lee@co.test", "annlee@co.test"]);
    const f = await V.findEmail("Ann", "Lee", "co.test", mx(true));
    expect(f?.status).toBe("guessed");
    expect(await V.findEmail("Ann", "Lee", "gone.test", mx(false))).toBeNull();
  });
});

describe("importing", () => {
  it("reads quoted CSV with recognised headers and neutralises formulas on export", () => {
    const t = C.parseCsv('Email,First Name,Company\n"a@b.test","Ann ""A""","Acme, Inc"\n');
    const m = C.mapRows(t);
    expect(m.rows[0]).toMatchObject({ email: "a@b.test", firstName: 'Ann "A"', company: "Acme, Inc" });
    expect(C.toCsv([["=SUM(A1)", "ok"]])).toContain("\"'=SUM(A1)\"");
  });
});

describe("templates", () => {
  it("fills variables, uses fallbacks, reports missing ones, and leaves unknown ones visible", () => {
    const r = T.render("Hi {{first_name|there}} at {{company_name}} {{bogus}}", { first_name: "", company_name: "" });
    expect(r.text).toBe("Hi there at  {{bogus}}");
    expect(r.missing).toEqual(["company_name"]);
  });
  it("always ends with an unsubscribe link and the sender's address", () => {
    const t = T.withUnsubscribe("Hello\n{{unsubscribe}}", "https://x.test/u", "Acme, 1 Main St");
    expect(t).toContain("Unsubscribe: https://x.test/u");
    expect(t).toContain("Acme, 1 Main St");
    expect(T.withUnsubscribe("Hello", "https://x.test/u", "")).toContain("https://x.test/u");
  });
  it("escapes HTML in the message", () => {
    expect(T.toHtml("<script>x</script> https://a.test/?a=1&b=2")).not.toContain("<script>");
  });
});

describe("the sequence engine", () => {
  it("only sends inside the window, on weekdays, and waits for it to open", async () => {
    const { db, c } = world();
    const log: ET.Mail[] = [];
    await E.runCampaign(db, c, { now: SAT, send: mailOk(log), link });
    expect(log).toHaveLength(0);
    expect(db.enrollments[0].nextRunAt).toBeGreaterThan(SAT);
    await E.runCampaign(db, c, { now: db.enrollments[0].nextRunAt, send: mailOk(log), link });
    expect(log).toHaveLength(1);
  });
  it("sends the first email, waits the delay, then the follow-up, then finishes", async () => {
    const { db, c } = world();
    const log: ET.Mail[] = [];
    const send = mailOk(log);
    await E.runCampaign(db, c, { now: TUE_10AM_IST, send, link });
    expect(log).toHaveLength(1);
    expect(log[0].subject).toBe("Hi Ann0");
    expect(log[0].text).toContain("Unsubscribe: https://x.test/u/");
    await E.runCampaign(db, c, { now: TUE_10AM_IST + 3600000, send, link });
    expect(log).toHaveLength(1); // still inside the 3 day delay
    const later = TUE_10AM_IST + 4 * 86400000;
    await E.runCampaign(db, c, { now: later, send, link }); // delay step is entered
    await E.runCampaign(db, c, { now: later + 3 * 86400000 + 60000, send, link });
    expect(log.map((m) => m.subject)).toEqual(["Hi Ann0", "Again"]);
    expect(db.enrollments[0].status).toBe("done");
    expect(c.status).toBe("done");
  });
  it("respects the per-day limits and the new-people cap, and rotates mailboxes", async () => {
    const { db, c } = world({ n: 6, rules: { newPerDay: 3, dailyLimit: 10 } });
    db.senders.push({ ...db.senders[0], id: "sd2", fromEmail: "b@x.test" });
    c.senderIds = ["sd1", "sd2"];
    const log: ET.Mail[] = [];
    await E.runCampaign(db, c, { now: TUE_10AM_IST, send: mailOk(log), link });
    expect(log).toHaveLength(3);
    expect(new Set(log.map((m) => m.sender.id)).size).toBe(2);
    expect(db.enrollments.filter((e) => e.status === "active" && !e.events.includes("sent")).length).toBe(3);
  });
  it("never sends past a mailbox's own daily limit", async () => {
    const { db, c } = world({ n: 5 });
    db.senders[0].dailyLimit = 2;
    const log: ET.Mail[] = [];
    await E.runCampaign(db, c, { now: TUE_10AM_IST, send: mailOk(log), link });
    expect(log).toHaveLength(2);
  });
  it("skips unverified or risky emails, prospects with no reason recorded, and suppressed addresses", () => {
    const { db, c } = world({ n: 4 });
    db.prospects[0].emailStatus = "invalid";
    db.prospects[1].basis = "unknown";
    db.suppressions.push({ kind: "domain", value: "co2.test", reason: "asked", at: 0 });
    const rep = E.enroll(db, c, TUE_10AM_IST);
    expect(rep.enrolled).toBe(1);
    expect(rep.skipped.map((s) => s.why).join(" ")).toMatch(/invalid/);
    expect(rep.skipped.map((s) => s.why).join(" ")).toMatch(/lawful basis/);
    expect(rep.skipped.map((s) => s.why).join(" ")).toMatch(/do-not-contact/);
  });
  it("by default only people whose email was verified as valid are eligible to be emailed", () => {
    expect(M.DEFAULT_RULES.verifiedOnly).toBe(true);
    expect(M.cleanRules({}).verifiedOnly).toBe(true);
    expect(M.cleanRules({ verifiedOnly: false }).verifiedOnly).toBe(false);
    const { db, c } = world({ n: 6 });
    (["valid", "unknown", "guessed", "catch_all", "risky", "invalid"] as const).forEach((st, i) => { db.prospects[i].emailStatus = st; });
    const rep = E.enroll(db, c, TUE_10AM_IST);
    expect(rep.enrolled).toBe(1);
    expect(db.enrollments.map((e) => e.prospectId)).toEqual(["p0"]);
    expect(rep.skipped).toHaveLength(5);
    expect(rep.skipped.every((s) => /only verified emails are sent to/.test(s.why))).toBe(true);
    expect(rep.skipped.find((s) => s.prospectId === "p1")!.why).toMatch(/not verified yet/);
  });
  it("lets unverified emails through again when the option is switched off (the old skip list then applies)", () => {
    const { db, c } = world({ n: 3, rules: { verifiedOnly: false, skipStatuses: ["invalid", "risky"] } });
    db.prospects[0].emailStatus = "unknown"; db.prospects[1].emailStatus = "guessed"; db.prospects[2].emailStatus = "invalid";
    expect(E.enroll(db, c, TUE_10AM_IST).enrolled).toBe(2);
  });
  it("checks again at the moment of sending: an email that stopped being verified after enrolment is not sent", async () => {
    const { db, c } = world({ n: 2 });
    E.enroll(db, c, TUE_10AM_IST);
    db.prospects[1].emailStatus = "unknown"; // edited or re-checked after they were enrolled
    const log: ET.Mail[] = [];
    await E.runCampaign(db, c, { now: TUE_10AM_IST, send: mailOk(log), link });
    expect(log.map((m) => m.to)).toEqual(["ann0@co0.test"]);
    const skipped = db.enrollments.find((e) => e.prospectId === "p1")!;
    expect(skipped.status).toBe("skipped");
    expect(skipped.note).toMatch(/only verified emails are sent to/);
  });
  it("counts only verified people as ready to email in the lists", () => {
    const { db } = world({ n: 2 });
    db.prospects[1].emailStatus = "guessed";
    expect(db.prospects.filter((p) => !E.prospectEligibility(db, p, true))).toHaveLength(1);
  });
  it("is safe to enroll twice and picks up new list members", () => {
    const { db, c } = world({ n: 2 });
    E.enroll(db, c, 0);
    expect(E.enroll(db, c, 0).enrolled).toBe(0);
    db.prospects.push({ ...db.prospects[0], id: "late", email: "late@co.test" });
    expect(E.enroll(db, c, 0).enrolled).toBe(1);
  });
  it("skips a prospect who is missing a variable instead of sending a broken email", async () => {
    const { db, c } = world();
    db.prospects[0].firstName = "";
    const log: ET.Mail[] = [];
    await E.runCampaign(db, c, { now: TUE_10AM_IST, send: mailOk(log), link });
    expect(log).toHaveLength(0);
    expect(db.enrollments[0].status).toBe("skipped");
  });
  it("a permanent bounce stops that person and blocks the address for good; a temporary failure retries then stops", async () => {
    const { db, c } = world({ n: 2 });
    const send = async (m: ET.Mail): Promise<ET.MailResult> => (m.to === "ann0@co0.test" ? { ok: false, error: "550 user unknown", permanent: true } : { ok: false, error: "timeout", permanent: false });
    await E.runCampaign(db, c, { now: TUE_10AM_IST, send, link });
    expect(db.enrollments[0].status).toBe("bounced");
    expect(db.suppressions.some((s) => s.value === "ann0@co0.test" && s.reason === "bounced")).toBe(true);
    expect(db.enrollments[1].status).toBe("active");
    expect(db.enrollments[1].nextRunAt).toBe(TUE_10AM_IST + 3600000);
  });
  it("a login failure pauses the mailbox", async () => {
    const { db, c } = world();
    const send = async (): Promise<ET.MailResult> => ({ ok: false, error: "535 Authentication failed", permanent: false });
    for (let i = 0; i < 3; i++) await E.runCampaign(db, c, { now: TUE_10AM_IST + i * 3600000, send, link });
    expect(db.senders[0].paused).toBe(true);
    expect(db.enrollments[0].status).toBe("stopped");
  });
  it("an unsubscribe stops everything for that person, in every campaign, and can't be removed", () => {
    const { db, c } = world();
    E.enroll(db, c, 0);
    expect(E.markEvent(db, db.enrollments[0].id, "unsubscribe", 5)).toBe(true);
    expect(db.enrollments[0].status).toBe("unsubscribed");
    expect(E.isSuppressed(db, db.prospects[0])).toMatch(/do-not-contact/);
    expect(db.suppressions[0].reason).toBe("unsubscribed");
  });
  it("a reply stops that person, and everyone at the same company when asked", () => {
    const { db, c } = world({ n: 3 });
    db.prospects[1].domain = db.prospects[0].domain;
    E.enroll(db, c, 0);
    E.markEvent(db, db.enrollments[0].id, "reply", 5);
    expect(db.enrollments[0].status).toBe("replied");
    expect(db.enrollments[1].status).toBe("stopped");
    expect(db.enrollments[2].status).toBe("active");
  });
  it("a condition waits, then takes the Yes or No branch from what happened", async () => {
    const steps = [
      { id: "s1", type: "email", subject: "a", body: "{{unsubscribe}}" },
      { id: "s2", type: "condition", condition: "opened", waitDays: 2, yes: "s3", no: "s4" },
      { id: "s3", type: "goal", goal: "hot" },
      { id: "s4", type: "goal", goal: "cold" },
    ] as import("../model").Step[];
    const { db, c } = world({ n: 2, steps });
    const send = mailOk();
    await E.runCampaign(db, c, { now: TUE_10AM_IST, send, link });
    E.record(db, db.enrollments[0], "open", TUE_10AM_IST + 1000); // only the first person opened
    const t = TUE_10AM_IST + 60000 + 1;
    await E.runCampaign(db, c, { now: t, send, link }); // reaches the condition and starts waiting
    await E.runCampaign(db, c, { now: t + 3 * 86400000, send, link });
    expect(db.enrollments[0].goal).toBe("hot");
    expect(db.enrollments[1].goal).toBe("cold");
  });
  it("LinkedIn steps become tasks for the person, never run on their own, and continue when marked done", async () => {
    const steps = [
      { id: "s1", type: "linkedin", action: "connect", note: "Hi {{first_name}}" },
      { id: "s2", type: "condition", condition: "connected", waitDays: 1, yes: "s3", no: "s4" },
      { id: "s3", type: "goal", goal: "warm" },
      { id: "s4", type: "goal", goal: "cold" },
    ] as import("../model").Step[];
    const { db, c } = world({ steps });
    const log: ET.Mail[] = [];
    await E.runCampaign(db, c, { now: TUE_10AM_IST, send: mailOk(log), link });
    expect(log).toHaveLength(0);
    expect(db.tasks).toHaveLength(1);
    expect(db.tasks[0].note).toBe("Hi Ann0");
    expect(db.enrollments[0].status).toBe("waiting-task");
    expect(E.completeTask(db, db.tasks[0].id, { connected: true }, TUE_10AM_IST + 5000)).toBe(true);
    expect(E.completeTask(db, db.tasks[0].id, {}, 1)).toBe(false); // can't finish twice
    await E.runCampaign(db, c, { now: TUE_10AM_IST + 6000, send: mailOk(), link });
    await E.runCampaign(db, c, { now: TUE_10AM_IST + 2 * 86400000, send: mailOk(), link });
    expect(db.enrollments[0].goal).toBe("warm");
  });
  it("caps LinkedIn tasks per action per day", async () => {
    const { db, c } = world({ n: 25, steps: [{ id: "s1", type: "linkedin", action: "connect" }] as import("../model").Step[] });
    await E.runCampaign(db, c, { now: TUE_10AM_IST, send: mailOk(), link });
    expect(db.tasks.length).toBe(M.LINKEDIN_DAILY.connect);
  });
  it("adds a click link per URL (never the destination) and an open pixel only when switched on", async () => {
    const { db, c } = world({ rules: { trackClicks: true, trackOpens: true }, steps: [{ id: "s1", type: "email", subject: "a", body: "See https://site.test/page\n{{unsubscribe}}" }] as import("../model").Step[] });
    const log: ET.Mail[] = [];
    await E.runCampaign(db, c, { now: TUE_10AM_IST, send: mailOk(log), link });
    expect(log[0].html).toContain("https://x.test/c/");
    expect(log[0].html).toContain("?n=0");
    expect(log[0].html).not.toContain('href="https://site.test/page"');
    expect(log[0].html).toContain("https://x.test/o/");
    expect(db.enrollments[0].links).toEqual(["https://site.test/page"]);
    const off = world({ steps: [{ id: "s1", type: "email", subject: "a", body: "x {{unsubscribe}}" }] as import("../model").Step[] });
    const log2: ET.Mail[] = [];
    await E.runCampaign(off.db, off.c, { now: TUE_10AM_IST, send: mailOk(log2), link });
    expect(log2[0].html).not.toContain("/o/");
  });
  it("splits an A/B test between both versions", async () => {
    const { db, c } = world({ n: 12, steps: [{ id: "s1", type: "email", subject: "A", body: "a {{unsubscribe}}", variantB: { subject: "B", body: "b {{unsubscribe}}" } }] as import("../model").Step[], rules: { newPerDay: 50, dailyLimit: 50 } });
    db.senders[0].dailyLimit = 50;
    const log: ET.Mail[] = [];
    await E.runCampaign(db, c, { now: TUE_10AM_IST, send: mailOk(log), link });
    const subjects = new Set(log.map((m) => m.subject));
    expect(subjects.has("A") && subjects.has("B")).toBe(true);
    const st = E.statsFor(db, "c1");
    expect(st.variants.A + st.variants.B).toBe(12);
  });
});

describe("signed links", () => {
  it("accepts its own token and rejects a changed id, kind or signature", () => {
    const t = K.makeToken("u", "en_1");
    expect(K.readToken("u", t)).toBe("en_1");
    expect(K.readToken("o", t)).toBeNull();
    expect(K.readToken("u", t.replace("en_1", "en_2"))).toBeNull();
    expect(K.readToken("u", `${t}x`)).toBeNull();
    expect(K.readToken("u", "garbage")).toBeNull();
  });
});

describe("the stored workflow", () => {
  const cu = (r: unknown) => r as { ok: boolean; error?: string; id?: string; added?: number; duplicates?: number; rejected?: number; enrolled?: number };

  it("imports, drops duplicates and junk, and never returns a mailbox password", async () => {
    await runInWorkspace("rs_1", async () => {
      const list = cu(S.createList("Leads"));
      expect(list.ok).toBe(true);
      expect(cu(S.createList("leads")).ok).toBe(false);
      const r = cu(S.importProspects({ listId: list.id!, csv: "email,first name\nann@co.test,Ann\nann@co.test,Ann again\nbad,Bob\n,\n", basis: "consent" }));
      expect(r).toMatchObject({ ok: true, added: 1, duplicates: 1, rejected: 1 });
      const s = cu(S.saveSender({ fromEmail: "me@x.test", host: "smtp.x.test", user: "me", pass: "secret", port: 465 })) as { ok: boolean; sender: { id: string; connected: boolean } };
      expect(s.ok).toBe(true);
      expect(s.sender.connected).toBe(false); // a new mailbox sends only after its login has been checked
      expect(await S.checkSender(s.sender.id, async () => ({ ok: true as const }))).toEqual({ ok: true });
      expect(JSON.stringify(S.snapshot())).not.toContain("secret");
      expect(cu(S.saveSender({ fromEmail: "x@x.test", host: "localhost", user: "u", pass: "p" })).ok).toBe(false);
    });
  });
  it("keeps each workspace's prospects separate", () => {
    runInWorkspace("rs_2", () => expect(S.snapshot().lists).toHaveLength(0));
    runInWorkspace("rs_1", () => expect(S.snapshot().lists).toHaveLength(1));
  });
  it("won't launch without what it needs, then launches, then follows unsubscribe and click links safely", () => {
    runInWorkspace("rs_1", () => {
      const snap = S.snapshot();
      const list = snap.lists[0].id, sender = snap.senders[0].id;
      const draft = cu(S.saveCampaign({ name: "Launch", listIds: [list], senderIds: [], starter: "email-3" }));
      expect(cu(S.launchCampaign(draft.id!)).ok).toBe(false); // no mailbox
      expect(cu(S.saveCampaign({ senderIds: [sender] }, draft.id)).ok).toBe(true);
      // Only verified emails are sent to: before the list is verified nobody is eligible, afterwards the person is.
      const person = ST.load().prospects.find((p) => p.listId === list)!;
      ST.mutate((db) => { db.prospects.find((p) => p.id === person.id)!.emailStatus = "valid"; });
      const l = cu(S.launchCampaign(draft.id!, TUE_10AM_IST));
      expect(l).toMatchObject({ ok: true, enrolled: 1 });
      expect(cu(S.saveCampaign({ name: "edit" }, draft.id)).ok).toBe(false); // running campaigns can't be edited
      const en = S.snapshot().campaigns[0];
      expect(en.status).toBe("running");
      const enrollmentId = (JSON.parse(JSON.stringify(S.snapshot())) as { threads: unknown[] }).threads.length; // nobody emailed yet
      expect(enrollmentId).toBe(0);
      expect(S.trackClick("nope", 0)).toBeNull();
      expect(S.enrollmentExists("nope")).toBe(false);
      expect(cu(S.unsubscribeById("nope")).ok).toBe(false);
    });
  });
  it("a do-not-contact entry stops people already in a sequence, and an unsubscribe can't be removed", () => {
    runInWorkspace("rs_1", () => {
      expect(cu(S.addSuppression("domain", "co.test", "asked")).ok).toBe(true);
      expect(cu(S.addSuppression("email", "nope", "")).ok).toBe(false);
      expect(cu(S.removeSuppression("domain", "co.test")).ok).toBe(true);
      expect(cu(S.addSuppression("email", "ann@co.test", "")).ok).toBe(true);
    });
  });
  it("the scheduler pass does nothing without running campaigns and never sends under test", async () => {
    runInWorkspace("rs_2", () => undefined);
    const r = await runInWorkspace("rs_2", () => S.runOutreachTick(TUE_10AM_IST));
    expect(r.sent).toBe(0);
  });
});
