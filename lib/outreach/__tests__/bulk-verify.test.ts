// Bulk email verification: the deeper check (format, throwaway, role, MX, mailbox probe, catch-all), the batch endpoint, saving results,
// and verifying the emails of LinkedIn-searched people. No network: DNS and the mail server are stubbed.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-bv-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json"); // every workspace a test uses needs its own temp file

const V = await import("../verify");
const S = await import("../service");
const C = await import("../csv");
const LI = await import("../linkedin");
const L = await import("../linkedin-db");
const X = await import("../extras");
const { runInWorkspace } = await import("@/lib/workspace-context");

const mx = async (d: string) => (d.endsWith("gone.test") ? false : true) as boolean | null;
type Probe = import("../verify").ProbeFn;
const cu = (r: unknown) => r as { ok: boolean; id?: string; status?: number; error?: string; added?: number; skipped?: number; updated?: number; results?: { email: string; status: string; note: string }[]; probed?: boolean; people?: { id: string; name: string; email: string; status: string }[]; total?: number };

describe("verifyDeep", () => {
  const server = (opts: { catchAll?: string[]; ok?: string[]; unknown?: string[]; blocked?: boolean }): Probe => async (d, rcpt) => {
    if (opts.blocked) return "unknown";
    if (opts.catchAll?.includes(d)) return "accept";
    if (rcpt.startsWith("zz")) return "reject";
    if (opts.unknown?.includes(rcpt)) return "unknown";
    return opts.ok?.includes(rcpt) ? "accept" : "reject";
  };
  it("rejects bad format, throwaway providers and domains with no mail, flags shared addresses, before any probe", async () => {
    let probes = 0;
    const probe: Probe = async () => { probes++; return "accept"; };
    expect((await V.verifyDeep("nope", { mx, probe })).status).toBe("invalid");
    expect((await V.verifyDeep("a@mailinator.com", { mx, probe })).status).toBe("invalid");
    expect((await V.verifyDeep("a@gone.test", { mx, probe })).status).toBe("invalid");
    expect((await V.verifyDeep("info@co.test", { mx, probe })).status).toBe("risky");
    expect(probes).toBe(0);
  });
  it("without a probe it says what was checked and what wasn't", async () => {
    const r = await V.verifyDeep("ann@co.test", { mx });
    expect(r.status).toBe("valid");
    expect(r.note).toMatch(/mailbox itself isn't tested/);
  });
  it("with a probe: accepted = valid, refused = invalid, silent = unknown, catch-all domain = catch_all", async () => {
    expect((await V.verifyDeep("ann@co.test", { mx, probe: server({ ok: ["ann@co.test"] }) })).status).toBe("valid");
    expect((await V.verifyDeep("bob@co.test", { mx, probe: server({ ok: ["ann@co.test"] }) })).status).toBe("invalid");
    expect((await V.verifyDeep("cy@co.test", { mx, probe: server({ unknown: ["cy@co.test"] }) })).status).toBe("unknown");
    expect((await V.verifyDeep("di@co.test", { mx, probe: server({ blocked: true }) })).status).toBe("unknown");
    expect((await V.verifyDeep("eve@wide.test", { mx, probe: server({ catchAll: ["wide.test"] }) })).status).toBe("catch_all");
  });
  it("asks about a domain's catch-all behaviour once, however many addresses it has", async () => {
    const asked: string[] = [];
    const probe: Probe = async (_d, rcpt) => { asked.push(rcpt); return rcpt.startsWith("zz") ? "reject" : "accept"; };
    const catchAll: import("../verify").CatchAllCache = new Map();
    for (const e of ["a@co.test", "b@co.test", "c@co.test"]) await V.verifyDeep(e, { mx, probe, catchAll });
    expect(asked.filter((r) => r.startsWith("zz"))).toHaveLength(1);
    expect(asked).toHaveLength(4);
  });
});

describe("extracting addresses from a file", () => {
  it("finds them in any column and separator, de-duplicates, lower-cases and drops trailing punctuation", () => {
    const { emails, lines } = C.extractEmails('name,email,phone\nAnn,"Ann@Co.test",123\nBob;bob@co.test.\nbob@co.test\n\nnot an email,here\n');
    expect(emails).toEqual(["ann@co.test", "bob@co.test"]);
    expect(lines).toBe(5);
    expect(C.extractEmails("nothing here").emails).toEqual([]);
    expect(C.extractEmails(Array.from({ length: 100_050 }, (_, i) => `u${i}@c.test`).join("\n")).emails).toHaveLength(C.MAX_LINES);
  });
});

describe("the batch endpoint", () => {
  const meter = (log: number[], ok = true) => async (units: number, fn: () => Promise<import("../service").Checked[]>) => { if (!ok) return { ok: false as const, status: 402, error: "Not enough Build Credits" }; log.push(units); return { ok: true as const, value: await fn() }; };
  it("checks a batch, drops duplicates and blanks, and charges one unit per 100", async () => {
    const log: number[] = [];
    const emails = ["a@co.test", "A@co.test ", "", "b@gone.test", ...Array.from({ length: 150 }, (_, i) => `u${i}@co.test`)];
    const r = cu(await S.bulkVerify(emails, meter(log), { mx }));
    expect(r.ok).toBe(true);
    expect(r.results).toHaveLength(152); // a, b and 150 others
    expect(r.results!.find((x) => x.email === "b@gone.test")!.status).toBe("invalid");
    expect(r.results!.find((x) => x.email === "a@co.test")!.status).toBe("valid");
    expect(r.probed).toBe(false);
    expect(log).toEqual([2]);
  });
  it("refuses an empty request, more than 500 addresses, and does nothing when credits run out", async () => {
    expect(cu(await S.bulkVerify([], meter([]), { mx })).status).toBe(400);
    expect(cu(await S.bulkVerify(Array.from({ length: 501 }, (_, i) => `u${i}@co.test`), meter([]), { mx })).status).toBe(413);
    expect(cu(await S.bulkVerify(["a@co.test"], meter([], false), { mx })).status).toBe(402);
    expect(cu(await S.bulkVerify("not a list", meter([]), { mx })).status).toBe(400);
  });
  it("uses the mailbox probe when one is available", async () => {
    const probe: Probe = async (_d, rcpt) => (rcpt.startsWith("zz") ? "reject" : rcpt === "real@co.test" ? "accept" : "reject");
    const r = cu(await S.bulkVerify(["real@co.test", "fake@co.test"], meter([]), { mx, probe }));
    expect(r.probed).toBe(true);
    expect(r.results!.map((x) => x.status)).toEqual(["valid", "invalid"]);
  });
});

describe("keeping the results", () => {
  it("saves the checked addresses as a new list, only the valid ones when asked, once per name", () => {
    runInWorkspace("rs_1", () => {
      const rows = [{ email: "ok@co.test", status: "valid", note: "fine" }, { email: "OK@co.test", status: "valid" }, { email: "risky@co.test", status: "risky" }, { email: "bad", status: "valid" }, { email: "x@gone.test", status: "invalid" }];
      expect(cu(S.importVerified("Verified", rows, "consent", true))).toMatchObject({ ok: true, added: 1, skipped: 4 });
      const list = S.snapshot().lists.find((l) => l.name === "Verified")!;
      const p = S.snapshot(list.id).prospects[0];
      expect(p).toMatchObject({ email: "ok@co.test", emailStatus: "valid", emailNote: "fine", basis: "consent", source: "csv" });
      expect(cu(S.importVerified("verified", rows, "consent", true)).status).toBe(409);
      expect(cu(S.importVerified("", rows, "consent", true)).status).toBe(400);
      expect(cu(S.importVerified("All of them", rows, "consent", false))).toMatchObject({ ok: true, added: 3 });
      expect(cu(S.importVerified("None valid", [{ email: "x@gone.test", status: "invalid" }], "consent", true)).ok).toBe(false);
      expect(S.snapshot().lists.some((l) => l.name === "None valid")).toBe(false); // a failed save leaves no empty list behind
    });
  });
});

describe("verifying LinkedIn-searched emails", () => {
  it("lists the people who have an email (optionally for one saved search) and writes the verdicts back", async () => {
    await runInWorkspace("rs_1", async () => {
      const mk = (name: string, headline: string, url: string, email = "") => ({ ...L.buildPerson({ kind: "person", name, headline, location: "Pune", url }, 1)!, email, emailStatus: email ? "guessed" : "unknown" });
      await LI.captureToDatabase([mk("Ann Lee", "Founder at A", "https://www.linkedin.com/in/ann-lee", "ann@a.test"), mk("Bob Ray", "Head of Marketing at B", "https://www.linkedin.com/in/bob-ray", "bob@b.test"), mk("Cy Doe", "Founder at C", "https://www.linkedin.com/in/cy-doe")]);
      const all = cu(await LI.emailsFor(""));
      expect(all.people!.map((p) => p.email).sort()).toEqual(["ann@a.test", "bob@b.test"]); // Cy has none yet
      expect(all.total).toBe(3);
      const sid = cu(X.saveSearch("Founders", "people", { ...(await import("../search")).emptyFilters(), levels: ["Owner / Founder"] })).id as string;
      expect(cu(await LI.emailsFor(sid)).people!.map((p) => p.name)).toEqual(["Ann Lee"]);
      expect(cu(await LI.emailsFor("nope")).status).toBe(404);
      const ann = all.people!.find((p) => p.email === "ann@a.test")!;
      const bob = all.people!.find((p) => p.email === "bob@b.test")!;
      expect(cu(await LI.applyVerdicts([{ id: ann.id, status: "valid" }, { id: bob.id, status: "invalid" }, { id: bob.id, status: "bogus" }, { id: "ghost", status: "valid" }]))).toMatchObject({ ok: true, updated: 2 });
      const after = cu(await LI.emailsFor(""));
      expect(Object.fromEntries(after.people!.map((p) => [p.email, p.status]))).toEqual({ "ann@a.test": "valid", "bob@b.test": "invalid" });
      expect(cu(await LI.applyVerdicts([])).status).toBe(400);
      expect(cu(await LI.applyVerdicts([{ id: ann.id, status: "valid" }])).updated).toBe(0); // nothing changed
    });
  });
});
