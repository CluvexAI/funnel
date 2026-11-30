import { afterEach, describe, expect, it, vi } from "vitest";
import { engineConfig, jobName, mapRows, readJob, searchCities, startJob } from "../engine";

const cfg = { url: "http://127.0.0.1:8080", apiKey: "" };
const ID = "123e4567-e89b-12d3-a456-426614174000";
const json = (body: unknown, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) } as Response);

afterEach(() => vi.restoreAllMocks());

describe("engineConfig", () => {
  it("is off until GMAPS_ENGINE_URL is set, and rejects non-http URLs", () => {
    expect(engineConfig({} as NodeJS.ProcessEnv)).toBeNull();
    expect(engineConfig({ GMAPS_ENGINE_URL: "file:///etc/passwd" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(engineConfig({ GMAPS_ENGINE_URL: "http://127.0.0.1:8080/" } as unknown as NodeJS.ProcessEnv)).toEqual({ url: "http://127.0.0.1:8080", apiKey: "" });
  });
});

describe("mapRows", () => {
  const row = (o = {}) => ({ place_id: "p1", title: "Sharma Dental", category: "Dentist", address: "Baner, Pune", phone: "099999 99999", website: "", review_rating: "3.8", review_count: "6", link: "https://maps/x", emails: "info@sharma.in,x@y.in", ...o });
  it("scores like the Places source and keeps the first valid email", () => {
    const [b] = mapRows([row()]);
    expect(b.opportunities).toEqual(expect.arrayContaining(["No website", "Only 6 reviews", "Rated 3.8"]));
    expect(b.email).toBe("info@sharma.in");
    expect(b.phone).toBe("099999 99999");
  });
  it("extracts street, pin code, WhatsApp and only http(s) social links", () => {
    const [b] = mapRows([row({ complete_address: JSON.stringify({ street: "80, MG Road", city: "Pune", state: "Maharashtra", postal_code: "411001" }), whatsapp: "+919999999999", instagram: "https://instagram.com/x", facebook: "javascript:alert(1)" })]);
    expect(b).toMatchObject({ street: "80, MG Road", city: "Pune", state: "Maharashtra", pinCode: "411001", whatsapp: "+919999999999", socials: { instagram: "https://instagram.com/x" } });
    expect(b.socials).not.toHaveProperty("facebook");
    expect(mapRows([row({ complete_address: "not json" })])[0].pinCode).toBeUndefined();
  });
  it("drops duplicates and rows without an id or title, and survives junk", () => {
    expect(mapRows([row(), row(), row({ place_id: "", data_id: "", link: "" }), row({ place_id: "p2", title: "" })])).toHaveLength(1);
    expect(mapRows(null as unknown as [])).toEqual([]);
    expect(mapRows([row({ emails: "not an email" })])[0].email).toBeUndefined();
  });
});

describe("startJob / readJob", () => {
  it("names the job after the workspace and sends coordinates when the city is known", async () => {
    const calls: { url: string; body?: string }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((u, init) => {
      calls.push({ url: String(u), body: init?.body as string | undefined });
      return String(u).includes("/cities") ? json([{ lat: "18.5", lon: "73.8" }]) : json({ ID });
    });
    expect(await startJob(cfg, { query: "dentist", location: "Pune", workspace: "r1" })).toEqual({ id: ID });
    const sent = JSON.parse(calls.at(-1)!.body!);
    expect(sent).toMatchObject({ name: jobName("r1", 20), keywords: ["dentist in Pune"], lat: "18.5", lon: "73.8", email: true });
  });
  it("refuses an empty search without calling the engine", async () => {
    const f = vi.spyOn(globalThis, "fetch");
    expect(await startJob(cfg, { query: " ", location: "Pune", workspace: null })).toHaveProperty("error");
    expect(f).not.toHaveBeenCalled();
  });
  it("never shows another workspace's job, nor takes a malformed id to the engine", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockImplementation(() => json({ ID, Name: jobName("r1", 5), Status: "ok", Progress: { places: 0 } }));
    expect(await readJob(cfg, ID, "r2")).toBeNull();
    expect(await readJob(cfg, ID, null)).toBeNull();
    expect(await readJob(cfg, "../jobs", "r1")).toBeNull();
    expect(f).toHaveBeenCalledTimes(2);
    expect((await readJob(cfg, ID, "r1"))?.job.status).toBe("ok");
  });
});

describe("searchCities", () => {
  it("turns the engine's labels into city, state and country, without duplicates", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => json([
      { label: "Pune, Maharashtra, IN", country: "IN" }, { label: "Pune, Maharashtra, IN", country: "IN" }, { label: "Punta Gorda, Florida, US", country: "US" },
    ]));
    const out = await searchCities(cfg, "pun");
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ city: "Pune", state: "Maharashtra", country: "India" });
  });
  it("does not call the engine for a one-letter search", async () => {
    const f = vi.spyOn(globalThis, "fetch");
    expect(await searchCities(cfg, "p")).toEqual([]);
    expect(f).not.toHaveBeenCalled();
  });
});
