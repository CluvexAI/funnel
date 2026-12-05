import { describe, expect, it } from "vitest";
import { fetchSerp, serpProvider } from "../serp-provider";

const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;
const json = (b: unknown, status = 200) => (async () => new Response(JSON.stringify(b), { status })) as unknown as typeof fetch;

describe("Serpent SERP provider", () => {
  it("is used first when SERPENT_API_KEY is set", () => {
    expect(serpProvider(env({ SERPENT_API_KEY: "k", GOOGLE_CSE_KEY: "a", GOOGLE_CSE_CX: "b" }))).toBe("serpent");
  });
  it("sends the key in a header and keeps the requested page's ten results", async () => {
    let url = "", key = "";
    const organic = Array.from({ length: 20 }, (_, i) => ({ title: `T${i}`, snippet: `S${i}`, url: `https://www.linkedin.com/in/p${i}` }));
    const f = (async (u: URL, init: RequestInit) => { url = String(u); key = (init.headers as Record<string, string>)["X-API-Key"]; return new Response(JSON.stringify({ success: true, results: { organic } })); }) as unknown as typeof fetch;
    const r = await fetchSerp("site:linkedin.com/in/ marketer", 1, env({ SERPENT_API_KEY: "sk_test" }), f);
    expect(key).toBe("sk_test");
    expect(url).toContain("https://apiserpent.com/api/search?"); expect(url).toContain("num=20");
    expect(r).toMatchObject({ ok: true, provider: "serpent" });
    if (r.ok) { expect(r.items).toHaveLength(10); expect(r.items[0].title).toBe("T10"); }
  });
  it("reports an API error", async () => {
    const r = await fetchSerp("q", 0, env({ SERPENT_API_KEY: "k" }), json({ success: false, code: "invalid_api_key", message: "Bad key" }, 401));
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/Serpent: Bad key/) });
  });
  it("asks for 100 results in one call when a search reads ten Google pages", async () => {
    let url = "";
    const organic = Array.from({ length: 100 }, (_, i) => ({ title: `T${i}`, snippet: "", url: `https://in.linkedin.com/in/p${i}` }));
    const f = (async (u: URL) => { url = String(u); return new Response(JSON.stringify({ success: true, results: { organic } })); }) as unknown as typeof fetch;
    const r = await fetchSerp("q", 0, env({ SERPENT_API_KEY: "k" }), f, null, 100);
    expect(url).toContain("num=100");
    expect(r.ok && r.items.length).toBe(100);
    const past = await fetchSerp("q", 1, env({ SERPENT_API_KEY: "k" }), (async () => { throw new Error("must not be called"); }) as unknown as typeof fetch, null, 100);
    expect(past).toMatchObject({ ok: true, items: [] });
  });
});
