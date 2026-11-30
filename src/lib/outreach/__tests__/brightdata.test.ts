// Bright Data for Outreach: the SERP API request and answer, the LinkedIn profile data, the key saved on the library connector, and filling in saved
// people. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-bd-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json");
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "agent-config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "agent-runs.json");
process.env.ADMIN_AUDIT_PATH = path.join(dir, "audit.json");
const was = { key: process.env.BRIGHTDATA_API_KEY, zone: process.env.BRIGHTDATA_SERP_ZONE };
delete process.env.BRIGHTDATA_API_KEY; delete process.env.BRIGHTDATA_SERP_ZONE;
afterAll(() => { for (const [k, v] of [["BRIGHTDATA_API_KEY", was.key], ["BRIGHTDATA_SERP_ZONE", was.zone]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });

const B = await import("../brightdata");
const P = await import("../serp-provider");
const LI = await import("../linkedin");
const L = await import("../linkedin-db");
const K = await import("@/lib/agents/keys");
const store = await import("@/lib/agents/store");
const { runInWorkspace } = await import("@/lib/workspace-context");

const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;
const json = (body: unknown, status = 200) => async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const admin = { id: "a1", email: "admin@example.com" };
const KEY = "bd-test-key-0000-1111";

describe("the Bright Data settings", () => {
  it("come from the environment, or from the connector saved in the library (the saved key wins)", () => {
    expect(B.brightConfig(env({}))).toBeNull();
    expect(B.brightConfig(env({ BRIGHTDATA_API_KEY: "envkey" }))).toMatchObject({ zone: "serp_api1" }); // the default zone name
    expect(B.brightConfig(env({ BRIGHTDATA_API_KEY: "envkey", BRIGHTDATA_SERP_ZONE: "serp_env" }))).toMatchObject({ key: "envkey", zone: "serp_env", dataset: B.BD_LINKEDIN_DATASET, serpDataset: B.BD_SERP_DATASET });
    const con = store.listConnectors().find((c) => c.type === "brightdata");
    expect(con).toMatchObject({ name: expect.stringMatching(/Bright Data/), secretRef: "BRIGHTDATA_API_KEY" });
    expect(K.saveConnectorWithKey({ id: con!.id, type: "brightdata", name: con!.name, secretRef: "", model: "serp_lib" , apiKey: KEY }, admin)).toMatchObject({ ok: true });
    expect(B.brightConfig(env({ BRIGHTDATA_API_KEY: "envkey" }))).toMatchObject({ key: KEY, zone: "serp_lib" });
    expect(JSON.stringify(store.listConnectors().map((c) => ({ ...c, enc: undefined })))).not.toContain(KEY); // encrypted at rest
  });
});

describe("Google results through Bright Data's Google Search scraper", () => {
  const cfg = { key: "k", zone: "", dataset: B.BD_LINKEDIN_DATASET, serpDataset: B.BD_SERP_DATASET };
  const req = { q: "site:linkedin.com/in/ marketer", page: 0, url: "https://www.google.com/search?q=a" };
  const noSleep = async () => undefined;
  const rows = [{ keyword: "x", organic: [{ link: "https://www.linkedin.com/in/a", title: "A - B | LinkedIn", description: "Pune · x" }, { title: "no link" }] }];

  it("posts the keyword to the dataset with the Bearer key, and reads the organic results", async () => {
    let sent: { url: string; init: RequestInit } | null = null;
    const r = await B.brightSerp(cfg, req, (async (url: string, init: RequestInit) => { sent = { url, init }; return json(rows)(); }) as unknown as typeof fetch, noSleep, env({}));
    expect(r).toEqual({ ok: true, items: [{ title: "A - B | LinkedIn", snippet: "Pune · x", url: "https://www.linkedin.com/in/a" }] });
    expect(sent!.url).toBe(`https://api.brightdata.com/datasets/v3/scrape?dataset_id=${B.BD_SERP_DATASET}&notify=false&include_errors=true`);
    expect((sent!.init.headers as Record<string, string>).authorization).toBe("Bearer k");
    expect(JSON.parse(String(sent!.init.body))).toEqual({ input: [{ url: "https://www.google.com/search?q=a", keyword: "", language: "", uule: "", brd_mobile: "", tbs: "", tbm: "", nfpr: "", index: "" }], limit_per_input: null }); // the search address, never just google.com
  });

  it("sends the search address of the page asked for (start= for later pages), reads rows that are each one result, and cuts Bright Data's gsessionid tail off a link", async () => {
    let body = "";
    const page2 = { ...req, page: 2, url: "https://www.google.com/search?q=a&num=10&start=20" };
    const r = await B.brightSerp(cfg, page2, (async (_u: string, init: RequestInit) => { body = String(init.body); return json([{ link: "https://www.linkedin.com/in/z&gsessionid=AbC_123-x", title: "Z - Y | LinkedIn", description: "d" }, { link: "https://example.com/p?a=1&gsessionid=keep", title: "Q", description: "d" }])(); }) as unknown as typeof fetch, noSleep, env({}));
    expect(JSON.parse(body).input[0]).toMatchObject({ url: "https://www.google.com/search?q=a&num=10&start=20", keyword: "" });
    expect(r).toMatchObject({ ok: true, items: [{ url: "https://www.linkedin.com/in/z" }, { url: "https://example.com/p?a=1&gsessionid=keep" }] }); // only a tail with no ? before it is cut
  });

  it("waits for a long collection: progress, then the snapshot", async () => {
    const seen: string[] = [];
    let polls = 0;
    const r = await B.brightSerp(cfg, req, (async (u: string) => {
      seen.push(new URL(u).pathname);
      if (u.includes("/scrape")) return json({ snapshot_id: "s1" }, 202)();
      if (u.includes("/progress/")) return json({ status: ++polls < 2 ? "running" : "ready" })();
      return json(rows)();
    }) as unknown as typeof fetch, noSleep, env({}));
    expect(r).toMatchObject({ ok: true, items: [{ url: "https://www.linkedin.com/in/a" }] });
    expect(seen).toEqual(["/datasets/v3/scrape", "/datasets/v3/progress/s1", "/datasets/v3/progress/s1", "/datasets/v3/snapshot/s1"]);
  });

  it("explains a refused key, a failed collection and an unreachable service, and tries a saved SERP zone when the scraper fails", async () => {
    expect(await B.brightSerp(cfg, req, json("", 401) as unknown as typeof fetch, noSleep, env({}))).toMatchObject({ ok: false, error: expect.stringMatching(/refused the API key/) });
    expect(await B.brightSerp(cfg, req, (async () => { throw new Error("down"); }) as unknown as typeof fetch, noSleep, env({}))).toMatchObject({ ok: false, error: expect.stringMatching(/could not be reached/) });
    const calls: string[] = [];
    const withZone = { ...cfg, zone: "serp_api1" };
    const r = await B.brightSerp(withZone, req, (async (u: string) => {
      calls.push(new URL(u).pathname);
      if (u.includes("/request")) return json("", 500)();
      return json(rows)();
    }) as unknown as typeof fetch, noSleep, env({}));
    expect(r).toMatchObject({ ok: true, items: [{ url: "https://www.linkedin.com/in/a" }] });
    expect(calls).toEqual(["/request", "/datasets/v3/scrape"]);
    // Without a zone the scraper's failure is the answer.
    expect(await B.brightSerp(cfg, req, json("", 500) as unknown as typeof fetch, noSleep, env({}))).toMatchObject({ ok: false, error: "Bright Data answered 500." });
  });

  it("sends the zone command with brd_json=1 and reads the organic results; asks for parsed_light when that is not JSON; says what it got when neither is", async () => {
    const organic = { organic: [{ link: "https://www.linkedin.com/in/asha", title: "Asha Rao - Founder | LinkedIn", description: "Pune" }] };
    const z = { ...cfg, zone: "serp_api1" };
    const sent: { url: string; init: RequestInit }[] = [];
    const ok = await B.brightSerp(z, req, (async (url: string, init: RequestInit) => { sent.push({ url, init }); return json(organic)(); }) as unknown as typeof fetch, noSleep, env({}));
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe("https://api.brightdata.com/request");
    expect((sent[0].init.headers as Record<string, string>).authorization).toBe("Bearer k");
    expect(JSON.parse(String(sent[0].init.body))).toEqual({ zone: "serp_api1", url: "https://www.google.com/search?q=a&brd_json=1", format: "raw" });
    expect(ok).toMatchObject({ ok: true, items: [{ title: "Asha Rao - Founder | LinkedIn", url: "https://www.linkedin.com/in/asha" }] });
    const bodies: string[] = [];
    const retry = await B.brightSerp(z, req, (async (_u: string, init: RequestInit) => { bodies.push(String(init.body)); return bodies.length === 1 ? new Response("") : json(organic)(); }) as unknown as typeof fetch, noSleep, env({}));
    expect(JSON.parse(bodies[1])).toEqual({ zone: "serp_api1", url: "https://www.google.com/search?q=a", format: "raw", data_format: "parsed_light" });
    expect(retry).toMatchObject({ ok: true, items: [{ url: "https://www.linkedin.com/in/asha" }] });
    // "This query recently failed ..." is shown, not hidden; a refused key says so; an answer with no results is not an error.
    const text = await B.brightSerp(z, req, (async () => new Response("This query recently failed and cannot be attempted at this time.")) as unknown as typeof fetch, noSleep, env({}));
    expect(text).toMatchObject({ ok: false, error: expect.stringContaining("recently failed") });
    expect(await B.brightSerp(z, req, json("", 401) as unknown as typeof fetch, noSleep, env({}))).toMatchObject({ ok: false, error: expect.stringMatching(/refused the API key or the zone/) });
    expect(await B.brightSerp({ ...z, zone: "serp_api1" }, req, json({ organic: [] }) as unknown as typeof fetch, noSleep, env({}))).toEqual({ ok: true, items: [] }); // no results is an answer, not an error
  });

  it("waits the 15 seconds Bright Data asks for after a failed query, then asks once more, instead of giving up", async () => {
    expect(B.retryAfterSeconds("This query recently failed and cannot be attempted at this time. Please try again later, after a minimum of 15 seconds.")).toBe(16);
    expect(B.retryAfterSeconds("a normal answer")).toBe(0);
    const waits: number[] = [];
    let n = 0;
    const r = await B.brightSerp({ ...cfg, zone: "serp_api1" }, req, (async () => (++n === 1 ? new Response("This query recently failed and cannot be attempted at this time. Please try again later, after a minimum of 15 seconds.") : json({ organic: [{ link: "https://www.linkedin.com/in/w", title: "W - X | LinkedIn", description: "d" }] })())) as unknown as typeof fetch, async (ms) => { waits.push(ms); }, env({}));
    expect(waits).toEqual([16_000]);
    expect(n).toBe(2);
    expect(r).toMatchObject({ ok: true, items: [{ url: "https://www.linkedin.com/in/w" }] });
  });

  it("asks Google for one country when BRIGHTDATA_SERP_COUNTRY is set (gl and hl), and otherwise leaves it to the zone", async () => {
    expect(B.brightConfig(env({ BRIGHTDATA_API_KEY: "k", BRIGHTDATA_SERP_COUNTRY: "IN" }))?.country).toBe("in");
    expect(B.brightConfig(env({ BRIGHTDATA_API_KEY: "k", BRIGHTDATA_SERP_COUNTRY: "india" }))?.country).toBeUndefined();
    expect(B.brightConfig(env({ BRIGHTDATA_API_KEY: "k" }))?.country).toBeUndefined();
    let body = "";
    const capture = (async (_u: string, init: RequestInit) => { body = String(init.body); return json({ organic: [{ link: "https://www.linkedin.com/in/z", title: "Z - Y | LinkedIn", description: "d" }] })(); }) as unknown as typeof fetch;
    const u = "https://www.google.com/search?q=a&num=10";
    await B.brightSerp({ ...cfg, zone: "serp_api1", country: "in" }, { ...req, url: u }, capture, noSleep, env({}));
    expect(JSON.parse(body).url).toBe(`${u}&gl=in&hl=en&brd_json=1`);
    await B.brightSerp({ ...cfg, zone: "serp_api1" }, { ...req, url: u }, capture, noSleep, env({}));
    expect(JSON.parse(body).url).toBe(`${u}&brd_json=1`);
  });

  it("is the first Google search provider as soon as a key is set (the key is enough: the zone defaults to serp_api1), and fetchSerp pages through it", async () => {
    expect(P.serpProvider(env({ BRIGHTDATA_API_KEY: "k", GOOGLE_CSE_KEY: "a", GOOGLE_CSE_CX: "b" }))).toBe("brightdata");
    let body = "";
    const out = await P.fetchSerp("site:linkedin.com/in/ marketer", 2, env({ BRIGHTDATA_API_KEY: "k" }), (async (_u: string, init: RequestInit) => { body = String(init.body); return json(rows)(); }) as unknown as typeof fetch);
    expect(out).toMatchObject({ ok: true, provider: "brightdata", items: [{ url: "https://www.linkedin.com/in/a" }] });
    const sent = JSON.parse(body) as { zone: string; url: string; format: string; data_format: string };
    expect(sent).toMatchObject({ zone: "serp_lib", format: "raw" }); // the zone saved on the connector in the test above
    expect(new URL(sent.url).searchParams.get("q")).toBe("site:linkedin.com/in/ marketer");
    expect(new URL(sent.url).searchParams.get("start")).not.toBe("0"); // page 2
  });
});

describe("LinkedIn profile data", () => {
  it("reads the fields Outreach keeps and leaves a missing one empty", () => {
    expect(B.parseProfile({ url: "https://www.linkedin.com/in/asha", name: "Asha Rao", position: "Digital Marketer", current_company_name: "Acme", city: "Pune", country_code: "IN", skills: ["SEO", { name: "Canva" }] })).toEqual({ url: "https://www.linkedin.com/in/asha", name: "Asha Rao", headline: "Digital Marketer", title: "Digital Marketer", company: "Acme", location: "Pune, IN", skills: ["SEO", "Canva"] });
    expect(B.parseProfile({ url: "https://www.linkedin.com/in/b", current_company: { name: "Co" } })).toMatchObject({ company: "Co", title: "", location: "", skills: [] });
    expect(B.parseProfile({ url: "https://www.linkedin.com/in/c", error: "dead page" })).toBeNull();
    expect(B.parseProfile(null)).toBeNull();
  });

  it("asks for up to five profile links, and says when Bright Data is still collecting", async () => {
    let body: { url: string }[] = [];
    const cfg = { key: "k", zone: "", dataset: "gd_x", serpDataset: B.BD_SERP_DATASET };
    const urls = Array.from({ length: 7 }, (_, i) => `https://www.linkedin.com/in/p${i}`);
    const r = await B.brightProfiles(cfg, [...urls, "https://example.com/in/x"], (async (u: string, init: RequestInit) => { expect(u).toContain("dataset_id=gd_x"); body = JSON.parse(String(init.body)); return json([{ url: urls[0], name: "P Zero" }])(); }) as unknown as typeof fetch);
    expect(body).toHaveLength(5);
    expect(r).toMatchObject({ ok: true, profiles: [{ name: "P Zero" }] });
    expect(await B.brightProfiles(cfg, urls, json({ snapshot_id: "s" }, 202) as unknown as typeof fetch)).toMatchObject({ ok: false, error: expect.stringMatching(/still collecting/) });
    expect(await B.brightProfiles(cfg, ["https://example.com/x"])).toMatchObject({ ok: false });
  });
});

describe("filling in saved people", () => {
  const meterOk = async (_t: string, fn: () => Promise<unknown>) => { await fn(); return { ok: true as const }; };
  it("updates job title, company, place and skills, charges once, and refuses when nothing is set up", async () => {
    await runInWorkspace("rs_1", async () => {
      process.env.BRIGHTDATA_API_KEY = ""; delete process.env.BRIGHTDATA_API_KEY;
      const con = store.listConnectors().find((c) => c.type === "brightdata")!;
      K.saveConnectorWithKey({ id: con.id, type: "brightdata", name: con.name, secretRef: "", clearKey: true }, admin);
      expect(await LI.enrich(["x"], meterOk)).toMatchObject({ ok: false, status: 422 });
      K.saveConnectorWithKey({ id: con.id, type: "brightdata", name: con.name, secretRef: "", apiKey: KEY }, admin);

      const rec = L.buildPerson({ kind: "person", name: "Asha Rao", headline: "Marketer", url: "https://www.linkedin.com/in/asha" }, 1)!;
      await LI.captureToDatabase([rec]);
      const found = await LI.search("person", { ...(await import("../search")).emptyFilters() }, 0);
      const id = found.ok ? found.rows.find((x) => x.url.endsWith("/asha"))!.id : "";
      let charged = 0;
      const r = await LI.enrich([id], async (_t, fn) => { await fn(); charged++; return { ok: true }; }, { fetchImpl: (async () => json([{ url: "https://www.linkedin.com/in/asha", name: "Asha Rao", position: "Head of Growth", current_company_name: "Acme", city: "Pune", country_code: "IN", skills: ["SEO"] }])()) as unknown as typeof fetch });
      expect(r).toMatchObject({ ok: true, updated: 1 });
      expect(charged).toBe(1);
      const after = await LI.search("person", { ...(await import("../search")).emptyFilters() }, 0);
      expect(after.ok && after.rows.find((x) => x.url.endsWith("/asha"))).toMatchObject({ title: "Head of Growth", company: "Acme", location: "Pune, IN", skills: ["SEO"] });
      // Nothing returned: nothing charged.
      charged = 0;
      expect(await LI.enrich([id], async (_t, fn) => { await fn(); charged++; return { ok: true }; }, { fetchImpl: json([]) as unknown as typeof fetch })).toMatchObject({ ok: true, updated: 0 });
      expect(charged).toBe(0);
      expect(await LI.enrich([], meterOk)).toMatchObject({ ok: false, status: 400 });
    });
  });
});

describe("when the first Google search provider fails", () => {
  it("tries the next one that is set up, and names each that failed", async () => {
    const calls: string[] = [];
    const f = (async (u: string | URL) => {
      const url = String(u);
      calls.push(url);
      if (url.includes("brightdata")) return new Response("", { status: 401 });
      if (url.includes("dataforseo")) return new Response(JSON.stringify({ tasks: [{ status_code: 40101, status_message: "Please verify your account before using the API." }] }), { status: 200 });
      return new Response(JSON.stringify({ items: [{ title: "A - B | LinkedIn", snippet: "x", link: "https://www.linkedin.com/in/a" }] }), { status: 200 });
    }) as unknown as typeof fetch;
    // Bright Data refuses, then Google Programmable Search answers.
    const ok = await P.fetchSerp("q", 0, env({ BRIGHTDATA_API_KEY: "k", BRIGHTDATA_SERP_ZONE: "z", GOOGLE_CSE_KEY: "a", GOOGLE_CSE_CX: "b", DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p" }), f);
    expect(ok).toMatchObject({ ok: true, provider: "google-cse" });
    expect(calls.map((c) => new URL(c).hostname)).toEqual(["api.brightdata.com", "api.brightdata.com", "www.googleapis.com"]); // the zone, then the Google Search scraper, then the next provider;
    // Only DataForSEO is set up and its account is unverified: the error says which service said it.
    const bad = await P.fetchSerp("q", 0, env({ DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", BRIGHTDATA_API_KEY: "" }), f);
    expect(bad).toMatchObject({ ok: false, error: expect.stringMatching(/DataForSEO: Please verify your account/) });
  });
});

describe("DataForSEO credentials", () => {
  it("come from the connector's API key box (the Base64 token or login:password), or the environment", () => {
    const con = store.listConnectors().find((c) => c.type === "seo")!;
    expect(con).toMatchObject({ name: "DataForSEO" });
    const b64 = Buffer.from("someone@example.com:pass1234").toString("base64");
    expect(P.dataForSeoAuth(env({}))).toBe("");
    expect(P.dataForSeoAuth(env({ DATAFORSEO_LOGIN: "someone@example.com", DATAFORSEO_PASSWORD: "pass1234" }))).toBe(b64);
    K.saveConnectorWithKey({ id: con.id, type: "seo", name: con.name, secretRef: con.secretRef, apiKey: b64 }, admin);
    expect(P.dataForSeoAuth(env({}))).toBe(b64);
    expect(P.serpProviders(env({ BRIGHTDATA_API_KEY: "" }))).toContain("dataforseo");
    K.saveConnectorWithKey({ id: con.id, type: "seo", name: con.name, secretRef: con.secretRef, apiKey: "someone@example.com:pass1234" }, admin);
    expect(P.dataForSeoAuth(env({}))).toBe(b64);
    K.saveConnectorWithKey({ id: con.id, type: "seo", name: con.name, secretRef: con.secretRef, clearKey: true }, admin);
  });

  it("sends the saved token as Basic auth", async () => {
    const bd = store.listConnectors().find((c) => c.type === "brightdata")!; // Bright Data comes first when it has a key, so take its key out here
    K.saveConnectorWithKey({ id: bd.id, type: "brightdata", name: bd.name, secretRef: "", clearKey: true }, admin);
    const con = store.listConnectors().find((c) => c.type === "seo")!;
    const b64 = Buffer.from("a@b.test:pw").toString("base64");
    K.saveConnectorWithKey({ id: con.id, type: "seo", name: con.name, secretRef: con.secretRef, apiKey: b64 }, admin);
    let auth = "";
    const r = await P.fetchSerp("q", 0, env({}), (async (_u: string, init: RequestInit) => { auth = (init.headers as Record<string, string>).authorization; return new Response(JSON.stringify({ tasks: [{ status_code: 20000, result: [{ items: [{ type: "organic", title: "T", description: "D", url: "https://www.linkedin.com/in/a" }] }] }] }), { status: 200 }); }) as unknown as typeof fetch);
    K.saveConnectorWithKey({ id: con.id, type: "seo", name: con.name, secretRef: con.secretRef, clearKey: true }, admin);
    expect(auth).toBe(`Basic ${b64}`);
    expect(r).toMatchObject({ ok: true, provider: "dataforseo" });
  });
});
