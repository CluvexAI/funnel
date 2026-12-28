// "Find emails" for people who have a name and a company but no website: the website is looked up from the company name, an address is
// guessed there, and anyone skipped is counted with the reason. No network: the Google search and DNS are stubbed.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-fe-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");

const S = await import("../service");
const { findCompanySite, pickCompanySite, coreName } = await import("../company-site");
const { load } = await import("../store");

type SiteLookup = { site: string | null; searched: boolean; why: string };
const hit = (title: string, url: string) => ({ title, snippet: "", url });
const mx = async () => true as boolean | null;

describe("pickCompanySite", () => {
  it("strips legal endings to the name that identifies the company", () => {
    expect(coreName("Optym India Pvt. Ltd.")).toBe("optym");
    expect(coreName("Tata Consultancy Services")).toBe("tataconsultancy");
  });

  it("takes the company's own site and skips directories and social pages", () => {
    const items = [hit("Optym - LinkedIn", "https://www.linkedin.com/company/optym"), hit("Optym | Transportation software", "https://www.optym.com/about"), hit("Optym reviews", "https://www.glassdoor.com/optym")];
    expect(pickCompanySite("Optym", items)).toBe("optym.com");
  });

  it("accepts a site whose title starts with the name even when the address does not contain it", () => {
    expect(pickCompanySite("Zenith Labs", [hit("Zenith Labs - Home", "https://zl-group.in/")])).toBe("zl-group.in");
  });

  it("refuses a result that does not clearly belong to the company, and a name too short to trust", () => {
    expect(pickCompanySite("Optym", [hit("Cheap flights", "https://www.skyscanner.net/")])).toBeNull();
    expect(pickCompanySite("AB", [hit("AB", "https://ab.com/")])).toBeNull();
    expect(pickCompanySite("Optym", [])).toBeNull();
  });
});

describe("findCompanySite", () => {
  it("searches once for the company and returns its site", async () => {
    const asked: string[] = [];
    const r = await findCompanySite("Optym", { fetchSerp: async (q) => { asked.push(q); return { ok: true, provider: "serpent", items: [hit("Optym", "https://optym.com/")] }; } });
    expect(r).toEqual({ site: "optym.com", searched: true, why: "" });
    expect(asked).toEqual(["Optym official website"]);
  });

  it("reports a failed search without throwing", async () => {
    expect(await findCompanySite("Optym", { fetchSerp: async () => ({ ok: false, error: "Serpent refused the API key." }) })).toMatchObject({ site: null, searched: true });
    expect(await findCompanySite("Optym", { fetchSerp: async () => { throw new Error("boom"); } })).toMatchObject({ site: null, searched: true, why: "boom" });
  });

  it("does not search for a company with no usable name", async () => {
    expect(await findCompanySite("  ", { fetchSerp: async () => { throw new Error("must not be called"); } })).toMatchObject({ searched: false });
  });
});

describe("findEmails with a website lookup", () => {
  const listId = (S.createList("From LinkedIn") as { id: string }).id;
  S.importProspects({
    listId,
    csv: "first name,last name,company,linkedin\nAsha,Rao,Optym,https://www.linkedin.com/in/asha-rao\nVik,Shah,Nowhere Inc,https://www.linkedin.com/in/vik-shah\n,Only,Optym,https://www.linkedin.com/in/only\n",
    basis: "consent",
  });
  const all = () => load().prospects.filter((p) => p.listId === listId);
  const ids = () => all().map((p) => p.id);

  it("looks up the website, guesses there, and counts who was skipped and why", async () => {
    const asked: string[] = [];
    const siteOf = async (company: string): Promise<SiteLookup> => { asked.push(company); return company === "Optym" ? { site: "optym.com", searched: true, why: "" } : { site: null, searched: true, why: "" }; };
    const r = await S.findEmails(ids(), mx, undefined, siteOf);
    expect(asked.sort()).toEqual(["Nowhere Inc", "Optym"]);
    expect(r).toMatchObject({ ok: true, tried: 1, found: 1, sitesFound: 1 });
    expect(r.skipped).toEqual({ hasEmail: 0, noFirstName: 1, noWebsite: 1 });
    const asha = all().find((p) => p.firstName === "Asha")!;
    expect(asha.domain).toBe("optym.com");
    expect(asha.email).toBe("asha.rao@optym.com");
    expect(asha.emailStatus).toBe("guessed"); // never "valid" without a mailbox check
  });

  it("does not look anything up for people who now have an email, and reports a lookup that fails instead of crashing", async () => {
    const r = await S.findEmails(ids(), mx, undefined, async () => { throw new Error("must not search again"); });
    expect(r).toMatchObject({ ok: true, tried: 0, found: 0 });
    expect(r.siteNote).toContain("must not search again"); // Vik still has no website, so one lookup was attempted and failed
    expect(r.skipped).toEqual({ hasEmail: 1, noFirstName: 1, noWebsite: 1 });
    const onlyAsha = await S.findEmails(all().filter((p) => p.firstName === "Asha").map((p) => p.id), mx, undefined, async () => { throw new Error("must not search"); });
    expect(onlyAsha).toMatchObject({ tried: 0, found: 0, siteNote: "" });
  });

  it("says why no lookup was made when Google search is unavailable", async () => {
    const r = await S.findEmails(all().filter((p) => p.firstName === "Vik").map((p) => p.id), mx, undefined, async () => ({ site: null, searched: false, why: "Google search isn't set up on this server." }));
    expect(r).toMatchObject({ tried: 0, found: 0, siteNote: "Google search isn't set up on this server." });
    expect(r.skipped.noWebsite).toBe(1);
  });
});
