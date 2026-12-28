import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

async function load() {
  vi.resetModules();
  process.env.VSL_OFFERS_STORE_PATH = join(mkdtempSync(join(tmpdir(), "vsl-starter-")), "offers.json");
  return { starter: await import("../starter"), offers: await import("../offers"), issues: await import("../issues"), script: await import("../script") };
}

describe("the starter services", () => {
  it("cover every kind of problem an audit can find, including the Google profile", async () => {
    const m = await load();
    const covered = new Set(m.starter.STARTER_SERVICES.flatMap((s) => s.solves));
    for (const t of m.issues.ISSUE_TAGS) expect(covered.has(t.key), t.key).toBe(true);
    const gmb = m.starter.STARTER_SERVICES.find((s) => s.solves.includes("gmb"))!;
    expect(gmb.howItWorks).toMatch(/address/);
    expect(gmb.howItWorks).toMatch(/hours/);
    expect(gmb.howItWorks).toMatch(/photos/);
  });

  it("are all valid services that promise nothing and name no figure the video could not back", async () => {
    const m = await load();
    for (const s of m.starter.STARTER_SERVICES) {
      expect(m.offers.cleanOffer(s).ok, s.name).toBe(true);
      const text = [s.name, s.promise, s.howItWorks, ...s.benefits].join(" ");
      expect(m.script.checkText(text, new Set()).ok, `${s.name}: ${text}`).toBe(true);
      expect(text).not.toMatch(/\d/);
    }
  });

  it("are added once, with the booking page and price the reseller gave, and the rest left alone", async () => {
    const m = await load();
    expect(m.starter.uncoveredTags().length).toBe(m.issues.ISSUE_TAGS.length);
    const first = m.starter.addStarterServices({ bookingUrl: "https://example.com/book", price: "from Rs 4,999 a month" });
    expect(first.added).toHaveLength(m.starter.STARTER_SERVICES.length);
    expect(first.error).toBeUndefined();
    expect(m.offers.listOffers().every((o) => o.bookingUrl === "https://example.com/book" && o.price === "from Rs 4,999 a month")).toBe(true);
    expect(m.starter.uncoveredTags()).toEqual([]);
    const again = m.starter.addStarterServices();
    expect(again.added).toEqual([]);
    expect(again.skipped).toHaveLength(m.starter.STARTER_SERVICES.length);
    expect(m.offers.listOffers()).toHaveLength(m.starter.STARTER_SERVICES.length);
  });

  it("keeps a service the reseller already wrote and adds only the missing ones", async () => {
    const m = await load();
    m.offers.saveOffer({ ...m.starter.STARTER_SERVICES[0], name: "Local SEO", solves: ["seo"] });
    const r = m.starter.addStarterServices();
    expect(r.skipped).toEqual(["Local SEO"]);
    expect(r.added).toHaveLength(m.starter.STARTER_SERVICES.length - 1);
  });

  it("refuses a booking link that is not https, and adds nothing", async () => {
    const m = await load();
    const r = m.starter.addStarterServices({ bookingUrl: "http://example.com" });
    expect(r.error).toMatch(/https/);
    expect(r.added).toEqual([]);
    expect(m.offers.listOffers()).toEqual([]);
  });

  it("gives each problem in an audit a service, so the video can say how it is fixed", async () => {
    const m = await load();
    m.starter.addStarterServices();
    const all = m.offers.listOffers();
    for (const t of m.issues.ISSUE_TAGS) expect(m.offers.offerFor({ tags: [t.key] }, all), t.key).not.toBeNull();
  });
});
