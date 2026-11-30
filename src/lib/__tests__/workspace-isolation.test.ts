// Each reseller has their own lead magnets, builder pages and pipeline. Nobody sees another workspace's data, and
// a public page is served from whichever workspace published it (the agency wins a key clash).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "ws-test-"));
const f = (n: string) => path.join(dir, n);
process.env.AUTH_STORE_PATH = f("auth.json");
process.env.SYNC_PATH_FUNNELS = f("funnels-admin.json");
process.env.SYNC_PATH_FUNNELS_WS_RS_1 = f("funnels-rs1.json");
process.env.SYNC_PATH_FUNNELS_WS_RS_2 = f("funnels-rs2.json");
process.env.SYNC_PATH_FUNNELS_WS_RS_9 = f("funnels-rs9.json"); // every workspace a test writes to needs its own temp file, or the run leaves state behind in .data
process.env.SYNC_PATH_BUILDER_DOCS = f("bd-admin.json");
process.env.SYNC_PATH_BUILDER_DOCS_WS_RS_1 = f("bd-rs1.json");
process.env.SYNC_PATH_BUILDER_DOCS_WS_RS_2 = f("bd-rs2.json");
process.env.CRM_STORE_PATH = f("crm-admin.json");
process.env.CRM_INBOX_PATH = f("inbox-admin.json");
process.env.CRM_STORE_PATH_RS_1 = f("crm-rs1.json");
process.env.CRM_INBOX_PATH_RS_1 = f("inbox-rs1.json");
process.env.CRM_STORE_PATH_RS_2 = f("crm-rs2.json");
process.env.CRM_INBOX_PATH_RS_2 = f("inbox-rs2.json");
process.env.RECENT_SIGNUPS_PATH = f("recent.json");
process.env.SLUG_REGISTRY_PATH = f("slugs.json");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const { readSync, writeSync, publicPage, workspaceOfPage } = await import("../sync/store");
const { readCrm, writeCrm, readInbox, appendCapture } = await import("../crm/store");
const { mutateAuthDb } = await import("../auth/store");
const { workspaceOf } = await import("../workspace");

mutateAuthDb((db) => {
  const base = { passwordHash: "", mustChangePassword: false, status: "active" as const, portalId: null, totp: null, recoveryHashes: [], codeFailedAttempts: 0, codeLockedUntil: null, createdAt: 1, lastLoginAt: null };
  db.users = [
    { id: "u1", kind: "reseller", email: "a@x.in", name: "A", resellerId: "rs-1", ...base },
    { id: "u2", kind: "reseller", email: "b@x.in", name: "B", resellerId: "rs-2", ...base },
  ];
});

describe("workspace id", () => {
  it("comes from the account: resellers get their reseller id, admins the agency (null)", () => {
    expect(workspaceOf({ kind: "reseller", resellerId: "rs-1" })).toBe("rs-1");
    expect(workspaceOf({ kind: "admin", resellerId: null })).toBeNull();
    expect(workspaceOf(null)).toBeNull();
  });
});

describe("lead magnets and builder pages", () => {
  it("start empty for a new reseller and never leak between workspaces", () => {
    writeSync("funnels", JSON.stringify({ agencyPage: { title: "Agency" } }), null, null, Date.now(), null);
    expect(readSync("funnels", null, "rs-1")).toMatchObject({ rev: 0, value: null });
    writeSync("funnels", JSON.stringify({ mine: { title: "R1" } }), null, null, Date.now(), "rs-1");
    expect(JSON.parse(readSync("funnels", null, "rs-1").value!)).toEqual({ mine: { title: "R1" } });
    expect(readSync("funnels", null, "rs-2").value).toBeNull();
    expect(JSON.parse(readSync("funnels", null, null).value!)).toEqual({ agencyPage: { title: "Agency" } });
  });

  it("a stale revision in one workspace is refused without touching another", () => {
    const out = writeSync("funnels", JSON.stringify({}), 99, null, Date.now(), "rs-1");
    expect(out.ok).toBe(false);
  });

  it("a reseller cannot take a page name the agency already uses, or a reserved word, and the agency page keeps serving", () => {
    writeSync("funnels", JSON.stringify({ clash: { title: "agency" }, agencyPage: { title: "Agency" } }), 1, null, Date.now(), null);
    const clash = writeSync("funnels", JSON.stringify({ mine: { title: "R1" }, clash: { title: "reseller" } }), 1, null, Date.now(), "rs-1");
    expect(clash.ok).toBe(false);
    const reserved = writeSync("funnels", JSON.stringify({ login: { title: "x" } }), 1, null, Date.now(), "rs-1");
    expect(reserved.ok).toBe(false);
    expect((publicPage("clash").funnel as { title: string }).title).toBe("agency");
  });

  it("a refused save names every page name that is taken, so the editor can fix them in one retry", () => {
    const agency = writeSync("funnels", JSON.stringify({ demoA: { title: "agency" }, demoB: { title: "agency" } }), readSync("funnels", null, null).rev, null, Date.now(), null);
    expect(agency.ok).toBe(true); // the agency's save must really land, or nothing is "taken" below
    const out = writeSync("funnels", JSON.stringify({ mine2: { title: "R" }, demoA: { title: "r" }, demoB: { title: "r" } }), null, null, Date.now(), "rs-9");
    expect(out).toMatchObject({ ok: false, reason: "invalid" });
    const msg = (out as { error: string }).error;
    expect(msg).toContain('"demoA"');
    expect(msg).toContain('"demoB"');
    expect(msg).not.toContain('"mine2"');
  });

  it("two resellers cannot share a name; a reseller can release one and the other can take it", () => {
    const a = writeSync("funnels", JSON.stringify({ mine: { title: "R1" }, shared: { title: "R1" } }), 1, null, Date.now(), "rs-1");
    expect(a.ok).toBe(true);
    const b = writeSync("funnels", JSON.stringify({ shared: { title: "R2" } }), null, null, Date.now(), "rs-2");
    expect(b.ok).toBe(false);
    expect(workspaceOfPage("mine")).toBe("rs-1");
    expect((publicPage("mine").funnel as { title: string }).title).toBe("R1");
    const rev = readSync("funnels", null, "rs-1").rev;
    expect(writeSync("funnels", JSON.stringify({ mine: { title: "R1" } }), rev, null, Date.now(), "rs-1").ok).toBe(true); // "shared" released
    expect(writeSync("funnels", JSON.stringify({ shared: { title: "R2" } }), null, null, Date.now(), "rs-2").ok).toBe(true);
    expect(publicPage("nope")).toEqual({ funnel: null, builder: null });
  });
});

describe("pipeline / CRM", () => {
  const doc = (label: string) => ({ pipelines: [{ id: "pl1", name: label }], lanes: [], leads: [{ id: label }] });

  it("each workspace has its own CRM, starting empty", () => {
    expect(readCrm("rs-1")).toMatchObject({ rev: 0, doc: null });
    expect(writeCrm(doc("agency"), null, [], Date.now(), null)).toMatchObject({ ok: true, rev: 1 });
    expect(writeCrm(doc("r1"), null, [], Date.now(), "rs-1")).toMatchObject({ ok: true, rev: 1 });
    expect((readCrm("rs-1").doc as { leads: { id: string }[] }).leads[0].id).toBe("r1");
    expect((readCrm(null).doc as { leads: { id: string }[] }).leads[0].id).toBe("agency");
    expect(readCrm("rs-2").doc).toBeNull();
  });

  it("a lead from a reseller's page lands in that reseller's inbox, not the agency's", () => {
    const out = appendCapture({ name: "Asha", pipelineId: "pl1", sourcePageId: "f/mine" });
    expect(out.ok).toBe(true);
    expect(readInbox("rs-1")).toHaveLength(1);
    expect(readInbox(null)).toHaveLength(0);
    expect(readInbox("rs-2")).toHaveLength(0);
  });
});
