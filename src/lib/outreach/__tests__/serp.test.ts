// Google search (SERP) prospecting: the query builder with Boolean text and pagination, and the reader of a result's title and description. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-serp-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json");
process.env.OUTREACH_AI_SEARCHES_PER_DAY = "50"; // another file may have set 1; some pools share one environment

vi.mock("../lmstudio", async (orig) => ({ ...(await orig<typeof import("../lmstudio")>()), askLmStudio: async () => ({ json: asked.json, engine: asked.json ? "lmstudio" : "builtin", why: "" }) }));
const asked: { json: Record<string, unknown> | null } = { json: null };

const S = await import("../serp");
const X = await import("../extras");
const { runInWorkspace } = await import("@/lib/workspace-context");

describe("the Google query", () => {
  it("builds the operators in the order given, with place, provider and dialling code as exact terms", () => {
    const b = S.buildQuery({ intitle: "online-marketer", intext: "freelancer", allintitle: "digital-marketer", inurl: "linkedin", allinurl: "linkedin.in", allintext: "online-digital-marketer", email: "gmail", location: "India", phone: "+91" });
    expect(b.q).toBe('site:linkedin.com/in/ intitle:online-marketer intext:freelancer allintitle:digital-marketer inurl:linkedin allinurl:linkedin.in allintext:online-digital-marketer "@gmail.com" "India" "+91"');
    expect(b.warnings.join(" ")).toMatch(/allintitle.*whole search/);
  });

  it("follows Boolean search: OR groups, AND, NOT, quotes and brackets", () => {
    expect(S.buildQuery({ intitle: "developer OR programmer" }).q).toBe("site:linkedin.com/in/ (intitle:developer OR intitle:programmer)");
    expect(S.buildQuery({ intitle: '"Head of Sales" OR (VP AND Marketing)' }).q).toBe('site:linkedin.com/in/ (intitle:"Head of Sales" OR (intitle:VP intitle:Marketing))');
    expect(S.buildQuery({ intitle: "consultant NOT freelancer" }).q).toBe("site:linkedin.com/in/ intitle:consultant -intitle:freelancer");
    expect(S.buildQuery({ any: "(sales OR marketing) AND apple NOT intern" }).q).toBe("site:linkedin.com/in/ (sales OR marketing) apple -intern");
    expect(S.buildQuery({ email: "gmail, yahoo.com" }).q).toBe('site:linkedin.com/in/ ("@gmail.com" OR "@yahoo.com")');
    expect(S.buildQuery({ any: "(sales OR marketing" }).warnings.join(" ")).toMatch(/brackets/);
  });

  it("keeps the site on LinkedIn profiles unless a real address is given, and strips operators out of values", () => {
    expect(S.buildQuery({ site: "" }).q).toBe("site:linkedin.com/in/");
    expect(S.buildQuery({ site: "https://www.linkedin.com/company/" }).q).toBe("site:linkedin.com/company/");
    expect(S.buildQuery({ site: "javascript:alert(1)" }).q).toBe("site:linkedin.com/in/");
    expect(S.buildQuery({ intitle: "site:evil.test developer" }).q).not.toContain("site:evil");
  });

  it("warns about Google's 32-word limit, and pages in tens up to the last page Google serves", () => {
    expect(S.buildQuery({ any: Array.from({ length: 40 }, (_, i) => `w${i}`).join(" ") }).warnings.join(" ")).toMatch(/32 words/);
    expect(S.googleUrl("a b", 0)).toBe("https://www.google.com/search?q=a%20b&num=10");
    // google.com/search?q= every time; spaces %20, operators readable: site:linkedin.com/in/%20marketer%20email%20%2B91
    expect(S.googleUrl("site:linkedin.com/in/ marketer email +91", 0)).toBe("https://www.google.com/search?q=site:linkedin.com/in/%20marketer%20email%20%2B91&num=10");
    expect(S.googleUrl(' site:linkedin.com/in/ (intitle:Founder OR intitle:"Owner / Founder")\r\n', 0)).toBe("https://www.google.com/search?q=site:linkedin.com/in/%20(intitle:Founder%20OR%20intitle:%22Owner%20/%20Founder%22)&num=10");
    expect(new URL(S.googleUrl("a", 0)).pathname).toBe("/search");
    expect(S.googleUrl("a", 2)).toContain("start=20");
    expect(S.googleUrl("a", 99)).toContain("start=90");
    expect(S.googleUrl("a", -3)).not.toContain("start="); // the first page has no start
  });
});

describe("reading a result's meta title and meta description", () => {
  it("takes name, job title, company, place and link from a LinkedIn result", () => {
    const r = S.parseSerpResult({ url: "https://in.linkedin.com/in/gyllian-zuniga-1a2b?trk=x", title: "Gyllian Zuniga - Software Developer at Deloitte | LinkedIn", snippet: "Chandler, Arizona, United States · Solution Analyst - Software Developer · Deloitte · My bachelors degree is from Arizona State University…" });
    expect(r).toMatchObject({ kind: "person", name: "Gyllian Zuniga", title: "Software Developer", company: "Deloitte", location: "Chandler, Arizona, United States", url: "https://www.linkedin.com/in/gyllian-zuniga-1a2b", source: "google-serp" });
    const three = S.parseSerpResult({ url: "https://www.linkedin.com/in/x-y", title: "Shadrack Mutinda - ALX Student | Python Developer - LinkedIn", snippet: "Computer Scientist | Devops | Backend Developer" });
    expect(three).toMatchObject({ name: "Shadrack Mutinda", title: "ALX Student", company: "Python Developer" });
  });

  it("keeps an email or phone number only when it is written in the public text", () => {
    const r = S.parseSerpResult({ url: "https://www.linkedin.com/in/jane", title: "Jane Roy - Digital Marketer | LinkedIn", snippet: "Mumbai, Maharashtra, India · Freelancer · Reach me: Jane.Roy@gmail.com or +91 98765 43210" });
    expect(r).toMatchObject({ email: "jane.roy@gmail.com", phone: "+919876543210", location: "Mumbai, Maharashtra, India" });
    const none = S.parseSerpResult({ url: "https://www.linkedin.com/in/jane", title: "Jane Roy - Digital Marketer | LinkedIn", snippet: "I love marketing. Call 12345." });
    expect(none).toMatchObject({ email: "", phone: "" });
  });

  it("refuses results that are not a LinkedIn profile or company page", () => {
    expect(S.parseSerpResult({ url: "https://example.com/in/jane", title: "Jane - X | LinkedIn" })).toBeNull();
    expect(S.parseSerpResult({ url: "https://www.linkedin.com/jobs/view/1", title: "Jobs | LinkedIn" })).toBeNull();
    expect(S.parseSerpResult({ url: "https://www.linkedin.com/in/", title: "LinkedIn" })).toBeNull();
    expect(S.parseSerpResult({ url: "https://www.linkedin.com/company/acme", title: "Acme Corp | LinkedIn" })).toMatchObject({ kind: "company", name: "Acme Corp" });
  });
});

describe("saving results from the extension", () => {
  it("adds people from Google results (with their public email and phone), skips repeats and non-profiles", async () => {
    await runInWorkspace("rs_1", () => {
      const sent = [
        { kind: "serp", url: "https://www.linkedin.com/in/jane", title: "Jane Roy - Digital Marketer | LinkedIn", snippet: "Pune, Maharashtra, India · jane@gmail.com · +91 98765 43210" },
        { kind: "serp", url: "https://www.linkedin.com/in/jane", title: "Jane Roy - Digital Marketer | LinkedIn", snippet: "" },
        { kind: "serp", url: "https://example.com/x", title: "Not LinkedIn" },
      ];
      const r = X.captureProfiles(sent);
      expect(r).toMatchObject({ ok: true, added: 1, duplicates: 1, rejected: 1 });
      if (r.ok) expect(r.records[0]).toMatchObject({ email: "jane@gmail.com", phone: "+919876543210", source: "google-serp", location: "Pune, Maharashtra, India" });
    });
  });
});

describe("the LM Studio agent writes the search", () => {
  const meter: Parameters<typeof X.serpSearch>[4] = async (fn) => { try { return { ok: true, value: await fn() }; } catch (e) { return { ok: false, status: 500, error: e instanceof Error ? e.message : "x" }; } };
  it("fills the operators from a sentence, and falls back to the built-in reader when LM Studio gives nothing", async () => {
    await runInWorkspace("rs_1", async () => {
      asked.json = { intitle: "online-marketer OR digital-marketer", intext: "freelancer", email: "gmail", location: "India", phone: "+91" };
      const ai = await X.serpSearch("Freelance online marketers in India with gmail", {}, true, 1, meter);
      expect(ai).toMatchObject({ ok: true, engine: "lmstudio" });
      if (ai.ok) { expect(ai.q).toContain("(intitle:online-marketer OR intitle:digital-marketer)"); expect(ai.q).toContain('"+91"'); expect(ai.url).toContain("start=10"); }
      asked.json = null;
      const fb = await X.serpSearch("Founders in India", {}, true, 0, meter);
      expect(fb).toMatchObject({ ok: true, engine: "builtin", why: expect.stringMatching(/LM Studio agent was not available/) });
      const free = await X.serpSearch("", { intitle: "developer" }, false, 0, meter);
      expect(free).toMatchObject({ ok: true, q: "site:linkedin.com/in/ intitle:developer", engine: "none" });
    });
  });
});

describe("email, location and phone are enforced on what is saved", () => {
  const need = S.needFrom({ email: "gmail", location: "India", phone: "+91" });
  it("turns the three fields into requirements and carries them on the Google link", () => {
    expect(need).toEqual({ email: ["@gmail.com"], location: ["india"], phone: ["+91"] });
    const url = S.googleUrl("q", 1, need);
    expect(new URL(url).searchParams.get("cvx")).toBe(JSON.stringify(need));
    expect(S.googleUrl("q", 1, S.needFrom({}))).not.toContain("cvx");
  });

  it("names what a result does not show", () => {
    const full = { email: "jane@gmail.com", phone: "+919876543210", location: "Pune, Maharashtra, India" };
    expect(S.missingNeeds(full, "", need)).toEqual([]);
    expect(S.missingNeeds({ ...full, email: "jane@acme.com" }, "", need)).toEqual(["email"]);
    expect(S.missingNeeds({ ...full, phone: "+14155550123" }, "", need)).toEqual(["phone"]);
    expect(S.missingNeeds({ ...full, location: "", email: "" }, "Based in London", need)).toEqual(["email", "location"]);
    expect(S.missingNeeds({ email: "", phone: "", location: "" }, "Based in New Delhi, India", S.needFrom({ location: "India" }))).toEqual([]); // the description names the place
    expect(S.missingNeeds({ ...full, email: "" }, "", S.needFrom({}))).toEqual([]); // no requirement, nothing missing
  });

  it("saves only the results that meet them, and counts the rest as not matching", async () => {
    await runInWorkspace("rs_1", () => {
      const sent = (slug: string, snippet: string) => ({ kind: "serp", url: `https://www.linkedin.com/in/${slug}`, title: `${slug} Person - Digital Marketer | LinkedIn`, snippet, need });
      const r = X.captureProfiles([
        sent("good-one", "Mumbai, Maharashtra, India · good@gmail.com · +91 99999 11111"),
        sent("no-email", "Mumbai, Maharashtra, India · +91 99999 22222"),
        sent("wrong-place", "London, United Kingdom · w@gmail.com · +91 99999 33333"),
        sent("no-phone", "Delhi, India · np@gmail.com"),
      ]);
      expect(r).toMatchObject({ ok: true, added: 1, filtered: 3, rejected: 0 });
      if (r.ok) expect(r.records.map((x) => x.url)).toEqual(["https://www.linkedin.com/in/good-one"]);
      // A forged requirement from a browser is cleaned, never trusted as code.
      const forged = X.captureProfiles([{ kind: "serp", url: "https://www.linkedin.com/in/forged", title: "Forged Person - X | LinkedIn", snippet: "", need: { email: [{ a: 1 }, "<script>"], location: 5, phone: ["abc"] } }]);
      expect(forged).toMatchObject({ ok: true, added: 1, filtered: 0 });
    });
  });

  it("the search builder says what will be enforced, and can switch it off", async () => {
    const meter: Parameters<typeof X.serpSearch>[4] = async (fn) => ({ ok: true, value: await fn() });
    const on = await X.serpSearch("", { email: "gmail", location: "India", phone: "+91" }, false, 0, meter);
    expect(on).toMatchObject({ ok: true, need });
    if (on.ok) expect(on.url).toContain("cvx=");
    const off = await X.serpSearch("", { email: "gmail" }, false, 0, meter, false);
    expect(off).toMatchObject({ ok: true, need: null });
  });
});

describe("the LM Studio agent reads the title and description of each result", () => {
  const result = { kind: "serp", url: "https://www.linkedin.com/in/asha", title: "Asha Rao - Online Marketer | LinkedIn", snippet: "Pune, Maharashtra, India · Freelancer · write to asha.rao.marketing@gmail.com or call +91 98765 43210" };
  const ask = (rows: unknown) => async () => ({ json: rows === null ? null : { results: rows } as Record<string, unknown> });

  it("sends the results in batches of ten and attaches what it read", async () => {
    const calls: { payload: { results: { i: number }[] } }[] = [];
    const many = Array.from({ length: 23 }, (_, i) => ({ ...result, url: `https://www.linkedin.com/in/p${i}` }));
    const e = await S.enrichWithAgent(many, async (_s, _t, _m, payload) => { const p = payload as { results: { i: number }[] }; calls.push({ payload: p }); return { json: { results: p.results.map((r) => ({ i: r.i, email: "asha.rao.marketing@gmail.com" })) } }; });
    expect(calls.map((c) => c.payload.results.length)).toEqual([10, 10, 3]);
    expect(e.read).toBe(23);
    expect((e.items[22] as { ai?: { email?: string } }).ai?.email).toBe("asha.rao.marketing@gmail.com");
  });

  it("keeps only what the result's own text contains: a full email found, an invented one or a wrong number dropped", async () => {
    const good = (await S.enrichWithAgent([result], ask([{ i: 0, name: "Asha Rao", title: "Online Marketer", location: "Pune, Maharashtra, India", email: "Asha.Rao.Marketing@gmail.com", phone: "+91 98765 43210" }]))).items[0];
    expect(S.parseSerpResult(good)).toMatchObject({ email: "asha.rao.marketing@gmail.com", phone: "+919876543210", title: "Online Marketer", location: "Pune, Maharashtra, India" });
    const bad = (await S.enrichWithAgent([{ ...result, snippet: "Pune, India · Freelancer" }], ask([{ i: 0, email: "asha.rao@gmail.com", phone: "+91 11111 22222", company: "Google", name: "Someone Else" }]))).items[0];
    expect(S.parseSerpResult(bad)).toMatchObject({ email: "", phone: "", company: "", name: "Asha Rao" });
  });

  it("falls back to the built-in reader when the agent is off, errors, or answers with something unusable", async () => {
    for (const a of [ask(null), async () => { throw new Error("down"); }, ask("not a list")]) {
      const e = await S.enrichWithAgent([result], a as Parameters<typeof S.enrichWithAgent>[1]);
      expect(e.read).toBe(0);
      expect(S.parseSerpResult(e.items[0])).toMatchObject({ email: "asha.rao.marketing@gmail.com", phone: "+919876543210" });
    }
  });

  it("the email field takes only providers, and the enforced check uses the address the agent found", () => {
    const need = S.needFrom({ email: "@gmail.com, @yahoo.com" });
    expect(need.email).toEqual(["@gmail.com", "@yahoo.com"]);
    expect(S.buildQuery({ email: "@gmail.com, @yahoo.com" }).q).toBe('site:linkedin.com/in/ ("@gmail.com" OR "@yahoo.com")');
    expect(S.missingNeeds({ email: "asha@yahoo.com", phone: "", location: "" }, "", need)).toEqual([]);
    expect(S.missingNeeds({ email: "asha@acme.com", phone: "", location: "" }, "", need)).toEqual(["email"]);
  });
});

describe("country codes and specific places", () => {
  it("searches several country codes at once and keeps a number only when it starts with one of them", () => {
    expect(S.buildQuery({ phone: "+91, +1, +44" }).q).toBe('site:linkedin.com/in/ ("+91" OR "+1" OR "+44")');
    const need = S.needFrom({ phone: "+91, +1, +44" });
    expect(need.phone).toEqual(["+91", "+1", "+44"]);
    const has = (phone: string) => S.missingNeeds({ email: "", phone, location: "" }, "", need).length === 0;
    expect(has("+919876543210")).toBe(true); // India
    expect(has("+14155550123")).toBe(true); // US / Canada
    expect(has("+447911123456")).toBe(true); // UK
    expect(has("+61412345678")).toBe(false); // Australia: not asked for
    expect(has("+1")).toBe(true);
    expect(has("")).toBe(false);
    // "+1" must not match a number that merely contains a 1 after another code.
    expect(S.missingNeeds({ email: "", phone: "+919111111111", location: "" }, "", S.needFrom({ phone: "+1" }))).toEqual(["phone"]);
  });

  it("reads the numbers out of a result's description with each country code", () => {
    const read = (snippet: string) => S.parseSerpResult({ url: "https://www.linkedin.com/in/x", title: "X Person - Marketer | LinkedIn", snippet })?.phone;
    expect(read("Mumbai · +91 98765 43210")).toBe("+919876543210");
    expect(read("New York · call +1 (415) 555-0123")).toBe("+14155550123");
    expect(read("London · tel +44 7911 123456")).toBe("+447911123456");
  });

  it("a specific city, region or country each match the place in the description, and several places are alternatives", () => {
    const where = (location: string, f: string) => S.missingNeeds({ email: "", phone: "", location }, "", S.needFrom({ location: f })).length === 0;
    expect(where("Mumbai, Maharashtra, India", "Mumbai")).toBe(true);
    expect(where("Mumbai, Maharashtra, India", "Maharashtra")).toBe(true);
    expect(where("Mumbai, Maharashtra, India", "India")).toBe(true);
    expect(where("Pune, Maharashtra, India", "Mumbai")).toBe(false);
    expect(where("Pune, Maharashtra, India", "Mumbai, Pune")).toBe(true);
    expect(S.buildQuery({ location: "Mumbai, Pune" }).q).toBe('site:linkedin.com/in/ ("Mumbai" OR "Pune")');
  });
});

describe("the results table", () => {
  it("lists the people saved from Google results, with what was read from each, and leaves out people saved another way", async () => {
    const LI = await import("../linkedin");
    await runInWorkspace("rs_1", async () => {
      const sent = [
        { kind: "serp", url: "https://www.linkedin.com/in/table-one", title: "Table One - Digital Marketer at Acme | LinkedIn", snippet: "Pune, Maharashtra, India · one@gmail.com · +91 98765 43210" },
        { kind: "profile-like", name: "Plain Person", url: "https://www.linkedin.com/in/plain-person", headline: "Founder at Co" },
      ];
      const r = X.captureProfiles(sent);
      if (r.ok) await LI.captureToDatabase(r.records);
      const t = await LI.serpResults();
      expect(t.ok).toBe(true);
      if (t.ok) {
        const row = t.rows.find((x) => x.url === "https://www.linkedin.com/in/table-one");
        expect(row).toMatchObject({ name: "Table One", title: "Digital Marketer", company: "Acme", location: "Pune, Maharashtra, India", email: "one@gmail.com", phone: "+919876543210" });
        expect(t.rows.some((x) => x.url.endsWith("/plain-person"))).toBe(false);
      }
    });
  });
});
