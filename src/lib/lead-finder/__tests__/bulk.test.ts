// Large Lead Finder searches: which cities, the spreadsheet, and the whole life of a search against a pretend engine with the real credit ledger: credits held at the
// start, early stop, stop by hand, only the leads delivered kept, never charged twice.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "bulk-test-"));
for (const [env, file] of [
  ["AUTH_STORE_PATH", "auth"], ["RESELLING_STORE_PATH", "reselling"], ["ADMIN_ACCESS_PATH", "access"], ["ADMIN_AUDIT_PATH", "audit"], ["USAGE_STORE_PATH", "usage"],
  ["CREDITS_STORE_PATH", "credits"], ["PORTALS_STORE_PATH", "portals"], ["RESELLER_APPLICATIONS_PATH", "apps"], ["LEAD_FINDER_BULK_STORE_PATH", "bulk"],
] as const) process.env[env] = path.join(dir, `${file}.json`);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

vi.mock("@/lib/auth/mail", () => ({ emailConfigured: () => true, appBaseUrl: () => "http://localhost:3000", escapeHtml: (s: string) => s, sendAccountEmail: async () => true }));
vi.mock("../../auth/mail", () => ({ emailConfigured: () => true, appBaseUrl: () => "http://localhost:3000", escapeHtml: (s: string) => s, sendAccountEmail: async () => true }));

const credits = await import("@/lib/credits/store");
const access = await import("@/lib/admin/access");
const { createUser } = await import("@/lib/auth/service");
const { mutateAuthDb } = await import("@/lib/auth/store");
const { runInWorkspace } = await import("@/lib/workspace-context");
const { parseCities, planCities, cityKeyword, nearestCity, MAX_CITIES } = await import("../cities");
const { leadsToCsv, csvCell } = await import("../bulk-csv");
const { durationText, estimateMinutes } = await import("../bulk-sizes");
const { startBulk, refreshBulk, stopBulk, bulkLeads } = await import("../bulk");
const { getBulk, listBulk, removeBulk } = await import("../bulk-store");
const { jobName } = await import("../engine");

const cfg = { url: "http://127.0.0.1:8080", apiKey: "" };
const WS = "rs-bulk";

// ── cities ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const TSV = [
  "Mumbai\tMaharashtra\tIN\t19.07\t72.88", "Delhi\tDelhi\tIN\t28.65\t77.23", "Pune\tMaharashtra\tIN\t18.52\t73.86", "Bengaluru\tKarnataka\tIN\t12.97\t77.59",
  "Nagpur\tMaharashtra\tIN\t21.15\t79.09", "Nashik\tMaharashtra\tIN\t20.0\t73.78", "Austin\tTexas\tUS\t30.27\t-97.74", "bad line", "NoCoords\tX\tIN\tabc\tdef",
].join("\n");
const CITIES = parseCities(TSV);

describe("choosing the cities", () => {
  it("reads the engine's city file and skips bad lines", () => {
    expect(CITIES).toHaveLength(7);
    expect(CITIES[0]).toEqual({ name: "Mumbai", admin: "Maharashtra", cc: "IN", lat: 19.07, lon: 72.88 });
  });
  it("takes the biggest cities of the state, only that state, as many as the leads need", () => {
    const p = planCities(CITIES, { cc: "in", state: "Maharashtra", want: 50 });
    expect(p.scope).toBe("state");
    expect(p.cities.map((c) => c.name)).toEqual(["Mumbai", "Pune", "Nagpur"]); // 50 leads / 20 per city = 3 cities, in list (size) order
    expect(p.note).toBe("");
    expect(planCities(CITIES, { cc: "IN", state: "maharashtra", want: 100 }).cities.map((c) => c.name)).toEqual(["Mumbai", "Pune", "Nagpur", "Nashik"]); // 4 of the 4 it has, but 5 are wanted
  });
  it("says so when the area has fewer cities than the leads need, and when a state is not in the list", () => {
    const few = planCities(CITIES, { cc: "IN", state: "Maharashtra", want: 1000 });
    expect(few.cities).toHaveLength(4);
    expect(few.note).toMatch(/4 cities in the list, so expect fewer than 1000 leads/);
    const unknown = planCities(CITIES, { cc: "IN", state: "Atlantis", want: 50 });
    expect(unknown.scope).toBe("country");
    expect(unknown.note).toMatch(/not in the city list, so the whole country is searched/);
    expect(unknown.cities.every((c) => c.cc === "IN")).toBe(true);
  });
  it("takes the cities inside a pin's radius, and never more than the cap", () => {
    const near = planCities(CITIES, { cc: "IN", pin: { lat: 18.52, lon: 73.86 }, radiusKm: 200, want: 100 });
    expect(near.scope).toBe("pin");
    expect(near.cities.map((c) => c.name)).toEqual(["Mumbai", "Pune", "Nashik"]); // within 200 km of Pune (Nagpur, Delhi and Bengaluru are not), in list order
    expect(planCities(CITIES, { cc: "IN", pin: { lat: 18.52, lon: 73.86 }, radiusKm: 100, want: 100 }).cities.map((c) => c.name)).toEqual(["Pune"]);
    const many = Array.from({ length: 2000 }, (_, i) => ({ name: `C${i}`, admin: "R", cc: "IN", lat: 0, lon: 0 }));
    expect(planCities(many, { cc: "IN", want: 20000 }).cities).toHaveLength(MAX_CITIES);
  });
  it("writes the search words with the region, and finds the country of a pin", () => {
    expect(cityKeyword("Dentists", CITIES[2])).toBe("Dentists in Pune, Maharashtra");
    expect(cityKeyword(" Dentists ", CITIES[1])).toBe("Dentists in Delhi"); // region = city: not repeated
    expect(nearestCity(CITIES, { lat: 30.2, lon: -97.7 })?.cc).toBe("US");
    expect(nearestCity([], { lat: 0, lon: 0 })).toBeNull();
  });
});

describe("the spreadsheet and the time", () => {
  it("writes every column, quotes what needs it and never lets a cell run as a formula", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(csvCell("@sum")).toBe("'@sum");
    expect(csvCell("+91 98765 43210")).toBe("+91 98765 43210"); // a phone number stays a number
    expect(csvCell("-5")).toBe("-5");
    expect(csvCell("Acme, Inc")).toBe("\"Acme, Inc\"");
    expect(csvCell(null)).toBe("");
    const csv = leadsToCsv([{ placeId: "a", name: "=Evil", category: "Gym", address: "1 Road", phone: "+911234567890", website: "https://x.in", rating: 4.5, reviews: 10, mapsUrl: "https://maps/x", email: "a@x.in", whatsapp: "+911234567890", opportunities: [], score: 50 }]);
    expect(csv.startsWith("\uFEFFName,Category,Phone,WhatsApp,Email,Website,Address,City,State,PIN code,Rating,Reviews,Google Maps link\r\n")).toBe(true);
    expect(csv).toContain("'=Evil,Gym,+911234567890,+911234567890,a@x.in,https://x.in,1 Road,,,,4.5,10,https://maps/x\r\n");
  });
  it("tells people how long it takes", () => {
    expect(estimateMinutes(500, false)).toBe(750);
    expect(estimateMinutes(10, true)).toBe(60);
    expect(durationText(30)).toBe("about 30 min");
    expect(durationText(150)).toBe("about 2 h 30 min");
    expect(durationText(120)).toBe("about 2 h");
    expect(durationText(750)).toBe("about 12 h 30 min");
    expect(durationText(60 * 28)).toBe("about 1 day 4 h");
  });
});

// ── a search against a pretend engine and the real credit ledger ───────────────────────────────────────────────────────────────────────────────────
interface FakeJob { keywords: string[]; status: string; percent: number; rows: Record<string, string>[] }

function engine() {
  const jobs = new Map<string, FakeJob>();
  const deleted: string[] = [];
  let n = 0, rejectAll = false;
  const handler = vi.fn(async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    const m = /^\/api\/v1\/jobs(?:\/([0-9a-f-]{36}))?(\/download)?$/.exec(u.pathname);
    if (!m) return new Response("{}", { status: 404 });
    const method = init?.method ?? "GET";
    if (method === "POST") {
      if (rejectAll) return new Response(JSON.stringify({ error: "busy" }), { status: 500 });
      const body = JSON.parse(String(init?.body));
      const id = `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
      jobs.set(id, { keywords: body.keywords, status: "pending", percent: 0, rows: [] });
      return new Response(JSON.stringify({ ID: id }), { status: 200 });
    }
    const job = m[1] ? jobs.get(m[1]) : undefined;
    if (!job) return new Response("{}", { status: 404 });
    if (method === "DELETE") { jobs.delete(m[1]); deleted.push(m[1]); return new Response("{}", { status: 200 }); }
    if (m[2]) return new Response(JSON.stringify(job.rows), { status: 200 });
    return new Response(JSON.stringify({ ID: m[1], Name: jobName(WS, 5000), Status: job.status, Progress: { percent: job.percent, places: job.rows.length } }), { status: 200 });
  });
  const rows = (tag: string, count: number) => Array.from({ length: count }, (_, i) => ({ place_id: `${tag}-${i}`, title: `Biz ${tag}-${i}`, category: "Dentist", address: "x", link: `https://maps.example/${tag}-${i}`, latitude: "19", longitude: "73" }));
  return {
    handler, jobs, deleted, rows,
    finish: (id: string, count: number, tag = id.slice(-3)) => { const j = jobs.get(id)!; j.status = "ok"; j.percent = 100; j.rows = rows(tag, count); },
    work: (id: string, count: number, percent = 50) => { const j = jobs.get(id)!; j.status = "working"; j.percent = percent; j.rows = rows(id.slice(-3), count); },
    rejectAll: (v: boolean) => { rejectAll = v; },
  };
}

const T0 = Date.now();
const MANY = Array.from({ length: 40 }, (_, i) => ({ name: `Town${i}`, admin: "Maharashtra", cc: "IN", lat: 19 + i / 100, lon: 73 }));
let eng: ReturnType<typeof engine>;
const balance = () => credits.balanceOf(WS);
const price = () => credits.priceOf("lead-finder");
const input = (over: Record<string, unknown> = {}) => ({ query: "Dentists", cc: "IN", state: "Maharashtra", where: "Maharashtra, India", target: 100, withWebsites: false, workspace: WS, ...over });
const inWs = <T,>(fn: () => Promise<T>) => runInWorkspace(WS, fn);

beforeEach(async () => {
  mutateAuthDb((db) => { db.users = []; db.sessions = []; db.emailCodes = []; });
  await createUser({ kind: "reseller", email: "bulk@x.in", name: "Bulk", resellerId: WS, passwordless: true, accountState: "paid" });
  credits.balanceOf(WS, access.resolveAccess(WS, "paid").startingCredits);
  credits.adjust(WS, 1000 - credits.balanceOf(WS), "Set for the test", "u");
  await inWs(async () => { for (const x of listBulk()) removeBulk(x.id); }); // each test starts with no saved searches
  eng = engine();
  vi.stubGlobal("fetch", eng.handler);
});
afterEach(() => vi.unstubAllGlobals());

describe("a large search", () => {
  it("holds the credits for every lead asked, starts the jobs eight cities at a time, and saves the plan", async () => {
    const r = await inWs(() => startBulk(cfg, input({ target: 100 }), T0, MANY));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.search.cities).toBe(5); // 100 leads / 20 per city
    expect(r.search.jobs).toHaveLength(1);
    expect(eng.handler).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String((eng.handler.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body).toMatchObject({ keywords: ["Dentists in Town0, Maharashtra", "Dentists in Town1, Maharashtra", "Dentists in Town2, Maharashtra", "Dentists in Town3, Maharashtra", "Dentists in Town4, Maharashtra"], country: "in", depth: 6, email: false, whatsapp: false, socials: false });
    expect(body.lat).toBeUndefined(); // the words place the search, not a map position
    expect(balance()).toBe(1000 - 100 * price());
    const saved = await inWs(async () => listBulk());
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ state: "running", settled: false, heldUnits: 100, target: 100, where: "Maharashtra, India" });
  });

  it("splits a big search into jobs of eight cities, and gives the website option more time", async () => {
    const r = await inWs(() => startBulk(cfg, input({ target: 500, withWebsites: true }), T0, MANY));
    if (!r.ok) throw new Error(r.error);
    expect(r.search.cities).toBe(25);
    expect(r.search.jobs.map((j) => j.cities)).toEqual([8, 8, 8, 1]);
    const first = JSON.parse(String((eng.handler.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(first).toMatchObject({ email: true, whatsapp: true, socials: true, max_time: 8 * 240 * 3 });
  });

  it("refuses without enough credits, before anything is asked of the engine", async () => {
    credits.adjust(WS, 50 - credits.balanceOf(WS), "Low", "u");
    const r = await inWs(() => startBulk(cfg, input({ target: 100 }), T0, MANY));
    expect(r).toMatchObject({ ok: false, status: 402, code: "credits" });
    expect(eng.handler).not.toHaveBeenCalled();
    expect(balance()).toBe(50);
  });

  it("gives the whole hold back when the engine takes none of the jobs", async () => {
    eng.rejectAll(true);
    const r = await inWs(() => startBulk(cfg, input({ target: 100 }), T0, MANY));
    expect(r).toMatchObject({ ok: false, status: 502, code: "engine_error" });
    expect(balance()).toBe(1000);
    expect(await inWs(async () => listBulk())).toHaveLength(0);
  });

  it("refuses an odd size, a missing keyword and an area with no cities", async () => {
    expect(await inWs(() => startBulk(cfg, input({ target: 77 }), T0, MANY))).toMatchObject({ ok: false, status: 400 });
    expect(await inWs(() => startBulk(cfg, input({ query: "x" }), T0, MANY))).toMatchObject({ ok: false, status: 400 });
    expect(await inWs(() => startBulk(cfg, input({ cc: "ZZ" }), T0, MANY))).toMatchObject({ ok: false, status: 400, code: "no_cities" });
    expect(eng.handler).not.toHaveBeenCalled();
    expect(balance()).toBe(1000);
  });

  it("keeps only the credits for the leads delivered, once, however often it is read", async () => {
    const r = await inWs(() => startBulk(cfg, input({ target: 100 }), T0, MANY));
    if (!r.ok) throw new Error(r.error);
    const id = r.search.id, jobId = r.search.jobs[0].id;
    eng.work(jobId, 12, 40);
    const mid = await inWs(() => refreshBulk(cfg, id, WS, T0 + 1000));
    expect(mid?.search.settled).toBe(false);
    expect(mid?.progress.percent).toBe(40);
    expect(balance()).toBe(1000 - 100 * price()); // still held

    eng.finish(jobId, 60); // the five cities gave 60 businesses, not 100
    const done = await inWs(() => refreshBulk(cfg, id, WS, T0 + 2000));
    expect(done?.search).toMatchObject({ settled: true, state: "done", delivered: 60, kept: 60 * price() });
    expect(balance()).toBe(1000 - 60 * price());
    const again = await inWs(() => refreshBulk(cfg, id, WS, T0 + 3000));
    expect(again?.search.delivered).toBe(60);
    expect(balance()).toBe(1000 - 60 * price()); // not charged twice
  });

  it("charges for 100 when 250 businesses came back for 100 asked: never more than asked", async () => {
    const r = await inWs(() => startBulk(cfg, input({ target: 100 }), T0, MANY));
    if (!r.ok) throw new Error(r.error);
    eng.finish(r.search.jobs[0].id, 250);
    const done = await inWs(() => refreshBulk(cfg, r.search.id, WS, T0 + 1000));
    expect(done?.search.delivered).toBe(100);
    expect(balance()).toBe(1000 - 100 * price());
    const leads = await inWs(async () => bulkLeads(cfg, getBulk(r.search.id)!));
    expect(leads.length).toBe(250); // the engine has more; the route cuts the download at what was delivered
  });

  it("removes the jobs that have not started once the running ones have found enough", async () => {
    const big = await inWs(() => startBulk(cfg, input({ target: 500 }), T0, MANY));
    if (!big.ok) throw new Error(big.error);
    const [first, ...rest] = big.search.jobs;
    eng.finish(first.id, 700); // 700 found for 500 asked: more than enough
    const v = await inWs(() => refreshBulk(cfg, big.search.id, WS, T0 + 5000));
    expect(eng.deleted.sort()).toEqual(rest.map((j) => j.id).sort());
    expect(v?.search.cancelled.sort()).toEqual(rest.map((j) => j.id).sort());
    expect(v?.search).toMatchObject({ settled: true, delivered: 500 });
    expect(balance()).toBe(1000 - 500 * price());
  });

  it("stops by hand: the finished jobs are delivered and charged, the rest comes back", async () => {
    const r = await inWs(() => startBulk(cfg, input({ target: 500 }), T0, MANY));
    if (!r.ok) throw new Error(r.error);
    const [a, b, c] = r.search.jobs;
    eng.finish(a.id, 90);
    eng.work(b.id, 40, 50); // running: its half-written rows are not kept
    const v = await inWs(() => stopBulk(cfg, r.search.id, WS, T0 + 9000));
    expect(v?.search).toMatchObject({ state: "stopped", settled: true, delivered: 90, kept: 90 * price() });
    expect(balance()).toBe(1000 - 90 * price());
    expect(eng.deleted).toEqual(expect.arrayContaining([b.id, c.id]));
    expect(eng.deleted).not.toContain(a.id);
  });

  it("the agency is not metered", async () => {
    const r = await runInWorkspace(null, () => startBulk(cfg, input({ workspace: null, target: 100 }), T0, MANY));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.search).toMatchObject({ heldKey: null });
    expect(balance()).toBe(1000);
  });

  it("each workspace sees only its own searches", async () => {
    await inWs(() => startBulk(cfg, input({ target: 50 }), T0, MANY));
    expect(await inWs(async () => listBulk())).toHaveLength(1);
    expect(await runInWorkspace("someone-else", async () => listBulk())).toHaveLength(0);
  });
});
