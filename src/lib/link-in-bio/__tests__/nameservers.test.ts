import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "bio-ns-"));
const at = (n: string) => path.join(dir, n);
process.env.LINK_IN_BIO_STORE_PATH = at("bio.json");
process.env.LINK_IN_BIO_HOSTS_PATH = at("hosts.json");
process.env.PORTALS_STORE_PATH = at("portals.json");
process.env.ADMIN_AUDIT_PATH = at("audit.json");
process.env.NOTIFICATIONS_STORE_PATH = at("notes.json");
process.env.AUTH_STORE_PATH = at("auth.json");
process.env.ADMIN_ACCESS_PATH = at("access.json");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const store = await import("../store");
const dom = await import("../domain");
const hosts = await import("../hosts");
const ns = await import("../nameservers");
type Zone = import("../nameservers").ZoneInfo;

const NS_PAIR = ["anna.ns.cloudflare.com", "bob.ns.cloudflare.com"];
let seq = 0;
const mk = (name: string) => {
  const r = store.createPage({ name: `${name} ${++seq}` });
  if (!r.ok) throw new Error(r.error);
  store.updatePage(r.page.id, { published: true });
  return store.getPageById(r.page.id)!;
};

/** An in-memory DNS provider that records what the app asked of it. */
function fakeProvider(opts: { configured?: boolean; failCreate?: string; failRecords?: boolean; zoneStatus?: string } = {}) {
  const zones = new Map<string, Zone>();
  const log: string[] = [];
  let n = 0;
  const p: import("../nameservers").DnsZoneProvider = {
    name: "fake",
    configured: () => opts.configured !== false,
    createZone: async (host) => {
      if (opts.failCreate) throw new Error(opts.failCreate);
      const z = { zoneId: `z${++n}`, name: host, status: "pending", nameServers: NS_PAIR };
      zones.set(z.zoneId, z);
      log.push(`create ${host}`);
      return z;
    },
    getZone: async (id) => { const z = zones.get(id); return z ? { ...z, status: opts.zoneStatus ?? z.status } : null; },
    setRecords: async (id, host, target) => { if (opts.failRecords) throw new Error("records refused"); log.push(`records ${id} ${host} -> ${target}`); },
    prepare: async (id) => { log.push(`prepare ${id}`); },
    deleteZone: async (id) => { zones.delete(id); log.push(`delete ${id}`); },
  };
  return { p, zones, log };
}
const resolveNs = (list: string[]) => ({ resolveNs: async () => list });
const wait = () => new Promise((r) => setTimeout(r, 5));

beforeEach(() => { dom.resetBioDomainTickForTests(); });

describe("the Cloudflare provider", () => {
  const calls: { url: string; method: string; body: unknown; auth: string }[] = [];
  const fakeFetch = ((respond: (url: string, method: string) => { status?: number; body: unknown }) =>
    (async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined, auth: String((init?.headers as Record<string, string>)?.Authorization) });
      const r = respond(url, method);
      return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
    }) as unknown as typeof fetch);
  const env = { CLOUDFLARE_API_TOKEN: "tok", CLOUDFLARE_ACCOUNT_ID: "acc" } as unknown as NodeJS.ProcessEnv;

  it("is only configured with both a token and an account", () => {
    expect(ns.cloudflareProvider({} as unknown as NodeJS.ProcessEnv).configured()).toBe(false);
    expect(ns.cloudflareProvider({ CLOUDFLARE_API_TOKEN: "t" } as unknown as NodeJS.ProcessEnv).configured()).toBe(false);
    expect(ns.cloudflareProvider(env).configured()).toBe(true);
  });

  it("creates a full zone in the account with a bearer token and returns the assigned name servers", async () => {
    calls.length = 0;
    const cf = ns.cloudflareProvider(env, fakeFetch(() => ({ body: { success: true, result: { id: "zone1", name: "Brand.com", status: "pending", name_servers: ["Anna.ns.cloudflare.com", "bob.ns.cloudflare.com"] } } })));
    const z = await cf.createZone("brand.com");
    expect(z).toEqual({ zoneId: "zone1", name: "brand.com", status: "pending", nameServers: ["anna.ns.cloudflare.com", "bob.ns.cloudflare.com"] });
    expect(calls[0]).toMatchObject({ url: "https://api.cloudflare.com/client/v4/zones", method: "POST", auth: "Bearer tok", body: { name: "brand.com", account: { id: "acc" }, type: "full" } });
  });

  it("points the bare domain and www at the platform with proxied CNAME records", async () => {
    calls.length = 0;
    const cf = ns.cloudflareProvider(env, fakeFetch(() => ({ body: { success: true, result: {} } })));
    await cf.setRecords("zone1", "brand.com", "shops.cluvex.in");
    expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([
      ["POST", "https://api.cloudflare.com/client/v4/zones/zone1/dns_records", { type: "CNAME", name: "brand.com", content: "shops.cluvex.in", proxied: true, ttl: 1 }],
      ["POST", "https://api.cloudflare.com/client/v4/zones/zone1/dns_records", { type: "CNAME", name: "www.brand.com", content: "shops.cluvex.in", proxied: true, ttl: 1 }],
    ]);
  });

  it("reports the provider's own error message, treats a missing zone as gone, and never fails on an HTTPS setting", async () => {
    const refuse = ns.cloudflareProvider(env, fakeFetch(() => ({ status: 400, body: { success: false, errors: [{ code: 1061, message: "This zone already exists" }] } })));
    await expect(refuse.createZone("brand.com")).rejects.toThrow("This zone already exists");
    const missing = ns.cloudflareProvider(env, fakeFetch(() => ({ status: 404, body: { success: false, errors: [{ message: "not found" }] } })));
    expect(await missing.getZone("zone1")).toBeNull();
    await expect(missing.deleteZone("zone1")).resolves.toBeUndefined();
    await expect(refuse.prepare("zone1")).resolves.toBeUndefined();
  });
});

describe("delegation check", () => {
  it("passes only when the domain uses exactly the assigned name servers", async () => {
    expect((await ns.checkDelegation("brand.com", NS_PAIR, resolveNs(["ANNA.ns.cloudflare.com.", "bob.ns.cloudflare.com"]))).ok).toBe(true);
    expect((await ns.checkDelegation("brand.com", NS_PAIR, resolveNs(["anna.ns.cloudflare.com"]))).ok).toBe(true); // still spreading
    const old = await ns.checkDelegation("brand.com", NS_PAIR, resolveNs(["ns1.oldhost.com", "anna.ns.cloudflare.com"]));
    expect(old.ok).toBe(false);
    expect(old.problems[0]).toContain("ns1.oldhost.com");
    const none = await ns.checkDelegation("brand.com", NS_PAIR, resolveNs([]));
    expect(none.ok).toBe(false);
  });
});

describe("connecting a main domain with name servers", () => {
  it("is refused with a clear message when no DNS provider is configured", async () => {
    const r = await dom.connectNameserverDomain(mk("No provider").id, "brand.com", { zones: fakeProvider({ configured: false }).p });
    expect(!r.ok && r.error).toContain("isn't available");
  });

  it("creates the zone, points it at the platform, and shows the name servers to set (no DNS records to add)", async () => {
    const f = fakeProvider();
    const p = mk("Brand");
    const r = await dom.connectNameserverDomain(p.id, "https://Brand-ns.com/", { zones: f.p });
    expect(r.ok && r.domain).toMatchObject({ hostname: "brand-ns.com", method: "nameservers", status: "pending", state: "waiting", nameServers: NS_PAIR, records: [] });
    expect(f.log[0]).toBe("create brand-ns.com");
    expect(f.log[1]).toMatch(/^records z1 brand-ns\.com -> /);
    expect(store.getPageById(p.id)!.domain).toMatchObject({ method: "nameservers", zoneId: "z1", nameServers: NS_PAIR });
    expect(hosts.lookupHost("brand-ns.com")).toBeNull(); // not served before it is delegated
  });

  it("shows the provider's refusal and saves nothing when the zone can't be created", async () => {
    const p = mk("Refused");
    const r = await dom.connectNameserverDomain(p.id, "sub.refused.example.com", { zones: fakeProvider({ failCreate: "not a registrable domain" }).p });
    expect(!r.ok && r.error).toContain("not a registrable domain");
    expect(!r.ok && r.error).toContain("use DNS records");
    expect(store.getPageById(p.id)!.domain ?? null).toBeNull();
  });

  it("releases the zone again if its records can't be created", async () => {
    const f = fakeProvider({ failRecords: true });
    const p = mk("Half done");
    const r = await dom.connectNameserverDomain(p.id, "half-done.com", { zones: f.p });
    expect(r.ok).toBe(false);
    expect(f.zones.size).toBe(0);
    expect(store.getPageById(p.id)!.domain ?? null).toBeNull();
  });

  it("rejects invalid and platform hosts like the records method does", async () => {
    const f = fakeProvider();
    const p = mk("Invalid");
    for (const bad of ["", "nodots", "localhost", "a b.com"]) expect((await dom.connectNameserverDomain(p.id, bad, { zones: f.p })).ok, bad).toBe(false);
    expect(f.log).toEqual([]);
  });

  it("a later claim replaces an undelegated one, and the first claim's zone is released", async () => {
    const f = fakeProvider();
    const squatter = mk("Squatter");
    const owner = mk("Owner");
    await dom.connectNameserverDomain(squatter.id, "contested-ns.com", { zones: f.p });
    const r = await dom.connectNameserverDomain(owner.id, "contested-ns.com", { zones: f.p });
    expect(r.ok).toBe(true);
    expect(store.getPageById(squatter.id)!.domain ?? null).toBeNull();
    expect(f.log).toContain("delete z1");
    expect(store.getPageById(owner.id)!.domain!.zoneId).toBe("z2");
  });
});

describe("going live by name servers", () => {
  it("verifies only after the name servers are changed, then secures and serves the bare domain and www", async () => {
    const f = fakeProvider();
    const p = mk("Live ns");
    await dom.connectNameserverDomain(p.id, "live-ns.com", { zones: f.p });

    const not = await dom.verifyDomain(p.id, { zones: f.p, resolver: resolveNs(["ns1.oldhost.com"]) });
    expect(not.ok && not.problems?.[0]).toContain("ns1.oldhost.com");
    expect(store.getPageById(p.id)!.domain!.status).toBe("pending");

    const ok = await dom.verifyDomain(p.id, { zones: f.p, resolver: resolveNs(NS_PAIR) });
    expect(ok.ok && ok.domain).toMatchObject({ status: "verified", ssl: "issuing", state: "securing", live: false });
    expect(f.log).toContain("prepare z1");
    expect(dom.findBioPageByHost("live-ns.com")).toBeNull(); // not until HTTPS is active

    // The zone becomes active and the host answers HTTPS: the cron step flips it live.
    f.zones.get("z1")!.status = "active";
    const tick = await dom.runBioDomainTick(5_000_000_000, { zones: f.p, probe: async () => true, resolver: resolveNs(NS_PAIR), force: true });
    expect(tick.live).toBeGreaterThanOrEqual(1);
    expect(store.getPageById(p.id)!.domain!.ssl).toBe("active");
    expect(dom.findBioPageByHost("live-ns.com")?.id).toBe(p.id);
    expect(dom.findBioPageByHost("www.live-ns.com")?.id).toBe(p.id); // www answers too
  });

  it("stays 'securing' while the zone is pending or the host does not answer HTTPS yet", async () => {
    const f = fakeProvider();
    const p = mk("Securing ns");
    await dom.connectNameserverDomain(p.id, "securing-ns.com", { zones: f.p });
    await dom.verifyDomain(p.id, { zones: f.p, resolver: resolveNs(NS_PAIR) });
    await dom.runBioDomainTick(6_000_000_000, { zones: f.p, probe: async () => true, resolver: resolveNs(NS_PAIR), force: true }); // zone still pending
    expect(store.getPageById(p.id)!.domain!.ssl).toBe("issuing");
    f.zones.get("z1")!.status = "active";
    await dom.runBioDomainTick(6_000_000_100, { zones: f.p, probe: async () => false, resolver: resolveNs(NS_PAIR), force: true }); // no certificate yet
    expect(store.getPageById(p.id)!.domain!.ssl).toBe("issuing");
  });

  it("a zone deleted behind our back is reported, not trusted", async () => {
    const f = fakeProvider();
    const p = mk("Gone zone");
    await dom.connectNameserverDomain(p.id, "gone-zone.com", { zones: f.p });
    f.zones.clear();
    const r = await dom.verifyDomain(p.id, { zones: f.p, resolver: resolveNs(NS_PAIR) });
    expect(r.ok && r.problems?.[0]).toContain("no longer exists");
    expect(store.getPageById(p.id)!.domain!.status).toBe("pending");
  });

  it("name servers changed away lapses the domain after three daily misses, and changing them back restores it", async () => {
    const f = fakeProvider();
    const p = mk("Lapse ns");
    const t0 = 7_000_000_000;
    const DAY = 86_400_000;
    await dom.connectNameserverDomain(p.id, "lapse-ns.com", { zones: f.p, now: t0 });
    await dom.verifyDomain(p.id, { zones: f.p, resolver: resolveNs(NS_PAIR), now: t0 });
    await dom.adminDomainAction("", p.id, "ssl-active", { id: "a", email: "a@example.com" }, "", { now: t0 });
    const run = (now: number, list: string[]) => dom.runBioDomainTick(now, { zones: f.p, resolver: resolveNs(list), probe: async () => true, force: true });
    await run(t0 + DAY, ["ns1.oldhost.com"]);
    await run(t0 + 2 * DAY, ["ns1.oldhost.com"]);
    await run(t0 + 3 * DAY, ["ns1.oldhost.com"]);
    expect(store.getPageById(p.id)!.domain).toMatchObject({ status: "lapsed" });
    await run(t0 + 4 * DAY, NS_PAIR);
    expect(store.getPageById(p.id)!.domain).toMatchObject({ status: "verified", failedChecks: 0 });
  });
});

describe("removing a name-server domain", () => {
  it("releases the provider's zone", async () => {
    const f = fakeProvider();
    const p = mk("Remove ns");
    await dom.connectNameserverDomain(p.id, "remove-ns.com", { zones: f.p });
    dom.removeDomain(p.id, undefined, f.p);
    await wait();
    expect(f.log).toContain("delete z1");
    expect(store.getPageById(p.id)!.domain).toBeNull();
  });

  it("switching to DNS records releases the zone too", async () => {
    const f = fakeProvider();
    const p = mk("Switch");
    await dom.connectNameserverDomain(p.id, "switch-ns.com", { zones: f.p });
    const prev = store.getPageById(p.id)!.domain!;
    dom.releaseZone(prev, f.p);
    await wait();
    expect(f.zones.size).toBe(0);
  });
});
