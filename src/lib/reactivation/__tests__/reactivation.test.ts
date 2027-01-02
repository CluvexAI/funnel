import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CrmLead } from "@/components/pipeline/types";
import { runInWorkspace } from "@/lib/workspace-context";
import { resolveAccess } from "@/lib/admin/access";
import { matchAudience } from "../audience";
import { cleanDraft, createReactivation, deleteReactivation, getReactivation, listReactivations, updateReactivation } from "../store";
import { defaultDraft, inactiveAudience, type Audience } from "../types";

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const lead = (id: string, patch: Partial<CrmLead> = {}): CrmLead => ({
  id, name: id, email: `${id}@example.com`, phone: "+91 98300 12345", createdAt: NOW - 200 * DAY, updatedAt: NOW - 120 * DAY,
  pipelineId: "p1", laneId: "l1", tagIds: [], doNotContact: false, ...patch,
} as CrmLead);

describe("audience", () => {
  const match = (leads: CrmLead[], audience: Audience = inactiveAudience(), extra = {}) => matchAudience({ leads, ...extra }, audience, ["sms", "email"], NOW);
  const ids = (r: ReturnType<typeof match>) => r.people.map((p) => p.lead.id);

  it("picks people with no activity in 90 days; a recent message counts as activity", () => {
    expect(ids(match([lead("quiet"), lead("active", { updatedAt: NOW - DAY }), lead("messaged", { lastContactedAt: NOW - DAY })]))).toEqual(["quiet"]);
  });

  it("matches nobody when there is no condition or one is unfinished", () => {
    for (const a of [{ any: [] }, { any: [[]] }, { any: [[{ field: "city", op: "is", value: "" }]] }, { any: [[{ field: "last_activity", op: "older_than", value: "" }]] }] as Audience[]) {
      expect(ids(match([lead("a")], a))).toEqual([]);
    }
  });

  it("joins conditions with AND inside a group and OR between groups", () => {
    const people = [lead("kol", { city: "Kolkata", tagIds: ["t1"] }), lead("kol2", { city: "Kolkata" }), lead("web", { origin: "form" })];
    const a: Audience = { any: [[{ field: "city", op: "is", value: "kolkata" }, { field: "tag", op: "has", value: "t1" }], [{ field: "source", op: "is", value: "form" }]] };
    expect(ids(match(people, a))).toEqual(["kol", "web"]);
  });

  it("leaves out do-not-contact, unreachable and already-contacted people, and says why", () => {
    const r = matchAudience({ leads: [lead("dnc", { doNotContact: true }), lead("none", { phone: "", email: "" }), lead("seen"), lead("ok")] }, inactiveAudience(), ["sms", "email"], NOW, new Set(["seen"]));
    expect(r.people.map((p) => p.lead.id)).toEqual(["ok"]);
    expect(r.skipped).toEqual({ do_not_contact: 1, opted_out: 0, no_address: 1, recently_contacted: 1 });
  });

  it("drops only the channel a person opted out of", () => {
    const suppression = [{ id: "x", channel: "sms" as const, value: "09830012345", identifierType: "phone" as const, reason: "opt_out" as const, at: NOW }];
    expect(match([lead("a")], inactiveAudience(), { suppression }).people[0].channels).toEqual(["email"]);
    const consentRecords = [
      { id: "1", leadId: "a", channel: "email" as const, status: "granted" as const, source: "manual" as const, at: 1, actor: "user" as const },
      { id: "2", leadId: "a", channel: "email" as const, status: "withdrawn" as const, source: "manual" as const, at: 2, actor: "lead" as const },
    ];
    const r = match([lead("a")], inactiveAudience(), { suppression, consentRecords });
    expect(r.people).toEqual([]);
    expect(r.skipped.opted_out).toBe(1);
  });
});

describe("access", () => {
  it("stays off for a reseller until an admin switches it on", () => {
    expect(resolveAccess("rs-new", "trial").tools.reactivation).toBe(false);
  });
});

describe("drafts", () => {
  let dir = "";
  const ENV = ["REACTIVATION_STORE_PATH", "REACTIVATION_STORE_PATH_RS_A", "REACTIVATION_STORE_PATH_RS_B"];
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), "reactivation-"));
    ENV.forEach((k, i) => { process.env[k] = path.join(dir, `${i}.json`); });
  });
  afterAll(() => { ENV.forEach((k) => delete process.env[k]); rmSync(dir, { recursive: true, force: true }); });

  it("keeps one reseller's drafts away from another's", () => {
    const made = runInWorkspace("rs-a", () => createReactivation(defaultDraft("Asia/Kolkata")));
    expect(made.ok).toBe(true);
    const id = made.ok ? made.item.id : "";
    runInWorkspace("rs-b", () => {
      expect(listReactivations()).toEqual([]);
      expect(getReactivation(id)).toBeNull();
      expect(updateReactivation(id, { name: "taken" })).toMatchObject({ ok: false, status: 404 });
      expect(deleteReactivation(id)).toMatchObject({ ok: false, status: 404 });
    });
    expect(listReactivations()).toEqual([]);
    runInWorkspace("rs-a", () => expect(getReactivation(id)?.name).toBe("Reactivation"));
  });

  it("saves changes, keeps what was not sent, and ignores a status from the browser", () => {
    runInWorkspace("rs-a", () => {
      const id = listReactivations()[0].id;
      const out = updateReactivation(id, { name: "Spring", status: "running" });
      expect(out).toMatchObject({ ok: true, item: { name: "Spring", status: "draft", perHour: 50 } });
      expect(out.ok && out.item.steps).toHaveLength(3);
      expect(deleteReactivation(id)).toEqual({ ok: true });
    });
  });

  it("clamps and cleans what the browser sends", () => {
    const d = cleanDraft({
      perHour: 1e9, window: { start: 600, end: 100, days: [9, 1, 1], timezone: "Nowhere/City" },
      audience: { any: [[{ field: "password", op: "is", value: "x" }], [{ field: "city", op: "drop", value: "y".repeat(999) }]] },
      steps: [{ channel: "fax", delayMin: 5000, body: "z".repeat(9999) }],
    });
    expect(d.perHour).toBe(500);
    expect(d.window).toMatchObject({ start: 600, end: 630, days: [1], timezone: "UTC" });
    expect(d.audience.any).toEqual([[{ field: "city", op: "contains", value: "y".repeat(200) }]]);
    expect(d.steps[0]).toMatchObject({ channel: "sms", delayMin: 0 });
    expect(d.steps[0].body).toHaveLength(640);
  });
});
