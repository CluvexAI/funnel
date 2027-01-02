// Website custom domains: connect by DNS records or by name servers, verify with a real lookup (faked here), go live only when published
// and secured, and what a website's own host may serve.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const A = "rs-1";
const B = "rs-2";

async function fresh() {
  const dir = mkdtempSync(join(tmpdir(), "wd-"));
  for (const [k, f] of [["AUTH_STORE_PATH", "auth"], ["ADMIN_ACCESS_PATH", "acc"], ["SLUG_REGISTRY_PATH", "slugs"], ["WEBSITES_STORE_PATH", "sites"], ["WEBSITES_STORE_PATH_RS_1", "sites-rs1"], ["WEBSITES_STORE_PATH_RS_2", "sites-rs2"], ["LINK_IN_BIO_HOSTS_PATH", "hosts"], ["LINK_IN_BIO_STORE_PATH", "bio"], ["ADMIN_AUDIT_PATH", "aud"], ["PORTALS_STORE_PATH", "portals"], ["NOTIFICATIONS_STORE_PATH", "notes"], ["USAGE_STORE_PATH", "use"]]) process.env[k] = join(dir, `${f}.json`);
  vi.resetModules();
  const { runInWorkspace } = await import("@/lib/workspace-context");
  const { createUser } = await import("@/lib/auth/service");
  await createUser({ kind: "reseller", email: "a@x.in", name: "A", resellerId: A, passwordless: true });
  await createUser({ kind: "reseller", email: "b@x.in", name: "B", resellerId: B, passwordless: true });
  const { blankDoc } = await import("../plan-to-doc");
  const st = await import("../store");
  const dm = await import("../domain");
  const hosts = await import("@/lib/link-in-bio/hosts");
  const serving = await import("@/lib/link-in-bio/serving");
  const { cnameTarget } = await import("@/lib/client-portals/domains");
  const mk = (ws: string, name: string) => runInWorkspace(ws, () => st.createSite({ name, doc: blankDoc(name, "p"), source: "blank" }));
  return { runIn: runInWorkspace, st, dm, hosts, serving, target: cnameTarget(), mk };
}

const prov = { name: "t", register: async () => "issuing" as const, status: async () => "active" as const, remove: async () => undefined };
const none = { resolveTxt: async () => [], resolveCname: async () => [], resolve4: async () => [] };

describe("website custom domains", () => {
  let t: Awaited<ReturnType<typeof fresh>>;
  beforeEach(async () => { t = await fresh(); });

  it("connects by DNS records, stays waiting until the records exist, and never enters the index while pending", async () => {
    const s = t.mk(A, "Shop One");
    const c = t.runIn(A, () => t.dm.connectSiteDomain(s.id, "WWW.Example.com"));
    expect(c.ok && c.domain?.hostname).toBe("www.example.com");
    expect(c.ok && c.domain?.records.map((r) => r.type)).toContain("TXT");
    expect(t.runIn(A, () => t.dm.connectSiteDomain(s.id, "not a domain")).ok).toBe(false);
    expect(t.runIn(A, () => t.dm.connectSiteDomain(s.id, "localhost")).ok).toBe(false);
    const miss = await t.runIn(A, () => t.dm.verifySiteDomain(s.id, { resolver: none, provisioner: prov }));
    expect(miss.ok && miss.problems?.length).toBeGreaterThan(0);
    expect(t.hosts.lookupHost("www.example.com")).toBeNull();
  });

  it("goes live only when DNS is proven, HTTPS is active and the site is published, and serves only what a website needs", async () => {
    const s = t.mk(A, "Shop One");
    t.runIn(A, () => t.dm.connectSiteDomain(s.id, "www.example.com"));
    const token = t.runIn(A, () => t.st.getSite(s.id))!.domain!.token;
    const good = { resolveTxt: async (n: string) => (n === "_cluvex-verify.www.example.com" ? [[token]] : []), resolveCname: async () => [t.target], resolve4: async () => [] };
    const v = await t.runIn(A, () => t.dm.verifySiteDomain(s.id, { resolver: good, provisioner: prov }));
    expect(v.ok && v.domain?.state).toBe("securing");
    const entry = () => t.hosts.lookupHost("www.example.com")!;
    expect(entry()).toMatchObject({ kind: "site", pageId: s.id, slug: s.slug });
    expect(t.serving.decideCustomHost("/", entry(), null).kind).toBe("notfound"); // not published, not secured
    t.runIn(A, () => t.st.publishSite(s.id));
    const tick = await t.dm.runSiteDomainTick(Date.now() + 60_000, { resolver: good, provisioner: prov, force: true });
    expect(tick.live).toBe(1);
    const d = (p: string) => t.serving.decideCustomHost(p, entry(), null);
    expect(d("/")).toEqual({ kind: "rewrite", path: `/site/${s.slug}` });
    expect(d(`/site/${s.slug}`).kind).toBe("redirect");
    for (const p of [`/api/site/${s.slug}`, "/api/crm/capture", "/_next/static/a.js"]) expect(d(p).kind, p).toBe("pass");
    for (const p of ["/control", "/api/auth/me", "/website-builder", "/site/other"]) expect(d(p).kind, p).toBe("notfound");
    t.runIn(A, () => t.st.unpublishSite(s.id));
    expect(d("/").kind).toBe("notfound");
  });

  it("one proven host belongs to one website", async () => {
    const s1 = t.mk(A, "Shop One"), s2 = t.mk(B, "Shop Two");
    t.runIn(A, () => t.dm.connectSiteDomain(s1.id, "www.example.com"));
    const token = t.runIn(A, () => t.st.getSite(s1.id))!.domain!.token;
    const good = { resolveTxt: async () => [[token]], resolveCname: async () => [t.target], resolve4: async () => [] };
    await t.runIn(A, () => t.dm.verifySiteDomain(s1.id, { resolver: good, provisioner: prov }));
    const dup = t.runIn(B, () => t.dm.connectSiteDomain(s2.id, "www.example.com"));
    expect(!dup.ok && dup.status).toBe(409);
  });

  it("connects a main domain with name servers, and also answers on www", async () => {
    const s = t.mk(B, "Shop Two");
    const zones = (configured = true) => ({ name: "fake", configured: () => configured, createZone: async (h: string) => ({ zoneId: "z1", name: h, status: "pending", nameServers: ["ada.ns.test", "bob.ns.test"] }), getZone: async () => ({ zoneId: "z1", name: "shoptwo.com", status: "active", nameServers: ["ada.ns.test", "bob.ns.test"] }), setRecords: async () => undefined, prepare: async () => undefined, deleteZone: async () => undefined });
    const off = await t.runIn(B, () => t.dm.connectSiteNameservers(s.id, "shoptwo.com", { zones: zones(false) }));
    expect(!off.ok && off.error).toMatch(/isn't available/);
    const ns = await t.runIn(B, () => t.dm.connectSiteNameservers(s.id, "shoptwo.com", { zones: zones() }));
    expect(ns.ok && ns.domain?.nameServers).toEqual(["ada.ns.test", "bob.ns.test"]);
    const v = await t.runIn(B, () => t.dm.verifySiteDomain(s.id, { zones: zones(), resolver: { resolveNs: async () => ["ada.ns.test", "bob.ns.test"] } as never, provisioner: prov }));
    expect(v.ok && v.domain?.status).toBe("verified");
    expect(t.hosts.lookupHost("shoptwo.com")).not.toBeNull();
    expect(t.hosts.lookupHost("www.shoptwo.com")).not.toBeNull();
  });

  it("refuses the platform's own domains", () => {
    const s = t.mk(A, "Shop One");
    for (const host of ["cluvex.in", "login.cluvex.in"]) expect(t.runIn(A, () => t.dm.connectSiteDomain(s.id, host)).ok, host).toBe(false);
  });

  it("pairs a bare domain with www, and a claim by name wins over the pair", async () => {
    const s1 = t.mk(A, "Shop One"), s2 = t.mk(B, "Shop Two");
    const prove = async (ws: string, id: string, host: string) => {
      t.runIn(ws, () => t.dm.connectSiteDomain(id, host));
      const token = t.runIn(ws, () => t.st.getSite(id))!.domain!.token;
      return t.runIn(ws, () => t.dm.verifySiteDomain(id, { resolver: { resolveTxt: async () => [[token]], resolveCname: async () => [t.target], resolve4: async () => [] }, provisioner: prov }));
    };
    const c = t.runIn(A, () => t.dm.connectSiteDomain(s1.id, "brand.co.in"));
    expect(c.ok && c.domain?.records.map((r) => r.name)).toEqual(["@ (or ALIAS / ANAME)", "_cluvex-verify", "www"]);
    await prove(A, s1.id, "brand.co.in");
    expect(t.hosts.lookupHost("www.brand.co.in")).toMatchObject({ pageId: s1.id, alias: true });
    // The other name is claimed by name on another website: it moves there, and an index rebuild agrees.
    await prove(B, s2.id, "www.brand.co.in");
    expect(t.hosts.lookupHost("www.brand.co.in")!.pageId).toBe(s2.id);
    const { rebuildHostIndex } = await import("@/lib/link-in-bio/domain");
    rebuildHostIndex();
    expect(t.hosts.lookupHost("www.brand.co.in")!.pageId).toBe(s2.id);
    expect(t.hosts.lookupHost("brand.co.in")!.pageId).toBe(s1.id);
  });

  it("does not pair other subdomains", () => {
    const s = t.mk(A, "Shop One");
    const c = t.runIn(A, () => t.dm.connectSiteDomain(s.id, "shop.brand.com"));
    expect(c.ok && c.domain?.records).toHaveLength(2);
  });

  it("removing a domain frees the host, and an index rebuild keeps other website domains", async () => {
    const s1 = t.mk(A, "Shop One"), s2 = t.mk(B, "Shop Two");
    for (const [ws, s, host] of [[A, s1, "www.one.com"], [B, s2, "www.two.com"]] as const) {
      t.runIn(ws, () => t.dm.connectSiteDomain(s.id, host));
      const token = t.runIn(ws, () => t.st.getSite(s.id))!.domain!.token;
      await t.runIn(ws, () => t.dm.verifySiteDomain(s.id, { resolver: { resolveTxt: async () => [[token]], resolveCname: async () => [t.target], resolve4: async () => [] }, provisioner: prov }));
    }
    t.runIn(A, () => t.dm.removeSiteDomain(s1.id, prov));
    expect(t.hosts.lookupHost("www.one.com")).toBeNull();
    const { rebuildHostIndex } = await import("@/lib/link-in-bio/domain");
    rebuildHostIndex();
    expect(t.hosts.lookupHost("www.two.com")).not.toBeNull();
  });
});
