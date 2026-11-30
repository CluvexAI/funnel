// Prospect and company search: filters, level and department read from titles, plain-language search, saved searches. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Prospect } from "../model";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-s-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json");

const S = await import("../search");
const M = await import("../model");
const C = await import("../csv");
const X = await import("../extras");
const V = await import("../service");
const { runInWorkspace } = await import("@/lib/workspace-context");

const p = (over: Partial<Prospect>): Prospect => ({ id: over.id ?? "p", listId: "l", firstName: "Ann", lastName: "Lee", email: "", emailStatus: "unknown", emailNote: "", company: "Acme", domain: "acme.test", title: "", phone: "", linkedin: "", icebreaker: "", tags: [], basis: "consent", source: "manual", addedAt: 0, ...over });

const people = [
  p({ id: "1", firstName: "Ann", lastName: "Lee", title: "Founder & CEO", company: "Smile Dental", domain: "smile.test", industry: "Dental and medical clinics", location: "Pune, India", companySize: "11-50", revenue: 500000, founded: 2012, specialities: ["Orthodontics"], skills: ["Leadership"] }),
  p({ id: "2", firstName: "Bob", lastName: "Ray", title: "Head of Marketing", company: "Acme", domain: "acme.test", industry: "Software and IT services", location: "Austin, Texas, USA", companySize: "201-500", revenue: 20000000, founded: 2005, skills: ["SEO", "Content"] }),
  p({ id: "3", firstName: "Cy", lastName: "Doe", title: "Senior Software Engineer", company: "Acme", domain: "acme.test", industry: "Software and IT services", location: "Austin, Texas, USA", companySize: "201-500", skills: ["Python"] }),
  p({ id: "4", firstName: "Di", lastName: "Fox", title: "Sales Manager", company: "Beta", domain: "beta.test", managementLevel: "Director", department: "Marketing" }),
  p({ id: "5", firstName: "Gone", lastName: "Away", title: "CEO", company: "Smile Dental", domain: "smile.test", trashedAt: 5 }),
];
const ids = (f: Partial<import("../search").Filters>) => S.searchPeople(people, { ...S.emptyFilters(), ...f }).map((x) => x.id);

describe("reading level and department from a title", () => {
  it("knows owners, C-level, VPs, directors, heads, managers, seniors, juniors and interns", () => {
    const t = (s: string) => S.inferLevel(s);
    expect([t("Co-Founder"), t("Chief Technology Officer"), t("VP of Sales"), t("Director of Ops"), t("Head of Growth"), t("Account Manager"), t("Senior Designer"), t("Junior Developer"), t("Marketing Intern"), t("Accountant"), t("")]).toEqual(["Owner / Founder", "C-level", "VP", "Director", "Head", "Manager", "Senior", "Entry-level", "Intern", "Mid-level", ""]);
    expect(S.inferDepartment("Head of Marketing")).toBe("Marketing");
    expect(S.inferDepartment("Software Engineer")).toBe("Engineering");
    expect(S.inferDepartment("Dentist")).toBe("Medical and health");
    expect(S.inferDepartment("Chief Financial Officer")).toBe("Finance");
    expect(S.inferDepartment("Gardener")).toBe("");
  });
  it("buckets an employee count into the size ranges", () => {
    expect(["8", "12", "150", "300", "800", "2,000", "9000", "abc", "11-50"].map(S.sizeBucket)).toEqual(["1-10", "11-50", "51-200", "201-500", "501-1000", "1001-5000", "5001+", "", "11-50"]);
  });
});

describe("the filters", () => {
  it("job title, level and department, with an explicit setting beating the title", () => {
    expect(ids({ jobTitles: ["marketing"] })).toEqual(["2"]);
    expect(ids({ levels: ["Owner / Founder"] })).toEqual(["1"]);
    expect(ids({ levels: ["Head", "Senior"] })).toEqual(["2", "3"]);
    expect(ids({ levels: ["Director"] })).toEqual(["4"]); // set by hand, title says Manager
    expect(ids({ departments: ["Marketing"] })).toEqual(["2", "4"]);
    expect(ids({ departments: ["Engineering"] })).toEqual(["3"]);
  });
  it("location (with US aliases), industry, size, skills and specialities", () => {
    expect(ids({ locations: ["Pune"] })).toEqual(["1"]);
    expect(ids({ locations: ["United States"] })).toEqual(["2", "3"]);
    expect(ids({ industries: ["Software and IT services"] })).toEqual(["2", "3"]);
    expect(ids({ sizes: ["11-50"] })).toEqual(["1"]);
    expect(ids({ sizes: ["201-500", "11-50"] })).toEqual(["1", "2", "3"]);
    expect(ids({ skills: ["seo"] })).toEqual(["2"]);
    expect(ids({ specialities: ["ortho"] })).toEqual(["1"]);
  });
  it("revenue and founded ranges, and records without the data never match a range", () => {
    expect(ids({ revenueFrom: 1_000_000 })).toEqual(["2"]);
    expect(ids({ revenueTo: 1_000_000 })).toEqual(["1"]);
    expect(ids({ revenueFrom: 100, revenueTo: 30_000_000 })).toEqual(["1", "2"]);
    expect(ids({ foundedFrom: 2010 })).toEqual(["1"]);
    expect(ids({ foundedTo: 2010 })).toEqual(["2"]);
  });
  it("company name or domain, first and last name, and filters together", () => {
    expect(ids({ company: "smile" })).toEqual(["1"]);
    expect(ids({ company: "www.acme.test" })).toEqual(["2", "3"]);
    expect(ids({ firstName: "bo" })).toEqual(["2"]);
    expect(ids({ lastName: "doe" })).toEqual(["3"]);
    expect(ids({ company: "acme", levels: ["Head"] })).toEqual(["2"]);
  });
  it("never returns a trashed prospect", () => {
    expect(ids({ company: "smile" })).not.toContain("5");
  });
  it("cleans untrusted filters: unknown list values are dropped, numbers checked, markup stripped", () => {
    const f = S.cleanFilters({ levels: ["C-level", "Emperor"], departments: "Sales", sizes: ["11-50", "7"], revenueFrom: "abc", foundedFrom: -5, jobTitles: ["<b>CEO</b>"], company: "<i>x</i>", industries: ["Healthcare", 5] });
    expect(f.levels).toEqual(["C-level"]);
    expect(f.departments).toEqual([]);
    expect(f.sizes).toEqual(["11-50"]);
    expect(f.revenueFrom).toBeUndefined();
    expect(f.foundedFrom).toBeUndefined();
    expect(f.jobTitles[0]).not.toContain("<");
    expect(f.industries).toEqual(["Healthcare"]);
    expect(S.isEmpty(S.cleanFilters({}))).toBe(true);
  });
});

describe("companies", () => {
  it("groups people by company and applies only company filters", () => {
    const rows = S.searchCompanies(people, S.emptyFilters());
    const acme = rows.find((r) => r.domain === "acme.test")!;
    expect(acme).toMatchObject({ name: "Acme", people: 2, industry: "Software and IT services", size: "201-500" });
    expect(rows.find((r) => r.domain === "smile.test")!.people).toBe(1); // the trashed one doesn't count
    expect(S.searchCompanies(people, { ...S.emptyFilters(), industries: ["Dental and medical clinics"] }).map((r) => r.name)).toEqual(["Smile Dental"]);
    expect(S.searchCompanies(people, { ...S.emptyFilters(), levels: ["Intern"] }).length).toBe(3); // a person-only filter is ignored here
  });
});

describe("plain-language search", () => {
  it("reads 'Founders of US companies in healthcare industry'", () => {
    const { filters, understood } = S.parseQuery("Founders of US companies in healthcare industry");
    expect(filters.levels).toEqual(["Owner / Founder"]);
    expect(filters.industries).toEqual(["Healthcare"]);
    expect(filters.locations).toEqual(["United States"]);
    expect(understood.length).toBeGreaterThanOrEqual(3);
  });
  it("reads a department, a place and a size, and says nothing for a sentence it can't read", () => {
    const a = S.parseQuery("Marketing directors in Pune with 120 employees").filters;
    expect(a.levels).toEqual(["Director"]);
    expect(a.departments).toEqual(["Marketing"]);
    expect(a.locations).toEqual(["Pune"]);
    expect(a.sizes).toEqual(["51-200"]);
    expect(S.parseQuery("blue sky thinking").understood).toEqual([]);
  });
});

describe("the stored workflow", () => {
  const cu = (r: unknown) => r as Record<string, unknown> & { ok: boolean };
  it("imports the new columns, keeps only valid dropdown values, and searches what was imported", () => {
    runInWorkspace("rs_1", () => {
      const list = cu(V.createList("Search list")).id as string;
      const csv = "Email,First Name,Company,Job Title,Industry,Management Level,Department,Employees,Revenue,Founded,Skills,Location\nann@co.test,Ann,Co,Owner,Healthcare,C-level,Management,40,\"$2,500,000\",2010,\"SEO|Sales\",Pune\nbob@d.test,Bob,D,Dev,Made up,Emperor,Nonsense,x,0,1066,,\n";
      expect(cu(V.importProspects({ listId: list, csv, basis: "consent" }))).toMatchObject({ ok: true, added: 2 });
      const r = X.runSearch("people", { industries: ["Healthcare"], sizes: ["11-50"], revenueFrom: 1_000_000, foundedFrom: 2000, skills: ["seo"], levels: ["C-level"] });
      expect(r.total).toBe(1);
      expect(r.people[0]).toMatchObject({ firstName: "Ann", location: "Pune", revenue: 2500000, companySize: "11-50", list: "Search list" });
      const bob = V.snapshot(list).prospects.find((x) => x.firstName === "Bob")!;
      expect(bob.industry).toBeUndefined();
      expect(bob.managementLevel).toBeUndefined();
      expect(bob.founded).toBeUndefined();
    });
  });
  it("saves, replaces and deletes searches, refusing an empty one", () => {
    runInWorkspace("rs_1", () => {
      expect(X.saveSearch("", "people", { levels: ["VP"] }).ok).toBe(false);
      expect(X.saveSearch("Empty", "people", {}).ok).toBe(false);
      const a = X.saveSearch("VPs", "people", { levels: ["VP"] }) as { ok: true; id: string };
      const b = X.saveSearch("vps", "companies", { industries: ["Healthcare"] }) as { ok: true; id: string };
      expect(b.id).toBe(a.id);
      expect(V.snapshot().searches).toHaveLength(1);
      expect(V.snapshot().searches[0].kind).toBe("companies");
      expect(X.deleteSearch(a.id).ok).toBe(true);
      expect(X.deleteSearch(a.id).ok).toBe(false);
    });
  });
  it("copies prospects to another list without duplicating, and sets details on chosen ones", () => {
    runInWorkspace("rs_1", () => {
      const to = cu(V.createList("Target")).id as string;
      const from = V.snapshot().lists.find((l) => l.name === "Search list")!.id;
      const ann = V.snapshot(from).prospects.find((x) => x.firstName === "Ann")!;
      expect(X.copyToList([ann.id], to)).toMatchObject({ ok: true, copied: 1, duplicates: 0 });
      expect(X.copyToList([ann.id], to)).toMatchObject({ ok: true, copied: 0 });
      expect(X.copyToList([ann.id], "nope").ok).toBe(false);
      expect(X.setDetails([ann.id], { department: "Sales", industry: "Nope", founded: 1700 })).toMatchObject({ ok: true, changed: 1 });
      expect(X.setDetails([ann.id], { industry: "Nope" }).ok).toBe(false);
      expect(V.snapshot(from).prospects.find((x) => x.id === ann.id)!.department).toBe("Sales");
    });
  });
  it("captures a LinkedIn company page with its facts, and gives those facts to people already saved at that company", () => {
    runInWorkspace("rs_1", () => {
      const list = V.snapshot().lists.find((l) => l.name === "Target")!.id;
      X.saveCaptureSettings(list, "legitimate-interest");
      X.captureProfiles([{ kind: "person", name: "Eve Ng", headline: "COO at Smile Dental", location: "Pune, India", url: "https://www.linkedin.com/in/eve-ng" }]);
      const r = X.captureProfiles([
        { kind: "company", name: "Smile Dental", url: "https://www.linkedin.com/company/smile-dental/about", website: "https://www.smile.test/home", industry: "Hospitals and Health Care", size: "11-50 employees", location: "Pune, Maharashtra", founded: 2012, specialities: "Orthodontics, Implants" },
        { kind: "company", name: "Smile Dental", url: "https://www.linkedin.com/company/smile-dental", website: "smile.test" },
        { kind: "company", name: "Not LinkedIn", url: "https://evil.test/company/x" },
      ]) as { ok: true; added: number; duplicates: number; rejected: number };
      expect(r).toMatchObject({ ok: true, added: 1, duplicates: 1, rejected: 1 });
      const all = V.snapshot(list).prospects;
      const co = all.find((x) => x.tags.includes("linkedin-company"))!;
      expect(co).toMatchObject({ company: "Smile Dental", domain: "smile.test", industry: "Healthcare", companySize: "11-50", location: "Pune, Maharashtra", founded: 2012, specialities: ["Orthodontics", "Implants"], firstName: "" });
      const eve = all.find((x) => x.firstName === "Eve")!;
      expect(eve).toMatchObject({ title: "COO", company: "Smile Dental", industry: "Healthcare", companySize: "11-50", founded: 2012, domain: "smile.test", location: "Pune, India" });
      // and the search filters now find her by company facts
      expect(X.runSearch("people", { industries: ["Healthcare"], sizes: ["11-50"], levels: ["C-level"] }).people.map((x) => x.firstName)).toContain("Eve");
      expect(X.runSearch("companies", { industries: ["Healthcare"] }).companies.map((c) => c.name)).toContain("Smile Dental");
    });
  });
  it("maps LinkedIn's industry and size wording onto the lists", () => {
    expect(["Hospitals and Health Care", "IT Services and IT Consulting", "Banking", "Something odd", ""].map(S.matchIndustry)).toEqual(["Healthcare", "Software and IT services", "Financial services", "Other", ""]);
    expect(["2-10 employees", "11-50 employees", "1,001-5,000 employees", "10,001+ employees", "1 employee", "n/a"].map(S.linkedinSize)).toEqual(["1-10", "11-50", "1001-5000", "5001+", "1-10", ""]);
    expect(M.cleanLinkedinCompany("linkedin.com/company/Acme-Co/about")).toBe("https://www.linkedin.com/company/acme-co");
    expect(M.cleanLinkedinCompany("https://evil.test/company/acme-co")).toBe("");
    expect(M.cleanLinkedinCompany("https://www.linkedin.com/company/Acme-Co/")).toBe("https://www.linkedin.com/company/acme-co");
  });
  it("the plain-language action works without AI and never charges", async () => {
    const never = (async () => { throw new Error("should not be metered"); }) as unknown as Parameters<typeof X.aiSearch>[2];
    const r = await X.aiSearch("Marketing directors in Pune", false, never);
    expect(r).toMatchObject({ ok: true, engine: "builtin" });
    expect((await X.aiSearch("  ", false, never)).ok).toBe(false);
  });
  it("imports a size given as a head count", () => {
    const m = C.mapRows(C.parseCsv("Email,Employees\na@b.test,\"1,200\"\n"));
    expect(M.cleanProspect({ ...m.rows[0] }, "l", "csv")!.companySize).toBe("1001-5000");
  });
});
