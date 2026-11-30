// A campaign's first trigger can be a saved LinkedIn search (live audience) or a file saved from that search. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-t-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json"); // every workspace a test uses needs its own temp file

const V = await import("../service");
const X = await import("../extras");
const LI = await import("../linkedin");
const L = await import("../linkedin-db");
const S = await import("../search");
const I = await import("../icp");
const { runInWorkspace } = await import("@/lib/workspace-context");

const TUE_10AM_IST = Date.UTC(2026, 10, 17, 4, 30);
const cu = (r: unknown) => r as { ok: boolean; id?: string; error?: string; status?: number; added?: number; matches?: number };
const f = (p: Partial<import("../search").Filters>) => ({ ...S.emptyFilters(), ...p });
const person = (name: string, headline: string, url: string, location = "Pune, India") => L.buildPerson({ kind: "person", name, headline, location, url }, 1)!;

describe("a saved LinkedIn search as the first trigger", () => {
  it("makes the audience list when the campaign is saved, and uses it for the campaign", () => {
    runInWorkspace("rs_1", () => {
      const sid = cu(X.saveSearch("Founders in Pune", "people", f({ levels: ["Owner / Founder"], locations: ["Pune"] }))).id as string;
      expect(cu(V.saveCampaign({ name: "Bad", trigger: { kind: "search", searchId: "nope" } })).ok).toBe(false);
      const id = cu(V.saveCampaign({ name: "Pune founders", trigger: { kind: "search", searchId: sid }, steps: [{ id: "s1", type: "linkedin", action: "connect" }] })).id as string;
      const c = V.snapshot().campaigns.find((x) => x.id === id)!;
      const audience = V.snapshot().lists.find((l) => l.name === "LinkedIn search: Founders in Pune")!;
      expect(c.trigger).toEqual({ kind: "search", searchId: sid, listId: audience.id });
      expect(c.listIds).toEqual([audience.id]);
      // saving again keeps the same audience list instead of making another
      cu(V.saveCampaign({ name: "Pune founders", trigger: { kind: "search", searchId: sid } }, id));
      expect(V.snapshot().lists.filter((l) => l.name.startsWith("LinkedIn search:"))).toHaveLength(1);
      // a second campaign on the same search gets its own list
      const id2 = cu(V.saveCampaign({ name: "Second", trigger: { kind: "search", searchId: sid } })).id as string;
      expect(V.snapshot().campaigns.find((x) => x.id === id2)!.trigger!.listId).not.toBe(audience.id);
      // choosing a plain list instead drops the search
      const plain = cu(V.createList("Plain")).id as string;
      cu(V.saveCampaign({ name: "Pune founders", trigger: null, listIds: [plain] }, id));
      const back = V.snapshot().campaigns.find((x) => x.id === id)!;
      expect(back.trigger).toBeUndefined();
      expect(back.listIds).toEqual([plain]);
    });
  });
});

describe("keeping the audience topped up", () => {
  it("brings in everyone who matches, once, never anyone the owner trashed, and new captures on the next pass", async () => {
    await runInWorkspace("rs_1", async () => {
      X.saveCaptureSettings(undefined, "legitimate-interest");
      await LI.captureToDatabase([person("Ann Lee", "Founder at Smile Dental", "https://www.linkedin.com/in/ann-lee"), person("Bob Ray", "Head of Marketing at Acme", "https://www.linkedin.com/in/bob-ray"), person("Cy Doe", "Founder & CEO at Acme", "https://www.linkedin.com/in/cy-doe", "Austin, USA")]);
      const sid = cu(X.saveSearch("Pune founders", "people", f({ levels: ["Owner / Founder"], locations: ["Pune"] }))).id as string;
      const id = cu(V.saveCampaign({ name: "Sync", trigger: { kind: "search", searchId: sid } })).id as string;
      const listId = V.snapshot().campaigns.find((x) => x.id === id)!.trigger!.listId;

      expect(await LI.syncAudience(id)).toMatchObject({ ok: true, added: 1, matches: 1 }); // Ann only: Cy is in Austin, Bob isn't a founder
      expect(V.snapshot(listId).prospects.map((p) => p.firstName)).toEqual(["Ann"]);
      expect(V.snapshot(listId).prospects[0]).toMatchObject({ basis: "legitimate-interest", linkedin: "https://www.linkedin.com/in/ann-lee", source: "linkedin-links" });
      expect(await LI.syncAudience(id)).toMatchObject({ ok: true, added: 0 }); // never twice

      V.updateProspects([V.snapshot(listId).prospects[0].id], { trash: true });
      expect(await LI.syncAudience(id)).toMatchObject({ added: 0 }); // a trashed person doesn't come back

      await LI.captureToDatabase([person("Di Fox", "Co-founder at Zed", "https://www.linkedin.com/in/di-fox")]);
      expect(await LI.syncAudience(id)).toMatchObject({ added: 1, matches: 2 });
      expect(V.snapshot(listId).prospects.map((p) => p.firstName)).toEqual(["Di"]);
    });
  });
  it("says so when the saved search was deleted, and does nothing for a campaign without a trigger", async () => {
    await runInWorkspace("rs_1", async () => {
      const sid = cu(X.saveSearch("Temporary", "people", f({ levels: ["VP"] }))).id as string;
      const id = cu(V.saveCampaign({ name: "Orphan", trigger: { kind: "search", searchId: sid } })).id as string;
      X.deleteSearch(sid);
      expect(await LI.syncAudience(id)).toMatchObject({ ok: false, status: 404 });
      const plain = cu(V.saveCampaign({ name: "Plain" })).id as string;
      expect(await LI.syncAudience(plain)).toEqual({ ok: true, added: 0, matches: 0 });
      expect(await LI.syncAudience("nope")).toEqual({ ok: true, added: 0, matches: 0 });
    });
  });
  it("counts what each saved search matches right now", async () => {
    await runInWorkspace("rs_1", async () => {
      const a = cu(X.saveSearch("All founders", "people", f({ levels: ["Owner / Founder"] }))).id as string;
      const out = await LI.searchCounts();
      expect(out.ok && out.counts[a]).toBe(3);
    });
  });
});

describe("the scheduler brings new matches in before it schedules anyone", () => {
  it("a running LinkedIn campaign on a saved search gets its audience, then to-dos for them", async () => {
    await runInWorkspace("rs_1", async () => {
      const acct = cu(V.saveLiAccount({ name: "Sam", url: "https://www.linkedin.com/in/sam" })).id as string;
      const made = I.saveIcp({ name: "Marketing heads", company: "Acme", product: "Acme Tool", description: "Acme sells a tool for marketing teams.", productDescription: "The tool saves founders and marketers a lot of time every week.", persona: { departments: ["Marketing"] } });
      if (!made.ok) throw new Error(made.error);
      const sid = made.icp.searchId;
      const id = cu(V.saveCampaign({ name: "Live", icpId: made.icp.id, trigger: { kind: "search", searchId: sid }, liAccountIds: [acct], steps: [{ id: "s1", type: "linkedin", action: "connect" }], rules: { windowStart: 0, windowEnd: 24, weekdaysOnly: false } })).id as string;
      const launched = cu(V.launchCampaign(id, TUE_10AM_IST));
      expect(launched.ok).toBe(true); // launched with an empty audience; nobody matches yet in the list
      await LI.captureToDatabase([person("Eve Ng", "Head of Marketing at Beta", "https://www.linkedin.com/in/eve-ng")]);
      const report = await V.runOutreachTick(TUE_10AM_IST + 3600000);
      expect(report.tasks).toBe(2); // Eve, and Bob who was already in the database
      expect(V.snapshot().tasks.map((t) => t.account)).toEqual(["Sam", "Sam"]);
    });
  });
});

describe("a file saved from LinkedIn search", () => {
  it("the exported CSV can be imported back as a list, with names split and nothing lost", async () => {
    await runInWorkspace("rs_1", async () => {
      const csv = await LI.exportCsv("person", f({ levels: ["Owner / Founder"] }));
      const list = cu(V.createList("From the saved file")).id as string;
      const out = cu(V.importProspects({ listId: list, csv, basis: "consent" }));
      expect(out.ok).toBe(true);
      expect(out.added).toBeGreaterThanOrEqual(2);
      const ann = V.snapshot(list).prospects.find((x) => x.linkedin.endsWith("ann-lee"));
      expect(ann).toMatchObject({ firstName: "Ann", lastName: "Lee", company: "Smile Dental", title: "Founder", basis: "consent", managementLevel: "Owner / Founder" });
    });
  });
});
