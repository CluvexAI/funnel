// Sharing a report: the link is created, the public route returns the report with who prepared it (account holder, company, website, WhatsApp, phone)
// and nothing that belongs to the reseller, a changed Branding reaches the link already sent, and turning sharing off ends it. The public route is called
// for real, as an anonymous visitor would. No network: the scan is a draft scan of a template site.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/server", async (o) => ({ ...(await o<typeof import("next/server")>()), connection: async () => {} }));

const dir = mkdtempSync(path.join(os.tmpdir(), "seo-share-"));
process.env.SEO_GEO_STORE_PATH = path.join(dir, "scans.json");
process.env.WEBSITES_STORE_PATH = path.join(dir, "sites.json");
process.env.SLUG_REGISTRY_PATH = path.join(dir, "slugs.json");
process.env.SYNC_PATH_AGENCY_BRAND = path.join(dir, "brand.json");

const store = await import("../store");
const sites = await import("@/lib/websites/store");
const sync = await import("@/lib/sync/store");
const { publicView } = await import("../public-view");
const { TEMPLATES, templateDoc } = await import("@/lib/websites/templates");
const { NextRequest } = await import("next/server");
const publicRoute = await import("@/app/api/seo-report/[slug]/route");
const { contactFromBrandText, cleanWebsite, websiteLabel, hasContactDetails } = await import("@/lib/ai-audit/contact");

const BRAND = { name: "Cluvex Digital Solutions", slug: "cluvex", contactPerson: "Tanu Mondal", phone: "98310 12129", whatsapp: "+91 98310 12130", website: "www.cluvexdigital.com" };
const setBrand = (b: Record<string, unknown>) => { const w = sync.writeSync("agency-brand", JSON.stringify(b), sync.readSync("agency-brand", null).rev); if (!w.ok) throw new Error("could not save the brand in the test"); };
const visit = async (slug: string) => {
  const res = await publicRoute.GET(new NextRequest(`http://localhost/api/seo-report/${slug}`), { params: Promise.resolve({ slug }) });
  return { status: res.status, json: (await res.json()) as { ok: boolean; report?: Record<string, unknown> & { contact?: Record<string, string> } }, headers: res.headers };
};
const finishedScan = () => {
  const s = sites.createSite({ name: "Iron Forge", doc: templateDoc(TEMPLATES[0], "Iron Forge", "pending"), source: "template", templateKey: TEMPLATES[0].key });
  const r = store.saveDraftScan(s.id);
  if (!r.ok) throw new Error("no scan");
  return r.scan;
};

describe("the contact block", () => {
  it("cleans a website address: https or http only, no credentials, nothing that is not a domain", () => {
    expect(cleanWebsite("www.cluvexdigital.com")).toBe("https://www.cluvexdigital.com");
    expect(cleanWebsite(" https://cluvexdigital.com/about ")).toBe("https://cluvexdigital.com/about");
    expect(cleanWebsite("http://shop.example.in/")).toBe("http://shop.example.in");
    for (const bad of ["javascript:alert(1)", "ftp://x.com", "https://user:pw@x.com", "localhost", "not a site", ""]) expect(cleanWebsite(bad), bad).toBe("");
    expect(websiteLabel({ company: "", person: "", whatsapp: "", phone: "", website: "https://www.cluvexdigital.com" })).toBe("cluvexdigital.com");
  });
  it("takes the account holder from the saved contact person, else from the signed-in name, and the website from Branding", () => {
    expect(contactFromBrandText(JSON.stringify(BRAND), "Someone Else")).toMatchObject({ company: "Cluvex Digital Solutions", person: "Tanu Mondal", website: "https://www.cluvexdigital.com" });
    expect(contactFromBrandText(JSON.stringify({ ...BRAND, contactPerson: "" }), "Tanu Mondal").person).toBe("Tanu Mondal");
    expect(hasContactDetails(contactFromBrandText(null, ""))).toBe(false);
    expect(hasContactDetails(contactFromBrandText(null, "Tanu"))).toBe(true);
  });
});

describe("sharing a report", () => {
  it("creates a link a stranger can open, showing the report and who prepared it, and keeping the reseller's own things private", async () => {
    setBrand(BRAND);
    const scan = finishedScan();
    const shared = store.shareScan(scan.id, "Tanu Mondal")!;
    expect(shared.slug).toMatch(/^[a-z0-9-]+$/);
    const v = await visit(shared.slug!);
    expect(v.status).toBe(200);
    expect(v.json.ok).toBe(true);
    const r = v.json.report!;
    expect(r.host).toBe(scan.host);
    expect(r.scores).toBeDefined();
    expect(r.contact).toMatchObject({ company: "Cluvex Digital Solutions", person: "Tanu Mondal", whatsapp: "+91 98310 12130", phone: "98310 12129", website: "https://www.cluvexdigital.com" });
    for (const k of ["fixes", "siteId", "siteRev", "id", "error", "auto"]) expect(r, k).not.toHaveProperty(k);
    expect(v.headers.get("x-robots-tag")).toMatch(/noindex/);
    expect((await visit("no-such-report")).status).toBe(404);
  });
  it("uses the signed-in name when no contact person is saved, and shows only what is filled in", async () => {
    setBrand({ name: "Solo Studio", slug: "solo" });
    const scan = finishedScan();
    const shared = store.shareScan(scan.id, "Asha Verma")!;
    const c = (await visit(shared.slug!)).json.report!.contact!;
    expect(c.person).toBe("Asha Verma");
    expect(c.company).toBe("Solo Studio");
    expect(c.website).toBe("");
    expect(c.phone).toBe("");
  });
  it("refreshes the contact when the link is shared again, so a change in Settings reaches a link already sent", async () => {
    setBrand(BRAND);
    const scan = finishedScan();
    const slug = store.shareScan(scan.id, "Tanu Mondal")!.slug!;
    setBrand({ ...BRAND, phone: "99999 00000", website: "www.new-site.example.com" });
    expect(store.shareScan(scan.id, "Tanu Mondal")!.slug).toBe(slug); // the same link
    const c = (await visit(slug)).json.report!.contact!;
    expect(c.phone).toBe("99999 00000");
    expect(c.website).toBe("https://www.new-site.example.com");
  });
  it("ends when sharing is turned off", async () => {
    const scan = finishedScan();
    const slug = store.shareScan(scan.id)!.slug!;
    expect((await visit(slug)).status).toBe(200);
    store.unshareScan(scan.id);
    expect((await visit(slug)).status).toBe(404);
  });
  it("shows the public view without the reseller's fixes", () => {
    const scan = finishedScan();
    const v = publicView({ ...scan, fixes: { at: 1, siteRev: 1, changes: [], guided: [], engine: "built-in", note: "" }, siteId: "site_1" });
    expect(v).not.toHaveProperty("fixes");
    expect(v).not.toHaveProperty("siteId");
  });
});
