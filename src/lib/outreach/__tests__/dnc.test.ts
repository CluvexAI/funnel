// The do-not-contact list in bulk: entries typed or uploaded are told apart (email, whole domain, LinkedIn profile), added once each, and stop anyone in
// a sequence who matches. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-dnc-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json");

const D = await import("../dnc");
const E = await import("../engine");
const V = await import("../service");
const { mutate } = await import("../store");
const { runInWorkspace } = await import("@/lib/workspace-context");

describe("reading a block of text", () => {
  it("tells emails, domains and LinkedIn profile links apart, whatever separates them", () => {
    const p = D.parseDnc("Ann@Acme.test, bob@x.test; acme.com\nhttps://www.linkedin.com/in/jane-doe/  @spam.test www.shop.example/path");
    expect(p.entries).toEqual([
      { kind: "email", value: "ann@acme.test" }, { kind: "email", value: "bob@x.test" }, { kind: "domain", value: "acme.com" },
      { kind: "linkedin", value: "https://www.linkedin.com/in/jane-doe" }, { kind: "domain", value: "spam.test" }, { kind: "domain", value: "shop.example" },
    ]);
    expect(p.counts).toEqual({ email: 2, domain: 3, linkedin: 1 });
    expect(p.invalid).toEqual([]);
  });
  it("reads a LinkedIn link typed without the scheme, skips a CSV header row, drops repeats, and reports what it cannot read", () => {
    const p = D.parseDnc('Email,Domain\n"a@b.test"\nlinkedin.com/in/jane-doe, a@b.test, A@B.TEST, notanemail, bad@, http://, 12345');
    expect(p.entries.map((e) => `${e.kind}:${e.value}`)).toEqual(["email:a@b.test", "linkedin:https://www.linkedin.com/in/jane-doe"]);
    expect(p.duplicates).toBe(2); // a@b.test is there three times in all: two repeats of the first
    expect(p.invalid).toEqual(expect.arrayContaining(["notanemail", "bad@", "12345"]));
    expect(D.parseDnc("").entries).toEqual([]);
    expect(D.parseDnc(undefined).entries).toEqual([]);
  });
});

function seedPeople() {
  mutate((db) => {
    Object.assign(db, E.emptyDb());
    db.lists.push({ id: "l", name: "L", createdAt: 0 });
    const p = (id: string, email: string, linkedin: string, domain: string) => ({ id, listId: "l", firstName: id, lastName: "X", email, emailStatus: "valid", emailNote: "", company: "", domain, title: "", phone: "", linkedin, icebreaker: "", tags: [], basis: "consent", source: "manual", addedAt: 0 });
    db.prospects.push(p("a", "a@one.test", "", "one.test") as never, p("b", "b@two.test", "https://www.linkedin.com/in/bee", "two.test") as never, p("c", "c@three.test", "", "three.test") as never, p("d", "d@four.test", "", "four.test") as never);
    for (const id of ["a", "b", "c", "d"]) db.enrollments.push({ id: `e${id}`, campaignId: "c", prospectId: id, stepId: "s1", status: "active", nextRunAt: 0, threadId: "t" } as never);
  });
}

describe("adding in bulk", () => {
  it("adds each entry once, counts the kinds, and stops people in a sequence who match an email, a domain or a LinkedIn link", () => runInWorkspace("rs_1", () => {
    seedPeople();
    const r = V.addSuppressions("a@one.test; two.test https://www.linkedin.com/in/bee, other@x.test, nonsense", "imported from file");
    expect(r).toMatchObject({ ok: true, added: 4, duplicates: 0, alreadyThere: 0, invalid: ["nonsense"], counts: { email: 2, domain: 1, linkedin: 1 }, stopped: 2 });
    expect(V.suppressionList("", "", 0)).toMatchObject({ all: 4, counts: { email: 2, domain: 1, linkedin: 1 } });
    // a (by email) and b (by domain, and by link) stopped; c and d were not on the list
    const status = (id: string) => (mutateStatus(id));
    expect(["a", "b", "c", "d"].map(status)).toEqual(["stopped", "stopped", "active", "active"]);
    // adding the same again changes nothing
    expect(V.addSuppressions("a@one.test two.test", "x")).toMatchObject({ ok: true, added: 0, alreadyThere: 2 });
  }));

  it("refuses an empty block, a block with nothing readable (saying what it saw), and too many entries", () => runInWorkspace("rs_1", () => {
    seedPeople();
    expect(V.addSuppressions("   ", "x")).toMatchObject({ ok: false, status: 400 });
    expect(V.addSuppressions("hello world 123", "x")).toMatchObject({ ok: false, status: 400, error: expect.stringMatching(/None of those looked like/) });
    const many = Array.from({ length: 20_001 }, (_, i) => `u${i}@bulk.test`).join(" ");
    expect(V.addSuppressions(many, "x")).toMatchObject({ ok: false, status: 413 });
  }));
});

const mutateStatus = (id: string): string => { let s = ""; mutate((db) => { s = db.enrollments.find((e) => e.id === `e${id}`)!.status; }); return s; };

describe("the list screen's data", () => {
  it("pages, searches and filters; unsubscribes cannot be removed; clearing removes only what was added by hand or in bulk", () => runInWorkspace("rs_1", () => {
    seedPeople();
    mutate((db) => { db.suppressions.push({ kind: "email", value: "gone@x.test", reason: "unsubscribed", at: 1 }, { kind: "email", value: "bounce@x.test", reason: "bounced", at: 2 }); });
    V.addSuppressions(Array.from({ length: 120 }, (_, i) => `p${i}@bulk.test`).join(" "), "added in bulk");
    V.addSuppressions("example.org", "added by you");
    const first = V.suppressionList("", "", 0);
    expect(first).toMatchObject({ total: 123, all: 123 });
    expect(first.rows).toHaveLength(50);
    expect(first.rows[0]).toMatchObject({ value: "example.org", removable: true }); // newest first
    expect(V.suppressionList("", "", 2).rows).toHaveLength(23);
    expect(V.suppressionList("p11@", "", 0).rows.map((r) => r.value)).toEqual(["p11@bulk.test"]);
    expect(V.suppressionList("", "domain", 0)).toMatchObject({ total: 1 });
    expect(V.suppressionList("gone", "", 0).rows[0]).toMatchObject({ reason: "unsubscribed", removable: false });
    expect(V.removeSuppression("email", "gone@x.test")).toMatchObject({ ok: false, status: 409 });
    expect(V.clearManualSuppressions()).toEqual({ ok: true, removed: 121 });
    expect(V.suppressionList("", "", 0).rows.map((r) => r.value).sort()).toEqual(["bounce@x.test", "gone@x.test"]);
  }));
});
