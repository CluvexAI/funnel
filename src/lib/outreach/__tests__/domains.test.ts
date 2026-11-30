// Done-for-you mailboxes: connect a domain, check its DNS, then add up to 5 mailbox addresses per domain. No network: DNS is stubbed.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-domains-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json");

const D = await import("../domains");
const E = await import("../engine");
const { mutate, load } = await import("../store");
const { isConnected } = await import("../model");

beforeEach(() => { mutate((db) => { Object.assign(db, E.emptyDb()); }); });

const txtOf = (map: Record<string, string[] | null>) => async (name: string) => (name in map ? map[name] : []);
const yes = async () => true;
const mk = (n: number, domainId: string) => Array.from({ length: n }, (_, i) => ({ firstName: "A", lastName: `B${i}`, username: `u${i}`, domainId }));

async function verified(name = "acme.com") {
  const r = D.addDomain(name);
  if (!r.ok) throw new Error(r.error);
  await D.verifyDomain(r.domain.id, txtOf({ [name]: [`cluvex-verify=${r.domain.token}`] }), 5, yes);
  return r.domain.id;
}

describe("connecting a domain", () => {
  it("cleans the name, gives a verification record, and refuses free email services, junk and repeats", () => {
    const r = D.addDomain("https://www.Acme.com/");
    expect(r).toMatchObject({ ok: true, domain: { name: "acme.com", verifiedAt: 0 } });
    if (!r.ok) return;
    expect(D.dnsRecords(r.domain).map((x) => x.value)).toContain(`cluvex-verify=${r.domain.token}`);
    expect(D.addDomain("acme.com")).toMatchObject({ ok: false, status: 409 });
    expect(D.addDomain("gmail.com")).toMatchObject({ ok: false, status: 400 });
    expect(D.addDomain("nodots")).toMatchObject({ ok: false, status: 400 });
    expect(D.addDomain("")).toMatchObject({ ok: false, status: 400 });
  });

  it("is verified only when the verification record is published, and checks SPF and DMARC too", async () => {
    const r = D.addDomain("acme.com");
    if (!r.ok) throw new Error(r.error);
    const none = await D.verifyDomain(r.domain.id, txtOf({}), 5, yes);
    expect(none).toMatchObject({ ok: true, verified: false });
    expect(load().domains[0].verifiedAt).toBe(0);
    const wrong = await D.verifyDomain(r.domain.id, txtOf({ "acme.com": ["cluvex-verify=nope"] }), 5, yes);
    expect(wrong).toMatchObject({ verified: false });
    const ok = await D.verifyDomain(r.domain.id, txtOf({ "acme.com": [`cluvex-verify=${r.domain.token}`, "v=spf1 include:_spf.google.com ~all"], "_dmarc.acme.com": ["v=DMARC1; p=quarantine"] }), 77, yes);
    expect(ok).toMatchObject({ ok: true, verified: true, lookedUp: true });
    expect(load().domains[0].verifiedAt).toBe(77);
    if (ok.ok) expect(ok.report.checks.find((c) => c.id === "spf")!.status).toBe("pass");
  });

  it("does not call a domain unverified because DNS could not be reached, and says so", async () => {
    const r = D.addDomain("acme.com");
    if (!r.ok) throw new Error(r.error);
    expect(await D.verifyDomain(r.domain.id, async () => null, 5, yes)).toMatchObject({ verified: false, lookedUp: false });
    expect(await D.verifyDomain("nope", txtOf({}), 5, yes)).toMatchObject({ ok: false, status: 404 });
  });

  it("can be removed", () => {
    const r = D.addDomain("acme.com");
    if (!r.ok) throw new Error(r.error);
    expect(D.removeDomain(r.domain.id)).toEqual({ ok: true });
    expect(load().domains).toEqual([]);
    expect(D.removeDomain(r.domain.id)).toMatchObject({ ok: false, status: 404 });
  });
});

describe("creating mailboxes", () => {
  it("adds not-yet-connected Google mailboxes with the name and address, and they cannot send until a login works", async () => {
    const id = await verified();
    const r = D.createMailboxes([{ firstName: "Asha", lastName: "Rao", username: "Asha.Rao", domainId: id }]);
    expect(r).toMatchObject({ ok: true, created: [{ email: "asha.rao@acme.com" }] });
    const s = load().senders[0];
    expect(s).toMatchObject({ fromEmail: "asha.rao@acme.com", fromName: "Asha Rao", host: "smtp.gmail.com", port: 465, secure: true, pass: "", verifiedAt: 0 });
    expect(isConnected(s)).toBe(false);
  });

  it("allows 5 per domain in all, counting ones already there, and adds nothing when one row is wrong", async () => {
    const id = await verified();
    expect(D.createMailboxes(mk(3, id))).toMatchObject({ ok: true });
    expect(D.createMailboxes(mk(3, id).map((m, i) => ({ ...m, username: `v${i}` })))).toMatchObject({ ok: false, status: 400 });
    expect(load().senders).toHaveLength(3);
    expect(D.createMailboxes(mk(2, id).map((m, i) => ({ ...m, username: `w${i}` })))).toMatchObject({ ok: true });
    expect(load().senders).toHaveLength(5);
  });

  it("refuses an unverified or unknown domain, a bad username, a repeat address and an empty list", async () => {
    const un = D.addDomain("other.com");
    if (!un.ok) throw new Error(un.error);
    expect(D.createMailboxes(mk(1, un.domain.id))).toMatchObject({ ok: false, error: expect.stringContaining("verify other.com") });
    expect(D.createMailboxes(mk(1, "zzz"))).toMatchObject({ ok: false, error: expect.stringContaining("pick a domain") });
    const id = await verified();
    expect(D.createMailboxes([{ ...mk(1, id)[0], username: "a b@c" }])).toMatchObject({ ok: false, status: 400 });
    expect(D.createMailboxes([{ ...mk(1, id)[0], username: "same" }, { ...mk(1, id)[0], username: "SAME" }])).toMatchObject({ ok: false, status: 409 });
    expect(D.createMailboxes([])).toMatchObject({ ok: false, status: 400 });
    expect(load().senders).toEqual([]);
  });
});
