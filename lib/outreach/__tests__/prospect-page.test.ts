// A prospect's own page: timeline, notes, tags, one-to-one email (with every campaign rule), LinkedIn messages prepared, and the phone lookup. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-pp-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json");

const E = await import("../engine");
const PP = await import("../prospect-page");
const V = await import("../service");
const Lib = await import("../email-library");
const { mutate } = await import("../store");
const { runInWorkspace } = await import("@/lib/workspace-context");

const NOW = Date.UTC(2026, 10, 17, 10, 0);
const sender = (over: Record<string, unknown> = {}) => ({ id: "s1", label: "Main", host: "smtp.test", port: 587, secure: false, user: "u", pass: "p", fromEmail: "me@mine.test", fromName: "Sam Sender", dailyLimit: 2, sentToday: { day: "", n: 0 }, paused: false, lastError: "", createdAt: 0, ...over });
const prospect = (over: Record<string, unknown> = {}) => ({ id: "pr_a1", listId: "l", firstName: "Asha", lastName: "Rao", email: "asha@acme.test", emailStatus: "valid", emailNote: "", company: "Acme", domain: "acme.test", title: "Founder", phone: "", linkedin: "https://www.linkedin.com/in/asha", icebreaker: "", tags: [], basis: "consent", source: "csv", addedAt: NOW - 86_400_000, ...over });
function seed(over: { sender?: Record<string, unknown>; prospect?: Record<string, unknown>; identity?: { company: string; address: string }; suppressed?: boolean } = {}) {
  mutate((db) => {
    Object.assign(db, E.emptyDb());
    db.lists.push({ id: "l", name: "Prospect list", createdAt: 0 });
    db.senders.push(sender(over.sender) as never);
    db.prospects.push(prospect(over.prospect) as never);
    db.identity = over.identity ?? { company: "Mine Ltd", address: "1 Road, Pune" };
    if (over.suppressed) db.suppressions.push({ kind: "email", value: "asha@acme.test", reason: "unsubscribed", at: 1 });
  });
}
const send = (log: { to: string; subject: string; text: string; unsubscribeUrl: string }[], ok = true) => async (m: { to: string; subject: string; text: string; unsubscribeUrl: string }) => { log.push(m); return ok ? { ok: true as const } : { ok: false as const, error: "SMTP down", permanent: false }; };
const draft = { senderId: "s1", subject: "Hello {{first_name|there}}", body: "Hi {{first_name|there}},\n\nA short note from {{sender_name}}." };

describe("the timeline, notes, tags and details", () => {
  it("starts with how the prospect was added, then shows notes newest first", () => runInWorkspace("rs_1", () => {
    seed();
    const first = PP.prospectInfo("pr_a1", NOW);
    expect(first).toMatchObject({ ok: true, listName: "Prospect list", phoneProvider: false });
    if (first.ok) expect(first.activity[0]).toMatchObject({ kind: "added", text: "You added this prospect through a CSV import to list Prospect list" });
    expect(PP.addNote("pr_a1", "  Met at the Pune expo  ", NOW)).toEqual({ ok: true });
    expect(PP.addNote("pr_a1", "   ", NOW)).toMatchObject({ ok: false, status: 400 });
    const info = PP.prospectInfo("pr_a1", NOW + 1000);
    if (info.ok) expect(info.activity.map((a) => a.kind)).toEqual(["note", "added"]);
    expect(PP.prospectInfo("nope")).toMatchObject({ ok: false, status: 404 });
  }));

  it("keeps tidy tags, lists people at the same company, and lets the owner correct the details", () => runInWorkspace("rs_1", () => {
    seed();
    mutate((db) => { db.prospects.push(prospect({ id: "pr_b2", firstName: "Bob", lastName: "Ray", email: "bob@acme.test" }) as never, prospect({ id: "pr_c3", firstName: "Cy", company: "Other", domain: "other.test", email: "" }) as never); });
    expect(PP.setTags("pr_a1", [" hot ", "hot", "", "x".repeat(50)])).toMatchObject({ ok: true, tags: ["hot", "x".repeat(30)] });
    const info = PP.prospectInfo("pr_a1", NOW);
    if (info.ok) expect(info.related.map((r) => r.name)).toEqual(["Bob Ray"]);
    expect(PP.saveProspect("pr_a1", { linkedin: "inkedin.com/in/asha-rao", location: "Pune, India", title: "CEO", domain: "https://www.acme.test/about" })).toEqual({ ok: true });
    expect(PP.saveProspect("pr_a1", { linkedin: "not a link" })).toMatchObject({ ok: false, status: 400 });
    expect(V.snapshot().prospects.find((p) => p.id === "pr_a1")).toMatchObject({ linkedin: "https://www.linkedin.com/in/asha-rao", location: "Pune, India", title: "CEO", domain: "acme.test", activity: undefined });
  }));
});

describe("sending one email", () => {
  it("fills in the variables, adds the unsubscribe footer, counts it against the mailbox, and logs it", () => runInWorkspace("rs_1", async () => {
    seed();
    const log: { to: string; subject: string; text: string; unsubscribeUrl: string }[] = [];
    const r = await PP.sendProspectEmail("pr_a1", draft, NOW, send(log) as never);
    expect(r).toEqual({ ok: true, left: 1 });
    expect(log[0]).toMatchObject({ to: "asha@acme.test", subject: "Hello Asha" });
    expect(log[0].text).toContain("Hi Asha,");
    expect(log[0].text).toContain("Sam Sender");
    expect(log[0].text).toContain("Mine Ltd, 1 Road, Pune");
    expect(log[0].unsubscribeUrl).toContain("/api/outreach/u/pr_a1.");
    const info = PP.prospectInfo("pr_a1", NOW);
    if (info.ok) { expect(info.activity[0]).toMatchObject({ kind: "email", text: "You sent an email: Hello Asha" }); expect(info.mailboxes[0].left).toBe(1); }
  }));

  it("refuses what a campaign would refuse: no address, do-not-contact, no reason, a blank left in, a paused or full mailbox, no business address", () => runInWorkspace("rs_1", async () => {
    const log: never[] = [];
    const to = (over: Parameters<typeof seed>[0], input = draft) => { seed(over); return PP.sendProspectEmail("pr_a1", input, NOW, send(log) as never); };
    expect(await to({ prospect: { email: "" } })).toMatchObject({ ok: false, status: 400, error: expect.stringMatching(/no email address/) });
    expect(await to({ suppressed: true })).toMatchObject({ ok: false, status: 409, error: expect.stringMatching(/do-not-contact/) });
    expect(await to({ prospect: { basis: "unknown" } })).toMatchObject({ ok: false, status: 409, error: expect.stringMatching(/reason/) });
    expect(await to({}, { ...draft, body: "Hi, I am [YOUR NAME] from [YOUR COMPANY NAME]." })).toMatchObject({ ok: false, status: 400, error: expect.stringMatching(/Fill in \[YOUR NAME\]/) });
    expect(await to({ sender: { paused: true } })).toMatchObject({ ok: false, status: 409, error: expect.stringMatching(/paused/) });
    expect(await to({ sender: { sentToday: { day: "2026-11-17", n: 2 } } })).toMatchObject({ ok: false, status: 429 });
    expect(await to({ identity: { company: "", address: "" } })).toMatchObject({ ok: false, status: 409, error: expect.stringMatching(/business name and address/) });
    expect(await to({}, { ...draft, senderId: "nope" })).toMatchObject({ ok: false, status: 400 });
    expect(await to({}, { ...draft, subject: "" })).toMatchObject({ ok: false, status: 400 });
    expect(log).toHaveLength(0); // nothing went out
    seed();
    expect(await PP.sendProspectEmail("pr_a1", draft, NOW, send([], false) as never)).toMatchObject({ ok: false, status: 502, error: "SMTP down" });
    expect(PP.prospectInfo("pr_a1", NOW)).toMatchObject({ ok: true, mailboxes: [{ left: 2 }] }); // a failed send is not counted
  }));

  it("its unsubscribe link works without a campaign and stops everything for that person", () => runInWorkspace("rs_1", () => {
    seed();
    expect(V.enrollmentExists("pr_a1")).toBe(true);
    expect(V.enrollmentExists("pr_zzz")).toBe(false);
    expect(V.unsubscribeById("pr_a1", NOW)).toEqual({ ok: true, email: "asha@acme.test" });
    expect(V.snapshot().suppressions.some((s) => s.value === "asha@acme.test")).toBe(true);
  }));
});

describe("LinkedIn messages and phone numbers", () => {
  it("records a LinkedIn message or InMail that was prepared, nothing more", () => runInWorkspace("rs_1", () => {
    seed();
    expect(PP.logLinkedin("pr_a1", "inmail", "Hi Asha, a quick idea", NOW)).toEqual({ ok: true });
    expect(PP.logLinkedin("pr_a1", "message", "", NOW)).toMatchObject({ ok: false, status: 400 });
    const info = PP.prospectInfo("pr_a1", NOW + 1);
    if (info.ok) expect(info.activity[0]).toMatchObject({ kind: "inmail", text: "InMail prepared: Hi Asha, a quick idea" });
  }));

  it("charges only when a number is found, and remembers 'Not found'", () => runInWorkspace("rs_1", async () => {
    seed();
    let charged = 0;
    const meter: Parameters<typeof PP.revealProspectPhone>[1] = async (_t, fn) => { await fn(); charged++; return { ok: true }; };
    expect(await PP.revealProspectPhone("pr_a1", meter, { lookup: async () => ({ phone: null, why: "The provider has no number." }), now: NOW })).toMatchObject({ ok: true, found: false });
    expect(charged).toBe(0);
    expect(V.snapshot().prospects[0]).toMatchObject({ phone: "", phoneTried: true });
    expect(await PP.revealProspectPhone("pr_a1", meter, { lookup: async () => ({ phone: "+91 98765 43210", why: "" }), now: NOW })).toMatchObject({ ok: true, found: true, phone: "+919876543210" });
    expect(charged).toBe(1);
    expect(await PP.revealProspectPhone("pr_a1", meter, { lookup: async () => ({ phone: "+1 415 555 0123", why: "" }) })).toMatchObject({ ok: true, found: true, phone: "+919876543210", note: "Already revealed." });
    expect(charged).toBe(1);
    seed();
    expect(await PP.revealProspectPhone("pr_a1", meter)).toMatchObject({ ok: false, status: 422 }); // no provider set up
  }));
});

describe("the template library", () => {
  it("has the Snov-style categories, only known variables, and flags the blanks the sender must fill in", () => {
    expect(Lib.EMAIL_LIBRARY.map((c) => c.name)).toEqual(["Sales", "Marketing", "Follow-ups", "Fundraising", "Link building", "PR outreach"]);
    const stay = Lib.EMAIL_LIBRARY.find((c) => c.id === "sales")!.templates[0];
    expect(stay).toMatchObject({ name: "Stay ahead of the competition (Special offer)", subject: "Stay ahead of the competition. Special offer for {{first_name|you}} {{last_name|}}" });
    expect(Lib.blanksIn(stay.body)).toEqual(["[LEAD'S GOAL]", "[LEAD'S INDUSTRY]", "[LEAD'S PAIN POINT]", "[YOUR COMPANY NAME]", "[NAME AND VERY SHORT PITCH]", "[YOUR NAME]", "[YOUR POSITION]", "[COMPANY NAME]"]);
    const sales = Lib.EMAIL_LIBRARY.find((c) => c.id === "sales")!.templates;
    expect(sales.slice(1, 5).map((t) => t.subject)).toEqual(["Frustrated with [LEAD'S PAIN POINT]?", "Re: An offer for {{first_name|you}}", "Specifics", "An offer from [YOUR COMPANY NAME]. Let's schedule a call."]);
    expect(Lib.blanksIn(sales[1].body)).toEqual(["[LEAD'S COMPANY DESCRIPTION]", "[YOUR PRODUCT'S SELLING POINT]", "[YOUR PRODUCT'S SELLING POINT 2]", "[YOUR PRODUCT'S MAIN FUNCTION]", "[YOUR COMPANY NAME]", "[YOUR PRODUCT'S MAIN SELLING POINT]", "[PRODUCT NAME]", "[LINK TO PRODUCT PAGE OR PRICING]", "[YOUR NAME]", "[YOUR POSITION]", "[COMPANY NAME]"]);
    expect(Lib.blanksIn(sales[3].body)).toContain("[LEAD'S DESIRED RESULT]");
    expect(Lib.blanksIn(sales[4].subject)).toEqual(["[YOUR COMPANY NAME]"]); // a blank in the subject is caught too
    expect(new Set(sales.map((t) => t.id)).size).toBe(sales.length);
    const fu = Lib.EMAIL_LIBRARY.find((c) => c.id === "follow-ups")!.templates;
    expect(fu.slice(0, 6).map((t) => t.subject)).toEqual(["Frustrated with [PROBLEM]", "An offer for {{first_name|you}} from [YOUR COMPANY NAME]", "Details", "An offer from [COMPANY NAME]. Let's schedule a call.", "Just a friendly follow-up", "Hope you're doing alright!"]);
    expect(Lib.blanksIn(fu[0].body)).toEqual(["[LEAD'S PROBLEM]", "[LEAD'S MAIN PAIN POINT]", "[PAIN POINT]", "[NUMBER]", "[YOUR NAME]", "[YOUR POSITION]", "[COMPANY NAME]"]);
    expect(Lib.blanksIn(fu[4].body)).toEqual(["[YOUR NAME]"]);
    expect(Lib.blanksIn(fu[1].subject)).toEqual(["[YOUR COMPANY NAME]"]);
    expect(new Set(fu.map((t) => t.id)).size).toBe(fu.length);
    const lb = Lib.EMAIL_LIBRARY.find((c) => c.id === "link-building")!.templates;
    expect(lb.slice(0, 6).map((t) => t.subject)).toEqual(["Content partnership with {{company_name|your company}}", "[PREVIOUS EMAIL SUBJECT LINE]", "One of your links on {{domain|your website}} is broken", "Your article mentioned my company - [YOUR COMPANY NAME]", "An invitation for a roundup collab", "[YOUR COMPANY NAME]'s offer to exchange high-value links"]);
    expect(Lib.blanksIn(lb[0].body)).toEqual(["[COMPETITOR'S NAME]", "[ARTICLE'S TOPIC]", "[YOUR COMPANY NAME]", "[YOUR OFFER]", "[TOPIC]", "[YOUR NAME]", "[YOUR POSITION AT COMPANY]", "[YOUR COMPANY]"]);
    expect(Lib.blanksIn(lb[3].body)).toContain("[PERSONALIZED WHAT: STATS, INFOGRAPHICS, TOOLSET]"); // a blank with a colon is caught too
    expect(Lib.blanksIn(lb[2].body)).toEqual(expect.arrayContaining(["[REASON 1]", "[REASON 2]", "[REASON 3]", "[BROKEN LINK URL]", "[YOUR POST URL]"]));
    expect(Lib.blanksIn(lb[1].subject)).toEqual(["[PREVIOUS EMAIL SUBJECT LINE]"]);
    expect(new Set(lb.map((t) => t.id)).size).toBe(lb.length);
    expect(Lib.EMAIL_LIBRARY.find((c) => c.id === "marketing")!.templates.map((t) => t.name)).toEqual(["Blogger outreach 1 (Service/product review offer)", "Blogger outreach 2 (Service/product review offer)", "Blogger outreach 3 (Service/product review offer)", "Blogger outreach 4 (Collaboration offer)"]);
    expect(Lib.blanksIn(Lib.EMAIL_LIBRARY.find((c) => c.id === "marketing")!.templates[3].body)).toEqual(["[ROUNDUP/GOOGLE/RECOMMENDATIONS]", "[COMPANY NAME]", "[PRODUCT/SERVICE DESCRIPTION]", "[PRODUCT/SERVICE]", "[THEIR BLOG NAME]", "[$/DISCOUNT/FREE PRODUCTS]", "[YOUR NAME]", "[YOUR POSITION]"]);
    expect(Lib.EMAIL_LIBRARY.find((c) => c.id === "marketing")!.templates[1]).toMatchObject({ subject: "Would really appreciate your feedback" });
    expect(Lib.blanksIn(Lib.EMAIL_LIBRARY.find((c) => c.id === "marketing")!.templates[1].body)).toEqual(["[BLOG TOPIC]", "[ARTICLE/POST/LIST OF TOOLS]", "[ARTICLE NAME WITH LINK TO IT]", "[COMPANY NAME]", "[BLOG NAME]", "[TOOL/PRODUCT/SERVICE]", "[YOUR NAME]", "[YOUR POSITION]"]);
    const vars = new Set(["first_name", "last_name", "company_name", "title", "domain", "icebreaker", "sender_name"]);
    for (const c of Lib.EMAIL_LIBRARY) for (const t of c.templates) {
      expect(t.subject.length).toBeGreaterThan(3);
      for (const m of `${t.subject} ${t.body}`.matchAll(/\{\{\s*([a-z_]+)/g)) expect(vars.has(m[1]), `${t.id} uses {{${m[1]}}}`).toBe(true);
    }
    expect(Lib.blanksIn("Hi [YOUR NAME], see [LINK] and [a b]")).toEqual(["[YOUR NAME]", "[LINK]"]);
    expect(Lib.blanksIn("No blanks, {{first_name|there}}.")).toEqual([]);
  });
});

describe("adding one prospect with an email id and a phone number", () => {
  it("keeps the email and the phone, tidies the number, and drops one that is not a phone number", () => runInWorkspace("rs_1", () => {
    mutate((db) => { Object.assign(db, E.emptyDb()); });
    const made = V.createList("Prospect list");
    const listId = made.ok ? (made as unknown as { id: string }).id : "";
    expect(listId).toBeTruthy();
    const add = (row: Record<string, unknown>) => V.importProspects({ listId, basis: "legitimate-interest", rows: [row] });
    expect(add({ firstName: "Tanmoy", lastName: "Mondal", email: "Flakstalk@Gmail.com", phone: "+91 98765-43210", company: "Cluvex Digital Solutions" })).toMatchObject({ ok: true, added: 1 });
    expect(add({ firstName: "Meera", email: "meera@acme.test", phone: "call me maybe" })).toMatchObject({ ok: true, added: 1 });
    expect(add({ firstName: "Raj", email: "raj@acme.test", phone: "0091 98765 43211" })).toMatchObject({ ok: true, added: 1 });
    expect(add({ firstName: "Nobody" })).toMatchObject({ ok: true, added: 0, rejected: 1 }); // nothing to reach or find them by
    const got = V.snapshot().prospects;
    expect(got.find((p) => p.firstName === "Tanmoy")).toMatchObject({ email: "flakstalk@gmail.com", phone: "+919876543210", basis: "legitimate-interest", source: "manual" });
    expect(got.find((p) => p.firstName === "Meera")).toMatchObject({ email: "meera@acme.test", phone: "" });
    expect(got.find((p) => p.firstName === "Raj")).toMatchObject({ phone: "+919876543211" });
  }));
});

describe("a subject with an empty variable", () => {
  it("leaves no stray space when the last name is empty", () => runInWorkspace("rs_1", async () => {
    seed({ prospect: { lastName: "" } });
    const log: { to: string; subject: string; text: string; unsubscribeUrl: string }[] = [];
    await PP.sendProspectEmail("pr_a1", { ...draft, subject: "Special offer for {{first_name|you}} {{last_name|}}" }, NOW, send(log) as never);
    expect(log[0].subject).toBe("Special offer for Asha");
  }));
});
