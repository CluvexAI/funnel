import { describe, expect, it } from "vitest";
import {
  HOSTNAME_RE,
  checkDns,
  cnameTarget,
  dnsRecordsFor,
  isApexHostname,
  normalizeHostname,
  type DnsResolver,
} from "../domains";

const target = cnameTarget();

function resolver(over: Partial<DnsResolver>): DnsResolver {
  const none = async () => {
    throw new Error("ENOTFOUND");
  };
  return { resolveTxt: none, resolveCname: none, resolve4: none, ...over };
}

describe("hostname handling", () => {
  it("normalises pasted URLs to a bare host", () => {
    expect(normalizeHostname("https://WWW.Example.com/shop?x=1")).toBe("www.example.com");
    expect(normalizeHostname("  example.com. ")).toBe("example.com");
  });
  it("validates hostnames", () => {
    expect(HOSTNAME_RE.test("example.com")).toBe(true);
    expect(HOSTNAME_RE.test("shop.my-store.co.in")).toBe(true);
    expect(HOSTNAME_RE.test("nodot")).toBe(false);
    expect(HOSTNAME_RE.test("bad_host.com")).toBe(false);
    expect(HOSTNAME_RE.test("-bad.com")).toBe(false);
  });
  it("detects apex domains", () => {
    expect(isApexHostname("example.com")).toBe(true);
    expect(isApexHostname("shop.example.com")).toBe(false);
  });
});

describe("dnsRecordsFor", () => {
  it("returns a CNAME to the platform and a TXT proof", () => {
    const recs = dnsRecordsFor("shop.example.com", "cluvex-verify=abc");
    expect(recs.map((r) => r.type)).toEqual(["CNAME", "TXT"]);
    expect(recs[0].value).toBe(target);
    expect(recs[1].value).toBe("cluvex-verify=abc");
    expect(recs[1].name).toBe("_cluvex-verify.shop");
  });
});

describe("checkDns — real lookups, never assumed", () => {
  const token = "cluvex-verify=abc123";
  it("passes with TXT proof + CNAME to the target", async () => {
    const r = await checkDns(
      "shop.example.com",
      token,
      resolver({
        resolveTxt: async () => [[token]],
        resolveCname: async () => [`${target}.`],
      }),
    );
    expect(r.ok).toBe(true);
  });
  it("passes for apex/ALIAS setups whose A records match the target", async () => {
    const r = await checkDns(
      "example.com",
      token,
      resolver({
        resolveTxt: async () => [[token]],
        resolve4: async () => ["203.0.113.7"],
      }),
    );
    expect(r.ok).toBe(true);
  });
  it("fails when nothing resolves, with actionable problems", async () => {
    const r = await checkDns("shop.example.com", token, resolver({}));
    expect(r.ok).toBe(false);
    expect(r.problems).toHaveLength(2);
  });
  it("fails when the TXT value is wrong", async () => {
    const r = await checkDns(
      "shop.example.com",
      token,
      resolver({ resolveTxt: async () => [["something-else"]], resolveCname: async () => [target] }),
    );
    expect(r.ok).toBe(false);
    expect(r.txtOk).toBe(false);
    expect(r.routeOk).toBe(true);
  });
});
