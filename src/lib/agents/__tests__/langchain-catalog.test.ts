import { describe, expect, it } from "vitest";
import { LC_CATALOG, convertUnits, jsonSchemaOf, runLcTool } from "../langchain-catalog";
import { findPlugin, pluginManifests } from "../plugins";

const entry = (id: string) => LC_CATALOG.find((e) => e.id === id)!;
const json = (body: unknown) => async () => new Response(JSON.stringify(body), { status: 200 });
const deps = (f: (u: string) => unknown) => ({ lookup: async () => ["93.184.216.34"], fetchImpl: (async (u: URL | string) => new Response(JSON.stringify(f(String(u))), { status: 200 })) as typeof fetch });

describe("LangChain catalog", () => {
  it("is offered as plugins marked as LangChain, with a JSON schema made from Zod", () => {
    const m = pluginManifests().filter((p) => p.source === "langchain");
    expect(m.map((p) => p.id).sort()).toEqual(LC_CATALOG.map((e) => e.id).sort());
    const s = findPlugin("lc-unit-converter")!.functions[0].inputSchema as { required: string[]; properties: Record<string, unknown> };
    expect(s.required).toEqual(["value", "from", "to"]);
    expect(Object.keys(jsonSchemaOf(entry("lc-weather").schema))).not.toContain("$schema");
  });
  it("converts units and refuses mismatched or unknown ones", () => {
    expect(convertUnits(1, "km", "m")).toBe(1000);
    expect(convertUnits(100, "c", "f")).toBe(212);
    expect(() => convertUnits(1, "kg", "m")).toThrow(/different things/);
    expect(() => convertUnits(1, "parsec", "m")).toThrow(/Units known/);
  });
  it("checks arguments with Zod before running", async () => {
    await expect(runLcTool(entry("lc-unit-converter"), { value: "x", from: "km", to: "m" }, {}, {})).rejects.toThrow(/value/);
    await expect(runLcTool(entry("lc-weather"), { city: "K" }, {}, {})).rejects.toThrow(/city/);
    expect(await runLcTool(entry("lc-unit-converter"), { value: 2, from: "km", to: "m" }, {}, {})).toBe("2 km = 2000 m");
  });
  it("counts text", async () => {
    expect(await runLcTool(entry("lc-text-stats"), { text: "One two. Three four five!" }, {}, {})).toMatch(/^5 words, 25 characters, 2 sentences/);
  });
  it("reads Wikipedia and the weather through the guarded fetch (no network)", async () => {
    const wiki = await runLcTool(entry("lc-wikipedia"), { query: "Paris" }, {}, deps((u) => u.includes("opensearch") ? ["Paris", ["Paris"]] : { extract: "Capital of France.", content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Paris" } } }));
    expect(wiki).toContain("Capital of France.");
    const none = await runLcTool(entry("lc-wikipedia"), { query: "zzzz" }, {}, deps(() => ["zzzz", []]));
    expect(none).toMatch(/No Wikipedia article/);
    const w = await runLcTool(entry("lc-weather"), { city: "Kolkata", days: 1 }, {}, deps((u) => u.includes("geocoding") ? { results: [{ name: "Kolkata", country: "India", latitude: 22, longitude: 88 }] } : { current: { temperature_2m: 30, wind_speed_10m: 5 }, daily: { time: ["2026-12-09"], temperature_2m_max: [31], temperature_2m_min: [20], precipitation_sum: [0] } }));
    expect(w).toContain("Kolkata, India: now 30°C");
    await expect(runLcTool(entry("lc-weather"), { city: "Kolkata" }, {}, { lookup: async () => ["10.0.0.1"] })).rejects.toThrow(/private/i);
    void json;
  });
});
