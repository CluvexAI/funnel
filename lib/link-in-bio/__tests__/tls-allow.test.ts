import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "bio-tls-"));
process.env.LINK_IN_BIO_HOSTS_PATH = path.join(dir, "hosts.json");
process.env.LINK_IN_BIO_STORE_PATH = path.join(dir, "bio.json");
process.env.PORTALS_STORE_PATH = path.join(dir, "portals.json");
process.env.AUTH_STORE_PATH = path.join(dir, "auth.json");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const { secretMatches } = await import("@/app/api/internal/tls-allow/route");
const hosts = await import("../hosts");
const { caddyProvisioner, manualProvisioner, provisionerFromEnv } = await import("../provision");

const SECRET = "0123456789abcdef-secret";

describe("the certificate 'ask' secret", () => {
  it("matches only the exact configured secret, and never when none (or a weak one) is configured", () => {
    expect(secretMatches(SECRET, SECRET)).toBe(true);
    expect(secretMatches("0123456789abcdef-secreX", SECRET)).toBe(false);
    expect(secretMatches("short", SECRET)).toBe(false);
    expect(secretMatches(null, SECRET)).toBe(false);
    expect(secretMatches(SECRET, undefined)).toBe(false);
    expect(secretMatches("tiny", "tiny")).toBe(false); // a short secret is refused outright
  });
});

describe("which hosts may get a certificate", () => {
  const e = { ws: "", pageId: "p", slug: "s", published: true, status: "verified" as const };
  it("only a host whose DNS is proven, that is published and not paused (HTTPS state doesn't matter yet)", () => {
    expect(hosts.mayHaveCertificate({ ...e, ssl: "issuing" })).toBe(true);
    expect(hosts.mayHaveCertificate({ ...e, published: false })).toBe(false);
    expect(hosts.mayHaveCertificate({ ...e, suspended: true })).toBe(false);
    expect(hosts.mayHaveCertificate({ ...e, status: "lapsed", lapsedAt: 0 }, 8 * 86_400_000)).toBe(false);
    expect(hosts.lookupHost("never-heard-of.example.com")).toBeNull(); // unknown names get no certificate
  });
});

describe("provisioners", () => {
  it("manual leaves HTTPS to an admin; caddy is active only after a real handshake works", async () => {
    expect(await manualProvisioner.register("x.example.com")).toBe("issuing");
    expect(await manualProvisioner.status("x.example.com")).toBe("issuing");
    expect(await caddyProvisioner(async () => true).status("x.example.com")).toBe("active");
    expect(await caddyProvisioner(async () => false).status("x.example.com")).toBe("issuing");
  });

  it("picks the provisioner from the environment and falls back to manual for one that isn't built", () => {
    expect(provisionerFromEnv({ DOMAIN_PROVISIONER: "caddy" } as unknown as NodeJS.ProcessEnv).name).toBe("caddy");
    expect(provisionerFromEnv({ DOMAIN_PROVISIONER: "cloudflare" } as unknown as NodeJS.ProcessEnv).name).toBe("manual");
    expect(provisionerFromEnv({} as unknown as NodeJS.ProcessEnv).name).toBe("manual");
  });
});
