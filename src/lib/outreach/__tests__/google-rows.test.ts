// The people a Google search finds are returned as saved, so the results table shows them even when the database filters would not match.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

process.env.OUTREACH_STORE_PATH = path.join(mkdtempSync(path.join(os.tmpdir(), "outreach-rows-")), "o.json");
const G = await import("../google-find");
const { cleanFilters } = await import("../search");
const meter = (async (fn: () => Promise<unknown>) => ({ ok: true, value: await fn() })) as never;

describe("Google search rows", () => {
  it("returns the people found (place typed with a typo), in Google's order, with their saved ids", async () => {
    const items = [
      { title: "Asha Rao - Digital Marketing Head - Acme | LinkedIn", snippet: "Mumbai, Maharashtra, India · asha.rao@gmail.com · +91 98200 12345", url: "https://in.linkedin.com/in/asha-rao" },
      { title: "Ravi Shah - Founder - Shah Media | LinkedIn", snippet: "Navi Mumbai · Founder of Shah Media", url: "https://in.linkedin.com/in/ravi-shah" },
      { title: "Someone Else - Founder | LinkedIn", snippet: "Delhi, India", url: "https://in.linkedin.com/in/someone-else" },
    ];
    const r = await G.googleFind(cleanFilters({ jobTitles: ["founder"], locations: ["mombai"], phoneCode: "+91" }), 0, false, meter, {
      fetchSerp: async () => ({ ok: true, provider: "serpent", items }), provider: () => "serpent", configured: () => true, ask: async () => ({ json: null }) as never,
    });
    expect(r.ok && !r.skipped).toBe(true);
    if (!r.ok) return;
    expect(r.filtered).toBe(1); // Delhi is not Mumbai
    expect(r.rows.map((x) => x.url)).toEqual(["https://www.linkedin.com/in/asha-rao", "https://www.linkedin.com/in/ravi-shah"]);
    expect(r.rows[0]).toMatchObject({ email: "asha.rao@gmail.com", phone: "+919820012345" });
    expect(r.rows.every((x) => x.id)).toBe(true);
  });
  it("does not search Serpent again for a second page", async () => {
    const r = await G.googleFind(cleanFilters({ jobTitles: ["founder"] }), 1, false, meter, { provider: () => "serpent", configured: () => true, fetchSerp: async () => { throw new Error("must not search"); } });
    expect(r).toMatchObject({ ok: true, skipped: true, why: expect.stringMatching(/all 100/) });
  });
});
