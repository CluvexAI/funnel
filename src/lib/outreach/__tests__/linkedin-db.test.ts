// The LinkedIn database: the SQL filters and the in-code filters must agree, records merge sensibly, captures are saved with company facts
// shared with the people who work there, and each workspace sees only its own. Uses the document fallback; no network.
// (lib/outreach/__tests__/linkedin-live.test.ts runs the same filters against the real InsForge table when LI_LIVE=1.)
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Q } from "../linkedin-db";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-li-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json");
process.env.OUTREACH_STORE_PATH_RS_2 = path.join(dir, "o2.json");

const L = await import("../linkedin-db");
const LI = await import("../linkedin");
const X = await import("../extras");
const V = await import("../service");
const S = await import("../search");
const { runInWorkspace } = await import("@/lib/workspace-context");

const now = 1_000_000;
const person = (o: Record<string, unknown>) => L.buildPerson({ kind: "person", ...o }, now)!;
const company = (o: Record<string, unknown>) => L.buildCompany({ kind: "company", ...o }, now)!;
const f = (p: Partial<import("../search").Filters>) => ({ ...S.emptyFilters(), ...p });

const DATA = [
  person({ name: "Ann Lee", headline: "Founder & CEO at Smile Dental", location: "Pune, India", url: "https://www.linkedin.com/in/ann-lee" }),
  person({ name: "Bob Ray", headline: "Head of Marketing at Acme", location: "Austin, Texas, USA", skills: "SEO, Content", url: "https://www.linkedin.com/in/bob-ray" }),
  person({ name: "Cy Doe", headline: "Senior Software Engineer at Acme", location: "Austin, Texas, USA", skills: "Python", url: "https://www.linkedin.com/in/cy-doe" }),
  company({ name: "Smile Dental", url: "https://www.linkedin.com/company/smile-dental", website: "smile.test", industry: "Hospitals and Health Care", size: "11-50 employees", location: "Pune", founded: 2012, specialities: "Orthodontics, Implants" }),
  company({ name: "Acme", url: "https://www.linkedin.com/company/acme", website: "acme.test", industry: "IT Services and IT Consulting", size: "201-500 employees", location: "Austin, Texas, USA", founded: 2005 }),
];

/** A tiny stand-in for the database: applies the same calls the SQL builder makes to rows, so the translation can be checked. */
class FakeQ implements Q {
  constructor(public rows: ReturnType<typeof L.toRow>[]) {}
  private keep(fn: (r: ReturnType<typeof L.toRow>) => boolean) { return new FakeQ(this.rows.filter(fn)); }
  private get = (r: ReturnType<typeof L.toRow>, c: string) => (r as unknown as Record<string, unknown>)[c];
  eq(c: string, v: string) { return this.keep((r) => this.get(r, c) === v); }
  in(c: string, v: string[]) { return this.keep((r) => v.includes(String(this.get(r, c)))); }
  ilike(c: string, v: string) { const t = v.replace(/%/g, "").toLowerCase(); return this.keep((r) => String(this.get(r, c)).toLowerCase().includes(t)); }
  gte(c: string, v: number) { return this.keep((r) => this.get(r, c) !== null && Number(this.get(r, c)) >= v); }
  lte(c: string, v: number) { return this.keep((r) => this.get(r, c) !== null && Number(this.get(r, c)) <= v); }
  private orCalls = 0;
  or(expr: string) {
    if (this.orCalls++ > 0 || this.rows.length < 0) throw new Error("failed to parse filter"); // the database refuses a second or() on one query
    const alt = (list: string) => { const parts = list.split(",").map((p) => { const [col, op, ...rest] = p.split("."); return { col, op, val: rest.join(".").replace(/\*/g, "") }; }); return (r: ReturnType<typeof L.toRow>) => parts.some((p) => (p.op === "ilike" ? String(this.get(r, p.col)).toLowerCase().includes(p.val.toLowerCase()) : String(this.get(r, p.col)) === p.val)); };
    // and(or(a,b),or(c,d)): every group must match, each is a list of alternatives
    const groups = /^and\((.*)\)$/.exec(expr) ? (/^and\((.*)\)$/.exec(expr)![1].match(/or\([^)]*\)/g) ?? []).map((g) => alt(g.slice(3, -1))) : [alt(expr)];
    const next = this.keep((r) => groups.every((g) => g(r)));
    next.orCalls = this.orCalls;
    return next;
  }
}
const viaSql = (kind: "person" | "company", filters: import("../search").Filters) => L.applyFilters(new FakeQ(DATA.map((r) => L.toRow(r, "w"))), filters, kind).rows.map((r) => r.id).sort();
const viaCode = (kind: "person" | "company", filters: import("../search").Filters) => DATA.filter((r) => L.matchRecord(r, filters, kind)).map((r) => r.id).sort();

describe("records", () => {
  it("reads a person from what the extension sent, and refuses what isn't a LinkedIn profile", () => {
    const p = DATA[0];
    expect(p).toMatchObject({ kind: "person", firstName: "Ann", lastName: "Lee", title: "Founder & CEO", company: "Smile Dental", managementLevel: "Owner / Founder", department: "Management", url: "https://www.linkedin.com/in/ann-lee" });
    expect(L.buildPerson({ name: "Evil", url: "https://evil.test/in/evil" }, now)).toBeNull();
    expect(L.buildPerson({ name: "", url: "https://www.linkedin.com/in/x" }, now)).toBeNull();
    expect(L.buildCompany({ name: "X", url: "https://www.linkedin.com/in/x" }, now)).toBeNull();
  });
  it("reads a company's facts onto our lists", () => {
    expect(DATA[3]).toMatchObject({ kind: "company", domain: "smile.test", industry: "Healthcare", companySize: "11-50", founded: 2012, specialities: ["Orthodontics", "Implants"] });
    expect(DATA[4]).toMatchObject({ industry: "Software and IT services", companySize: "201-500" });
  });
  it("round-trips through a database row", () => {
    for (const r of DATA) expect(L.fromRow(L.toRow(r, "w"))).toEqual(r);
    expect(L.toRow(DATA[0], "w").revenue).toBeNull();
  });
  it("a newer capture fills blanks and keeps what it doesn't say", () => {
    const merged = L.mergeRecord(DATA[1], { ...DATA[1], location: "", headline: "", skills: ["Analytics"], updatedAt: 9, id: "other" });
    expect(merged).toMatchObject({ id: DATA[1].id, location: "Austin, Texas, USA", headline: DATA[1].headline, updatedAt: 9 });
    expect(merged.skills).toEqual(["SEO", "Content", "Analytics"]);
  });
});

describe("the SQL filters agree with the in-code filters", () => {
  const cases: [string, "person" | "company", Partial<import("../search").Filters>][] = [
    ["everyone", "person", {}], ["job title", "person", { jobTitles: ["marketing"] }], ["level", "person", { levels: ["Owner / Founder", "Head"] }],
    ["department", "person", { departments: ["Engineering"] }], ["place + alias", "person", { locations: ["United States"] }], ["short place", "person", { locations: ["us"] }],
    ["a place too short to use", "person", { locations: ["zz"] }], ["skills", "person", { skills: ["seo", "python"] }], ["company name", "person", { company: "smile" }],
    ["first + last", "person", { firstName: "bo", lastName: "ray" }], ["industry", "company", { industries: ["Healthcare"] }], ["size", "company", { sizes: ["201-500"] }],
    ["founded range", "company", { foundedFrom: 2010, foundedTo: 2015 }], ["specialities", "company", { specialities: ["implant"] }], ["domain", "company", { company: "www.acme.test" }],
    ["tricky characters", "person", { jobTitles: ["a,b),(c*"] }],
    ["title + place", "person", { jobTitles: ["marketing"], locations: ["Texas"] }], ["title + place + skills + company", "person", { jobTitles: ["engineer"], locations: ["Austin"], skills: ["python"], company: "acme" }],
  ];
  for (const [name, kind, filt] of cases) it(name, () => expect(viaSql(kind, f(filt))).toEqual(viaCode(kind, f(filt))));

  it("gives the answers the form promises", () => {
    expect(viaCode("person", f({ locations: ["us"] })).length).toBe(2);
    expect(viaCode("person", f({ locations: ["zz"] }))).toEqual([]);
    expect(viaCode("company", f({ industries: ["Healthcare"] }))).toEqual([DATA[3].id]);
  });
  it("keeps odd characters out of the filter expression", () => {
    expect(L.safeTerm("a,b),(c*%\"'")).toBe("a b c");
    expect(L.locationTerms(["US", "Pune", "zz"])).toEqual(["united states", "usa", "america", "pune", "poona"]);
  });
});

describe("saving and searching (document fallback)", () => {
  it("uses the document when InsForge isn't configured", async () => {
    expect((await L.repo()).backend).toBe("document");
  });
  it("saves a capture and searches it, per workspace", async () => {
    await runInWorkspace("rs_1", async () => {
      const r = X.captureProfiles([
        { kind: "person", name: "Eve Ng", headline: "COO at Smile Dental", location: "Pune, India", url: "https://www.linkedin.com/in/eve-ng" },
        { kind: "person", name: "Bad", url: "https://evil.test/in/x" },
      ]) as { ok: true; records: import("../linkedin-db").LiRecord[] };
      expect(r.records).toHaveLength(1); // only valid captures become records
      expect(await LI.captureToDatabase(r.records)).toMatchObject({ ok: true, backend: "document", added: 1 });
      // The company page arrives later: Eve is given its facts.
      const co = X.captureProfiles([{ kind: "company", name: "Smile Dental", url: "https://www.linkedin.com/company/smile-dental/about", website: "smile.test", industry: "Hospitals and Health Care", size: "11-50 employees", location: "Pune", founded: 2012 }]) as { ok: true; records: import("../linkedin-db").LiRecord[] };
      expect(await LI.captureToDatabase(co.records)).toMatchObject({ ok: true, added: 1 });
      const found = await LI.search("person", f({ industries: ["Healthcare"], sizes: ["11-50"], levels: ["C-level"] }), 0);
      expect(found.ok && found.rows.map((x) => x.firstName)).toEqual(["Eve"]);
      expect(found.ok && found.rows[0]).toMatchObject({ domain: "smile.test", founded: 2012 });
      expect(await LI.status()).toMatchObject({ ok: true, backend: "document", people: 1, companies: 1 });
      // capturing the same page again updates, it doesn't duplicate
      expect(await LI.captureToDatabase(r.records.map((x) => ({ ...x, id: "new-id" })))).toMatchObject({ ok: true, added: 0, updated: 1 });
      expect(await LI.status()).toMatchObject({ people: 1, companies: 1 });
    });
    await runInWorkspace("rs_2", async () => expect(await LI.status()).toMatchObject({ ok: true, people: 0, companies: 0 }));
    await runInWorkspace(null, async () => expect(await LI.status()).toMatchObject({ ok: true, people: 0, companies: 0 }));
  });

  it("a company captured first gives its facts to a person captured after", async () => {
    await runInWorkspace("rs_2", async () => {
      await LI.captureToDatabase([company({ name: "Acme", url: "https://www.linkedin.com/company/acme", website: "acme.test", industry: "Software", size: "201-500 employees", founded: 2005 })]);
      await LI.captureToDatabase([person({ name: "Bob Ray", headline: "Head of Marketing at Acme", url: "https://www.linkedin.com/in/bob-ray" })]);
      const r = await LI.search("person", f({ industries: ["Software and IT services"], sizes: ["201-500"] }), 0);
      expect(r.ok && r.rows.map((x) => x.firstName)).toEqual(["Bob"]);
    });
  });

  it("copies records into a list as prospects, once, and deletes records", async () => {
    await runInWorkspace("rs_1", async () => {
      const list = (V.createList("From the database") as { ok: true; id: string }).id;
      const all = await LI.search("person", f({}), 0);
      const ids = all.ok ? all.rows.map((x) => x.id) : [];
      expect(await LI.toList(ids, list)).toMatchObject({ ok: true, added: 1, duplicates: 0 });
      expect(await LI.toList(ids, list)).toMatchObject({ ok: true, added: 0, duplicates: 1 });
      expect(V.snapshot(list).prospects[0]).toMatchObject({ firstName: "Eve", title: "COO", industry: "Healthcare", linkedin: "https://www.linkedin.com/in/eve-ng", source: "linkedin-links" });
      expect(await LI.toList(ids, "nope")).toMatchObject({ ok: false, status: 404 });
      expect(await LI.remove(ids)).toMatchObject({ ok: true, removed: 1 });
      expect(await LI.status()).toMatchObject({ people: 0, companies: 1 });
    });
  });

  it("moves earlier LinkedIn captures from lists into the database", async () => {
    await runInWorkspace("rs_1", async () => {
      const list = (V.createList("Old captures") as { ok: true; id: string }).id;
      X.saveCaptureSettings(list, "legitimate-interest");
      X.captureProfiles([{ kind: "person", name: "Old Timer", headline: "Director at Beta", url: "https://www.linkedin.com/in/old-timer" }]);
      const out = await LI.backfill();
      expect(out).toMatchObject({ ok: true });
      const r = await LI.search("person", f({ firstName: "old" }), 0);
      expect(r.ok && r.rows[0]).toMatchObject({ lastName: "Timer", managementLevel: "Director" });
    });
  });
});
