// A reseller who stops (trial / plan ended, suspended, blocked) hands their leads and clients to the host reseller whose signup link they used.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "xfer-test-"));
const f = (n: string) => path.join(dir, n);
for (const [env, file] of [
  ["AUTH_STORE_PATH", "auth"], ["RESELLING_STORE_PATH", "reselling"], ["ADMIN_ACCESS_PATH", "access"], ["ADMIN_AUDIT_PATH", "audit"],
  ["CRM_STORE_PATH", "crm"], ["CRM_INBOX_PATH", "inbox"], ["CREDITS_STORE_PATH", "credits"], ["USAGE_STORE_PATH", "usage"],
] as const) process.env[env] = f(`${file}.json`);
afterAll(() => rmSync(dir, { recursive: true, force: true }));
vi.mock("@/lib/auth/mail", () => ({ emailConfigured: () => false, appBaseUrl: () => "http://x", escapeHtml: (s: string) => s, sendAccountEmail: async () => true }));
vi.mock("../../auth/mail", () => ({ emailConfigured: () => false, appBaseUrl: () => "http://x", escapeHtml: (s: string) => s, sendAccountEmail: async () => true }));

const { createUser } = await import("@/lib/auth/service");
const { mutateAuthDb } = await import("@/lib/auth/store");
const { readReselling, writeReselling } = await import("@/lib/reselling/store");
const crm = await import("@/lib/crm/store");
const access = await import("@/lib/admin/access");
const audit = await import("@/lib/admin/audit");
const xfer = await import("../transfer");

const HOST = "rs-host", KID = "rs-kid", TOP = "rs-top";
const DAY = 86_400_000;
const crmDoc = (tag: string, leads: { id: string; name: string }[] = []) => ({
  pipelines: [{ id: "pl1", name: `${tag} pipeline` }],
  lanes: [{ id: "ln1", pipelineId: "pl1", name: "New" }],
  leads: leads.map((l) => ({ ...l, pipelineId: "pl1", laneId: "ln1", ownerId: "u_old", agentRunStatus: "running", agentNextRunAt: 5 })),
  stageHistory: leads.map((l) => ({ id: `h_${l.id}`, leadId: l.id, fromLaneId: "ln1", toLaneId: "ln1" })),
  notes: leads.map((l) => ({ id: `n_${l.id}`, leadId: l.id, text: "called" })),
  tasks: [{ id: "t_other", leadId: "someone-else" }],
});

beforeEach(async () => {
  mutateAuthDb((db) => { db.users = []; db.sessions = []; db.emailCodes = []; });
  const now = Date.now();
  await createUser({ kind: "reseller", email: "h@x.in", name: "Host", resellerId: HOST, passwordless: true, accountState: "paid", paidUntil: now + 100 * DAY });
  await createUser({ kind: "reseller", email: "k@x.in", name: "Kid", resellerId: KID, passwordless: true, accountState: "trial", trialEndsAt: now + 5 * DAY, sponsorId: HOST });
  await createUser({ kind: "reseller", email: "t@x.in", name: "Top", resellerId: TOP, passwordless: true, accountState: "trial", trialEndsAt: now - DAY });
  const env = readReselling();
  writeReselling(JSON.stringify({
    version: 1, ledger: [],
    resellers: [{ id: "rs-root", name: "Main", status: "active" }, { id: HOST, name: "Host", status: "active", sponsorId: null }, { id: KID, name: "Kid", status: "trial", sponsorId: HOST }, { id: TOP, name: "Top", status: "trial", sponsorId: null }],
    clients: [{ id: "c1", resellerId: KID, name: "Client 1" }, { id: "c2", resellerId: KID, name: "Client 2" }, { id: "c3", resellerId: HOST, name: "Host's own" }, { id: "c4", resellerId: TOP, name: "Top's" }],
  }), env.rev);
  for (const w of [HOST, KID, TOP]) access.updateRecord(w, { hold: null });
  crm.writeCrm(crmDoc("Host"), crm.readCrm(HOST).rev, [], now, HOST);
  crm.writeCrm(crmDoc("Kid", [{ id: "L1", name: "Lead One" }, { id: "L2", name: "Lead Two" }]), crm.readCrm(KID).rev, [], now, KID);
});

const expireKid = () => mutateAuthDb((db) => { db.users.find((u) => u.resellerId === KID)!.trialEndsAt = Date.now() - DAY; });
const clientsOf = (id: string) => ((readReselling().doc as { clients: { id: string; resellerId: string }[] }).clients).filter((c) => c.resellerId === id).map((c) => c.id).sort();

describe("transfer to the host reseller", () => {
  it("moves nothing while the reseller is still in good standing", () => {
    expect(xfer.runResellerTransfers()).toEqual([]);
    expect(clientsOf(KID)).toEqual(["c1", "c2"]);
    expect((crm.readCrm(KID).doc as { leads: unknown[] }).leads).toHaveLength(2);
  });

  it("when the trial has ended, moves clients and leads (with their notes and history) to the host, and stops their follow-up", () => {
    expireKid();
    const [r] = xfer.runResellerTransfers();
    expect(r).toMatchObject({ from: KID, to: HOST, leads: 2, clients: 2 });
    expect(clientsOf(HOST)).toEqual(["c1", "c2", "c3"]);
    expect(clientsOf(KID)).toEqual([]);
    const host = crm.readCrm(HOST).doc as ReturnType<typeof crmDoc> & { leads: { id: string; pipelineId: string; laneId: string; ownerId: unknown; agentRunStatus: string }[] };
    expect(host.leads.map((l) => l.id).sort()).toEqual(["L1", "L2"]);
    expect(host.pipelines.map((p) => p.name)).toEqual(["Host pipeline", "Kid pipeline (from Kid)"]);
    const lead = host.leads[0];
    expect(host.pipelines.some((p) => p.id === lead.pipelineId)).toBe(true);
    expect(lead.pipelineId).not.toBe("pl1"); // re-keyed so it cannot clash with the host's own default pipeline
    expect(host.lanes.some((l) => l.id === lead.laneId && l.pipelineId === lead.pipelineId)).toBe(true);
    expect(lead.ownerId).toBeNull();
    expect(lead.agentRunStatus).toBe("stopped");
    expect(host.notes).toHaveLength(2);
    expect(host.stageHistory.every((h) => h.toLaneId === lead.laneId)).toBe(true);
    expect(host.tasks).toHaveLength(1); // only the host's own task: the other workspace's unrelated record was not copied
    expect((crm.readCrm(KID).doc as { leads: unknown[]; notes: unknown[] }).leads).toHaveLength(0);
    expect((crm.readCrm(KID).doc as { notes: unknown[] }).notes).toHaveLength(0);
    expect(audit.listAudit({ action: "reseller.transfer" })).toHaveLength(1);
  });

  it("is safe to repeat, and picks up a lead that arrives later", () => {
    expireKid();
    xfer.runResellerTransfers();
    expect(xfer.runResellerTransfers()).toEqual([]);
    crm.writeCrm({ ...(crm.readCrm(KID).doc as object), leads: [{ id: "L9", name: "Late", pipelineId: "pl1", laneId: "ln1" }] }, crm.readCrm(KID).rev, [], Date.now(), KID);
    expect(xfer.runResellerTransfers()[0]).toMatchObject({ leads: 1 });
    const host = crm.readCrm(HOST).doc as { leads: { id: string }[]; pipelines: unknown[] };
    expect(host.leads.map((l) => l.id).sort()).toEqual(["L1", "L2", "L9"]);
    expect(host.pipelines).toHaveLength(2); // the copied pipeline is reused, not duplicated
  });

  it("also moves form submissions still waiting in their inbox", () => {
    expireKid();
    xfer.runResellerTransfers(); // creates the host's copy of the pipeline
    crm.appendCaptureTo(KID, { name: "Waiting Lead", pipelineId: "pl1", email: "w@x.in" });
    const r = xfer.runResellerTransfers();
    expect(r[0].waiting).toBe(1);
    expect(crm.readInbox(KID)).toHaveLength(0);
    expect(crm.readInbox(HOST)[0].input).toMatchObject({ name: "Waiting Lead", pipelineId: expect.stringContaining("pl1~") });
  });

  it("moves on a block or a suspension, but not on a temporary pause", () => {
    const hold = (kind: "paused" | "blocked") => access.updateRecord(KID, { hold: { kind, reason: "t", at: 1, by: "a", prevAccountState: "trial", prevResellerStatus: "trial" } });
    mutateAuthDb((db) => { db.users.find((u) => u.resellerId === KID)!.accountState = "suspended"; });
    hold("paused");
    expect(xfer.runResellerTransfers()).toEqual([]);
    hold("blocked");
    expect(xfer.runResellerTransfers()[0]).toMatchObject({ from: KID, clients: 2 });
  });

  it("leaves a top-level reseller's data alone (no host reseller), and skips a host who has stopped, passing it up the chain", () => {
    expect(xfer.runResellerTransfers().filter((r) => r.from === TOP)).toEqual([]); // TOP's trial ended but nobody hosts them
    expect(clientsOf(TOP)).toEqual(["c4"]);
    // The host also stops: nothing to receive the data, so it stays put until someone good-standing is above.
    expireKid();
    mutateAuthDb((db) => { db.users.find((u) => u.resellerId === HOST)!.paidUntil = Date.now() - DAY; });
    expect(xfer.hostFor(KID)).toBeNull();
    expect(xfer.runResellerTransfers().filter((r) => r.from === KID)).toEqual([]);
    expect(clientsOf(KID)).toEqual(["c1", "c2"]);
  });
});

describe("transferLeads (pure)", () => {
  it("does not mutate its inputs and skips leads the host already has", () => {
    const src = crmDoc("S", [{ id: "A", name: "a" }]) as never;
    const host = { ...crmDoc("H", [{ id: "A", name: "a" }]) } as never;
    const copy = JSON.stringify(src);
    const out = xfer.transferLeads(src, host, "k", "S");
    expect(JSON.stringify(src)).toBe(copy);
    expect(out.moved).toBe(0);
    expect((out.src as { leads: unknown[] }).leads).toHaveLength(0);
  });
});
