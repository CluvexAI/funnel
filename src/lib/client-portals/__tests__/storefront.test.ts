// Public storefront rules for the store's Android app (PROBLEM 1): the app
// opens the customer storefront only — owner/admin paths are hard-blocked and
// builds fail on private or insecure launch URLs.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  APP_BLOCKED_PATH_PREFIXES,
  assetLinksJson,
  checkOriginHealth,
  findPortalByStorefrontHost,
  isBlockedAppPath,
  resolveStorefront,
  validateLaunchUrl,
  verifyAssetLinks,
  type Storefront,
} from "@/lib/client-portals/storefront";
import { getPortalsDb, mutatePortalsDb, resetPortalsStore } from "@/lib/client-portals/store";
import { seedPortal, TEST_NOW } from "./helpers";

let dir: string;
let previous: string | undefined;
let baseDomain: string | undefined;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "portals-storefront-"));
  previous = process.env.PORTALS_STORE_PATH;
  baseDomain = process.env.SHOPS_BASE_DOMAIN;
  delete process.env.SHOPS_BASE_DOMAIN;
  process.env.PORTALS_STORE_PATH = path.join(dir, "store.json");
  resetPortalsStore();
});

afterEach(() => {
  if (previous === undefined) delete process.env.PORTALS_STORE_PATH;
  else process.env.PORTALS_STORE_PATH = previous;
  if (baseDomain === undefined) delete process.env.SHOPS_BASE_DOMAIN;
  else process.env.SHOPS_BASE_DOMAIN = baseDomain;
  rmSync(dir, { recursive: true, force: true });
});

describe("isBlockedAppPath — owner/admin areas never appear in the app", () => {
  it("blocks every owner/admin prefix (unit-tested per the spec)", () => {
    for (const p of ["/client-portals", "/owner", "/studio", "/admin", "/login-owner"]) {
      expect(APP_BLOCKED_PATH_PREFIXES).toContain(p);
      expect(isBlockedAppPath(p), p).toBe(true);
      expect(isBlockedAppPath(`${p}/anything/deep`), p).toBe(true);
    }
  });

  it("blocks the dashboard and owner edges with slash-safe matching", () => {
    expect(isBlockedAppPath("/dashboard")).toBe(true);
    expect(isBlockedAppPath("/p/kaltivater")).toBe(true);
    expect(isBlockedAppPath("/api/p/kaltivater/workspace")).toBe(true);
    expect(isBlockedAppPath("//admin")).toBe(true); // duplicated slashes
    expect(isBlockedAppPath("/Admin/Users")).toBe(true); // case
  });

  it("never blocks customer storefront paths", () => {
    for (const p of ["/", "/shop/kaltivater", "/products", "/poster", "/app/kaltivater", "/app/kaltivater/android.apk"]) {
      expect(isBlockedAppPath(p), p).toBe(false);
    }
  });
});

describe("resolveStorefront — the app's public origin", () => {
  it("uses the shared deployment origin when no dedicated origin exists", () => {
    const portal = seedPortal({ slug: "kaltivater" });
    const sf = resolveStorefront(getPortalsDb(), portal);
    expect(sf.kind).toBe("shared");
    expect(sf.launchUrl).toBe(`${sf.origin}/shop/kaltivater`);
    expect(sf.dedicated).toBe(false);
  });

  it("prefers the per-store sub-domain when SHOPS_BASE_DOMAIN is set", () => {
    process.env.SHOPS_BASE_DOMAIN = "shops.example.com";
    const portal = seedPortal({ slug: "kaltivater" });
    const sf = resolveStorefront(getPortalsDb(), portal);
    expect(sf.kind).toBe("subdomain");
    expect(sf.host).toBe("kaltivater.shops.example.com");
    expect(sf.launchUrl).toBe("https://kaltivater.shops.example.com/");
    expect(sf.pathPrefix).toBe("/");
    expect(sf.dedicated).toBe(true);
  });

  it("prefers the verified custom domain above everything", () => {
    process.env.SHOPS_BASE_DOMAIN = "shops.example.com";
    const portal = seedPortal({ slug: "kaltivater" });
    mutatePortalsDb((db) => {
      db.domains.push({
        id: "dom_1",
        portalId: portal.id,
        hostname: "order.kaltivater.example",
        type: "shop",
        verificationToken: "t",
        status: "verified",
        sslStatus: "active",
        verifiedAt: TEST_NOW,
        createdAt: TEST_NOW,
      });
    });
    const sf = resolveStorefront(getPortalsDb(), portal);
    expect(sf.kind).toBe("custom_domain");
    expect(sf.launchUrl).toBe("https://order.kaltivater.example/");
  });

  it("resolves the store back from its host", () => {
    process.env.SHOPS_BASE_DOMAIN = "shops.example.com";
    const portal = seedPortal({ slug: "kaltivater" });
    const db = getPortalsDb();
    expect(findPortalByStorefrontHost(db, "kaltivater.shops.example.com")?.id).toBe(portal.id);
    expect(findPortalByStorefrontHost(db, "other.shops.example.com")).toBeNull();
    expect(findPortalByStorefrontHost(db, "random.example.com")).toBeNull();
  });
});

describe("validateLaunchUrl — build-time gate (acceptance 6)", () => {
  const storefront: Storefront = {
    kind: "subdomain",
    host: "kaltivater.shops.example.com",
    origin: "https://kaltivater.shops.example.com",
    launchUrl: "https://kaltivater.shops.example.com/",
    pathPrefix: "/",
    dedicated: true,
  };

  it("accepts the public storefront home", () => {
    expect(validateLaunchUrl("https://kaltivater.shops.example.com/", storefront)).toEqual([]);
    expect(validateLaunchUrl("http://localhost:3000/shop/kaltivater", { ...storefront, kind: "shared", host: "localhost:3000", origin: "http://localhost:3000", launchUrl: "http://localhost:3000/shop/kaltivater", dedicated: false })).toEqual([]);
  });

  it("fails when the launch URL points at a private area", () => {
    for (const bad of [
      "https://kaltivater.shops.example.com/client-portals",
      "https://kaltivater.shops.example.com/owner/home",
      "https://kaltivater.shops.example.com/studio",
      "https://kaltivater.shops.example.com/admin",
      "https://kaltivater.shops.example.com/login-owner",
      "https://kaltivater.shops.example.com/p/kaltivater",
    ]) {
      const errors = validateLaunchUrl(bad, storefront);
      expect(errors.join(" "), bad).toMatch(/private area/);
    }
  });

  it("fails plain HTTP off loopback", () => {
    expect(validateLaunchUrl("http://kaltivater.shops.example.com/", storefront).join(" ")).toMatch(/HTTPS/);
    expect(validateLaunchUrl("http://10.0.0.5/shop/x", { ...storefront, host: "10.0.0.5", origin: "http://10.0.0.5", launchUrl: "http://10.0.0.5/shop/x", dedicated: false }).join(" ")).toMatch(/HTTPS/);
  });

  it("fails a host that is not the store's public origin", () => {
    expect(validateLaunchUrl("https://evil.example.com/", storefront).join(" ")).toMatch(/does not match/);
  });

  it("fails garbage URLs", () => {
    expect(validateLaunchUrl("not-a-url", storefront)).toEqual(["Launch URL is not a valid absolute URL."]);
  });
});

describe("verifyAssetLinks — fullscreen verification (plan §8)", () => {
  const dedicated: Storefront = {
    kind: "subdomain",
    host: "kaltivater.shops.example.com",
    origin: "https://kaltivater.shops.example.com",
    launchUrl: "https://kaltivater.shops.example.com/",
    pathPrefix: "/",
    dedicated: true,
  };
  const statements = assetLinksJson("com.adoll.shop.kaltivater", ["aabbcc"]);

  const fetchReturning = (text: string, ok = true): typeof fetch =>
    (async () => ({ ok, status: ok ? 200 : 500, text: async () => text })) as unknown as typeof fetch;

  it("passes when the origin serves the build's package and fingerprint", async () => {
    const check = await verifyAssetLinks(dedicated, "com.adoll.shop.kaltivater", "aa:bb:cc", statements, fetchReturning(statements));
    expect(check.ok).toBe(true);
    expect(check.status).toBe("verified");
  });

  it("fails when the origin cannot be reached (dedicated origin)", async () => {
    const failing = (async () => {
      throw new Error("ENOTFOUND");
    }) as unknown as typeof fetch;
    const check = await verifyAssetLinks(dedicated, "com.adoll.shop.kaltivater", "aabbcc", statements, failing);
    expect(check.ok).toBe(false);
    expect(check.status).toBe("failed");
    expect(check.message).toMatch(/could not be fetched/);
  });

  it("fails when the origin serves the wrong fingerprint", async () => {
    const wrong = assetLinksJson("com.adoll.shop.kaltivater", ["deadbeef"]);
    const check = await verifyAssetLinks(dedicated, "com.adoll.shop.kaltivater", "aabbcc", statements, fetchReturning(wrong));
    expect(check.ok).toBe(false);
    expect(check.message).toMatch(/does not list/);
  });

  it("skips the network check on shared development origins", async () => {
    const shared: Storefront = { ...dedicated, kind: "shared", host: "localhost:3000", origin: "http://localhost:3000", launchUrl: "http://localhost:3000/shop/kaltivater", dedicated: false };
    const check = await verifyAssetLinks(shared, "com.adoll.shop.kaltivater", "aabbcc", statements, fetchReturning("", false));
    expect(check.ok).toBe(true);
    expect(check.status).toBe("skipped");
  });

  it("fails when the local statement is missing the build entirely", async () => {
    const check = await verifyAssetLinks(dedicated, "com.adoll.shop.other", "aabbcc", statements, fetchReturning(statements));
    expect(check.ok).toBe(false);
    expect(check.message).toMatch(/does not list/);
  });
});

describe("checkOriginHealth — pre-build reachability + TLS (acceptance 4/5)", () => {
  const storefront: Storefront = {
    kind: "subdomain",
    host: "kaltivater.shops.example.com",
    origin: "https://kaltivater.shops.example.com",
    launchUrl: "https://kaltivater.shops.example.com/",
    pathPrefix: "/",
    dedicated: true,
  };

  function fetchOk(status = 200, url = storefront.launchUrl): typeof fetch {
    return (async () => ({
      ok: status < 400,
      status,
      url,
      text: async () => "<html></html>",
    })) as unknown as typeof fetch;
  }

  it("passes when the origin is reachable over HTTPS", async () => {
    const health = await checkOriginHealth(storefront, fetchOk());
    expect(health.reachable).toBe(true);
    expect(health.tlsValid).toBe(true);
    expect(health.sameOrigin).toBe(true);
  });

  it("reports unreachable when the fetch throws", async () => {
    const failing = (async () => {
      throw new Error("ENOTFOUND");
    }) as unknown as typeof fetch;
    const health = await checkOriginHealth(storefront, failing);
    expect(health.reachable).toBe(false);
    expect(health.message).toMatch(/unreachable/i);
  });

  it("fails when the origin redirects to a private page", async () => {
    const redirected = fetchOk(200, "https://kaltivater.shops.example.com/p/login-owner");
    const health = await checkOriginHealth(storefront, redirected);
    expect(health.reachable).toBe(false);
    expect(health.sameOrigin).toBe(false);
    expect(health.message).toMatch(/private/i);
  });

  it("skips the network check for loopback development origins", async () => {
    const dev: Storefront = {
      ...storefront,
      kind: "shared",
      host: "localhost:3000",
      origin: "http://localhost:3000",
      launchUrl: "http://localhost:3000/shop/kaltivater",
      dedicated: false,
    };
    const health = await checkOriginHealth(dev);
    expect(health.reachable).toBe(true);
    expect(health.message).toMatch(/Development origin/);
  });

  it("fails when the launch URL is not a valid URL", async () => {
    const bad: Storefront = { ...storefront, launchUrl: "not-a-url" };
    const health = await checkOriginHealth(bad);
    expect(health.reachable).toBe(false);
    expect(health.message).toMatch(/Invalid URL/);
  });
});
