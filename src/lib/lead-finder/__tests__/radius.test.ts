import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanRadius, destination, distanceKm, parseRadiusId, radiusId, RADIUS_KM, searchPoints, validPoint, zoomFor } from "../radius";
import { readRadiusJob, startRadiusJob, type EngineConfig } from "../engine";

const cfg: EngineConfig = { url: "http://127.0.0.1:8080", apiKey: "" };
const PUNE = { lat: 18.5204, lon: 73.8567 };
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

afterEach(() => vi.unstubAllGlobals());

describe("radius helpers", () => {
  it("offers exactly the five radii and refuses anything else", () => {
    expect([...RADIUS_KM]).toEqual([50, 100, 200, 500, 1000]);
    expect(cleanRadius("200")).toBe(200);
    expect(cleanRadius(75)).toBeNull();
    expect(cleanRadius(undefined)).toBeNull();
    expect(cleanRadius("1000; drop")).toBeNull();
  });
  it("measures distance and walks out to a point at the right distance", () => {
    expect(distanceKm(PUNE, PUNE)).toBe(0);
    expect(Math.round(distanceKm(PUNE, { lat: 19.076, lon: 72.8777 }))).toBe(120); // Pune to Mumbai
    for (const b of [0, 90, 180, 270]) expect(Math.abs(distanceKm(PUNE, destination(PUNE, b, 100)) - 100)).toBeLessThan(0.5);
  });
  it("searches the pin plus a ring, fewer points for a small request, a wider view for a bigger radius", () => {
    expect(searchPoints(PUNE, 100, 10)).toHaveLength(5);
    expect(searchPoints(PUNE, 100, 30)).toHaveLength(9);
    expect(zoomFor(50)).toBeGreaterThan(zoomFor(1000));
    for (const p of searchPoints(PUNE, 500, 30)) expect(distanceKm(PUNE, p)).toBeLessThanOrEqual(500 * 0.6 + 0.5);
  });
  it("rejects coordinates that are empty, not numbers or off the globe", () => {
    expect(validPoint({ lat: 18.5, lon: 73.8 })).toBe(true);
    expect(validPoint({ lat: "", lon: "" })).toBe(false);
    expect(validPoint({ lat: 91, lon: 0 })).toBe(false);
    expect(validPoint({ lat: 0, lon: 181 })).toBe(false);
    expect(validPoint({ lat: NaN, lon: 1 })).toBe(false);
  });
  it("round-trips a radius id and refuses a tampered one", () => {
    const id = radiusId({ radiusKm: 100, center: PUNE, jobs: [uuid(1), uuid(2)] });
    expect(parseRadiusId(id)).toEqual({ radiusKm: 100, center: PUNE, jobs: [uuid(1), uuid(2)] });
    expect(parseRadiusId(id.replace(":100:", ":75:"))).toBeNull();
    expect(parseRadiusId(id.replace(uuid(2), "../../etc"))).toBeNull();
    expect(parseRadiusId(`geo:100:18.5:73.8:${Array.from({ length: 13 }, (_, i) => uuid(i)).join(",")}`)).toBeNull();
    expect(parseRadiusId("geo:100:999:73.8:" + uuid(1))).toBeNull();
  });
});

describe("radius search on the engine", () => {
  it("starts one job per point, each pinned with the wide zoom, and returns one id", async () => {
    const bodies: Record<string, unknown>[] = [];
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => { bodies.push(JSON.parse(String(init?.body))); return new Response(JSON.stringify({ id: uuid(++n) }), { status: 200 }); }));
    const out = await startRadiusJob(cfg, { query: "Gyms", center: PUNE, radiusKm: 200, workspace: "w1", count: 30 });
    expect("id" in out).toBe(true);
    expect(bodies).toHaveLength(9);
    expect(bodies.every((b) => b.zoom === 10 && b.depth === 1 && b.name === "cluvex:w1:30")).toBe(true);
    expect((bodies[0].keywords as string[])[0]).toBe("Gyms");
    const parsed = parseRadiusId((out as { id: string }).id);
    expect(parsed?.jobs).toHaveLength(9);
    expect(parsed?.radiusKm).toBe(200);
  });
  it("still works when some points are refused, and fails when none start", async () => {
    let i = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (++i % 2 === 0 ? new Response(JSON.stringify({ error: "busy" }), { status: 500 }) : new Response(JSON.stringify({ id: uuid(i) }), { status: 200 }))));
    const some = await startRadiusJob(cfg, { query: "Gyms", center: PUNE, radiusKm: 50, workspace: null, count: 10 });
    expect("id" in some).toBe(true);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "down" }), { status: 500 })));
    const none = await startRadiusJob(cfg, { query: "Gyms", center: PUNE, radiusKm: 50, workspace: null, count: 10 });
    expect("error" in none).toBe(true);
    expect(await startRadiusJob(cfg, { query: "Gyms", center: { lat: 400, lon: 0 }, radiusKm: 50, workspace: null })).toHaveProperty("error");
  });

  const row = (id: string, lat: number, lon: number, title = id) => ({ place_id: id, title, category: "Gym", address: "x", latitude: String(lat), longitude: String(lon), link: `https://maps.google.com/?cid=${id}` });
  function engineWith(jobs: Record<string, { name: string; status: string; rows: Record<string, string>[] }>) {
    return vi.fn(async (u: string) => {
      const m = /\/api\/v1\/jobs\/([0-9a-f-]{36})(\/download)?/.exec(u);
      const j = m && jobs[m[1]];
      if (!j) return new Response("{}", { status: 404 });
      if (m![2]) return new Response(JSON.stringify(j.rows), { status: 200 });
      return new Response(JSON.stringify({ ID: m![1], Name: j.name, Status: j.status, Progress: { percent: j.status === "ok" ? 100 : 40, places: j.rows.length } }), { status: 200 });
    });
  }

  it("keeps only businesses inside the circle, once each, nearest information attached", async () => {
    const id = radiusId({ radiusKm: 50, center: PUNE, jobs: [uuid(1), uuid(2)] });
    const near = destination(PUNE, 90, 20), far = destination(PUNE, 90, 120);
    vi.stubGlobal("fetch", engineWith({
      [uuid(1)]: { name: "cluvex:w1:20", status: "ok", rows: [row("in-1", near.lat, near.lon), row("far-1", far.lat, far.lon), { place_id: "no-coords", title: "No Coords", category: "Gym", address: "x", link: "https://maps.google.com/?cid=9" }] },
      [uuid(2)]: { name: "cluvex:w1:20", status: "ok", rows: [row("in-1", near.lat, near.lon), row("in-2", PUNE.lat, PUNE.lon)] },
    }));
    const out = await readRadiusJob(cfg, id, "w1");
    expect(out?.job.status).toBe("ok");
    expect(out?.job.percent).toBe(100);
    const ids = out!.businesses.map((b) => b.placeId).sort();
    expect(ids).toEqual(["in-1", "in-2"]);
    expect(out!.businesses.find((b) => b.placeId === "in-1")?.distanceKm).toBeCloseTo(20, 0);
  });
  it("is working until every point is done, and not found if any job is another workspace's", async () => {
    const id = radiusId({ radiusKm: 50, center: PUNE, jobs: [uuid(1), uuid(2)] });
    vi.stubGlobal("fetch", engineWith({
      [uuid(1)]: { name: "cluvex:w1:20", status: "ok", rows: [row("a", PUNE.lat, PUNE.lon)] },
      [uuid(2)]: { name: "cluvex:w1:20", status: "working", rows: [] },
    }));
    const part = await readRadiusJob(cfg, id, "w1");
    expect(part?.job.status).toBe("working");
    expect(part?.job.percent).toBe(70);
    expect(part?.businesses).toHaveLength(1); // rows show up as they arrive
    expect(await readRadiusJob(cfg, id, "someone-else")).toBeNull();
    expect(await readRadiusJob(cfg, "geo:50:18.5:73.8:../x", "w1")).toBeNull();
  });
  it("fails only when every point failed", async () => {
    const id = radiusId({ radiusKm: 50, center: PUNE, jobs: [uuid(1), uuid(2)] });
    vi.stubGlobal("fetch", engineWith({
      [uuid(1)]: { name: "cluvex:w1:20", status: "failed", rows: [] },
      [uuid(2)]: { name: "cluvex:w1:20", status: "ok", rows: [row("a", PUNE.lat, PUNE.lon)] },
    }));
    expect((await readRadiusJob(cfg, id, "w1"))?.job.status).toBe("ok");
    vi.stubGlobal("fetch", engineWith({
      [uuid(1)]: { name: "cluvex:w1:20", status: "failed", rows: [] },
      [uuid(2)]: { name: "cluvex:w1:20", status: "failed", rows: [] },
    }));
    expect((await readRadiusJob(cfg, id, "w1"))?.job.status).toBe("failed");
  });
});
