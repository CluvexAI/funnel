import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "bio-domain-"));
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
const shared = await import("../shared");
const { cnameTarget, isReservedHostname } = await import("@/lib/client-portals/domains");

const DAY = 86_400_000;
const ADMIN = { id: "a", email: "a@example.com" };
let seq = 0;
const mk = (name: string, published = true) => {
  const r = store.createPage({ name: `${name} ${++seq}` });
  if (!r.ok) throw new Error(r.error);
  if (published) store.updatePage(r.page.id, { published: true });
  return store.getPageById(r.page.id)!;
};
const resolver = (txt: string[], cname: string[], a: string[] = []) => ({
  resolveTxt: async () => txt.map((t) => [t]),
  resolveCname: async () => cname,
  resolve4: async (name: string) => (name === cnameTarget() ? [] : a), // the platform target has its own, different, address
});
const tokenOf = (r: { ok: boolean; domain?: { token: string } | null }) => (r.ok && r.domain ? r.domain.token : "");
const manual = { name: "manual", register: async () => "issuing" as const, status: async () => "issuing" as const, remove: async () => undefined };
const makeProv = (state: "issuing" | "active" | "failed") => ({ name: "fake", register: async () => "issuing" as const, status: async () => state, remove: async () => undefined });

/** Connects a domain and proves it with working DNS. */
async function goLive(pageId: string, host: string, now = 1_000_000) {
  const c = dom.connectDomain(pageId, host, now);
  return dom.verifyDomain(pageId, { resolver: resolver([tokenOf(c)], [cnameTarget()]), provisioner: manual, now });
}

beforeEach(() => { dom.resetBioDomainTickForTests(); });

describe("connecting a domain", () => {
  it("normalises, saves it pending and shows the DNS records", () => {
    const p = mk("Asha");
    const r = dom.connectDomain(p.id, "https://Links.Example.com/");
    expect(r.ok && r.domain).toMatchObject({ hostname: "links.example.com", status: "pending", state: "waiting" });
    expect(r.ok && r.domain?.records.map((x) => x.type)).toEqual(["CNAME", "TXT"]);
  });

  it("refuses invalid, local and platform hosts, including the app's own address", () => {
    const p = mk("Bad hosts");
    for (const bad of ["", "nodots", "localhost", "a b.com", "-x.com", "javascript:alert(1)", "foo.localhost"]) expect(dom.connectDomain(p.id, bad).ok, bad).toBe(false);
    process.env.APP_ORIGIN = "https://app.cluvex.example";
    try {
      expect(isReservedHostname("app.cluvex.example")).toBe(true);
      expect(isReservedHostname("x.app.cluvex.example")).toBe(true);
      expect(dom.connectDomain(p.id, "app.cluvex.example").ok).toBe(false);
      expect(isReservedHostname("other.example.com")).toBe(false);
    } finally { delete process.env.APP_ORIGIN; }
  });

  it("a bare domain recommends a subdomain unless a platform address is set, then shows an A record", () => {
    const p = mk("Apex");
    const a = dom.connectDomain(p.id, "brand-apex.com");
    expect(a.ok && a.domain).toMatchObject({ isApex: true, recommendSubdomain: true });
    process.env.BIO_PLATFORM_IPV4 = "203.0.113.7";
    try {
      const v = dom.domainView(store.getPageById(p.id)!.domain!);
      expect(v.recommendSubdomain).toBe(false);
      expect(v.records[0]).toMatchObject({ type: "A", name: "@", value: "203.0.113.7" });
    } finally { delete process.env.BIO_PLATFORM_IPV4; }
  });
});

describe("claims cannot be squatted", () => {
  it("two pages can hold the same pending host; the first to PROVE it wins and the other claim is cleared", async () => {
    const a = mk("Squatter");
    const b = mk("Real owner");
    const ca = dom.connectDomain(a.id, "contested.example.com");
    const cb = dom.connectDomain(b.id, "contested.example.com");
    expect(ca.ok && cb.ok).toBe(true); // a pending claim blocks nobody
    expect(tokenOf(ca)).not.toBe(tokenOf(cb)); // each claim has its own proof

    const nope = await dom.verifyDomain(a.id, { resolver: resolver([], []), provisioner: manual });
    expect(nope.ok && nope.problems?.length).toBe(2); // the squatter has no DNS control

    const win = await dom.verifyDomain(b.id, { resolver: resolver([tokenOf(cb)], [cnameTarget()]), provisioner: manual });
    expect(win.ok && win.domain?.status).toBe("verified");
    expect(store.getPageById(a.id)?.domain).toBeNull(); // the squatter's claim is gone

    const late = dom.connectDomain(mk("Late").id, "contested.example.com");
    expect(!late.ok && late.status).toBe(409);
  });

  it("a page that lost the race cannot claim the host again", async () => {
    const a = mk("First");
    const b = mk("Second");
    dom.connectDomain(b.id, "twice.example.com");
    await goLive(a.id, "twice.example.com");
    expect(store.getPageById(b.id)?.domain).toBeNull();
    const again = dom.connectDomain(b.id, "twice.example.com");
    expect(!again.ok && again.status).toBe(409);
  });
});

describe("limits", () => {
  it("each reseller has a cap (default 3, an admin can change it, bounded); the agency is unlimited", () => {
    expect(hosts.domainCap(null)).toBe(Number.POSITIVE_INFINITY);
    expect(hosts.domainCap("rs-x")).toBe(3);
    hosts.setDomainCap("rs-x", 1);
    expect(hosts.domainCap("rs-x")).toBe(1);
    hosts.setDomainCap("rs-x", 500);
    expect(hosts.domainCap("rs-x")).toBe(100);
  });

  it("connect and verify are rate limited per workspace", () => {
    const now = 5_000_000;
    for (let i = 0; i < 10; i++) expect(dom.allowDomainCall("rs-limit", now + i)).toBe(true);
    expect(dom.allowDomainCall("rs-limit", now + 11)).toBe(false);
    expect(dom.allowDomainCall("rs-other", now + 11)).toBe(true);
    expect(dom.allowDomainCall("rs-limit", now + 61_000)).toBe(true);
  });
});

describe("serving needs DNS, HTTPS, publishing and no pause", () => {
  it("verified DNS alone does not serve until HTTPS is active", async () => {
    const p = mk("Secure me");
    const v = await goLive(p.id, "secure.example.com");
    expect(v.ok && v.domain).toMatchObject({ status: "verified", ssl: "issuing", state: "securing", live: false });
    expect(dom.findBioPageByHost("secure.example.com")).toBeNull();
    expect((await dom.adminDomainAction("", p.id, "ssl-active", ADMIN, "bound")).ok).toBe(true);
    expect(dom.findBioPageByHost("Secure.Example.com:443")?.id).toBe(p.id);
    expect(shared.liveHostOf(store.getPageById(p.id)!)).toBe("secure.example.com");
  });

  it("a draft or a paused domain is not served, and resuming restores it", async () => {
    const p = mk("Pausable");
    await goLive(p.id, "pause.example.com");
    await dom.adminDomainAction("", p.id, "ssl-active", ADMIN, "");
    expect(dom.findBioPageByHost("pause.example.com")).not.toBeNull();
    store.updatePage(p.id, { published: false });
    expect(dom.findBioPageByHost("pause.example.com")).toBeNull();
    store.updatePage(p.id, { published: true });
    await dom.adminDomainAction("", p.id, "suspend", ADMIN, "abuse");
    expect(dom.findBioPageByHost("pause.example.com")).toBeNull();
    expect(dom.domainState(store.getPageById(p.id)!.domain!)).toBe("attention");
    await dom.adminDomainAction("", p.id, "resume", ADMIN, "");
    expect(dom.findBioPageByHost("pause.example.com")?.id).toBe(p.id);
  });

  it("a record saved before HTTPS tracking (no ssl field) keeps serving", () => {
    const d = { hostname: "old.example.com", token: "t", status: "verified" as const, verifiedAt: 1 };
    expect(shared.domainServes(d, true, 10)).toBe(true);
    expect(shared.domainServes({ ...d, status: "pending" as const }, true, 10)).toBe(false);
  });

  it("changing the domain needs fresh proof and removing it stops serving", async () => {
    const p = mk("Change me");
    await goLive(p.id, "one.example.io");
    const n = dom.connectDomain(p.id, "two.example.io");
    expect(n.ok && n.domain?.status).toBe("pending");
    expect(hosts.lookupHost("one.example.io")).toBeNull();
    expect(dom.removeDomain(p.id, manual).ok).toBe(true);
    expect(store.getPageById(p.id)?.domain).toBeNull();
  });
});

describe("host index", () => {
  it("stays in step with connect, verify, publish, slug change and delete, and ignores platform hosts", async () => {
    const p = mk("Indexed");
    dom.connectDomain(p.id, "idx.example.com");
    expect(hosts.lookupHost("idx.example.com")).toBeNull(); // a pending claim is not indexed
    await goLive(p.id, "idx.example.com");
    expect(hosts.lookupHost("idx.example.com")).toMatchObject({ pageId: p.id, slug: p.slug, published: true, status: "verified" });
    store.updatePage(p.id, { published: false });
    expect(hosts.lookupHost("idx.example.com")?.published).toBe(false);
    store.updatePage(p.id, { slug: "indexed-renamed" });
    expect(hosts.lookupHost("idx.example.com")?.slug).toBe("indexed-renamed");
    expect(hosts.lookupHost("localhost")).toBeNull();
    expect(hosts.lookupHost("127.0.0.1")).toBeNull();
    expect(store.deletePage(p.id)).toBe(true);
    expect(hosts.lookupHost("idx.example.com")).toBeNull();
  });

  it("can be rebuilt from the pages", async () => {
    const p = mk("Rebuild me");
    await goLive(p.id, "rebuild.example.com");
    hosts.replaceIndex({});
    expect(hosts.lookupHost("rebuild.example.com")).toBeNull();
    expect(dom.rebuildHostIndex()).toBeGreaterThanOrEqual(1);
    expect(hosts.lookupHost("rebuild.example.com")?.pageId).toBe(p.id);
  });
});

describe("keeping it honest over time (cron)", () => {
  it("DNS missing three days in a row lapses it, it serves through the grace period then stops, and restored DNS brings it back", async () => {
    const p = mk("Lapser");
    const t0 = 10_000_000_000;
    await goLive(p.id, "lapse.example.com", t0);
    const tok = store.getPageById(p.id)!.domain!.token;
    await dom.adminDomainAction("", p.id, "ssl-active", ADMIN, "", { now: t0 });
    const gone = resolver([], []);
    const good = resolver([tok], [cnameTarget()]);
    const run = (now: number, r: ReturnType<typeof resolver>) => dom.runBioDomainTick(now, { resolver: r, provisioner: manual, force: true });

    await run(t0 + DAY, gone);
    await run(t0 + 2 * DAY, gone);
    expect(store.getPageById(p.id)!.domain!.status).toBe("verified"); // two misses are tolerated
    expect((await run(t0 + 3 * DAY, gone)).lapsed).toBeGreaterThanOrEqual(1); // the tick covers every page in the store
    expect(store.getPageById(p.id)!.domain).toMatchObject({ status: "lapsed", lapsedAt: t0 + 3 * DAY });
    expect(dom.findBioPageByHost("lapse.example.com", t0 + 3 * DAY + 1000)).not.toBeNull(); // grace period
    expect(dom.findBioPageByHost("lapse.example.com", t0 + 3 * DAY + shared.LAPSE_GRACE_MS + 1000)).toBeNull(); // grace is over

    expect((await run(t0 + 10 * DAY, good)).recovered).toBeGreaterThanOrEqual(1);
    expect(store.getPageById(p.id)!.domain).toMatchObject({ status: "verified", failedChecks: 0, lapsedAt: null });
    expect(dom.findBioPageByHost("lapse.example.com", t0 + 10 * DAY + 1000)).not.toBeNull();
  });

  it("polls HTTPS until it is active, and retries a failed setup after a back-off", async () => {
    const p = mk("Securing");
    const t0 = 20_000_000_000;
    await goLive(p.id, "https-wait.example.com", t0);
    const good = resolver([store.getPageById(p.id)!.domain!.token], [cnameTarget()]);
    const tick = (now: number, state: "issuing" | "active" | "failed") => dom.runBioDomainTick(now, { resolver: good, provisioner: makeProv(state), force: true });

    await tick(t0 + 1000, "issuing");
    expect(store.getPageById(p.id)!.domain!.ssl).toBe("issuing");
    await tick(t0 + 2000, "failed");
    expect(store.getPageById(p.id)!.domain!.ssl).toBe("failed");
    await tick(t0 + 3000, "active");
    expect(store.getPageById(p.id)!.domain!.ssl).toBe("failed"); // still inside the back-off: not retried yet
    expect((await tick(t0 + 3 * 3_600_000, "active")).retried).toBeGreaterThanOrEqual(1);
    expect((await tick(t0 + 3 * 3_600_000 + 1000, "active")).live).toBeGreaterThanOrEqual(1);
    expect(store.getPageById(p.id)!.domain!.ssl).toBe("active");
  });

  it("the heavy part runs about every 15 minutes however often the tick is called", async () => {
    const t = 30_000_000_000;
    await dom.runBioDomainTick(t, { force: true, provisioner: manual });
    expect(await dom.runBioDomainTick(t + 60_000, { provisioner: manual })).toEqual({ checked: 0, lapsed: 0, recovered: 0, live: 0, retried: 0 });
  });
});

describe("a bare domain can be proven by an A record at the platform address", () => {
  it("accepts matching A records only when BIO_PLATFORM_IPV4 is set, and still needs the ownership proof", async () => {
    process.env.BIO_PLATFORM_IPV4 = "203.0.113.9";
    try {
      expect((await dom.checkBioDns("brand.com", "tok", resolver(["tok"], [], ["203.0.113.9"]))).ok).toBe(true);
      expect((await dom.checkBioDns("brand.com", "tok", resolver(["tok"], [], ["198.51.100.1"]))).ok).toBe(false);
      expect((await dom.checkBioDns("brand.com", "wrong", resolver(["tok"], [], ["203.0.113.9"]))).ok).toBe(false);
    } finally { delete process.env.BIO_PLATFORM_IPV4; }
  });
});
