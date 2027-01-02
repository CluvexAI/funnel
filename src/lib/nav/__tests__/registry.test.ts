import { describe, expect, it } from "vitest";
import { APPS, appByKey, buildNavGroups, isOpenable, isUnlocked, NAV } from "../registry";

const none = { leads: 0, audits: 0 };
const flat = (facts: { leads: number; audits: number }) => buildNavGroups(facts).flatMap((g) => g.items.map((i) => i.label));

describe("registry", () => {
  it("has unique keys, ids and hrefs", () => {
    for (const field of ["key", "id"] as const) expect(new Set(APPS.map((a) => a[field])).size).toBe(APPS.length);
    const hrefs = APPS.map((a) => a.href).filter(Boolean);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("puts Tool Library right below Apps in the Platform group", () => {
    const platform = NAV.filter((n) => n.group === "Platform").map((n) => n.label);
    expect(platform.indexOf("Tool Library")).toBe(platform.indexOf("Apps") + 1);
    expect(NAV.find((n) => n.label === "Tool Library")?.href).toBe("/tool-library");
  });

  it("every sidebar entry points at a real app or route", () => {
    for (const n of NAV) {
      if (n.appKey) expect(appByKey(n.appKey), n.label).toBeDefined();
      else expect(n.href, n.label).toMatch(/^\//);
    }
  });

  it("the six former dead-ends are real top-level routes", () => {
    const routes: Record<string, string> = {
      "link-in-bio": "/link-in-bio", "digital-products": "/digital-products", "lead-finder": "/lead-finder",
      "ai-audit": "/ai-audit", "sales-pipeline": "/sales-pipeline", "record-sale": "/record-sale",
    };
    for (const [key, href] of Object.entries(routes)) expect(appByKey(key)?.href).toBe(href);
  });
});

describe("unlock chain and sidebar", () => {
  it("shows the core tools with no leads or audits", () => {
    const labels = flat(none);
    expect(labels).toEqual(expect.arrayContaining(["Lead Finder", "Link in Bio", "Digital Products", "Lead Magnet CRM", "Funnel & Website CRM", "Client Portals"]));
  });

  it("Sales Pipeline and Record Sale are always unlocked, so they open with no leads or audits", () => {
    for (const key of ["sales-pipeline", "record-sale"]) {
      const app = appByKey(key)!;
      expect(isUnlocked(app, none)).toBe(true);
      expect(isOpenable(app, none)).toBe(true);
    }
    expect(flat(none)).toEqual(expect.arrayContaining(["Sales Pipeline", "Record Sale"]));
  });

  it("AI Audit is always unlocked: its page searches for businesses itself, so it needs no lead first", () => {
    const audit = appByKey("ai-audit")!;
    expect(isUnlocked(audit, none)).toBe(true);
    expect(isOpenable(audit, none)).toBe(true);
    expect(flat(none)).toContain("AI Audit");
  });

  it("Outreach is always unlocked: it opens its page and shows in the sidebar with no leads or audits", () => {
    const outreach = appByKey("outreach")!;
    expect(isUnlocked(outreach, none)).toBe(true);
    expect(isOpenable(outreach, none)).toBe(true);
    expect(flat(none)).toContain("Outreach");
    expect(flat({ leads: 5, audits: 5 })).toContain("Outreach");
  });

  it("every sidebar link resolves to an href and no group is empty", () => {
    for (const g of buildNavGroups({ leads: 9, audits: 9 })) {
      expect(g.items.length).toBeGreaterThan(0);
      for (const i of g.items) expect(i.href).toMatch(/^\//);
    }
  });
});
