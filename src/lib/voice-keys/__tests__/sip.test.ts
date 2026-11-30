import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { providerById, sanitizeKeyInput } from "../catalog";
import { blankTrunk, defaultGateway, gatewayLabel, isValidSipHost, sanitizeTrunk } from "../sip";
import { deleteTrunk, listTrunks, saveTrunk } from "../sip-store";

const good = () => ({ ...blankTrunk(), name: "Airtel trunk", gateways: [{ ...defaultGateway(), host: "203.0.113.10" }] });

describe("SIP host", () => {
  it("accepts IPv4 addresses and domain names, nothing else", () => {
    for (const ok of ["192.168.1.1", "203.0.113.10", "0.0.0.0", "sip.example.com", "gw-1.carrier.co.in", "SIP.Example.COM"]) expect(isValidSipHost(ok), ok).toBe(true);
    for (const bad of ["", "256.1.1.1", "1.2.3", "01.2.3.4", "localhost", "sip example.com", "sip.example.com/path", "http://sip.example.com", "sip.example.com:5060", "-bad.example.com", "a..com", "::1"]) expect(isValidSipHost(bad), bad).toBe(false);
  });
});

describe("sanitizeTrunk", () => {
  it("accepts the defaults from the screenshots (UDP 5060, netmask 32, inbound + outbound on, ping off)", () => {
    const r = sanitizeTrunk(good());
    expect(r.error).toBeUndefined();
    expect(r.value?.gateways[0]).toEqual({ host: "203.0.113.10", port: 5060, netmask: 32, protocol: "UDP", allowInbound: true, allowOutbound: true, optionsPing: false });
    expect(gatewayLabel(r.value!.gateways[0])).toBe("203.0.113.10:5060 (UDP)");
  });
  it("requires a name and at least one gateway with a valid address", () => {
    expect(sanitizeTrunk({ ...good(), name: "  " }).error).toMatch(/name/);
    expect(sanitizeTrunk({ ...good(), gateways: [] }).error).toMatch(/at least one gateway/);
    expect(sanitizeTrunk({ ...good(), gateways: [{ ...defaultGateway(), host: "" }] }).error).toMatch(/Gateway #1: enter an IP/);
    expect(sanitizeTrunk({ ...good(), gateways: [{ ...defaultGateway(), host: "not a host" }] }).error).toMatch(/isn't a valid IPv4/);
  });
  it("checks port, netmask and protocol (numbers may arrive as strings from a form)", () => {
    const gw = (over: object) => ({ ...good(), gateways: [{ ...defaultGateway(), host: "203.0.113.10", ...over }] });
    expect(sanitizeTrunk(gw({ port: 0 })).error).toMatch(/port/);
    expect(sanitizeTrunk(gw({ port: 70000 })).error).toMatch(/port/);
    expect(sanitizeTrunk(gw({ port: "abc" })).error).toMatch(/port/);
    expect(sanitizeTrunk(gw({ port: "5061" })).value?.gateways[0].port).toBe(5061);
    expect(sanitizeTrunk(gw({ netmask: 33 })).error).toMatch(/netmask/);
    expect(sanitizeTrunk(gw({ netmask: "24" })).value?.gateways[0].netmask).toBe(24);
    expect(sanitizeTrunk(gw({ protocol: "SCTP" })).error).toMatch(/UDP, TCP or TLS/);
    expect(sanitizeTrunk(gw({ protocol: "TLS", port: 5061 })).value?.gateways[0].protocol).toBe("TLS");
  });
  it("a domain is always matched as one host, whatever netmask was typed", () => {
    expect(sanitizeTrunk({ ...good(), gateways: [{ ...defaultGateway(), host: "SIP.Example.com", netmask: 8 }] }).value?.gateways[0]).toMatchObject({ host: "sip.example.com", netmask: 32 });
  });
  it("each gateway must allow inbound or outbound, and the same host:port can't repeat", () => {
    expect(sanitizeTrunk({ ...good(), gateways: [{ ...defaultGateway(), host: "203.0.113.10", allowInbound: false, allowOutbound: false }] }).error).toMatch(/inbound calls, outbound calls, or both/);
    const dup = { ...good(), gateways: [{ ...defaultGateway(), host: "203.0.113.10" }, { ...defaultGateway(), host: "203.0.113.10" }] };
    expect(sanitizeTrunk(dup).error).toMatch(/already in this trunk/);
    expect(sanitizeTrunk({ ...dup, gateways: [dup.gateways[0], { ...dup.gateways[1], port: 5080 }] }).error).toBeUndefined();
  });
  it("limits the number of gateways", () => {
    const many = Array.from({ length: 11 }, (_, i) => ({ ...defaultGateway(), host: `203.0.113.${i + 1}` }));
    expect(sanitizeTrunk({ ...good(), gateways: many }).error).toMatch(/up to 10/);
  });
  it("registration needs credentials; a password needs a username; a blank password keeps the saved one", () => {
    expect(sanitizeTrunk({ ...good(), useRegistration: true }).error).toMatch(/registration needs both/i);
    expect(sanitizeTrunk({ ...good(), password: "secret-pass" }).error).toMatch(/username/);
    expect(sanitizeTrunk({ ...good(), username: "acct", password: "secret-pass", useRegistration: true }).error).toBeUndefined();
    expect(sanitizeTrunk({ ...good(), username: "acct", password: "", useRegistration: true }, { password: "saved-pass" }).value?.password).toBe("saved-pass");
    expect(sanitizeTrunk({ ...good(), username: "acct", password: "new-pass" }, { password: "saved-pass" }).value?.password).toBe("new-pass");
  });
  it("validates the advanced options", () => {
    expect(sanitizeTrunk({ ...good(), techPrefix: "9*#+1" }).value?.techPrefix).toBe("9*#+1");
    expect(sanitizeTrunk({ ...good(), techPrefix: "abc" }).error).toMatch(/tech prefix/);
    expect(sanitizeTrunk({ ...good(), diversionHeader: "a\nb" }).error).toMatch(/one line/);
    expect(sanitizeTrunk({ ...good(), leadingPlus: true, clusterSip: true }).value).toMatchObject({ leadingPlus: true, clusterSip: true });
  });
  it("SIP Trunk is set up on its own page, not through the generic key dialog", () => {
    expect(providerById("sip-trunk")?.custom).toBe("sip");
    expect(sanitizeKeyInput("sip-trunk", { apiKey: "whatever-123456" }).error).toMatch(/own page/);
  });
});

describe("SIP trunk store", () => {
  let prev: string | undefined;
  let file: string;
  beforeEach(() => { prev = process.env.SIP_TRUNKS_STORE_PATH; file = path.join(mkdtempSync(path.join(tmpdir(), "sip-")), "s.json"); process.env.SIP_TRUNKS_STORE_PATH = file; });
  afterEach(() => { if (prev === undefined) delete process.env.SIP_TRUNKS_STORE_PATH; else process.env.SIP_TRUNKS_STORE_PATH = prev; });

  it("creates, lists, edits and deletes — the password stays on the server", () => {
    const created = saveTrunk({ ...good(), username: "acct", password: "super-secret-1234" });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(readFileSync(file, "utf8")).toContain("super-secret-1234"); // stored on the server …
    expect(JSON.stringify(listTrunks())).not.toContain("super-secret-1234"); // … never sent to the browser
    expect(created.trunk).toMatchObject({ name: "Airtel trunk", hasPassword: true, passwordHint: "••••1234" });
    expect("password" in created.trunk).toBe(false);

    // edit without retyping the password → it is kept
    const edited = saveTrunk({ ...good(), name: "Airtel trunk v2", username: "acct", password: "" }, created.trunk.id);
    expect(edited.ok && edited.trunk).toMatchObject({ name: "Airtel trunk v2", hasPassword: true, passwordHint: "••••1234" });
    expect(listTrunks()).toHaveLength(1);

    expect(deleteTrunk(created.trunk.id)).toBe(true);
    expect(deleteTrunk(created.trunk.id)).toBe(false);
    expect(listTrunks()).toEqual([]);
  });
  it("trunk names are unique (case-insensitive) and editing a missing trunk 404s", () => {
    expect(saveTrunk(good()).ok).toBe(true);
    expect(saveTrunk({ ...good(), name: "AIRTEL TRUNK" })).toMatchObject({ ok: false, status: 409 });
    expect(saveTrunk(good(), "sip_missing")).toMatchObject({ ok: false, status: 404 });
    expect(saveTrunk({ ...good(), name: "" })).toMatchObject({ ok: false, status: 400 });
  });
  it("renaming a trunk to its own name is fine", () => {
    const a = saveTrunk(good());
    if (!a.ok) throw new Error("save failed");
    expect(saveTrunk({ ...good(), name: "airtel trunk" }, a.trunk.id).ok).toBe(true);
  });
});
