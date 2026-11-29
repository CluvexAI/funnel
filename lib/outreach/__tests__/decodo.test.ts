// Decodo as a Google results provider for the Outreach prospect search. No network: fetch is mocked.
import { describe, expect, it, vi } from "vitest";
import { DECODO_BASIC_URL, DECODO_BEARER_URL, decodoConfig, decodoItems, decodoSerp } from "../decodo";
import { fetchSerp, serpProviders } from "../serp-provider";

const KEY = "decodo-secret-key-0123456789abcdef";
const env = (extra: Record<string, string> = {}) => ({ DECODO_API_KEY: KEY, ...extra }) as unknown as NodeJS.ProcessEnv;
const ok = (organic: unknown[]) => new Response(JSON.stringify({ results: [{ content: { results: { results: { organic } } } }] }), { status: 200 });
const profile = { url: "https://www.linkedin.com/in/jane-doe", title: "Jane Doe - Head of Sales - Acme | LinkedIn", desc: "Head of Sales at Acme. United States.", pos: 1 };

describe("Decodo results", () => {
  it("reads the organic list, in either place, and drops rows with no link or text", () => {
    expect(decodoItems(JSON.parse(JSON.stringify({ results: [{ content: { results: { results: { organic: [profile, { url: "", title: "x" }] } } } }] })))).toEqual([{ title: profile.title, snippet: profile.desc, url: profile.url }]);
    expect(decodoItems({ results: [{ content: { results: { organic: [profile] } } }] })).toHaveLength(1);
    expect(decodoItems(null)).toEqual([]);
    expect(decodoItems({ results: "nope" })).toEqual([]);
  });

  it("is off with no key and on with one", () => {
    expect(decodoConfig({} as NodeJS.ProcessEnv)).toBeNull();
    expect(decodoConfig(env())).toMatchObject({ key: KEY });
    expect(serpProviders(env())[0]).toBe("decodo");
  });
});

describe("a Decodo search", () => {
  it("sends a Bearer key and the page, and returns the results", async () => {
    const f = vi.fn(async () => ok([profile]));
    const r = await decodoSerp({ key: KEY }, { q: "site:linkedin.com/in head of sales", page: 2 }, f as unknown as typeof fetch);
    expect(r).toMatchObject({ ok: true, items: [{ url: profile.url }] });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(DECODO_BEARER_URL);
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(String(init.body))).toMatchObject({ target: "google_search", parse: true, page_from: "3", page_count: 1 });
  });

  it("uses Basic and the other address for a user:password key", async () => {
    const f = vi.fn(async () => ok([]));
    await decodoSerp({ key: "user:pass" }, { q: "x", page: 0 }, f as unknown as typeof fetch);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(DECODO_BASIC_URL);
    expect((init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from("user:pass").toString("base64")}`);
  });

  it("sends a dashboard Basic token (Base64 of user:password) as Basic", async () => {
    const tok = Buffer.from("u123:secretpw").toString("base64");
    for (const key of [tok, `Basic ${tok}`]) {
      const f = vi.fn(async () => ok([]));
      await decodoSerp({ key }, { q: "x", page: 0 }, f as unknown as typeof fetch);
      const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe(DECODO_BASIC_URL);
      expect((init.headers as Record<string, string>).authorization).toBe(`Basic ${tok}`);
    }
  });

  it("reads DECODO_AUTH_TOKEN too", () => {
    expect(decodoConfig({ DECODO_AUTH_TOKEN: "abc" } as unknown as NodeJS.ProcessEnv)).toMatchObject({ key: "abc" });
  });

  it.each([[401, /refused the API key/], [403, /refused the API key/], [429, /too many/], [500, /answered 500/]])("reports a %i without the key", async (status, re) => {
    const r = await decodoSerp({ key: KEY }, { q: "x", page: 0 }, (async () => new Response("", { status })) as unknown as typeof fetch);
    expect(r).toMatchObject({ ok: false });
    expect(JSON.stringify(r)).toMatch(re);
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it("says it could not be reached, without the key, when the network fails", async () => {
    const r = await decodoSerp({ key: KEY }, { q: "x", page: 0 }, (async () => { throw new TypeError(`fetch failed ${KEY}`); }) as unknown as typeof fetch);
    expect(r).toEqual({ ok: false, error: "Decodo could not be reached." });
  });
});

describe("the provider chain", () => {
  it("tries Decodo first and falls back to the next provider when it is refused", async () => {
    const e = env({ DATAFORSEO_AUTH: "dGVzdDp0ZXN0" });
    const seen: string[] = [];
    const f = (async (url: string) => {
      seen.push(String(url));
      if (String(url) === DECODO_BEARER_URL) return new Response("", { status: 401 });
      return new Response(JSON.stringify({ tasks: [{ status_code: 20000, result: [{ items: [{ type: "organic", title: "T", description: "D", url: "https://www.linkedin.com/in/x" }] }] }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await fetchSerp("q", 0, e, f);
    expect(r).toMatchObject({ ok: true, provider: "dataforseo" });
    expect(seen[0]).toBe(DECODO_BEARER_URL);
  });

  it("names Decodo in the failure when it is the only provider", async () => {
    const r = await fetchSerp("q", 0, env(), (async () => new Response("", { status: 401 })) as unknown as typeof fetch);
    expect(r).toMatchObject({ ok: false });
    expect(JSON.stringify(r)).toContain("Decodo");
    expect(JSON.stringify(r)).not.toContain(KEY);
  });
});

import { itemsFrom } from "../brightdata";
describe("Bright Data results behind a Google redirect", () => {
  it("rebuilds a LinkedIn profile link from the address Google shows, and leaves the rest", () => {
    const rows = [{ organic: [
      { link: "https://www.google.com/goto?url=CAES&gsessionid=x", display_link: "https://in.linkedin.com › pradip-ghosh-27090134", title: "Pradip Ghosh - Sales", description: "Kolkata" },
      { link: "https://www.google.com/goto?url=CAES2", display_link: "110+ followers", title: "Ranjeet - Marketing", description: "Kolkata" },
      { link: "https://in.linkedin.com/in/jishnu-mukherjee-51582a216?trk=x", display_link: "x", title: "Jishnu", description: "Kolkata" },
    ] }];
    const urls = itemsFrom(rows).map((i) => i.url);
    expect(urls[0]).toBe("https://in.linkedin.com/in/pradip-ghosh-27090134");
    expect(urls[1]).toContain("google.com/goto");
    expect(urls[2]).toContain("/in/jishnu-mukherjee-51582a216");
  });
});
