// The Prospects form also finds people on Google: the database filter no longer breaks on a space, the search providers are read correctly, and
// the whole flow (form -> operators -> Google results -> agent reads them -> LinkedIn database) works with the place enforced. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-gf-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json");
process.env.OUTREACH_STORE_PATH_RS_2 = path.join(dir, "o2.json");
process.env.OUTREACH_STORE_PATH_RS_3 = path.join(dir, "o3.json");
process.env.OUTREACH_STORE_PATH_RS_4 = path.join(dir, "o4.json");
process.env.OUTREACH_GOOGLE_SEARCHES_PER_DAY = "3";

const L = await import("../linkedin-db");
const LI = await import("../linkedin");
const S = await import("../search");
const P = await import("../serp-provider");
const G = await import("../google-find");
const { runInWorkspace } = await import("@/lib/workspace-context");

const f = (p: Partial<import("../search").Filters>) => ({ ...S.emptyFilters(), ...p });
const meter: Parameters<typeof G.googleFind>[3] = async (fn) => { try { return { ok: true, value: await fn() }; } catch (e) { return { ok: false, status: 502, error: e instanceof Error ? e.message : "x" }; } };

describe("the database filter with a space in a term", () => {
  it("never puts a space inside an or(...) value, and sends ONE or() however many groups there are (the database refuses a second one)", () => {
    const seen: string[] = [];
    const q: import("../linkedin-db").Q = { eq: () => q, in: () => q, ilike: () => q, gte: () => q, lte: () => q, or: (e) => { seen.push(e); return q; } };
    L.applyFilters(q, f({ jobTitles: ["Digital Marketer"], locations: ["New York"], skills: ["Search Engine Optimization"], company: "Acme Corp" }), "person");
    expect(seen).toHaveLength(1);
    expect(seen[0]).not.toMatch(/\s/);
    expect(seen[0].startsWith("and(or(title.ilike.*Digital*Marketer*,headline.ilike.*Digital*Marketer*),or(location.ilike.")).toBe(true);
    const one: string[] = [];
    const q1: import("../linkedin-db").Q = { eq: () => q1, in: () => q1, ilike: () => q1, gte: () => q1, lte: () => q1, or: (e) => { one.push(e); return q1; } };
    L.applyFilters(q1, f({ jobTitles: ["Marketer"] }), "person");
    expect(one).toEqual(["title.ilike.*Marketer*,headline.ilike.*Marketer*"]);
  });

  it("matches in code the same way: the words in order, anything between them", () => {
    const rec = L.buildPerson({ kind: "person", name: "Asha Rao", headline: "Digital Marketer at Acme", location: "New York, USA", url: "https://www.linkedin.com/in/asha" }, 1)!;
    expect(L.matchRecord(rec, f({ jobTitles: ["Digital Marketer"] }), "person")).toBe(true);
    expect(L.matchRecord(rec, f({ jobTitles: ["Marketer Digital"] }), "person")).toBe(false);
    expect(L.matchRecord(rec, f({ locations: ["New York"] }), "person")).toBe(true);
    expect(L.matchRecord(rec, f({ jobTitles: ["Online Marketer"] }), "person")).toBe(false);
  });
});

describe("the Google result providers", () => {
  const json = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });
  it("is set up from the server environment, preferring Google Programmable Search", () => {
    expect(P.serpProvider({} as NodeJS.ProcessEnv)).toBeNull();
    expect(P.serpProvider({ DATAFORSEO_LOGIN: "a", DATAFORSEO_PASSWORD: "b" } as unknown as NodeJS.ProcessEnv)).toBe("dataforseo");
    expect(P.serpProvider({ GOOGLE_CSE_KEY: "k", GOOGLE_CSE_CX: "c", DATAFORSEO_LOGIN: "a", DATAFORSEO_PASSWORD: "b" } as unknown as NodeJS.ProcessEnv)).toBe("google-cse");
  });

  it("reads Google Programmable Search results and asks for the right page", async () => {
    const urls: string[] = [];
    const r = await P.fetchSerp("site:linkedin.com/in/ marketer", 2, { GOOGLE_CSE_KEY: "k", GOOGLE_CSE_CX: "c" } as unknown as NodeJS.ProcessEnv, (async (u: URL) => { urls.push(String(u)); return json({ items: [{ title: "A - B | LinkedIn", snippet: "Pune · x", link: "https://www.linkedin.com/in/a" }] })(); }) as unknown as typeof fetch);
    expect(r).toMatchObject({ ok: true, provider: "google-cse", items: [{ title: "A - B | LinkedIn", snippet: "Pune · x", url: "https://www.linkedin.com/in/a" }] });
    expect(urls[0]).toContain("start=21");
    expect(urls[0]).toContain("cx=c");
  });

  it("reads DataForSEO results, keeping only the organic ones of the page asked for", async () => {
    const items = [...Array.from({ length: 12 }, (_, i) => ({ type: "organic", title: `T${i}`, description: `D${i}`, url: `https://www.linkedin.com/in/p${i}` })), { type: "people_also_ask", title: "skip", url: "https://x.test" }];
    const r = await P.fetchSerp("q", 1, { DATAFORSEO_LOGIN: "a", DATAFORSEO_PASSWORD: "b" } as unknown as NodeJS.ProcessEnv, json({ tasks: [{ status_code: 20000, result: [{ items }] }] }) as unknown as typeof fetch);
    expect(r.ok && r.items.map((x) => x.title)).toEqual(["T10", "T11"]);
  });

  it("reports a refusal or a missing set-up in plain words, and never throws", async () => {
    expect(await P.fetchSerp("q", 0, {} as NodeJS.ProcessEnv)).toMatchObject({ ok: false, error: expect.stringMatching(/isn't set up/) });
    const bad = await P.fetchSerp("q", 0, { GOOGLE_CSE_KEY: "k", GOOGLE_CSE_CX: "c" } as unknown as NodeJS.ProcessEnv, json({ error: { message: "Daily Limit Exceeded" } }, 429) as unknown as typeof fetch);
    expect(bad).toMatchObject({ ok: false, error: expect.stringMatching(/Daily Limit Exceeded/) });
    expect(await P.fetchSerp("q", 0, { GOOGLE_CSE_KEY: "k", GOOGLE_CSE_CX: "c" } as unknown as NodeJS.ProcessEnv, (async () => { throw new Error("offline"); }) as unknown as typeof fetch)).toMatchObject({ ok: false, error: expect.stringMatching(/could not be reached/) });
  });
});

describe("the form as a Google search", () => {
  it("writes the form as operators by rules", () => {
    const q = G.serpFromFilters(f({ jobTitles: ["Digital Marketer", "SEO"], levels: ["Founder"], skills: ["Canva"], locations: ["India", "Pune"], company: "Acme Corp" }));
    expect(q).toMatchObject({ intitle: '"Digital Marketer" OR SEO OR Founder', intext: "Canva", location: "India, Pune", any: '"Acme Corp"' });
    expect(S.isEmpty(f({}))).toBe(true);
  });
});

describe("finding people on Google for the form", () => {
  const items = [
    { title: "Asha Rao - Digital Marketer at Acme | LinkedIn", snippet: "Mumbai, Maharashtra, India · asha@gmail.com · +91 98765 43210", url: "https://in.linkedin.com/in/asha-rao" },
    { title: "Bob Ray - Digital Marketer | LinkedIn", snippet: "Austin, Texas, United States · Marketing", url: "https://www.linkedin.com/in/bob-ray" },
    { title: "Some blog", snippet: "Not a profile", url: "https://example.com/post" },
  ];
  const deps = (over: Partial<import("../google-find").Deps> = {}): import("../google-find").Deps => ({
    configured: () => true,
    browserOn: () => false, // these tests never open a real browser
    fetchSerp: async () => ({ ok: true, provider: "google-cse", items }),
    ask: async (_s: string, _t: string, _m?: number, payload?: unknown) => ({ json: payload ? { results: (payload as { results: { i: number }[] }).results.map((r) => ({ i: r.i, email: r.i === 0 ? "asha@gmail.com" : "" })) } : { intitle: "digital-marketer", location: "India" }, engine: "lmstudio" as const, why: "" }),
    ...over,
  });

  it("searches Google, has the agent read the results, saves only people in the place asked for, and they show in the LinkedIn database", async () => {
    await runInWorkspace("rs_1", async () => {
      const r = await G.googleFind(f({ jobTitles: ["Digital Marketer"], locations: ["India"] }), 0, true, meter, deps());
      expect(r).toMatchObject({ ok: true, skipped: false, found: 2, added: 1, filtered: 1, readBy: 2 });
      if (r.ok) expect(r.q).toContain("digital-marketer");
      const shown = await LI.search("person", f({ jobTitles: ["Digital Marketer"], locations: ["India"] }), 0);
      expect(shown.ok && shown.rows.map((x) => `${x.firstName} ${x.lastName}`)).toEqual(["Asha Rao"]);
      expect(shown.ok && shown.rows[0]).toMatchObject({ email: "asha@gmail.com", phone: "+919876543210", source: "google-serp" });
    });
  });

  it("falls back to the built-in rules when the agent gives nothing, and says nothing was searched when Google is not set up", async () => {
    await runInWorkspace("rs_1", async () => {
      const a = await G.googleFind(f({ jobTitles: ["Founder"] }), 0, true, meter, deps({ ask: async () => ({ json: null, engine: "builtin" as const, why: "off" }) }));
      expect(a).toMatchObject({ ok: true, skipped: false });
      if (a.ok) expect(a.q).toBe("site:linkedin.com/in/ intitle:Founder");
      const none = await G.googleFind(f({ jobTitles: ["Founder"] }), 0, false, meter, deps({ configured: () => false }));
      expect(none).toMatchObject({ ok: true, skipped: true, why: expect.stringMatching(/isn't set up/) });
    });
  });

  it("is not an error when Google cannot be reached, needs a filter, and stops at today's number", async () => {
    await runInWorkspace("rs_1", async () => {
      const down = await G.googleFind(f({ jobTitles: ["X"] }), 0, false, meter, deps({ fetchSerp: async () => ({ ok: false, error: "Google search could not be reached." }) }));
      expect(down).toMatchObject({ ok: true, skipped: true, why: "Google search could not be reached." });
      expect(await G.googleFind(f({}), 0, false, meter, deps())).toMatchObject({ ok: false, status: 400 });
      // limit is 3 a day: two were already used above (the first two successful searches)
      const used = P.googleUsage().used;
      for (let i = used; i < 3; i++) await G.googleFind(f({ jobTitles: ["Y"] }), 0, false, meter, deps());
      expect(await G.googleFind(f({ jobTitles: ["Y"] }), 0, false, meter, deps())).toMatchObject({ ok: true, skipped: true, why: expect.stringMatching(/3 Google searches/) });
    });
  });
});

describe("the plain-words box searches Google too", () => {
  it("writes the operators from the sentence itself, even when the filters read from it are empty, and enforces the place the filters did find", async () => {
    await runInWorkspace("rs_2", async () => {
      const asked: string[] = [];
      const items = [
        { title: "Meera Nair - Online Marketer | LinkedIn", snippet: "Kochi, Kerala, India · Freelancer · meera@gmail.com", url: "https://in.linkedin.com/in/meera-nair" },
        { title: "Tom Reed - Online Marketer | LinkedIn", snippet: "Leeds, United Kingdom · Freelancer", url: "https://www.linkedin.com/in/tom-reed" },
      ];
      const r = await G.googleFind(f({ locations: ["India"] }), 0, true, meter, {
        configured: () => true,
        fetchSerp: async () => ({ ok: true, provider: "brightdata", items }),
        ask: async (_s: string, sentence: string, _m?: number, payload?: unknown) => { if (!payload) asked.push(sentence); return { json: payload ? { results: [] } : { intitle: "online-marketer", intext: "freelancer", location: "India" }, engine: "lmstudio" as const, why: "" }; },
      }, "Freelance online marketers in India");
      expect(asked).toEqual(["Freelance online marketers in India"]); // the agent was given the sentence, not a list of filters
      expect(r).toMatchObject({ ok: true, skipped: false, found: 2, added: 1, filtered: 1 });
      if (r.ok) expect(r.q).toContain("intitle:online-marketer");
      // A sentence with no filters recognised is still searched; with neither a sentence nor a filter there is nothing to search.
      const only = await G.googleFind(f({}), 0, false, meter, { configured: () => true, fetchSerp: async () => ({ ok: true, provider: "brightdata", items: [] }) }, "Plumbers");
      expect(only).toMatchObject({ ok: true, skipped: false });
      expect(await G.googleFind(f({}), 0, false, meter, { configured: () => true }, "  ")).toMatchObject({ ok: false, status: 400 });
    });
  });
});

describe("the country Google is searched from", () => {
  const seen: (string | undefined)[] = [];
  const deps: import("../google-find").Deps = {
    configured: () => true,
    fetchSerp: async (_q, _p, country) => { seen.push(country?.gl); return { ok: true, provider: "decodo", items: [] }; },
    ask: async () => ({ json: null, engine: "builtin" as const, why: "off" }),
  };
  it("follows the phone code, else the place, and is reported with the service that answered", async () => {
    process.env.OUTREACH_GOOGLE_SEARCHES_PER_DAY = "100"; // three searches here, past the file's daily number of 3
    await runInWorkspace("rs_2", async () => {
      const a = await G.googleFind(f({ levels: ["Owner / Founder"], locations: ["Kolkata"], phoneCode: "+44" }), 0, false, meter, deps);
      const b = await G.googleFind(f({ levels: ["Owner / Founder"], locations: ["Kolkata"] }), 0, false, meter, deps);
      const c = await G.googleFind(f({ levels: ["Owner / Founder"], locations: ["Atlantis"] }), 0, false, meter, deps);
      expect(seen).toEqual(["gb", "in", undefined]);
      expect(a).toMatchObject({ ok: true, provider: "Decodo", country: "United Kingdom" });
      expect(b).toMatchObject({ country: "India" });
      expect(c).toMatchObject({ ok: true, country: "" });
      process.env.OUTREACH_GOOGLE_SEARCHES_PER_DAY = "3";
    });
  });
});

describe("writing the people found to the LinkedIn database", () => {
  const items = [{ title: "Ravi Khemka - Founder | LinkedIn", snippet: "Kolkata, West Bengal, India · Founder", url: "https://in.linkedin.com/in/ravi-khemka-db" }];
  const base = { configured: () => true, fetchSerp: async () => ({ ok: true as const, provider: "brightdata", items }), ask: async () => ({ json: null, engine: "builtin" as const, why: "off" }) };
  const fails = { ok: false as const, status: 502, error: "Saved to your list, but not to the LinkedIn database: timeout" };
  it("tries a failed write once more, and says so when it fails twice instead of dropping it", async () => {
    process.env.OUTREACH_GOOGLE_SEARCHES_PER_DAY = "100";
    await runInWorkspace("rs_2", async () => {
      let calls = 0;
      const once = await G.googleFind(f({ levels: ["Owner / Founder"], locations: ["Kolkata"] }), 0, false, meter, { ...base, captureToDatabase: async (r) => (++calls === 1 ? fails : { ok: true, backend: "doc", added: r.length, updated: 0 }) });
      expect(calls).toBe(2);
      expect(once).toMatchObject({ ok: true, dbError: "" });
      const twice = await G.googleFind(f({ levels: ["Owner / Founder"], locations: ["Kolkata"] }), 1, false, meter, { ...base, captureToDatabase: async () => fails });
      expect(twice).toMatchObject({ ok: true, dbError: fails.error });
    });
    process.env.OUTREACH_GOOGLE_SEARCHES_PER_DAY = "3";
  });
});

describe("the daily number counts queries, the agent's other wordings, and why the agent did not answer", () => {
  const items = [{ title: "Asha Rao - Developer | LinkedIn", snippet: "Kolkata, West Bengal, India · Developer", url: "https://www.linkedin.com/in/asha-rao-x" }];
  const base = (over: Partial<import("../google-find").Deps> = {}): import("../google-find").Deps => ({ configured: () => true, fetchSerp: async () => ({ ok: true, provider: "brightdata", items }), browserOn: () => false, ...over });

  it("counts a query once however many pages it reads, and a later page is not stopped by the number that query just reached", async () => {
    await runInWorkspace("rs_3", async () => {
      const limit = P.GOOGLE_SEARCH_LIMIT();
      const used = P.googleUsage().used;
      for (let i = used; i < limit - 1; i++) await G.googleFind(f({ jobTitles: ["Count" + i] }), 0, false, meter, base());
      expect(P.googleUsage().used).toBe(limit - 1);
      const first = await G.googleFind(f({ jobTitles: ["Last"] }), 0, false, meter, base());
      expect(first).toMatchObject({ ok: true, skipped: false });
      expect(P.googleUsage().used).toBe(limit); // the number is reached by this query
      const more = await G.googleFind(f({ jobTitles: ["Last"] }), 1, false, meter, base());
      expect(more).toMatchObject({ ok: true, skipped: false }); // its second page still reads
      expect(P.googleUsage().used).toBe(limit); // and is not counted again
      expect(await G.googleFind(f({ jobTitles: ["Another"] }), 0, false, meter, base())).toMatchObject({ ok: true, skipped: true, why: expect.stringMatching(/Google searches for today/) }); // a new query is
    });
  });

  it("makes the agent's alternatives variants, keeps one plan for every page, and says why the agent did not answer", async () => {
    await runInWorkspace("rs_4", async () => {
      let asked = 0;
      const ask = async (_s: string, _t: string, _m?: number, payload?: unknown) => {
        if (payload) return { json: null, engine: "builtin" as const, why: "LM Studio could not be reached." };
        asked++;
        return { json: { intitle: "developer", location: "Kolkata", alternatives: [{ intitle: "software engineer", location: "Kolkata" }] }, engine: "lmstudio" as const, why: "" };
      };
      const filters = f({ jobTitles: ["Developer"], locations: ["Kolkata"] });
      const a = await G.googleFind(filters, 0, true, meter, base({ ask, fetchSerp: async () => ({ ok: true, provider: "brightdata", items: [] }) }), "agent plan");
      const b = await G.googleFind(filters, 0, true, meter, base({ ask, fetchSerp: async () => ({ ok: true, provider: "brightdata", items }) }), "agent plan", { variant: 1 });
      expect(a).toMatchObject({ ok: true, variant: 0 });
      expect(b).toMatchObject({ ok: true, variant: 1, variantLabel: "the AI agent's other wording" });
      if (b.ok) { expect(b.q).toContain("intitle:software"); expect(b.diag.agentWhy).toBe("LM Studio could not be reached."); expect(b.found).toBe(1); }
      expect(asked).toBe(2); // asked for the query on each call; only the reading of results failed
    });
  });
});

describe("wide search by default, strict on request", () => {
  beforeAll(() => { process.env.OUTREACH_GOOGLE_SEARCHES_PER_DAY = "50"; });
  afterAll(() => { process.env.OUTREACH_GOOGLE_SEARCHES_PER_DAY = "3"; });
  const items = [{ title: "Ravi Das - Sales Manager | LinkedIn", snippet: "Kolkata, West Bengal, India · Sales", url: "https://www.linkedin.com/in/ravi-das-w" }];
  const run = (variant: number, strict: boolean, user = "rs_4") => runInWorkspace(user, () => {
    const asked: string[] = [];
    return G.googleFind(f({ jobTitles: ["Sales"], locations: ["Kolkata"], email: "@gmail.com", phoneCode: "+91" }), 0, false, meter, { configured: () => true, browserOn: () => false, fetchSerp: async (q: string) => { asked.push(q); return { ok: true, provider: "brightdata", items }; } }, "", { variant, strict }).then((r) => ({ r, asked }));
  });
  it("wide: variant 0 asks for the email and phone, variant 1 asks for title and place only, and the person is saved without an email", async () => {
    const v0 = await run(0, false);
    expect(v0.asked[0]).toContain("@gmail.com");
    const v1 = await run(1, false);
    expect(v1.asked[0]).not.toContain("@gmail.com");
    expect(v1.asked[0]).not.toContain("+91");
    expect(v1.r).toMatchObject({ ok: true, skipped: false, variantLabel: "job title and place only", found: 1 });
  });
  it("strict: every variant keeps the email and phone", async () => {
    const v1 = await run(1, true);
    expect(v1.asked[0]).toContain("@gmail.com");
    expect(v1.asked[0]).toContain("+91");
  });
});
