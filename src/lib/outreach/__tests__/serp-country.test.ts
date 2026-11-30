// Google is searched from the country of the search's phone code, through whichever search service is set up. No network: fetch is mocked.
import { describe, expect, it } from "vitest";
import { googleCountry } from "../dial-codes";
import { fetchSerp } from "../serp-provider";

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;
const capture = (answer: unknown) => {
  const sent: { url: string; body: string }[] = [];
  const f = (async (u: string | URL, init?: RequestInit) => { sent.push({ url: String(u), body: String(init?.body ?? "") }); return new Response(JSON.stringify(answer), { status: 200 }); }) as unknown as typeof fetch;
  return { sent, f };
};
const IN = googleCountry("+91");

describe("the country for a phone code", () => {
  it("knows India, the United States and the United Kingdom, typed in any usual way", () => {
    expect(IN).toEqual({ gl: "in", name: "India", locationCode: 2356 });
    expect(googleCountry("1")).toMatchObject({ gl: "us", locationCode: 2840 });
    expect(googleCountry("0044")).toMatchObject({ gl: "gb", locationCode: 2826 });
  });
  it("is null for an unknown or malformed code, so the service's own default is used", () => {
    expect(googleCountry("+999")).toBeNull();
    expect(googleCountry("india")).toBeNull();
    expect(googleCountry(undefined)).toBeNull();
  });
});

describe("each search service is told the country", () => {
  it("Decodo gets it as geo, over DECODO_GEO", async () => {
    const { sent, f } = capture({ results: [] });
    await fetchSerp("q", 0, env({ DECODO_API_KEY: "decodo-key-0123456789abcdef", DECODO_GEO: "United States" }), f, IN);
    expect(JSON.parse(sent[0].body).geo).toBe("India");
  });
  it("Bright Data gets gl=in on the Google address", async () => {
    const { sent, f } = capture({ organic: [{ link: "https://in.linkedin.com/in/a", title: "A - Founder", description: "Kolkata" }] });
    const r = await fetchSerp("q", 0, env({ BRIGHTDATA_API_KEY: "k" }), f, IN);
    expect(r.ok).toBe(true);
    expect(JSON.parse(sent[0].body).url).toMatch(/&gl=in&hl=en/);
  });
  it("Google Programmable Search gets gl", async () => {
    const { sent, f } = capture({ items: [] });
    await fetchSerp("q", 0, env({ GOOGLE_CSE_KEY: "a", GOOGLE_CSE_CX: "b" }), f, IN);
    expect(new URL(sent[0].url).searchParams.get("gl")).toBe("in");
  });
  it("DataForSEO gets India's location code over OUTREACH_SERP_LOCATION_CODE, and keeps that default with no country", async () => {
    const a = capture({ tasks: [{ status_code: 20000, result: [{ items: [] }] }] });
    await fetchSerp("q", 0, env({ DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", OUTREACH_SERP_LOCATION_CODE: "2826" }), a.f, IN);
    expect(JSON.parse(a.sent[0].body)[0].location_code).toBe(2356);
    const b = capture({ tasks: [{ status_code: 20000, result: [{ items: [] }] }] });
    await fetchSerp("q", 0, env({ DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", OUTREACH_SERP_LOCATION_CODE: "2826" }), b.f, null);
    expect(JSON.parse(b.sent[0].body)[0].location_code).toBe(2826);
  });
});
